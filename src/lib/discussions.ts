import crypto from "node:crypto";
import { effectiveScheduleWindow, evaluateSchedule } from "./schedule.ts";
import {
  courseHasChildStudentAccounts,
  isChildStudentAccount,
  studentIdentifier,
} from "./students.ts";
import type {
  CourseDiscussionSettings,
  CourseModule,
  Database,
  DiscussionPost,
  DiscussionVisibility,
  OfflineDiscussionPost,
  University,
} from "./types.ts";
import { universityView } from "./universities.ts";
import { validateAssignmentAttachmentUrl } from "./uploads.ts";
import { canPublishUniversity } from "./vetting.ts";

export class DiscussionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const LINK_RE =
  /(https?:\/\/\S+|www\.\S+|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|org|net|edu|gov|io|co|uk|za|mw|ke|ng|info|biz|me|tv|app|dev|ai)\b(?:\/\S*)?)/i;

const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\([^)]+\)|<img\b/i;

export function containsLink(text: string): boolean {
  return LINK_RE.test(text);
}

export function containsImageSyntax(text: string): boolean {
  return MARKDOWN_IMAGE_RE.test(text);
}

export function matchBlockedWord(
  text: string,
  blockedWords: string[] | undefined,
): string | null {
  if (!blockedWords || blockedWords.length === 0) return null;
  const lower = text.toLowerCase();
  for (const raw of blockedWords) {
    const word = raw.trim().toLowerCase();
    if (!word) continue;
    // Escape regex special chars and match whole word when alphanumeric, or substring for phrases
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = /^[a-z0-9]+$/i.test(word)
      ? new RegExp(`\\b${escaped}\\b`, "i")
      : new RegExp(escaped, "i");
    if (re.test(lower)) return word;
  }
  return null;
}

/**
 * Resolves the effective discussion visibility for a course.
 * Courses with university-made child student accounts default to "class"
 * and can NEVER be "public" (even if previously set to public).
 */
export function effectiveDiscussionVisibility(
  db: Database,
  uni: University,
  course: CourseModule,
): DiscussionVisibility {
  const hasChildren = courseHasChildStudentAccounts(db, uni, course);
  const configured = course.discussionSettings?.visibility;
  if (hasChildren) {
    if (configured === "university") return "university";
    return "class";
  }
  if (
    configured === "class" ||
    configured === "university" ||
    configured === "public"
  ) {
    return configured;
  }
  return "class";
}

function getCourseAccessContext(
  db: Database,
  universityId: string,
  courseId: string,
  viewerEmail: string,
  viewerIsAdmin = false,
  now: Date | number = Date.now(),
) {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) throw new DiscussionError("University not found.", 404);
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!rawCourse) throw new DiscussionError("Course not found.", 404);

  const normEmail = viewerEmail.trim().toLowerCase();
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, now);
  const courseView = view?.courses.find((c) => c.id === courseId);
  const isModerator = Boolean(view?.editor || viewerIsAdmin);
  const isClassMember = Boolean(isModerator || courseView?.study);
  const isUniversityMember = Boolean(
    isClassMember ||
      view?.enrolled ||
      (normEmail &&
        uni.courses.some((c) => c.learners?.includes(normEmail))),
  );
  const isPubliclyVisible = Boolean(
    view && courseView && !courseView.locked && uni.visibility === "public",
  );
  const visibility = effectiveDiscussionVisibility(db, uni, rawCourse);

  return {
    uni,
    rawCourse,
    view,
    courseView,
    normEmail,
    isModerator,
    isClassMember,
    isUniversityMember,
    isPubliclyVisible,
    visibility,
    hasChildAccounts: courseHasChildStudentAccounts(db, uni, rawCourse),
  };
}

export function canViewLessonDiscussion(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): boolean {
  try {
    const ctx = getCourseAccessContext(
      db,
      params.universityId,
      params.courseId,
      params.viewerEmail,
      params.viewerIsAdmin,
      params.now,
    );
    const targetItem = ctx.rawCourse.items.find((i) => i.id === params.itemId);
    if (!targetItem) return false;

    if (!ctx.isModerator) {
      const status = evaluateSchedule(
        effectiveScheduleWindow(ctx.uni, ctx.rawCourse, targetItem),
        params.now,
      );
      if (!status.active) return false;
    }

    if (ctx.isModerator) return true;
    if (ctx.visibility === "class") return ctx.isClassMember;
    if (ctx.visibility === "university") return ctx.isUniversityMember;
    return ctx.isPubliclyVisible;
  } catch {
    return false;
  }
}

export interface DiscussionPostView {
  id: string;
  itemId: string;
  parentPostId?: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  isOwnPost: boolean;
  body: string;
  attachmentName?: string;
  attachmentUrl?: string;
  status: DiscussionPost["status"];
  heldReason?: string;
  pinned?: boolean;
  createdAt: string;
  // Moderator-only fields (NEVER sent to learners):
  authorIdentForModeration?: string;
  authorPaused?: boolean;
  reportCount?: number;
  reports?: Array<{ id: string; reason: string; createdAt: string }>;
}

export interface LessonDiscussionThreadView {
  universityId: string;
  courseId: string;
  itemId: string;
  visibility: DiscussionVisibility;
  hasChildAccounts: boolean;
  locked: boolean;
  isPaused: boolean;
  isModerator: boolean;
  canPost: boolean;
  allowStudentLinks: boolean;
  allowStudentImages: boolean;
  blockedWords?: string[];
  posts: DiscussionPostView[];
}

export function getLessonDiscussionThread(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): LessonDiscussionThreadView {
  const ctx = getCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    params.viewerEmail,
    params.viewerIsAdmin,
    params.now,
  );
  const targetItem = ctx.rawCourse.items.find((i) => i.id === params.itemId);
  if (!targetItem) throw new DiscussionError("Lesson item not found.", 404);

  if (
    !canViewLessonDiscussion(db, {
      universityId: params.universityId,
      courseId: params.courseId,
      itemId: params.itemId,
      viewerEmail: params.viewerEmail,
      viewerIsAdmin: params.viewerIsAdmin,
      now: params.now,
    })
  ) {
    throw new DiscussionError(
      "You do not have access to this lesson discussion.",
      403,
    );
  }

  const locked = Boolean(
    ctx.rawCourse.lockedDiscussionItems?.[params.itemId]?.locked,
  );
  const isPaused = Boolean(
    ctx.normEmail && ctx.uni.pausedDiscussionLearners?.[ctx.normEmail],
  );
  const canPost = Boolean(
    ctx.normEmail &&
      (ctx.isModerator || (!locked && !isPaused)),
  );

  const rawPosts = (db.discussionPosts ?? []).filter((p) => {
    if (
      p.universityId !== params.universityId ||
      p.courseId !== params.courseId ||
      p.itemId !== params.itemId
    ) {
      return false;
    }
    if (ctx.isModerator) return p.status !== "removed";
    if (p.status === "visible") return true;
    // Let the post author see their own post that is held for teacher review
    if (p.status === "held" && p.authorEmail.toLowerCase() === ctx.normEmail) {
      return true;
    }
    return false;
  });

  // Sort pinned replies first, then chronological
  const sorted = [...rawPosts].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });

  const posts: DiscussionPostView[] = sorted.map((p) => {
    const isOwnPost = Boolean(
      ctx.normEmail && p.authorEmail.toLowerCase() === ctx.normEmail,
    );
    const base: DiscussionPostView = {
      id: p.id,
      itemId: p.itemId,
      parentPostId: p.parentPostId,
      authorDisplayName: p.authorDisplayName,
      isTeacherAnswer: p.isTeacherAnswer,
      isOwnPost,
      body: p.body,
      attachmentName: p.attachmentName,
      attachmentUrl: p.attachmentUrl,
      status: p.status,
      heldReason:
        p.status === "held" && (ctx.isModerator || isOwnPost)
          ? p.heldReason
          : undefined,
      pinned: p.pinned,
      createdAt: p.createdAt,
    };
    if (ctx.isModerator) {
      base.authorIdentForModeration = p.authorEmail;
      base.authorPaused = Boolean(
        ctx.uni.pausedDiscussionLearners?.[p.authorEmail.toLowerCase()],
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

  return {
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    itemId: params.itemId,
    visibility: ctx.visibility,
    hasChildAccounts: ctx.hasChildAccounts,
    locked,
    isPaused,
    isModerator: ctx.isModerator,
    canPost,
    allowStudentLinks: Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks),
    allowStudentImages: Boolean(
      ctx.rawCourse.discussionSettings?.allowStudentImages,
    ),
    blockedWords: ctx.isModerator
      ? (ctx.rawCourse.discussionSettings?.blockedWords ?? [])
      : undefined,
    posts,
  };
}

export function getOfflineDiscussionSnapshot(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    activeItemIds: Set<string>;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    maxPerItem?: number;
    now?: Date | number;
  },
): Record<string, OfflineDiscussionPost[]> {
  const maxPerItem = params.maxPerItem ?? 30;
  const out: Record<string, OfflineDiscussionPost[]> = {};

  for (const itemId of params.activeItemIds) {
    if (
      !canViewLessonDiscussion(db, {
        universityId: params.universityId,
        courseId: params.courseId,
        itemId,
        viewerEmail: params.viewerEmail,
        viewerIsAdmin: params.viewerIsAdmin,
        now: params.now,
      })
    ) {
      continue;
    }
    const visible = (db.discussionPosts ?? [])
      .filter(
        (p) =>
          p.universityId === params.universityId &&
          p.courseId === params.courseId &&
          p.itemId === itemId &&
          p.status === "visible",
      )
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return a.createdAt.localeCompare(b.createdAt);
      })
      .slice(-maxPerItem);

    out[itemId] = visible.map((p) => ({
      id: p.id,
      itemId: p.itemId,
      parentPostId: p.parentPostId,
      authorDisplayName: p.authorDisplayName,
      isTeacherAnswer: p.isTeacherAnswer,
      body: p.body,
      pinned: p.pinned,
      createdAt: p.createdAt,
    }));
  }

  return out;
}

export function createDiscussionPost(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    parentPostId?: string;
    body: string;
    attachmentName?: string;
    attachmentUrl?: string;
    authorEmail: string;
    authorDisplayName: string;
    authorIsAdmin?: boolean;
    now?: Date | number;
  },
): DiscussionPost {
  const email = params.authorEmail.trim().toLowerCase();
  if (!email) throw new DiscussionError("Sign in to join the discussion.", 401);

  const ctx = getCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    email,
    params.authorIsAdmin,
    params.now,
  );
  const targetItem = ctx.rawCourse.items.find((i) => i.id === params.itemId);
  if (!targetItem) throw new DiscussionError("Lesson item not found.", 404);

  if (
    !canViewLessonDiscussion(db, {
      universityId: params.universityId,
      courseId: params.courseId,
      itemId: params.itemId,
      viewerEmail: email,
      viewerIsAdmin: params.authorIsAdmin,
      now: params.now,
    })
  ) {
    throw new DiscussionError(
      "You do not have permission to post in this lesson discussion.",
      403,
    );
  }

  const locked = Boolean(
    ctx.rawCourse.lockedDiscussionItems?.[params.itemId]?.locked,
  );
  if (locked && !ctx.isModerator) {
    throw new DiscussionError("This lesson discussion is locked.", 403);
  }

  if (!ctx.isModerator && ctx.uni.pausedDiscussionLearners?.[email]) {
    throw new DiscussionError(
      "Your posting is currently paused by a teacher in this university.",
      403,
    );
  }

  const bodyText = params.body.trim();
  if (!bodyText || bodyText.length > 4000) {
    throw new DiscussionError(
      "Write a message between 1 and 4000 characters.",
      400,
    );
  }

  const isChild = !ctx.isModerator && isChildStudentAccount(db, email, ctx.uni.id);
  const allowLinks = Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks);
  const allowImages = Boolean(ctx.rawCourse.discussionSettings?.allowStudentImages);

  if (isChild && !allowLinks && containsLink(bodyText)) {
    throw new DiscussionError(
      "Links are not allowed in student discussion posts unless your teacher enables them.",
      400,
    );
  }
  if (
    isChild &&
    !allowImages &&
    (params.attachmentUrl || containsImageSyntax(bodyText))
  ) {
    throw new DiscussionError(
      "Images are not allowed in student discussion posts unless your teacher enables them.",
      400,
    );
  }

  let attachmentUrl: string | undefined;
  let attachmentName: string | undefined;
  if (params.attachmentUrl) {
    const check = validateAssignmentAttachmentUrl(
      db,
      email,
      ctx.uni.id,
      ctx.rawCourse.id,
      params.attachmentUrl,
    );
    if (!check.ok) {
      throw new DiscussionError(check.error, check.status);
    }
    attachmentUrl = params.attachmentUrl.trim();
    attachmentName = params.attachmentName?.trim().slice(0, 200) || "Image";
  }

  // Resolve clean display name (never expose email addresses to peers)
  const stu = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === email,
  );
  const displayName =
    stu?.displayName ||
    params.authorDisplayName.trim() ||
    db.accounts?.[email]?.name ||
    "Learner";

  // Word filter holds non-moderator posts for teacher review
  const matchedWord = !ctx.isModerator
    ? matchBlockedWord(bodyText, ctx.rawCourse.discussionSettings?.blockedWords)
    : null;

  const post: DiscussionPost = {
    id: `post-${crypto.randomUUID().slice(0, 10)}`,
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    itemId: params.itemId,
    parentPostId: params.parentPostId?.trim() || undefined,
    authorEmail: email,
    authorDisplayName: displayName,
    isTeacherAnswer: ctx.isModerator,
    body: bodyText,
    attachmentName,
    attachmentUrl,
    status: matchedWord ? "held" : "visible",
    heldReason: matchedWord
      ? "Held for teacher review by the course word filter."
      : undefined,
    reports: [],
    createdAt: new Date(params.now ?? Date.now()).toISOString(),
  };

  db.discussionPosts ??= [];
  db.discussionPosts.push(post);
  return post;
}

export function reportDiscussionPost(
  db: Database,
  params: {
    postId: string;
    reason: string;
    reporterEmail: string;
    reporterIsAdmin?: boolean;
    now?: Date | number;
  },
): { ok: true } {
  const reporter = params.reporterEmail.trim().toLowerCase();
  if (!reporter) throw new DiscussionError("Sign in to report a post.", 401);

  const post = (db.discussionPosts ?? []).find((p) => p.id === params.postId);
  if (!post || post.status === "removed") {
    throw new DiscussionError("Post not found.", 404);
  }
  if (
    !canViewLessonDiscussion(db, {
      universityId: post.universityId,
      courseId: post.courseId,
      itemId: post.itemId,
      viewerEmail: reporter,
      viewerIsAdmin: params.reporterIsAdmin,
      now: params.now,
    })
  ) {
    throw new DiscussionError("Forbidden", 403);
  }

  const reason = params.reason.trim().slice(0, 500) || "Reported for teacher review";
  post.reports ??= [];
  post.reports.push({
    id: `rep-${crypto.randomUUID().slice(0, 8)}`,
    reporterEmail: reporter,
    reason,
    createdAt: new Date(params.now ?? Date.now()).toISOString(),
  });
  return { ok: true };
}

export function moderateDiscussionPost(
  db: Database,
  params: {
    postId: string;
    action: "approve" | "hide" | "remove" | "restore" | "pin" | "unpin";
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): DiscussionPost {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new DiscussionError("Sign in first.", 401);

  const post = (db.discussionPosts ?? []).find((p) => p.id === params.postId);
  if (!post) throw new DiscussionError("Post not found.", 404);

  const ctx = getCourseAccessContext(
    db,
    post.universityId,
    post.courseId,
    actor,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new DiscussionError(
      "Only teachers and university admins can moderate discussion posts.",
      403,
    );
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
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
      post.pinned = false;
      break;
    case "pin":
      post.pinned = true;
      break;
    case "unpin":
      post.pinned = false;
      break;
  }
  post.moderatedBy = actor;
  post.moderatedAt = nowIso;
  return post;
}

export function setLessonThreadLocked(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    locked: boolean;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): { locked: boolean } {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new DiscussionError("Sign in first.", 401);
  const ctx = getCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    actor,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new DiscussionError(
      "Only teachers and university admins can lock or unlock threads.",
      403,
    );
  }
  if (!ctx.rawCourse.items.some((i) => i.id === params.itemId)) {
    throw new DiscussionError("Lesson item not found.", 404);
  }
  ctx.rawCourse.lockedDiscussionItems ??= {};
  ctx.rawCourse.lockedDiscussionItems[params.itemId] = {
    locked: Boolean(params.locked),
    lockedBy: actor,
    lockedAt: new Date(params.now ?? Date.now()).toISOString(),
  };
  return { locked: Boolean(params.locked) };
}

export function setLearnerDiscussionPaused(
  db: Database,
  params: {
    universityId: string;
    learnerEmail: string;
    paused: boolean;
    reason?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): { paused: boolean } {
  const actor = params.actorEmail.trim().toLowerCase();
  const target = params.learnerEmail.trim().toLowerCase();
  if (!actor) throw new DiscussionError("Sign in first.", 401);
  if (!target) throw new DiscussionError("Learner identifier is required.", 400);

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new DiscussionError("University not found.", 404);
  const view = universityView(
    uni,
    actor,
    canPublishUniversity(db, uni.ownerEmail),
    params.now,
  );
  if (!view?.editor && !params.actorIsAdmin) {
    throw new DiscussionError(
      "Only teachers and university admins can pause learner posting.",
      403,
    );
  }

  uni.pausedDiscussionLearners ??= {};
  if (params.paused) {
    uni.pausedDiscussionLearners[target] = {
      pausedAt: new Date(params.now ?? Date.now()).toISOString(),
      pausedBy: actor,
      reason: params.reason?.trim().slice(0, 300) || undefined,
    };
  } else {
    delete uni.pausedDiscussionLearners[target];
  }
  return { paused: Boolean(params.paused) };
}

export function updateCourseDiscussionSettings(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    visibility?: DiscussionVisibility;
    allowStudentLinks?: boolean;
    allowStudentImages?: boolean;
    blockedWords?: string[] | string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): CourseDiscussionSettings {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new DiscussionError("Sign in first.", 401);
  const ctx = getCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    actor,
    params.actorIsAdmin,
    params.now,
  );
  if (!ctx.isModerator) {
    throw new DiscussionError(
      "Only teachers and university admins can change discussion settings.",
      403,
    );
  }

  const nextVisibility =
    params.visibility ??
    ctx.rawCourse.discussionSettings?.visibility ??
    effectiveDiscussionVisibility(db, ctx.uni, ctx.rawCourse);

  if (
    nextVisibility !== "class" &&
    nextVisibility !== "university" &&
    nextVisibility !== "public"
  ) {
    throw new DiscussionError("Invalid discussion visibility option.", 400);
  }

  if (nextVisibility === "public" && ctx.hasChildAccounts) {
    throw new DiscussionError(
      "Courses with university-made student accounts can never have public discussions. Choose class only or university.",
      400,
    );
  }

  const parsedWords =
    params.blockedWords === undefined
      ? (ctx.rawCourse.discussionSettings?.blockedWords ?? [])
      : Array.isArray(params.blockedWords)
        ? params.blockedWords
            .map((w) => String(w).trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 100)
        : params.blockedWords
            .split(/[\r\n,;]+/)
            .map((w) => w.trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 100);

  const next: CourseDiscussionSettings = {
    visibility: nextVisibility,
    allowStudentLinks:
      params.allowStudentLinks !== undefined
        ? Boolean(params.allowStudentLinks)
        : Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks),
    allowStudentImages:
      params.allowStudentImages !== undefined
        ? Boolean(params.allowStudentImages)
        : Boolean(ctx.rawCourse.discussionSettings?.allowStudentImages),
    blockedWords: parsedWords,
  };

  ctx.rawCourse.discussionSettings = next;
  return next;
}
