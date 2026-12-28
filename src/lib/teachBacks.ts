import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  containsImageSyntax,
  containsLink,
  matchBlockedWord,
} from "./discussions.ts";
import { effectiveScheduleWindow, evaluateSchedule } from "./schedule.ts";
import { isChildStudentAccount, studentIdentifier } from "./students.ts";
import {
  canViewTeachBack,
  effectiveTeachBackVisibility,
  getTeachBackCourseAccessContext,
  isTeachBackChildOrUniversityStudent,
} from "./teachBackAccess.ts";
import {
  type LessonTeachBacksView,
  MAX_TEACHBACK_AUDIO_SECONDS,
  MAX_TEACHBACK_BODY_LEN,
  MAX_TEACHBACK_PHOTOS,
  MAX_TEACHBACK_TITLE_LEN,
  MAX_TEACHBACK_TRANSCRIPT_LEN,
  type TeachBackCommentView,
  type TeachBackView,
} from "./teachBacksShared.ts";
import type {
  CreditedTeachBackRef,
  Database,
  OfflineTeachBack,
  OfflineTeachBackAudio,
  OfflineTeachBackPhoto,
  TeachBack,
  TeachBackAudio,
  TeachBackComment,
  TeachBackPhoto,
  TeachBackReviewStatus,
  TeachBackTranslation,
  TeachBackVisibility,
} from "./types.ts";
import {
  canAccessUpload,
  extractUploadFilename,
  validateTeachBackAudioUrl,
  validateTeachBackPhotoUrl,
} from "./uploads.ts";

export {
  canViewTeachBack,
  effectiveTeachBackVisibility,
  isTeachBackChildOrUniversityStudent,
};

export class TeachBackError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "TeachBackError";
    this.status = status;
  }
}

/**
 * Resolves a learner's display name for peer-facing teach-backs and comments.
 * NEVER exposes an email address or internal student ID (e.g. student:stu-1042).
 */
export function resolveSafeDisplayName(
  db: Database,
  ident: string,
  fallbackName?: string,
): string {
  const norm = ident.trim().toLowerCase();
  const stu = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === norm,
  );
  const candidates = [
    stu?.displayName,
    db.accounts?.[norm]?.name,
    fallbackName,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    // Guard against leaking email addresses or internal student IDs
    if (trimmed.includes("@") || /^student:/i.test(trimmed) || /^STU-[A-Z0-9_-]+$/i.test(trimmed)) {
      continue;
    }
    return trimmed.slice(0, 120);
  }
  return "Learner";
}

function sanitizeTranslations(
  raw: unknown,
): Record<string, TeachBackTranslation> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, TeachBackTranslation> = {};
  for (const [lang, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanLang = lang.trim().slice(0, 40);
    if (!cleanLang || !val || typeof val !== "object" || Array.isArray(val)) {
      continue;
    }
    const obj = val as Record<string, unknown>;
    const title =
      typeof obj.title === "string"
        ? obj.title.trim().slice(0, MAX_TEACHBACK_TITLE_LEN)
        : "";
    const body =
      typeof obj.body === "string"
        ? obj.body.trim().slice(0, MAX_TEACHBACK_BODY_LEN)
        : "";
    const audioTranscript =
      typeof obj.audioTranscript === "string"
        ? obj.audioTranscript.trim().slice(0, MAX_TEACHBACK_TRANSCRIPT_LEN)
        : "";
    if (title || body || audioTranscript) {
      out[cleanLang] = {
        ...(title ? { title } : {}),
        ...(body ? { body } : {}),
        ...(audioTranscript ? { audioTranscript } : {}),
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface TeachBackPhotoInput {
  fileUrl: string;
  fileName?: string;
  altText?: string;
}

export interface TeachBackAudioInput {
  fileUrl: string;
  fileName?: string;
  durationSeconds?: number;
}

function validateAndBuildPhotos(
  db: Database,
  authorEmail: string,
  universityId: string,
  courseId: string,
  inputs: TeachBackPhotoInput[] | undefined,
): TeachBackPhoto[] {
  if (!inputs || inputs.length === 0) return [];
  if (inputs.length > MAX_TEACHBACK_PHOTOS) {
    throw new TeachBackError(
      `You can attach up to ${MAX_TEACHBACK_PHOTOS} photos to a teach-back.`,
      400,
    );
  }
  const photos: TeachBackPhoto[] = [];
  for (const raw of inputs) {
    const check = validateTeachBackPhotoUrl(
      db,
      authorEmail,
      universityId,
      courseId,
      raw.fileUrl,
    );
    if (!check.ok) {
      throw new TeachBackError(check.error, check.status);
    }
    photos.push({
      fileUrl: raw.fileUrl.trim(),
      fileName: raw.fileName?.trim().slice(0, 200) || check.record.filename,
      altText: raw.altText?.trim().slice(0, 300) || undefined,
      fileSize: check.record.size,
      mimeType: check.record.mimeType,
    });
  }
  return photos;
}

function validateAndBuildAudio(
  db: Database,
  authorEmail: string,
  universityId: string,
  courseId: string,
  input: TeachBackAudioInput | undefined | null,
  audioTranscript: string | undefined,
): { audio?: TeachBackAudio; audioTranscript?: string } {
  const cleanTranscript = audioTranscript?.trim().slice(0, MAX_TEACHBACK_TRANSCRIPT_LEN) || undefined;
  if (!input || !input.fileUrl?.trim()) {
    return { audio: undefined, audioTranscript: cleanTranscript };
  }
  const check = validateTeachBackAudioUrl(
    db,
    authorEmail,
    universityId,
    courseId,
    input.fileUrl,
  );
  if (!check.ok) {
    throw new TeachBackError(check.error, check.status);
  }
  if (!cleanTranscript) {
    throw new TeachBackError(
      "Add a short text summary or transcript for your audio recording so everyone can follow along.",
      400,
    );
  }
  let durationSeconds: number | undefined;
  if (input.durationSeconds !== undefined) {
    const n = Number(input.durationSeconds);
    if (!Number.isFinite(n) || n < 0 || n > MAX_TEACHBACK_AUDIO_SECONDS) {
      throw new TeachBackError(
        `Audio recordings must be ${MAX_TEACHBACK_AUDIO_SECONDS} seconds (3 minutes) or shorter.`,
        400,
      );
    }
    durationSeconds = Math.round(n);
  }
  return {
    audio: {
      fileUrl: input.fileUrl.trim(),
      fileName: input.fileName?.trim().slice(0, 200) || check.record.filename,
      fileSize: check.record.size,
      mimeType: check.record.mimeType,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    },
    audioTranscript: cleanTranscript,
  };
}

function buildCommentView(
  db: Database,
  uni: Database["universities"][number],
  comment: TeachBackComment,
  viewerEmail: string,
  isModerator: boolean,
): TeachBackCommentView {
  const norm = viewerEmail.trim().toLowerCase();
  const isOwnComment = Boolean(norm && comment.authorEmail.toLowerCase() === norm);
  const base: TeachBackCommentView = {
    id: comment.id,
    teachBackId: comment.teachBackId,
    parentCommentId: comment.parentCommentId,
    authorDisplayName: resolveSafeDisplayName(
      db,
      comment.authorEmail,
      comment.authorDisplayName,
    ),
    isTeacherAnswer: comment.isTeacherAnswer,
    isOwnComment,
    body: comment.body,
    status: comment.status,
    heldReason:
      comment.status === "held" && (isModerator || isOwnComment)
        ? comment.heldReason
        : undefined,
    pinned: comment.pinned,
    createdAt: comment.createdAt,
  };
  if (isModerator) {
    base.authorIdentForModeration = comment.authorEmail;
    base.authorPaused = Boolean(
      uni.pausedDiscussionLearners?.[comment.authorEmail.toLowerCase()],
    );
    base.reportCount = comment.reports.length;
    base.reports = comment.reports.map((r) => ({
      id: r.id,
      reason: r.reason,
      createdAt: r.createdAt,
    }));
  }
  return base;
}

function buildTeachBackView(
  db: Database,
  uni: Database["universities"][number],
  tb: TeachBack,
  viewerEmail: string,
  isModerator: boolean,
): TeachBackView {
  const norm = viewerEmail.trim().toLowerCase();
  const isOwnTeachBack = Boolean(norm && tb.authorEmail.toLowerCase() === norm);

  const rawComments = (db.teachBackComments ?? []).filter((c) => {
    if (c.teachBackId !== tb.id) return false;
    if (isModerator) return c.status !== "removed";
    if (c.status === "visible") return true;
    if (c.status === "held" && norm && c.authorEmail.toLowerCase() === norm) {
      return true;
    }
    return false;
  });

  rawComments.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const base: TeachBackView = {
    id: tb.id,
    universityId: tb.universityId,
    courseId: tb.courseId,
    itemId: tb.itemId,
    authorDisplayName: resolveSafeDisplayName(
      db,
      tb.authorEmail,
      tb.authorDisplayName,
    ),
    isOwnTeachBack,
    title: tb.title,
    body: tb.body,
    language: tb.language,
    photos: tb.photos ?? [],
    audio: tb.audio,
    audioTranscript: tb.audioTranscript,
    translations: tb.translations,
    visibility: effectiveTeachBackVisibility(db, tb),
    requiresTeacherApproval: tb.requiresTeacherApproval,
    status: tb.status,
    heldReason:
      (tb.status === "held" || tb.status === "pending-approval") &&
      (isModerator || isOwnTeachBack)
        ? tb.heldReason
        : undefined,
    approvedAt: tb.approvedAt,
    submittedForReview: Boolean(tb.submittedForReview),
    reviewStatus: tb.reviewStatus,
    teacherComment:
      isModerator || isOwnTeachBack ? tb.teacherComment : undefined,
    reviewedAt: tb.reviewedAt,
    creditOnCertificate: Boolean(tb.creditOnCertificate),
    creditOnLearningPath: Boolean(tb.creditOnLearningPath),
    createdAt: tb.createdAt,
    updatedAt: tb.updatedAt,
    comments: rawComments.map((c) =>
      buildCommentView(db, uni, c, norm, isModerator),
    ),
  };

  if (isModerator) {
    base.authorIdentForModeration = tb.authorEmail;
    base.authorPaused = Boolean(
      uni.pausedDiscussionLearners?.[tb.authorEmail.toLowerCase()],
    );
    base.reportCount = tb.reports.length;
    base.reports = tb.reports.map((r) => ({
      id: r.id,
      reason: r.reason,
      createdAt: r.createdAt,
    }));
  }

  return base;
}

export function getLessonTeachBacks(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): LessonTeachBacksView {
  const now = params.now ?? Date.now();
  const ctx = getTeachBackCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    params.viewerEmail,
    params.viewerIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);
  const item = ctx.rawCourse.items.find((i) => i.id === params.itemId);
  if (!item) throw new TeachBackError("Lesson item not found.", 404);

  if (!ctx.isModerator) {
    const schedule = evaluateSchedule(
      effectiveScheduleWindow(ctx.uni, ctx.rawCourse, item),
      now,
    );
    if (!schedule.active) {
      throw new TeachBackError(
        "This lesson is outside its scheduled availability window.",
        403,
      );
    }
    if (!ctx.isClassMember && !ctx.isUniversityMember && !ctx.isPubliclyVisible) {
      throw new TeachBackError(
        "You do not have access to this lesson's teach-backs.",
        403,
      );
    }
  }

  const threadLocked = Boolean(
    ctx.rawCourse.lockedDiscussionItems?.[params.itemId]?.locked,
  );
  const isPaused = Boolean(
    ctx.normEmail && ctx.uni.pausedDiscussionLearners?.[ctx.normEmail],
  );
  const isChildAccount = Boolean(
    ctx.normEmail &&
      !ctx.isModerator &&
      isTeachBackChildOrUniversityStudent(db, ctx.normEmail, ctx.uni.id),
  );

  const visibleList = (db.teachBacks ?? [])
    .filter(
      (tb) =>
        tb.universityId === params.universityId &&
        tb.courseId === params.courseId &&
        tb.itemId === params.itemId &&
        canViewTeachBack(
          db,
          tb,
          ctx.normEmail,
          Boolean(params.viewerIsAdmin),
          now,
        ),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    itemId: params.itemId,
    taskEnabled: Boolean(item.teachBackTask?.enabled),
    taskPrompt: item.teachBackTask?.prompt,
    isModerator: ctx.isModerator,
    isEnrolled: ctx.isClassMember,
    isChildAccount,
    isPaused,
    threadLocked,
    canCreate: Boolean(
      ctx.normEmail && (ctx.isModerator || (ctx.isClassMember && !isPaused)),
    ),
    canComment: Boolean(
      ctx.normEmail && (ctx.isModerator || (!threadLocked && !isPaused)),
    ),
    teachBacks: visibleList.map((tb) =>
      buildTeachBackView(db, ctx.uni, tb, ctx.normEmail, ctx.isModerator),
    ),
  };
}

export function createTeachBack(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    title: string;
    body: string;
    language?: string;
    photos?: TeachBackPhotoInput[];
    audio?: TeachBackAudioInput | null;
    audioTranscript?: string;
    translations?: Record<string, TeachBackTranslation>;
    visibility?: TeachBackVisibility;
    submitForReview?: boolean;
    creditOnCertificate?: boolean;
    creditOnLearningPath?: boolean;
    authorEmail: string;
    authorDisplayName: string;
    authorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBack {
  const now = params.now ?? Date.now();
  const email = params.authorEmail.trim().toLowerCase();
  if (!email) throw new TeachBackError("Sign in to create a teach-back.", 401);

  const ctx = getTeachBackCourseAccessContext(
    db,
    params.universityId,
    params.courseId,
    email,
    params.authorIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);
  const item = ctx.rawCourse.items.find((i) => i.id === params.itemId);
  if (!item) throw new TeachBackError("Lesson item not found.", 404);

  if (!ctx.isClassMember) {
    throw new TeachBackError(
      "Enrol in this course before creating a teach-back.",
      403,
    );
  }
  if (!ctx.isModerator) {
    const schedule = evaluateSchedule(
      effectiveScheduleWindow(ctx.uni, ctx.rawCourse, item),
      now,
    );
    if (!schedule.active) {
      throw new TeachBackError(
        schedule.reason ||
          "This lesson is outside its scheduled availability window.",
        403,
      );
    }
    if (ctx.uni.pausedDiscussionLearners?.[email]) {
      throw new TeachBackError(
        "Your posting is currently paused by a teacher in this university.",
        403,
      );
    }
  }

  const title = params.title.trim();
  if (!title || title.length > MAX_TEACHBACK_TITLE_LEN) {
    throw new TeachBackError(
      `Enter a lesson title between 1 and ${MAX_TEACHBACK_TITLE_LEN} characters.`,
      400,
    );
  }
  const bodyText = params.body.trim();
  if (!bodyText || bodyText.length > MAX_TEACHBACK_BODY_LEN) {
    throw new TeachBackError(
      `Write your teach-back explanation (up to ${MAX_TEACHBACK_BODY_LEN} characters).`,
      400,
    );
  }

  const requestedVis: TeachBackVisibility = params.visibility ?? "class";
  if (
    requestedVis !== "class" &&
    requestedVis !== "university" &&
    requestedVis !== "public"
  ) {
    throw new TeachBackError("Invalid visibility choice.", 400);
  }

  const isRestrictedStudent =
    !ctx.isModerator &&
    isTeachBackChildOrUniversityStudent(db, email, ctx.uni.id);

  if (isRestrictedStudent && requestedVis === "public") {
    throw new TeachBackError(
      "University-made student teach-backs can never be public. Choose class only or whole university.",
      400,
    );
  }

  const allowLinks = Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks);
  if (
    isRestrictedStudent &&
    !allowLinks &&
    (containsLink(title) ||
      containsLink(bodyText) ||
      (params.audioTranscript && containsLink(params.audioTranscript)))
  ) {
    throw new TeachBackError(
      "Links are not allowed in student teach-backs unless your teacher enables them.",
      400,
    );
  }

  const photos = validateAndBuildPhotos(
    db,
    email,
    ctx.uni.id,
    ctx.rawCourse.id,
    params.photos,
  );
  const { audio, audioTranscript } = validateAndBuildAudio(
    db,
    email,
    ctx.uni.id,
    ctx.rawCourse.id,
    params.audio,
    params.audioTranscript,
  );

  const translations = sanitizeTranslations(params.translations);
  const combinedText = [title, bodyText, audioTranscript ?? ""].join("\n");
  const matchedWord = !ctx.isModerator
    ? matchBlockedWord(
        combinedText,
        ctx.rawCourse.discussionSettings?.blockedWords,
      )
    : null;

  let status: TeachBack["status"] = "published";
  let heldReason: string | undefined;
  if (isRestrictedStudent) {
    status = "pending-approval";
    heldReason =
      "Waiting for teacher approval before classmates can see this teach-back.";
  } else if (matchedWord) {
    status = "held";
    heldReason = "Held for teacher review by the course word filter.";
  }

  const submittedForReview = Boolean(
    params.submitForReview ?? item.teachBackTask?.enabled,
  );
  const nowIso = new Date(now).toISOString();

  const tb: TeachBack = {
    id: `tb-${crypto.randomUUID().slice(0, 10)}`,
    universityId: ctx.uni.id,
    courseId: ctx.rawCourse.id,
    itemId: params.itemId,
    authorEmail: email,
    authorDisplayName: resolveSafeDisplayName(
      db,
      email,
      params.authorDisplayName,
    ),
    title,
    body: bodyText,
    language: params.language?.trim().slice(0, 40) || undefined,
    photos,
    ...(audio ? { audio } : {}),
    ...(audioTranscript ? { audioTranscript } : {}),
    ...(translations ? { translations } : {}),
    visibility: requestedVis,
    requiresTeacherApproval: isRestrictedStudent,
    status,
    ...(heldReason ? { heldReason } : {}),
    reports: [],
    ...(submittedForReview
      ? { submittedForReview: true, reviewStatus: "submitted" as const }
      : { submittedForReview: false }),
    // Off by default unless explicitly opted in
    creditOnCertificate: Boolean(params.creditOnCertificate),
    creditOnLearningPath: Boolean(params.creditOnLearningPath),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.teachBacks ??= [];
  db.teachBacks.unshift(tb);
  return tb;
}

export function updateTeachBack(
  db: Database,
  params: {
    teachBackId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    title?: string;
    body?: string;
    language?: string;
    photos?: TeachBackPhotoInput[];
    audio?: TeachBackAudioInput | null;
    audioTranscript?: string;
    visibility?: TeachBackVisibility;
    submitForReview?: boolean;
    resubmit?: boolean;
    creditOnCertificate?: boolean;
    creditOnLearningPath?: boolean;
    now?: Date | number;
  },
): TeachBack {
  const now = params.now ?? Date.now();
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new TeachBackError("Sign in first.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb || tb.status === "removed") {
    throw new TeachBackError("Teach-back not found.", 404);
  }
  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    actor,
    params.actorIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);
  const isAuthor = tb.authorEmail.toLowerCase() === actor;
  if (!isAuthor && !ctx.isModerator) {
    throw new TeachBackError("You can only edit your own teach-back.", 403);
  }

  const item = ctx.rawCourse.items.find((i) => i.id === tb.itemId);
  if (!ctx.isModerator && item) {
    const schedule = evaluateSchedule(
      effectiveScheduleWindow(ctx.uni, ctx.rawCourse, item),
      now,
    );
    if (!schedule.active) {
      throw new TeachBackError(
        schedule.reason ||
          "This lesson is outside its scheduled availability window.",
        403,
      );
    }
  }

  const isRestrictedStudent =
    tb.requiresTeacherApproval ||
    isTeachBackChildOrUniversityStudent(db, tb.authorEmail, tb.universityId);

  let contentChanged = false;
  if (params.title !== undefined) {
    const nextTitle = params.title.trim();
    if (!nextTitle || nextTitle.length > MAX_TEACHBACK_TITLE_LEN) {
      throw new TeachBackError(
        `Enter a lesson title between 1 and ${MAX_TEACHBACK_TITLE_LEN} characters.`,
        400,
      );
    }
    if (nextTitle !== tb.title) contentChanged = true;
    tb.title = nextTitle;
  }

  if (params.body !== undefined) {
    const nextBody = params.body.trim();
    if (!nextBody || nextBody.length > MAX_TEACHBACK_BODY_LEN) {
      throw new TeachBackError(
        `Write your teach-back explanation (up to ${MAX_TEACHBACK_BODY_LEN} characters).`,
        400,
      );
    }
    if (nextBody !== tb.body) contentChanged = true;
    tb.body = nextBody;
  }

  if (params.language !== undefined) {
    tb.language = params.language.trim().slice(0, 40) || undefined;
  }

  if (params.visibility !== undefined) {
    if (
      params.visibility !== "class" &&
      params.visibility !== "university" &&
      params.visibility !== "public"
    ) {
      throw new TeachBackError("Invalid visibility choice.", 400);
    }
    if (isRestrictedStudent && params.visibility === "public") {
      throw new TeachBackError(
        "University-made student teach-backs can never be public. Choose class only or whole university.",
        400,
      );
    }
    tb.visibility = params.visibility;
  }

  if (params.photos !== undefined) {
    tb.photos = validateAndBuildPhotos(
      db,
      tb.authorEmail,
      tb.universityId,
      tb.courseId,
      params.photos,
    );
    contentChanged = true;
  }

  if (params.audio !== undefined || params.audioTranscript !== undefined) {
    const targetAudioInput =
      params.audio === undefined
        ? tb.audio
          ? {
              fileUrl: tb.audio.fileUrl,
              fileName: tb.audio.fileName,
              durationSeconds: tb.audio.durationSeconds,
            }
          : null
        : params.audio;
    const targetTranscript =
      params.audioTranscript !== undefined
        ? params.audioTranscript
        : tb.audioTranscript;
    const res = validateAndBuildAudio(
      db,
      tb.authorEmail,
      tb.universityId,
      tb.courseId,
      targetAudioInput,
      targetTranscript,
    );
    tb.audio = res.audio;
    tb.audioTranscript = res.audioTranscript;
    contentChanged = true;
  }

  if (contentChanged && !ctx.isModerator) {
    const allowLinks = Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks);
    if (
      isRestrictedStudent &&
      !allowLinks &&
      (containsLink(tb.title) ||
        containsLink(tb.body) ||
        (tb.audioTranscript && containsLink(tb.audioTranscript)))
    ) {
      throw new TeachBackError(
        "Links are not allowed in student teach-backs unless your teacher enables them.",
        400,
      );
    }

    const combinedText = [tb.title, tb.body, tb.audioTranscript ?? ""].join("\n");
    const matchedWord = matchBlockedWord(
      combinedText,
      ctx.rawCourse.discussionSettings?.blockedWords,
    );
    if (isRestrictedStudent) {
      // Any content edit by a child account re-requires teacher approval
      tb.status = "pending-approval";
      tb.heldReason =
        "Waiting for teacher approval before classmates can see your updated teach-back.";
      tb.approvedAt = undefined;
      tb.approvedBy = undefined;
    } else if (matchedWord && tb.status === "published") {
      tb.status = "held";
      tb.heldReason = "Held for teacher review by the course word filter.";
    }
  }

  if (params.submitForReview !== undefined) {
    tb.submittedForReview = Boolean(params.submitForReview);
    if (tb.submittedForReview && !tb.reviewStatus) {
      tb.reviewStatus = "submitted";
    }
  }
  if (params.resubmit && isAuthor) {
    tb.submittedForReview = true;
    tb.reviewStatus = "submitted";
  }

  if (params.creditOnCertificate !== undefined && isAuthor) {
    tb.creditOnCertificate = Boolean(params.creditOnCertificate);
  }
  if (params.creditOnLearningPath !== undefined && isAuthor) {
    tb.creditOnLearningPath = Boolean(params.creditOnLearningPath);
  }

  tb.updatedAt = new Date(now).toISOString();
  return tb;
}

export function updateTeachBackTranslation(
  db: Database,
  params: {
    teachBackId: string;
    language: string;
    title?: string;
    body?: string;
    audioTranscript?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBack {
  const now = params.now ?? Date.now();
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new TeachBackError("Sign in first.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb || tb.status === "removed") {
    throw new TeachBackError("Teach-back not found.", 404);
  }
  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    actor,
    params.actorIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);

  const isAuthor = tb.authorEmail.toLowerCase() === actor;
  if (!isAuthor && !ctx.isModerator) {
    throw new TeachBackError(
      "Only the teach-back author or a course teacher can add translations.",
      403,
    );
  }

  const lang = params.language.trim().slice(0, 40);
  if (!lang) {
    throw new TeachBackError("Enter a language code or name.", 400);
  }

  const title = params.title?.trim().slice(0, MAX_TEACHBACK_TITLE_LEN) || undefined;
  const bodyText = params.body?.trim().slice(0, MAX_TEACHBACK_BODY_LEN) || undefined;
  const audioTranscript =
    params.audioTranscript?.trim().slice(0, MAX_TEACHBACK_TRANSCRIPT_LEN) ||
    undefined;

  tb.translations ??= {};
  if (!title && !bodyText && !audioTranscript) {
    delete tb.translations[lang];
  } else {
    tb.translations[lang] = {
      ...(title ? { title } : {}),
      ...(bodyText ? { body: bodyText } : {}),
      ...(audioTranscript ? { audioTranscript } : {}),
    };
  }
  tb.updatedAt = new Date(now).toISOString();
  return tb;
}

export function reviewTeachBack(
  db: Database,
  params: {
    teachBackId: string;
    status: TeachBackReviewStatus;
    teacherComment?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBack {
  const now = params.now ?? Date.now();
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new TeachBackError("Sign in first.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb || tb.status === "removed") {
    throw new TeachBackError("Teach-back not found.", 404);
  }
  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    actor,
    params.actorIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);

  if (
    params.status !== "submitted" &&
    params.status !== "returned" &&
    params.status !== "reviewed"
  ) {
    throw new TeachBackError("Invalid review status.", 400);
  }

  // Learner can resubmit their own returned work
  if (
    params.status === "submitted" &&
    tb.authorEmail.toLowerCase() === actor &&
    !ctx.isModerator
  ) {
    const item = ctx.rawCourse.items.find((i) => i.id === tb.itemId);
    if (item) {
      const schedule = evaluateSchedule(
        effectiveScheduleWindow(ctx.uni, ctx.rawCourse, item),
        now,
      );
      if (!schedule.active) {
        throw new TeachBackError(
          schedule.reason ||
            "This lesson is outside its scheduled availability window.",
          403,
        );
      }
    }
    tb.submittedForReview = true;
    tb.reviewStatus = "submitted";
    tb.updatedAt = new Date(now).toISOString();
    return tb;
  }

  if (!ctx.isModerator) {
    throw new TeachBackError(
      "Only teachers and university admins can review submitted teach-backs.",
      403,
    );
  }

  tb.submittedForReview = true;
  tb.reviewStatus = params.status;
  if (params.teacherComment !== undefined) {
    tb.teacherComment = params.teacherComment.trim().slice(0, 2000) || undefined;
  }
  tb.reviewedBy = actor;
  tb.reviewedAt = new Date(now).toISOString();
  tb.updatedAt = tb.reviewedAt;
  return tb;
}

export function moderateTeachBack(
  db: Database,
  params: {
    teachBackId: string;
    action: "approve" | "hide" | "restore" | "remove";
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBack {
  const now = params.now ?? Date.now();
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new TeachBackError("Sign in first.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb) throw new TeachBackError("Teach-back not found.", 404);

  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    actor,
    params.actorIsAdmin,
    now,
  );
  if (!ctx || !ctx.isModerator) {
    throw new TeachBackError(
      "Only teachers and university admins can moderate teach-backs.",
      403,
    );
  }

  const nowIso = new Date(now).toISOString();
  switch (params.action) {
    case "approve":
    case "restore":
      tb.status = "published";
      tb.heldReason = undefined;
      tb.approvedBy = actor;
      tb.approvedAt = nowIso;
      break;
    case "hide":
      tb.status = "hidden";
      break;
    case "remove":
      tb.status = "removed";
      break;
  }
  tb.moderatedBy = actor;
  tb.moderatedAt = nowIso;
  tb.updatedAt = nowIso;
  return tb;
}

export function reportTeachBack(
  db: Database,
  params: {
    teachBackId: string;
    reason: string;
    reporterEmail: string;
    reporterIsAdmin?: boolean;
    now?: Date | number;
  },
): { ok: true } {
  const now = params.now ?? Date.now();
  const reporter = params.reporterEmail.trim().toLowerCase();
  if (!reporter) throw new TeachBackError("Sign in to report a teach-back.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb || tb.status === "removed") {
    throw new TeachBackError("Teach-back not found.", 404);
  }
  if (!canViewTeachBack(db, tb, reporter, Boolean(params.reporterIsAdmin), now)) {
    throw new TeachBackError("Forbidden", 403);
  }

  const reason =
    params.reason.trim().slice(0, 500) || "Reported for teacher review";
  tb.reports ??= [];
  tb.reports.push({
    id: `rep-${crypto.randomUUID().slice(0, 8)}`,
    reporterEmail: reporter,
    reason,
    createdAt: new Date(now).toISOString(),
  });
  return { ok: true };
}

export function createTeachBackComment(
  db: Database,
  params: {
    teachBackId: string;
    parentCommentId?: string;
    body: string;
    authorEmail: string;
    authorDisplayName: string;
    authorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBackComment {
  const now = params.now ?? Date.now();
  const email = params.authorEmail.trim().toLowerCase();
  if (!email) throw new TeachBackError("Sign in to comment.", 401);

  const tb = (db.teachBacks ?? []).find((t) => t.id === params.teachBackId);
  if (!tb || tb.status === "removed") {
    throw new TeachBackError("Teach-back not found.", 404);
  }
  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    email,
    params.authorIsAdmin,
    now,
  );
  if (!ctx) throw new TeachBackError("Course not found.", 404);

  if (!canViewTeachBack(db, tb, email, Boolean(params.authorIsAdmin), now)) {
    throw new TeachBackError(
      "You do not have permission to comment on this teach-back.",
      403,
    );
  }

  if (tb.status !== "published" && !ctx.isModerator) {
    throw new TeachBackError(
      "Comments open once this teach-back is published.",
      403,
    );
  }

  const threadLocked = Boolean(
    ctx.rawCourse.lockedDiscussionItems?.[tb.itemId]?.locked,
  );
  if (threadLocked && !ctx.isModerator) {
    throw new TeachBackError("Discussion and comments on this lesson are locked.", 403);
  }

  if (!ctx.isModerator && ctx.uni.pausedDiscussionLearners?.[email]) {
    throw new TeachBackError(
      "Your posting is currently paused by a teacher in this university.",
      403,
    );
  }

  const bodyText = params.body.trim();
  if (!bodyText || bodyText.length > 4000) {
    throw new TeachBackError(
      "Write a comment between 1 and 4000 characters.",
      400,
    );
  }

  const isChild =
    !ctx.isModerator &&
    (isChildStudentAccount(db, email, ctx.uni.id) ||
      isTeachBackChildOrUniversityStudent(db, email, ctx.uni.id));
  const allowLinks = Boolean(ctx.rawCourse.discussionSettings?.allowStudentLinks);
  const allowImages = Boolean(ctx.rawCourse.discussionSettings?.allowStudentImages);

  if (isChild && !allowLinks && containsLink(bodyText)) {
    throw new TeachBackError(
      "Links are not allowed in student comments unless your teacher enables them.",
      400,
    );
  }
  if (isChild && !allowImages && containsImageSyntax(bodyText)) {
    throw new TeachBackError(
      "Images are not allowed in student comments unless your teacher enables them.",
      400,
    );
  }

  const matchedWord = !ctx.isModerator
    ? matchBlockedWord(bodyText, ctx.rawCourse.discussionSettings?.blockedWords)
    : null;

  const comment: TeachBackComment = {
    id: `tbc-${crypto.randomUUID().slice(0, 10)}`,
    teachBackId: tb.id,
    universityId: tb.universityId,
    courseId: tb.courseId,
    itemId: tb.itemId,
    parentCommentId: params.parentCommentId?.trim() || undefined,
    authorEmail: email,
    authorDisplayName: resolveSafeDisplayName(
      db,
      email,
      params.authorDisplayName,
    ),
    isTeacherAnswer: ctx.isModerator,
    body: bodyText,
    status: matchedWord ? "held" : "visible",
    heldReason: matchedWord
      ? "Held for teacher review by the course word filter."
      : undefined,
    reports: [],
    createdAt: new Date(now).toISOString(),
  };

  db.teachBackComments ??= [];
  db.teachBackComments.push(comment);
  return comment;
}

export function reportTeachBackComment(
  db: Database,
  params: {
    commentId: string;
    reason: string;
    reporterEmail: string;
    reporterIsAdmin?: boolean;
    now?: Date | number;
  },
): { ok: true } {
  const now = params.now ?? Date.now();
  const reporter = params.reporterEmail.trim().toLowerCase();
  if (!reporter) throw new TeachBackError("Sign in to report a comment.", 401);

  const comment = (db.teachBackComments ?? []).find(
    (c) => c.id === params.commentId,
  );
  if (!comment || comment.status === "removed") {
    throw new TeachBackError("Comment not found.", 404);
  }
  const tb = (db.teachBacks ?? []).find((t) => t.id === comment.teachBackId);
  if (!tb || !canViewTeachBack(db, tb, reporter, Boolean(params.reporterIsAdmin), now)) {
    throw new TeachBackError("Forbidden", 403);
  }

  const reason =
    params.reason.trim().slice(0, 500) || "Reported for teacher review";
  comment.reports ??= [];
  comment.reports.push({
    id: `rep-${crypto.randomUUID().slice(0, 8)}`,
    reporterEmail: reporter,
    reason,
    createdAt: new Date(now).toISOString(),
  });
  return { ok: true };
}

export function moderateTeachBackComment(
  db: Database,
  params: {
    commentId: string;
    action: "approve" | "hide" | "remove" | "restore" | "pin" | "unpin";
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeachBackComment {
  const now = params.now ?? Date.now();
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new TeachBackError("Sign in first.", 401);

  const comment = (db.teachBackComments ?? []).find(
    (c) => c.id === params.commentId,
  );
  if (!comment) throw new TeachBackError("Comment not found.", 404);

  const ctx = getTeachBackCourseAccessContext(
    db,
    comment.universityId,
    comment.courseId,
    actor,
    params.actorIsAdmin,
    now,
  );
  if (!ctx || !ctx.isModerator) {
    throw new TeachBackError(
      "Only teachers and university admins can moderate comments.",
      403,
    );
  }

  const nowIso = new Date(now).toISOString();
  switch (params.action) {
    case "approve":
    case "restore":
      comment.status = "visible";
      comment.heldReason = undefined;
      break;
    case "hide":
      comment.status = "hidden";
      break;
    case "remove":
      comment.status = "removed";
      comment.pinned = false;
      break;
    case "pin":
      comment.pinned = true;
      break;
    case "unpin":
      comment.pinned = false;
      break;
  }
  comment.moderatedBy = actor;
  comment.moderatedAt = nowIso;
  return comment;
}

/**
 * Returns published teach-backs opted in for certificate credit for a learner
 * and course. Off by default unless `tb.creditOnCertificate` or `certShowTeachBacks`
 * is explicitly enabled. Unapproved/held/hidden/removed teach-backs are NEVER credited.
 */
export function getCreditedTeachBacksForCertificate(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    learnerEmail: string;
    certShowTeachBacks?: boolean;
    forPublicVerification?: boolean;
  },
): CreditedTeachBackRef[] {
  const norm = params.learnerEmail.trim().toLowerCase();
  if (!norm) return [];

  return (db.teachBacks ?? [])
    .filter((tb) => {
      if (
        tb.universityId !== params.universityId ||
        tb.courseId !== params.courseId ||
        tb.authorEmail.toLowerCase() !== norm
      ) {
        return false;
      }
      if (tb.status !== "published") return false;
      if (!tb.creditOnCertificate && !params.certShowTeachBacks) return false;
      // Children's / university-made student teach-backs can NEVER be listed publicly on /verify
      if (
        params.forPublicVerification &&
        (tb.requiresTeacherApproval ||
          isTeachBackChildOrUniversityStudent(db, tb.authorEmail, tb.universityId))
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((tb) => ({
      id: tb.id,
      itemId: tb.itemId,
      title: tb.title,
      publishedAt: tb.approvedAt || tb.createdAt,
    }));
}

/**
 * Returns published teach-backs opted in for learning path credit for a learner
 * and course. When viewed by someone else (e.g. a teacher with mutual consent),
 * only includes teach-backs visible to `viewerEmail`.
 */
export function getCreditedTeachBacksForLearningPath(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    learnerEmail: string;
    viewerEmail?: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): CreditedTeachBackRef[] {
  const normLearner = params.learnerEmail.trim().toLowerCase();
  if (!normLearner) return [];
  const viewer = (params.viewerEmail ?? normLearner).trim().toLowerCase();
  const isSelf = viewer === normLearner;

  return (db.teachBacks ?? [])
    .filter((tb) => {
      if (
        tb.universityId !== params.universityId ||
        tb.courseId !== params.courseId ||
        tb.authorEmail.toLowerCase() !== normLearner
      ) {
        return false;
      }
      if (tb.status !== "published") return false;
      if (!tb.creditOnLearningPath) return false;
      if (
        !isSelf &&
        !canViewTeachBack(
          db,
          tb,
          viewer,
          Boolean(params.viewerIsAdmin),
          params.now,
        )
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((tb) => ({
      id: tb.id,
      itemId: tb.itemId,
      title: tb.title,
      publishedAt: tb.approvedAt || tb.createdAt,
    }));
}

/**
 * Builds an offline snapshot of PUBLISHED teach-backs visible to the learner
 * for inclusion in course downloads. Never includes pending-approval, held,
 * hidden, or removed teach-backs, and never exposes emails or student IDs.
 */
export function getOfflineTeachBackSnapshot(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    activeItemIds: Set<string>;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    uploadDir?: string;
    maxInlineBytes?: number;
    maxPerItem?: number;
    now?: Date | number;
  },
): Record<string, OfflineTeachBack[]> {
  const now = params.now ?? Date.now();
  const maxPerItem = params.maxPerItem ?? 25;
  const maxInlineBytes = params.maxInlineBytes ?? 10 * 1024 * 1024;
  const out: Record<string, OfflineTeachBack[]> = {};

  const embedFile = (
    url: string | undefined,
    fallbackMime: string,
  ): { dataUrl: string; mimeType: string; size: number } | null => {
    if (!url || !params.uploadDir) return null;
    const filename = extractUploadFilename(url);
    if (!filename) return null;
    const record = db.uploads?.[filename];
    if (
      !record ||
      !canAccessUpload(
        db,
        record,
        params.viewerEmail,
        Boolean(params.viewerIsAdmin),
        now,
      )
    ) {
      return null;
    }
    const fullPath = path.join(params.uploadDir, filename);
    if (!fs.existsSync(fullPath)) return null;
    const stat = fs.statSync(fullPath);
    if (stat.size > maxInlineBytes) return null;
    const mimeType = record.mimeType || fallbackMime;
    const b64 = fs.readFileSync(fullPath).toString("base64");
    return {
      dataUrl: `data:${mimeType};base64,${b64}`,
      mimeType,
      size: stat.size,
    };
  };

  for (const itemId of params.activeItemIds) {
    const visiblePublished = (db.teachBacks ?? [])
      .filter(
        (tb) =>
          tb.universityId === params.universityId &&
          tb.courseId === params.courseId &&
          tb.itemId === itemId &&
          tb.status === "published" &&
          canViewTeachBack(
            db,
            tb,
            params.viewerEmail,
            Boolean(params.viewerIsAdmin),
            now,
          ),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, maxPerItem);

    if (visiblePublished.length === 0) continue;

    out[itemId] = visiblePublished.map((tb) => {
      const photos: OfflineTeachBackPhoto[] = [];
      for (const photo of tb.photos ?? []) {
        const embedded = embedFile(photo.fileUrl, photo.mimeType || "image/jpeg");
        if (embedded) {
          photos.push({
            dataUrl: embedded.dataUrl,
            fileName: photo.fileName,
            altText: photo.altText,
            mimeType: embedded.mimeType,
            size: embedded.size,
          });
        }
      }

      let audio: OfflineTeachBackAudio | undefined;
      if (tb.audio?.fileUrl) {
        const embedded = embedFile(
          tb.audio.fileUrl,
          tb.audio.mimeType || "audio/webm",
        );
        if (embedded) {
          audio = {
            dataUrl: embedded.dataUrl,
            fileName: tb.audio.fileName,
            mimeType: embedded.mimeType,
            size: embedded.size,
            durationSeconds: tb.audio.durationSeconds,
          };
        }
      }

      const comments = (db.teachBackComments ?? [])
        .filter((c) => c.teachBackId === tb.id && c.status === "visible")
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return a.createdAt.localeCompare(b.createdAt);
        })
        .slice(-30)
        .map((c) => ({
          id: c.id,
          parentCommentId: c.parentCommentId,
          authorDisplayName: resolveSafeDisplayName(
            db,
            c.authorEmail,
            c.authorDisplayName,
          ),
          isTeacherAnswer: c.isTeacherAnswer,
          body: c.body,
          pinned: c.pinned,
          createdAt: c.createdAt,
        }));

      return {
        id: tb.id,
        itemId: tb.itemId,
        authorDisplayName: resolveSafeDisplayName(
          db,
          tb.authorEmail,
          tb.authorDisplayName,
        ),
        title: tb.title,
        body: tb.body,
        language: tb.language,
        photos,
        ...(audio ? { audio } : {}),
        ...(tb.audioTranscript ? { audioTranscript: tb.audioTranscript } : {}),
        ...(tb.translations ? { translations: tb.translations } : {}),
        visibility: effectiveTeachBackVisibility(db, tb),
        createdAt: tb.createdAt,
        comments,
      };
    });
  }

  return out;
}
