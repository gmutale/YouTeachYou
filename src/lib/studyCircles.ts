import crypto from "node:crypto";
import {
  containsImageSyntax,
  containsLink,
  matchBlockedWord,
} from "./discussions.ts";
import {
  effectiveScheduleWindow,
  isScheduleActive,
  parseScheduleDate,
  ScheduleError,
} from "./schedule.ts";
import {
  courseHasChildStudentAccounts,
  getChildAccountUniversityId,
  isChildStudentAccount,
  studentIdentifier,
} from "./students.ts";
import type {
  CourseModule,
  Database,
  OfflineStudyCircle,
  StudyCircle,
  StudyCircleJoinPolicy,
  StudyCircleMeetup,
  StudyCircleMeetupMode,
  StudyCircleMember,
  StudyCirclePost,
  StudyCirclePostKind,
  University,
} from "./types.ts";
import { universityView } from "./universities.ts";
import { canPublishUniversity } from "./vetting.ts";

export const DEFAULT_CIRCLE_MAX_MEMBERS = 8;
export const MIN_CIRCLE_MAX_MEMBERS = 2;
export const MAX_CIRCLE_MAX_MEMBERS = 100;

export const MEMBER_NUDGE_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours per member per circle
export const CIRCLE_NUDGE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours per circle
export const CIRCLE_NUDGE_MAX_PER_WINDOW = 3; // max 3 nudges per 24h across the circle

export const MEETUP_REMINDER_BEFORE_MS = 2 * 60 * 60 * 1000; // quiet reminder within 2 hours before start
export const MEETUP_REMINDER_AFTER_MS = 15 * 60 * 1000; // keep visible up to 15 min after start

export class StudyCircleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "StudyCircleError";
    this.status = status;
  }
}

export function getCircleMaxMembers(
  uni: Pick<University, "studyCircleMaxMembers">,
): number {
  const configured = uni.studyCircleMaxMembers;
  if (
    typeof configured === "number" &&
    Number.isInteger(configured) &&
    configured >= MIN_CIRCLE_MAX_MEMBERS &&
    configured <= MAX_CIRCLE_MAX_MEMBERS
  ) {
    return configured;
  }
  return DEFAULT_CIRCLE_MAX_MEMBERS;
}

export function generateCircleInviteCode(): string {
  const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `CIRC-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function constantTimeCodeEqual(a: string, b: string): boolean {
  const normA = a.trim().toUpperCase();
  const normB = b.trim().toUpperCase();
  if (!normA || !normB || normA.length !== normB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normA), Buffer.from(normB));
}

function resolveDisplayName(
  db: Database,
  email: string,
  fallbackName?: string,
): string {
  const norm = email.trim().toLowerCase();
  const stu = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === norm,
  );
  return (
    stu?.displayName ||
    fallbackName?.trim() ||
    db.accounts?.[norm]?.name ||
    "Learner"
  );
}

function resolveMemberProgressForCourse(
  uni: University,
  course: CourseModule,
  memberEmail: string,
  now: Date | number = Date.now(),
): { completedCount: number; totalCount: number } {
  const done = new Set(uni.progress?.[memberEmail.toLowerCase()] ?? []);
  const activeItems = course.items.filter((item) =>
    isScheduleActive(effectiveScheduleWindow(uni, course, item), now),
  );
  const completedCount = activeItems.filter((item) => done.has(item.id)).length;
  return {
    completedCount,
    totalCount: activeItems.length,
  };
}

/**
 * Both-sides progress-sharing consent for study circles:
 * - Circle side: `circle.progressSharingEnabled` (off by default)
 * - Member side: `member.shareProgress` (off by default)
 * Either side can turn it off at any time.
 */
export function hasMutualCircleProgressConsent(
  circle: Pick<StudyCircle, "progressSharingEnabled">,
  member: Pick<StudyCircleMember, "shareProgress">,
): boolean {
  return Boolean(circle.progressSharingEnabled && member.shareProgress);
}

interface CircleCourseContext {
  uni: University;
  rawCourse: CourseModule;
  normEmail: string;
  isModerator: boolean;
  isEnrolled: boolean;
  hasChildAccounts: boolean;
  isChildViewer: boolean;
  maxMembers: number;
}

function getCircleCourseContext(
  db: Database,
  universityId: string,
  courseId: string,
  viewerEmail: string,
  viewerIsAdmin = false,
  now: Date | number = Date.now(),
): CircleCourseContext {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) throw new StudyCircleError("University not found.", 404);
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!rawCourse) throw new StudyCircleError("Course not found.", 404);

  const normEmail = viewerEmail.trim().toLowerCase();
  if (!normEmail) {
    throw new StudyCircleError("Sign in to access study circles.", 401);
  }

  // Children's accounts can ONLY access or join circles inside their own university.
  const childUniId = getChildAccountUniversityId(db, normEmail);
  if (childUniId && childUniId !== uni.id) {
    throw new StudyCircleError(
      "Children's accounts can only join study circles within their own class or university.",
      403,
    );
  }

  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, now);
  const courseView = view?.courses.find((c) => c.id === courseId);
  const isModerator = Boolean(view?.editor || viewerIsAdmin);
  const isEnrolled = Boolean(
    isModerator || (courseView?.study && !courseView.locked),
  );

  return {
    uni,
    rawCourse,
    normEmail,
    isModerator,
    isEnrolled,
    hasChildAccounts: courseHasChildStudentAccounts(db, uni, rawCourse),
    isChildViewer: Boolean(childUniId),
    maxMembers: getCircleMaxMembers(uni),
  };
}

function assertEnrolledInCourse(ctx: CircleCourseContext) {
  if (!ctx.isEnrolled) {
    throw new StudyCircleError(
      "Study circles are only available to learners enrolled in this course and the university's teachers.",
      403,
    );
  }
}

export interface NudgeRateLimitStatus {
  allowed: boolean;
  reason?: string;
  nextAvailableAt?: string;
  remainingInCircleWindow: number;
}

export function evaluateNudgeRateLimit(
  db: Database,
  circleId: string,
  authorEmail: string,
  now: Date | number = Date.now(),
): NudgeRateLimitStatus {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const norm = authorEmail.trim().toLowerCase();
  const posts = (db.studyCirclePosts ?? []).filter(
    (p) =>
      p.circleId === circleId &&
      p.kind === "nudge" &&
      p.status !== "removed",
  );

  // 1. Per-member cooldown (4 hours between nudges by the same member in a circle)
  let latestMemberMs = -Infinity;
  for (const p of posts) {
    if (p.authorEmail.toLowerCase() === norm) {
      const t = Date.parse(p.createdAt);
      if (!Number.isNaN(t) && t > latestMemberMs) {
        latestMemberMs = t;
      }
    }
  }
  if (latestMemberMs > -Infinity && nowMs - latestMemberMs < MEMBER_NUDGE_COOLDOWN_MS) {
    const nextMs = latestMemberMs + MEMBER_NUDGE_COOLDOWN_MS;
    const waitMin = Math.max(1, Math.ceil((nextMs - nowMs) / 60_000));
    const waitLabel =
      waitMin >= 60
        ? `about ${Math.ceil(waitMin / 60)} hour${Math.ceil(waitMin / 60) === 1 ? "" : "s"}`
        : `${waitMin} minute${waitMin === 1 ? "" : "s"}`;
    return {
      allowed: false,
      reason: `Easy on the nudges — you can send another nudge in ${waitLabel} so nobody feels nagged.`,
      nextAvailableAt: new Date(nextMs).toISOString(),
      remainingInCircleWindow: 0,
    };
  }

  // 2. Circle-wide daily cap (max 3 nudges per 24 hours across the whole circle)
  const windowCutoff = nowMs - CIRCLE_NUDGE_WINDOW_MS;
  const recentCircleTimes = posts
    .map((p) => Date.parse(p.createdAt))
    .filter((t) => !Number.isNaN(t) && t > windowCutoff)
    .sort((a, b) => a - b);

  if (recentCircleTimes.length >= CIRCLE_NUDGE_MAX_PER_WINDOW) {
    const oldestRelevant = recentCircleTimes[0];
    const nextMs = oldestRelevant + CIRCLE_NUDGE_WINDOW_MS;
    return {
      allowed: false,
      reason:
        "This circle has already had a few nudges today. Post a normal check-in message or wait until tomorrow so nobody feels nagged.",
      nextAvailableAt: new Date(nextMs).toISOString(),
      remainingInCircleWindow: 0,
    };
  }

  return {
    allowed: true,
    remainingInCircleWindow: CIRCLE_NUDGE_MAX_PER_WINDOW - recentCircleTimes.length,
  };
}

export interface FormattedMeetupTime {
  formatted: string;
  datePart: string;
  timePart: string;
  timeZone: string;
  timeZoneName: string;
}

/**
 * Formats a stored UTC meetup timestamp in the viewing member's own time zone.
 */
export function formatMeetupInTimeZone(
  startsAtIso: string,
  timeZone?: string,
  locale = "en",
): FormattedMeetupTime {
  const date = new Date(startsAtIso);
  if (Number.isNaN(date.getTime())) {
    return {
      formatted: startsAtIso,
      datePart: startsAtIso,
      timePart: "",
      timeZone: "UTC",
      timeZoneName: "UTC",
    };
  }

  let safeTz = timeZone?.trim() || "UTC";
  try {
    new Intl.DateTimeFormat(locale, { timeZone: safeTz }).format(date);
  } catch {
    safeTz = "UTC";
  }

  let safeLocale = locale?.trim() || "en";
  try {
    new Intl.DateTimeFormat(safeLocale, { timeZone: safeTz }).format(date);
  } catch {
    safeLocale = "en";
  }

  const datePart = new Intl.DateTimeFormat(safeLocale, {
    timeZone: safeTz,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);

  const timePart = new Intl.DateTimeFormat(safeLocale, {
    timeZone: safeTz,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  const tzParts = new Intl.DateTimeFormat(safeLocale, {
    timeZone: safeTz,
    timeZoneName: "short",
  }).formatToParts(date);
  const timeZoneName =
    tzParts.find((p) => p.type === "timeZoneName")?.value || safeTz;

  return {
    formatted: `${datePart} · ${timePart} (${timeZoneName})`,
    datePart,
    timePart,
    timeZone: safeTz,
    timeZoneName,
  };
}

export interface MeetupReminderStatus {
  showReminder: boolean;
  state: "none" | "soon" | "now" | "upcoming" | "past";
  minutesUntilStart: number;
}

export function getMeetupReminderStatus(
  meetup: Pick<StudyCircleMeetup, "startsAt"> | undefined | null,
  now: Date | number = Date.now(),
  windowBeforeMs = MEETUP_REMINDER_BEFORE_MS,
  windowAfterMs = MEETUP_REMINDER_AFTER_MS,
): MeetupReminderStatus {
  if (!meetup?.startsAt) {
    return { showReminder: false, state: "none", minutesUntilStart: 0 };
  }
  const nowMs = typeof now === "number" ? now : now.getTime();
  const startMs = Date.parse(meetup.startsAt);
  if (Number.isNaN(startMs)) {
    return { showReminder: false, state: "none", minutesUntilStart: 0 };
  }

  const diffMs = startMs - nowMs;
  const minutesUntilStart = Math.ceil(diffMs / 60_000);

  if (diffMs < -windowAfterMs) {
    return { showReminder: false, state: "past", minutesUntilStart };
  }
  if (diffMs <= 0) {
    return { showReminder: true, state: "now", minutesUntilStart: 0 };
  }
  if (diffMs <= windowBeforeMs) {
    return { showReminder: true, state: "soon", minutesUntilStart };
  }
  return { showReminder: false, state: "upcoming", minutesUntilStart };
}

export interface StudyCircleMemberView {
  displayName: string;
  joinedAt: string;
  isCurrentUser: boolean;
  isCreator: boolean;
  shareProgress?: boolean; // only populated for current user
  progress?: {
    completedCount: number;
    totalCount: number;
  };
  // Moderator-only fields (NEVER sent to peer learners):
  memberIdentForModeration?: string;
}

export interface StudyCirclePostView {
  id: string;
  circleId: string;
  kind: StudyCirclePostKind;
  authorDisplayName: string;
  isTeacherPost: boolean;
  isOwnPost: boolean;
  body: string;
  status: StudyCirclePost["status"];
  heldReason?: string;
  createdAt: string;
  // Moderator-only fields (NEVER sent to peer learners):
  authorIdentForModeration?: string;
  authorPaused?: boolean;
  reportCount?: number;
  reports?: Array<{ id: string; reason: string; createdAt: string }>;
}

export interface StudyCircleSummaryView {
  id: string;
  universityId: string;
  courseId: string;
  name: string;
  description?: string;
  joinPolicy: StudyCircleJoinPolicy;
  memberCount: number;
  maxMembers: number;
  isFull: boolean;
  isMember: boolean;
  isInvited: boolean;
  isRemovedByTeacher: boolean;
  isModerator: boolean;
  hasChildSafeguards: boolean;
  createdAt: string;
  nextMeetup?: {
    startsAt: string;
    mode: StudyCircleMeetupMode;
    note?: string; // only shown to members and moderators
    updatedByName: string;
    updatedAt: string;
  };
}

export interface StudyCircleDetailView extends StudyCircleSummaryView {
  universityName: string;
  courseTitle: string;
  courseLanguage?: string;
  progressSharingEnabled: boolean;
  myShareProgress: boolean;
  inviteCode?: string; // only shown to members and moderators for invite-only circles
  invitedCount?: number;
  isPaused: boolean;
  canPost: boolean;
  nudgeRateLimit: NudgeRateLimitStatus;
  members: StudyCircleMemberView[];
  posts: StudyCirclePostView[];
}

export interface UniversityCircleOversightItem {
  id: string;
  universityId: string;
  courseId: string;
  courseTitle: string;
  name: string;
  description?: string;
  joinPolicy: StudyCircleJoinPolicy;
  memberCount: number;
  maxMembers: number;
  createdAt: string;
  nextMeetup?: {
    startsAt: string;
    mode: StudyCircleMeetupMode;
    note?: string;
    updatedByName: string;
    updatedAt: string;
  };
  members: Array<{
    displayName: string;
    joinedAt: string;
    memberIdentForModeration: string;
    isCreator: boolean;
  }>;
  posts: StudyCirclePostView[];
  heldPostCount: number;
  reportedPostCount: number;
}

export interface UpcomingMeetupReminder {
  circleId: string;
  circleName: string;
  universityId: string;
  courseId: string;
  courseTitle: string;
  startsAt: string;
  mode: StudyCircleMeetupMode;
  note?: string;
  state: "soon" | "now";
  minutesUntilStart: number;
}

export function createStudyCircle(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    name: string;
    description?: string;
    joinPolicy?: StudyCircleJoinPolicy;
    progressSharingEnabled?: boolean;
    creatorEmail: string;
    creatorDisplayName?: string;
    creatorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircle {
  const ctx = getCircleCourseContext(
    db,
    params.universityId,
    params.courseId,
    params.creatorEmail,
    params.creatorIsAdmin,
    params.now,
  );
  assertEnrolledInCourse(ctx);

  const name = params.name.trim();
  if (!name || name.length > 120) {
    throw new StudyCircleError(
      "Give your study circle a name between 1 and 120 characters.",
      400,
    );
  }
  const description = params.description?.trim().slice(0, 500) || undefined;
  const joinPolicy: StudyCircleJoinPolicy =
    params.joinPolicy === "invite-only" ? "invite-only" : "open";

  if (!ctx.isModerator) {
    const blocked = matchBlockedWord(
      `${name} ${description ?? ""}`,
      ctx.rawCourse.discussionSettings?.blockedWords,
    );
    if (blocked) {
      throw new StudyCircleError(
        "Choose a different circle name or description that follows course guidelines.",
        400,
      );
    }
    if (
      ctx.isChildViewer &&
      !ctx.rawCourse.discussionSettings?.allowStudentLinks &&
      containsLink(`${name} ${description ?? ""}`)
    ) {
      throw new StudyCircleError(
        "Links are not allowed in student circle names or descriptions unless your teacher enables them.",
        400,
      );
    }
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const displayName = resolveDisplayName(
    db,
    ctx.normEmail,
    params.creatorDisplayName,
  );

  const circle: StudyCircle = {
    id: `circle-${crypto.randomUUID().slice(0, 10)}`,
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    name,
    description,
    joinPolicy,
    inviteCode:
      joinPolicy === "invite-only" ? generateCircleInviteCode() : undefined,
    invitedMembers: [],
    createdBy: ctx.normEmail,
    createdAt: nowIso,
    progressSharingEnabled: Boolean(params.progressSharingEnabled),
    members: [
      {
        email: ctx.normEmail,
        displayName,
        joinedAt: nowIso,
        shareProgress: false, // always off by default
      },
    ],
  };

  db.studyCircles ??= [];
  db.studyCircles.push(circle);
  return circle;
}

export function joinStudyCircle(
  db: Database,
  params: {
    circleId: string;
    learnerEmail: string;
    learnerDisplayName?: string;
    learnerIsAdmin?: boolean;
    inviteCode?: string;
    now?: Date | number;
  },
): StudyCircle {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.learnerEmail,
    params.learnerIsAdmin,
    params.now,
  );
  assertEnrolledInCourse(ctx);

  if (circle.members.some((m) => m.email === ctx.normEmail)) {
    throw new StudyCircleError(
      "You are already a member of this study circle.",
      409,
    );
  }

  if (!ctx.isModerator && circle.removedMembers?.[ctx.normEmail]) {
    throw new StudyCircleError(
      "A teacher or university admin removed you from this study circle.",
      403,
    );
  }

  if (circle.members.length >= ctx.maxMembers) {
    throw new StudyCircleError(
      `This study circle is full (maximum ${ctx.maxMembers} members).`,
      409,
    );
  }

  if (circle.joinPolicy === "invite-only" && !ctx.isModerator) {
    const invited = Boolean(circle.invitedMembers?.includes(ctx.normEmail));
    const codeMatch = Boolean(
      circle.inviteCode &&
        params.inviteCode &&
        constantTimeCodeEqual(circle.inviteCode, params.inviteCode),
    );
    if (!invited && !codeMatch) {
      throw new StudyCircleError(
        "This study circle is invite-only. Ask a member for an invitation or the circle invite code.",
        403,
      );
    }
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const displayName = resolveDisplayName(
    db,
    ctx.normEmail,
    params.learnerDisplayName,
  );
  circle.members.push({
    email: ctx.normEmail,
    displayName,
    joinedAt: nowIso,
    shareProgress: false, // always off by default
  });
  if (circle.invitedMembers) {
    circle.invitedMembers = circle.invitedMembers.filter(
      (e) => e !== ctx.normEmail,
    );
  }
  return circle;
}

export function leaveStudyCircle(
  db: Database,
  params: {
    circleId: string;
    learnerEmail: string;
    learnerIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircle {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const normEmail = params.learnerEmail.trim().toLowerCase();
  if (!normEmail) throw new StudyCircleError("Sign in first.", 401);

  const idx = circle.members.findIndex((m) => m.email === normEmail);
  if (idx === -1) {
    throw new StudyCircleError("You are not a member of this study circle.", 400);
  }

  circle.members.splice(idx, 1);
  if (circle.createdBy === normEmail && circle.members.length > 0) {
    circle.createdBy = circle.members[0].email;
  }
  return circle;
}

export function inviteToStudyCircle(
  db: Database,
  params: {
    circleId: string;
    inviteeIdentifier: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): { invitedIdent: string } {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError(
      "Only circle members or teachers can invite classmates.",
      403,
    );
  }

  let target = params.inviteeIdentifier.trim().toLowerCase();
  if (!target) {
    throw new StudyCircleError(
      "Enter a classmate's email address or student ID.",
      400,
    );
  }

  // Allow inviting a student-PIN account in the SAME university by their student ID (e.g. STU-1042)
  const stuById = db.students?.[target.toUpperCase()];
  if (stuById && stuById.universityId === ctx.uni.id) {
    target = studentIdentifier(stuById);
  } else if (
    !target.startsWith("student:") &&
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target)
  ) {
    throw new StudyCircleError(
      "Enter a valid email address or student ID from this university.",
      400,
    );
  }

  // Never allow inviting a child account belonging to another university
  const targetChildUniId = getChildAccountUniversityId(db, target);
  if (targetChildUniId && targetChildUniId !== ctx.uni.id) {
    throw new StudyCircleError(
      "Children's accounts cannot be invited to circles outside their university.",
      403,
    );
  }

  if (circle.members.some((m) => m.email === target)) {
    throw new StudyCircleError("That learner is already in this circle.", 409);
  }

  circle.invitedMembers ??= [];
  if (!circle.invitedMembers.includes(target)) {
    circle.invitedMembers.push(target);
  }
  return { invitedIdent: target };
}

export function updateStudyCircleSettings(
  db: Database,
  params: {
    circleId: string;
    name?: string;
    description?: string;
    joinPolicy?: StudyCircleJoinPolicy;
    regenerateInviteCode?: boolean;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircle {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError(
      "Only circle members or teachers can update circle settings.",
      403,
    );
  }

  if (params.name !== undefined) {
    const nextName = params.name.trim();
    if (!nextName || nextName.length > 120) {
      throw new StudyCircleError(
        "Give your study circle a name between 1 and 120 characters.",
        400,
      );
    }
    if (
      !ctx.isModerator &&
      matchBlockedWord(nextName, ctx.rawCourse.discussionSettings?.blockedWords)
    ) {
      throw new StudyCircleError(
        "Choose a circle name that follows course guidelines.",
        400,
      );
    }
    circle.name = nextName;
  }

  if (params.description !== undefined) {
    const nextDesc = params.description.trim().slice(0, 500) || undefined;
    if (
      nextDesc &&
      !ctx.isModerator &&
      matchBlockedWord(nextDesc, ctx.rawCourse.discussionSettings?.blockedWords)
    ) {
      throw new StudyCircleError(
        "Choose a circle description that follows course guidelines.",
        400,
      );
    }
    circle.description = nextDesc;
  }

  if (params.joinPolicy !== undefined) {
    if (params.joinPolicy !== "open" && params.joinPolicy !== "invite-only") {
      throw new StudyCircleError("Invalid join policy.", 400);
    }
    circle.joinPolicy = params.joinPolicy;
    if (circle.joinPolicy === "invite-only" && !circle.inviteCode) {
      circle.inviteCode = generateCircleInviteCode();
    }
  }

  if (params.regenerateInviteCode && circle.joinPolicy === "invite-only") {
    circle.inviteCode = generateCircleInviteCode();
  }

  return circle;
}

export function setStudyCircleMeetup(
  db: Database,
  params: {
    circleId: string;
    startsAt: string | null;
    mode?: StudyCircleMeetupMode;
    note?: string;
    actorEmail: string;
    actorDisplayName?: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircleMeetup | null {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError(
      "Only circle members or teachers can set a meetup.",
      403,
    );
  }

  if (params.startsAt === null || params.startsAt.trim() === "") {
    circle.nextMeetup = undefined;
    return null;
  }

  let normalizedStart: string | undefined;
  try {
    normalizedStart = parseScheduleDate(
      params.startsAt,
      "Meetup date and time",
    );
  } catch (err) {
    if (err instanceof ScheduleError) {
      throw new StudyCircleError(err.message, 400);
    }
    throw err;
  }
  if (!normalizedStart) {
    throw new StudyCircleError("Enter a valid meetup date and time.", 400);
  }

  const mode: StudyCircleMeetupMode =
    params.mode === "online" || params.mode === "in-person"
      ? params.mode
      : (() => {
          throw new StudyCircleError(
            'Choose either "in-person" or "online" for the meetup.',
            400,
          );
        })();

  const note = params.note?.trim().slice(0, 300) || undefined;
  if (note && !ctx.isModerator) {
    const isChild = isChildStudentAccount(db, ctx.normEmail, ctx.uni.id);
    if (
      isChild &&
      !ctx.rawCourse.discussionSettings?.allowStudentLinks &&
      containsLink(note)
    ) {
      throw new StudyCircleError(
        "Links are not allowed in student meetup notes unless your teacher enables links. Describe the room or meeting place in plain words.",
        400,
      );
    }
    if (
      matchBlockedWord(note, ctx.rawCourse.discussionSettings?.blockedWords)
    ) {
      throw new StudyCircleError(
        "That meetup note contains a word filtered by the course guidelines.",
        400,
      );
    }
  }

  const meetup: StudyCircleMeetup = {
    startsAt: normalizedStart,
    mode,
    note,
    updatedBy: ctx.normEmail,
    updatedByName: resolveDisplayName(db, ctx.normEmail, params.actorDisplayName),
    updatedAt: new Date(params.now ?? Date.now()).toISOString(),
  };
  circle.nextMeetup = meetup;
  return meetup;
}

/**
 * Circle-side consent for progress sharing (mirrors teacherRequested in
 * teacher-learner mutual progress sharing).
 */
export function setCircleProgressSharingEnabled(
  db: Database,
  params: {
    circleId: string;
    enabled: boolean;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): { progressSharingEnabled: boolean } {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError(
      "Only circle members or teachers can change circle progress sharing.",
      403,
    );
  }

  circle.progressSharingEnabled = Boolean(params.enabled);
  return { progressSharingEnabled: circle.progressSharingEnabled };
}

/**
 * Member-side consent for progress sharing (mirrors learnerApproved in
 * teacher-learner mutual progress sharing). Off by default; turn off anytime.
 */
export function setMemberProgressSharing(
  db: Database,
  params: {
    circleId: string;
    shareProgress: boolean;
    learnerEmail: string;
    learnerIsAdmin?: boolean;
    now?: Date | number;
  },
): { shareProgress: boolean; progressSharingEnabled: boolean; active: boolean } {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.learnerEmail,
    params.learnerIsAdmin,
    params.now,
  );
  const member = circle.members.find((m) => m.email === ctx.normEmail);
  if (!member) {
    throw new StudyCircleError(
      "Join this study circle before changing your progress sharing.",
      403,
    );
  }

  member.shareProgress = Boolean(params.shareProgress);
  return {
    shareProgress: member.shareProgress,
    progressSharingEnabled: circle.progressSharingEnabled,
    active: hasMutualCircleProgressConsent(circle, member),
  };
}

export function createStudyCirclePost(
  db: Database,
  params: {
    circleId: string;
    body: string;
    kind?: StudyCirclePostKind;
    authorEmail: string;
    authorDisplayName?: string;
    authorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCirclePost {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.authorEmail,
    params.authorIsAdmin,
    params.now,
  );

  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError(
      "Join this study circle to post check-ins or nudges.",
      403,
    );
  }

  // Reuse university-wide discussion pause safeguard
  if (!ctx.isModerator && ctx.uni.pausedDiscussionLearners?.[ctx.normEmail]) {
    throw new StudyCircleError(
      "Your posting is currently paused by a teacher in this university.",
      403,
    );
  }

  const kind: StudyCirclePostKind = params.kind === "nudge" ? "nudge" : "message";
  const maxLen = kind === "nudge" ? 300 : 2000;
  const bodyText = params.body.trim();
  if (!bodyText || bodyText.length > maxLen) {
    throw new StudyCircleError(
      `Write a ${kind === "nudge" ? "nudge" : "message"} between 1 and ${maxLen} characters.`,
      400,
    );
  }

  if (kind === "nudge") {
    const limit = evaluateNudgeRateLimit(db, circle.id, ctx.normEmail, params.now);
    if (!limit.allowed) {
      throw new StudyCircleError(
        limit.reason || "Nudge rate limit reached. Try again later.",
        429,
      );
    }
  }

  // Apply lesson discussion safeguards for children's accounts and course word filter
  const isChild = !ctx.isModerator && isChildStudentAccount(db, ctx.normEmail, ctx.uni.id);
  const allowLinks = Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks);
  const allowImages = Boolean(ctx.rawCourse.discussionSettings?.allowStudentImages);

  if (isChild && !allowLinks && containsLink(bodyText)) {
    throw new StudyCircleError(
      "Links are not allowed in student circle posts unless your teacher enables them.",
      400,
    );
  }
  if (isChild && !allowImages && containsImageSyntax(bodyText)) {
    throw new StudyCircleError(
      "Images are not allowed in student circle posts unless your teacher enables them.",
      400,
    );
  }

  const matchedWord = !ctx.isModerator
    ? matchBlockedWord(bodyText, ctx.rawCourse.discussionSettings?.blockedWords)
    : null;

  const displayName = resolveDisplayName(
    db,
    ctx.normEmail,
    params.authorDisplayName,
  );

  const post: StudyCirclePost = {
    id: `cpost-${crypto.randomUUID().slice(0, 10)}`,
    circleId: circle.id,
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    kind,
    authorEmail: ctx.normEmail,
    authorDisplayName: displayName,
    isTeacherPost: ctx.isModerator,
    body: bodyText,
    status: matchedWord ? "held" : "visible",
    heldReason: matchedWord
      ? "Held for teacher review by the course word filter."
      : undefined,
    reports: [],
    createdAt: new Date(params.now ?? Date.now()).toISOString(),
  };

  db.studyCirclePosts ??= [];
  db.studyCirclePosts.push(post);
  return post;
}

export function reportStudyCirclePost(
  db: Database,
  params: {
    postId: string;
    reason: string;
    reporterEmail: string;
    reporterIsAdmin?: boolean;
    now?: Date | number;
  },
): { ok: true } {
  const post = (db.studyCirclePosts ?? []).find((p) => p.id === params.postId);
  if (!post || post.status === "removed") {
    throw new StudyCircleError("Post not found.", 404);
  }
  const circle = (db.studyCircles ?? []).find((c) => c.id === post.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.reporterEmail,
    params.reporterIsAdmin,
    params.now,
  );
  const isMember = circle.members.some((m) => m.email === ctx.normEmail);
  if (!isMember && !ctx.isModerator) {
    throw new StudyCircleError("Forbidden", 403);
  }

  const reason =
    params.reason.trim().slice(0, 500) || "Reported for teacher review";
  post.reports ??= [];
  post.reports.push({
    id: `crep-${crypto.randomUUID().slice(0, 8)}`,
    reporterEmail: ctx.normEmail,
    reason,
    createdAt: new Date(params.now ?? Date.now()).toISOString(),
  });
  return { ok: true };
}

export function moderateStudyCirclePost(
  db: Database,
  params: {
    postId: string;
    action: "approve" | "hide" | "restore" | "remove";
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCirclePost {
  const post = (db.studyCirclePosts ?? []).find((p) => p.id === params.postId);
  if (!post) throw new StudyCircleError("Post not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    post.universityId,
    post.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new StudyCircleError(
      "Only teachers and university admins can moderate circle posts.",
      403,
    );
  }

  switch (params.action) {
    case "approve":
    case "restore":
      post.status = "visible";
      post.heldReason = undefined;
      break;
    case "hide":
      post.status = "hidden";
      break;
    case "remove":
      post.status = "removed";
      break;
  }
  post.moderatedBy = ctx.normEmail;
  post.moderatedAt = new Date(params.now ?? Date.now()).toISOString();
  return post;
}

export function removeStudyCircleMember(
  db: Database,
  params: {
    circleId: string;
    memberEmail: string;
    reason?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircle {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new StudyCircleError(
      "Only teachers and university admins can remove members from a circle.",
      403,
    );
  }

  const target = params.memberEmail.trim().toLowerCase();
  if (!target) {
    throw new StudyCircleError("Member identifier is required.", 400);
  }

  circle.members = circle.members.filter((m) => m.email !== target);
  if (circle.invitedMembers) {
    circle.invitedMembers = circle.invitedMembers.filter((e) => e !== target);
  }
  circle.removedMembers ??= {};
  circle.removedMembers[target] = {
    removedAt: new Date(params.now ?? Date.now()).toISOString(),
    removedBy: ctx.normEmail,
    reason: params.reason?.trim().slice(0, 300) || undefined,
  };

  if (circle.createdBy === target && circle.members.length > 0) {
    circle.createdBy = circle.members[0].email;
  }

  return circle;
}

export function allowStudyCircleMember(
  db: Database,
  params: {
    circleId: string;
    memberEmail: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircle {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.actorEmail,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new StudyCircleError(
      "Only teachers and university admins can restore circle access.",
      403,
    );
  }

  const target = params.memberEmail.trim().toLowerCase();
  if (circle.removedMembers?.[target]) {
    delete circle.removedMembers[target];
  }
  return circle;
}

export function listCourseStudyCircles(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): {
  circles: StudyCircleSummaryView[];
  maxMembers: number;
  isModerator: boolean;
  hasChildSafeguards: boolean;
} {
  const ctx = getCircleCourseContext(
    db,
    params.universityId,
    params.courseId,
    params.viewerEmail,
    params.viewerIsAdmin,
    params.now,
  );
  assertEnrolledInCourse(ctx);

  const circles = (db.studyCircles ?? [])
    .filter(
      (c) => c.universityId === ctx.uni.id && c.courseId === ctx.rawCourse.id,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((circle): StudyCircleSummaryView => {
      const isMember = circle.members.some((m) => m.email === ctx.normEmail);
      const isInvited = Boolean(circle.invitedMembers?.includes(ctx.normEmail));
      const isRemovedByTeacher = Boolean(circle.removedMembers?.[ctx.normEmail]);
      const canSeeMeetupNote = isMember || ctx.isModerator;

      return {
        id: circle.id,
        universityId: circle.universityId,
        courseId: circle.courseId,
        name: circle.name,
        description: circle.description,
        joinPolicy: circle.joinPolicy,
        memberCount: circle.members.length,
        maxMembers: ctx.maxMembers,
        isFull: circle.members.length >= ctx.maxMembers,
        isMember,
        isInvited,
        isRemovedByTeacher,
        isModerator: ctx.isModerator,
        hasChildSafeguards: ctx.hasChildAccounts,
        createdAt: circle.createdAt,
        nextMeetup: circle.nextMeetup
          ? {
              startsAt: circle.nextMeetup.startsAt,
              mode: circle.nextMeetup.mode,
              ...(canSeeMeetupNote && circle.nextMeetup.note
                ? { note: circle.nextMeetup.note }
                : {}),
              updatedByName: circle.nextMeetup.updatedByName,
              updatedAt: circle.nextMeetup.updatedAt,
            }
          : undefined,
      };
    });

  return {
    circles,
    maxMembers: ctx.maxMembers,
    isModerator: ctx.isModerator,
    hasChildSafeguards: ctx.hasChildAccounts,
  };
}

function buildPostViewsForCircle(
  db: Database,
  uni: University,
  circleId: string,
  normEmail: string,
  isModerator: boolean,
): StudyCirclePostView[] {
  const rawPosts = (db.studyCirclePosts ?? []).filter((p) => {
    if (p.circleId !== circleId) return false;
    if (isModerator) return p.status !== "removed";
    if (p.status === "visible") return true;
    if (p.status === "held" && p.authorEmail.toLowerCase() === normEmail) {
      return true;
    }
    return false;
  });

  rawPosts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return rawPosts.map((p): StudyCirclePostView => {
    const isOwnPost = p.authorEmail.toLowerCase() === normEmail;
    const base: StudyCirclePostView = {
      id: p.id,
      circleId: p.circleId,
      kind: p.kind,
      authorDisplayName: p.authorDisplayName,
      isTeacherPost: Boolean(p.isTeacherPost),
      isOwnPost,
      body: p.body,
      status: p.status,
      heldReason:
        p.status === "held" && (isModerator || isOwnPost)
          ? p.heldReason
          : undefined,
      createdAt: p.createdAt,
    };
    if (isModerator) {
      base.authorIdentForModeration = p.authorEmail;
      base.authorPaused = Boolean(
        uni.pausedDiscussionLearners?.[p.authorEmail.toLowerCase()],
      );
      base.reportCount = p.reports.length;
      base.reports = p.reports.map((r) => ({
        id: r.id,
        reason: r.reason,
        createdAt: r.createdAt,
      }));
    }
    return base;
  });
}

export function getStudyCircleView(
  db: Database,
  params: {
    circleId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): StudyCircleDetailView {
  const circle = (db.studyCircles ?? []).find((c) => c.id === params.circleId);
  if (!circle) throw new StudyCircleError("Study circle not found.", 404);

  const ctx = getCircleCourseContext(
    db,
    circle.universityId,
    circle.courseId,
    params.viewerEmail,
    params.viewerIsAdmin,
    params.now,
  );
  assertEnrolledInCourse(ctx);

  const currentMember = circle.members.find((m) => m.email === ctx.normEmail);
  const isMember = Boolean(currentMember);
  const isInvited = Boolean(circle.invitedMembers?.includes(ctx.normEmail));
  const isRemovedByTeacher = Boolean(circle.removedMembers?.[ctx.normEmail]);
  const canSeeInner = isMember || ctx.isModerator;

  const isPaused = Boolean(ctx.uni.pausedDiscussionLearners?.[ctx.normEmail]);
  const canPost = Boolean(
    ctx.isModerator || (isMember && !isPaused),
  );

  // Members list:
  // - Never expose member email to peers (displayName only).
  // - Never expose a learner's progress outside the circle (ONLY to current circle members
  //   AND only when BOTH circle.progressSharingEnabled AND member.shareProgress are true!).
  const members: StudyCircleMemberView[] =
    canSeeInner || circle.joinPolicy === "open"
      ? circle.members.map((m) => {
          const isCurrentUser = m.email === ctx.normEmail;
          const showProgress =
            isMember && hasMutualCircleProgressConsent(circle, m);
          const row: StudyCircleMemberView = {
            displayName: m.displayName,
            joinedAt: m.joinedAt,
            isCurrentUser,
            isCreator: m.email === circle.createdBy,
            ...(isCurrentUser ? { shareProgress: m.shareProgress } : {}),
            ...(showProgress
              ? {
                  progress: resolveMemberProgressForCourse(
                    ctx.uni,
                    ctx.rawCourse,
                    m.email,
                    params.now,
                  ),
                }
              : {}),
          };
          if (ctx.isModerator) {
            row.memberIdentForModeration = m.email;
          }
          return row;
        })
      : [];

  const posts = canSeeInner
    ? buildPostViewsForCircle(
        db,
        ctx.uni,
        circle.id,
        ctx.normEmail,
        ctx.isModerator,
      )
    : [];

  const nudgeRateLimit = canPost
    ? evaluateNudgeRateLimit(db, circle.id, ctx.normEmail, params.now)
    : {
        allowed: false,
        reason: "Join this circle to send nudges.",
        remainingInCircleWindow: 0,
      };

  return {
    id: circle.id,
    universityId: ctx.uni.id,
    universityName: ctx.uni.name,
    courseId: ctx.rawCourse.id,
    courseTitle: ctx.rawCourse.title,
    courseLanguage: ctx.rawCourse.language,
    name: circle.name,
    description: circle.description,
    joinPolicy: circle.joinPolicy,
    memberCount: circle.members.length,
    maxMembers: ctx.maxMembers,
    isFull: circle.members.length >= ctx.maxMembers,
    isMember,
    isInvited,
    isRemovedByTeacher,
    isModerator: ctx.isModerator,
    hasChildSafeguards: ctx.hasChildAccounts,
    createdAt: circle.createdAt,
    progressSharingEnabled: circle.progressSharingEnabled,
    myShareProgress: Boolean(currentMember?.shareProgress),
    inviteCode:
      canSeeInner && circle.joinPolicy === "invite-only"
        ? circle.inviteCode
        : undefined,
    invitedCount: canSeeInner ? (circle.invitedMembers?.length ?? 0) : undefined,
    isPaused,
    canPost,
    nudgeRateLimit,
    nextMeetup: circle.nextMeetup
      ? {
          startsAt: circle.nextMeetup.startsAt,
          mode: circle.nextMeetup.mode,
          ...(canSeeInner && circle.nextMeetup.note
            ? { note: circle.nextMeetup.note }
            : {}),
          updatedByName: circle.nextMeetup.updatedByName,
          updatedAt: circle.nextMeetup.updatedAt,
        }
      : undefined,
    members,
    posts,
  };
}

/**
 * Teacher / university admin oversight view:
 * Returns EVERY study circle in the university with its members and posts
 * (for moderation & child safety), without ever leaking circle-only progress.
 */
export function listUniversityStudyCirclesForOversight(
  db: Database,
  params: {
    universityId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): {
  circles: UniversityCircleOversightItem[];
  maxMembers: number;
} {
  const normEmail = params.viewerEmail.trim().toLowerCase();
  if (!normEmail) throw new StudyCircleError("Sign in first.", 401);

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new StudyCircleError("University not found.", 404);

  const view = universityView(
    uni,
    normEmail,
    canPublishUniversity(db, uni.ownerEmail),
    params.now,
  );
  if (!view?.editor && !params.viewerIsAdmin) {
    throw new StudyCircleError(
      "Only teachers and university admins can view university-wide study circle oversight.",
      403,
    );
  }

  const maxMembers = getCircleMaxMembers(uni);
  const courseById = new Map(uni.courses.map((c) => [c.id, c]));

  const circles = (db.studyCircles ?? [])
    .filter((c) => c.universityId === uni.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((circle): UniversityCircleOversightItem => {
      const course = courseById.get(circle.courseId);
      const posts = buildPostViewsForCircle(db, uni, circle.id, normEmail, true);
      return {
        id: circle.id,
        universityId: circle.universityId,
        courseId: circle.courseId,
        courseTitle: course?.title ?? "Course",
        name: circle.name,
        description: circle.description,
        joinPolicy: circle.joinPolicy,
        memberCount: circle.members.length,
        maxMembers,
        createdAt: circle.createdAt,
        nextMeetup: circle.nextMeetup
          ? {
              startsAt: circle.nextMeetup.startsAt,
              mode: circle.nextMeetup.mode,
              note: circle.nextMeetup.note,
              updatedByName: circle.nextMeetup.updatedByName,
              updatedAt: circle.nextMeetup.updatedAt,
            }
          : undefined,
        members: circle.members.map((m) => ({
          displayName: m.displayName,
          joinedAt: m.joinedAt,
          memberIdentForModeration: m.email,
          isCreator: m.email === circle.createdBy,
        })),
        posts,
        heldPostCount: posts.filter((p) => p.status === "held").length,
        reportedPostCount: posts.filter((p) => (p.reportCount ?? 0) > 0).length,
      };
    });

  return { circles, maxMembers };
}

export function getUpcomingMeetupRemindersForUser(
  db: Database,
  params: {
    viewerEmail: string;
    now?: Date | number;
    windowBeforeMs?: number;
    windowAfterMs?: number;
  },
): UpcomingMeetupReminder[] {
  const norm = params.viewerEmail.trim().toLowerCase();
  if (!norm) return [];
  const childUniId = getChildAccountUniversityId(db, norm);
  const reminders: UpcomingMeetupReminder[] = [];

  for (const circle of db.studyCircles ?? []) {
    if (childUniId && childUniId !== circle.universityId) continue;
    if (!circle.members.some((m) => m.email === norm)) continue;
    if (!circle.nextMeetup) continue;

    const status = getMeetupReminderStatus(
      circle.nextMeetup,
      params.now,
      params.windowBeforeMs,
      params.windowAfterMs,
    );
    if (!status.showReminder || (status.state !== "soon" && status.state !== "now")) {
      continue;
    }

    const uni = db.universities.find((u) => u.id === circle.universityId);
    const course = uni?.courses.find((c) => c.id === circle.courseId);
    if (!uni || !course) continue;

    reminders.push({
      circleId: circle.id,
      circleName: circle.name,
      universityId: uni.id,
      courseId: course.id,
      courseTitle: course.title,
      startsAt: circle.nextMeetup.startsAt,
      mode: circle.nextMeetup.mode,
      note: circle.nextMeetup.note,
      state: status.state,
      minutesUntilStart: status.minutesUntilStart,
    });
  }

  return reminders.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function getOfflineStudyCirclesSnapshot(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    maxPostsPerCircle?: number;
    now?: Date | number;
  },
): OfflineStudyCircle[] {
  const maxPosts = params.maxPostsPerCircle ?? 50;
  let ctx: CircleCourseContext;
  try {
    ctx = getCircleCourseContext(
      db,
      params.universityId,
      params.courseId,
      params.viewerEmail,
      params.viewerIsAdmin,
      params.now,
    );
  } catch {
    return [];
  }
  if (!ctx.isEnrolled) return [];

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const mine = (db.studyCircles ?? []).filter(
    (c) =>
      c.universityId === ctx.uni.id &&
      c.courseId === ctx.rawCourse.id &&
      c.members.some((m) => m.email === ctx.normEmail),
  );

  return mine.map((circle): OfflineStudyCircle => {
    const visiblePosts = (db.studyCirclePosts ?? [])
      .filter((p) => p.circleId === circle.id && p.status === "visible")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-maxPosts);

    return {
      circleId: circle.id,
      universityId: ctx.uni.id,
      universityName: ctx.uni.name,
      courseId: ctx.rawCourse.id,
      courseTitle: ctx.rawCourse.title,
      ...(ctx.rawCourse.language ? { language: ctx.rawCourse.language } : {}),
      name: circle.name,
      description: circle.description,
      joinPolicy: circle.joinPolicy,
      maxMembers: ctx.maxMembers,
      savedAt: nowIso,
      members: circle.members.map((m) => ({
        displayName: m.displayName,
        joinedAt: m.joinedAt,
        ...(hasMutualCircleProgressConsent(circle, m)
          ? {
              progress: resolveMemberProgressForCourse(
                ctx.uni,
                ctx.rawCourse,
                m.email,
                params.now,
              ),
            }
          : {}),
      })),
      nextMeetup: circle.nextMeetup
        ? {
            startsAt: circle.nextMeetup.startsAt,
            mode: circle.nextMeetup.mode,
            note: circle.nextMeetup.note,
            updatedByName: circle.nextMeetup.updatedByName,
            updatedAt: circle.nextMeetup.updatedAt,
          }
        : undefined,
      posts: visiblePosts.map((p) => ({
        id: p.id,
        kind: p.kind,
        authorDisplayName: p.authorDisplayName,
        isTeacherPost: Boolean(p.isTeacherPost),
        body: p.body,
        createdAt: p.createdAt,
      })),
    };
  });
}
