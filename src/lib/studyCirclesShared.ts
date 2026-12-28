import type {
  StudyCircleJoinPolicy,
  StudyCircleMeetup,
  StudyCircleMeetupMode,
  StudyCirclePost,
  StudyCirclePostKind,
} from "./types.ts";

export const MEETUP_REMINDER_BEFORE_MS = 2 * 60 * 60 * 1000; // quiet reminder within 2 hours before start
export const MEETUP_REMINDER_AFTER_MS = 15 * 60 * 1000; // keep visible up to 15 min after start

export interface NudgeRateLimitStatus {
  allowed: boolean;
  reason?: string;
  nextAvailableAt?: string;
  remainingInCircleWindow: number;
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
  shareProgress?: boolean;
  progress?: {
    completedCount: number;
    totalCount: number;
  };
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
    note?: string;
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
  inviteCode?: string;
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
