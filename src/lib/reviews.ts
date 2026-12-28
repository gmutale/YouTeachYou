import crypto from "node:crypto";
import {
  findUniversityStudentAccount,
  isMemberOfUniversity,
} from "./portfolioAccess.ts";
import {
  type CourseReviewEligibility,
  type CourseReviewQuestionSummary,
  type CourseReviewsView,
  type CourseReviewView,
  DEFAULT_REVIEW_COMPLETION_THRESHOLD_PERCENT,
  type FlaggedReviewQueueItem,
  MAX_FLAG_DETAIL_LENGTH,
  MAX_HIDE_REASON_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_THRESHOLD_PERCENT,
  MAX_TEACHER_REPLY_LENGTH,
  MIN_REVIEW_THRESHOLD_PERCENT,
  type PublicCourseReviewSummary,
  REVIEW_FLAG_REASONS,
  REVIEW_QUESTION_IDS,
  REVIEW_SCALE_VALUES,
} from "./reviewsShared.ts";
import type {
  CourseModule,
  CourseReview,
  Database,
  ReviewAnswers,
  ReviewFlagReason,
  ReviewQuestionId,
  ReviewScaleValue,
  University,
} from "./types.ts";
import { learnerCompletedItemIds, universityView } from "./universities.ts";
import { canPublishUniversity } from "./vetting.ts";

export class ReviewError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function getUniversityReviewThreshold(
  uni: Pick<University, "reviewCompletionThresholdPercent">,
): number {
  const configured = uni.reviewCompletionThresholdPercent;
  if (
    typeof configured === "number" &&
    Number.isInteger(configured) &&
    configured >= MIN_REVIEW_THRESHOLD_PERCENT &&
    configured <= MAX_REVIEW_THRESHOLD_PERCENT
  ) {
    return configured;
  }
  return DEFAULT_REVIEW_COMPLETION_THRESHOLD_PERCENT;
}

function looksLikePrivateIdentifier(
  value: string,
  forbiddenStudentId?: string,
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.includes("@")) return true;
  if (/^student:/i.test(trimmed)) return true;
  if (/\bSTU-[A-Z0-9_-]+\b/i.test(trimmed)) return true;
  if (
    forbiddenStudentId &&
    trimmed.toLowerCase().includes(forbiddenStudentId.trim().toLowerCase())
  ) {
    return true;
  }
  return false;
}

export function resolveSafeReviewDisplayName(
  db: Database,
  ident: string,
  fallbackName?: string,
  defaultLabel = "Learner",
): string {
  const norm = ident.trim().toLowerCase();
  const student = findUniversityStudentAccount(db, norm);
  if (student) {
    if (!looksLikePrivateIdentifier(student.displayName, student.id)) {
      return student.displayName.trim().slice(0, 120);
    }
    return defaultLabel;
  }

  const accName = db.accounts?.[norm]?.name?.trim() || "";
  const candidates = [accName, fallbackName?.trim() || ""];
  for (const candidate of candidates) {
    if (candidate && !looksLikePrivateIdentifier(candidate)) {
      return candidate.slice(0, 120);
    }
  }
  return defaultLabel;
}

function sanitizeStoredDisplayName(
  db: Database,
  ident: string,
  storedName: string,
  defaultLabel = "Learner",
): string {
  const student = findUniversityStudentAccount(db, ident);
  if (storedName && !looksLikePrivateIdentifier(storedName, student?.id)) {
    return storedName.trim().slice(0, 120);
  }
  return resolveSafeReviewDisplayName(db, ident, undefined, defaultLabel);
}

export function isStudentAccountReviewRecord(
  db: Database,
  review: Pick<CourseReview, "isStudentAccountReview" | "reviewerEmail">,
): boolean {
  if (review.isStudentAccountReview) return true;
  return Boolean(findUniversityStudentAccount(db, review.reviewerEmail));
}

export function isUniversityAdminForReviews(
  uni: Pick<University, "ownerEmail">,
  actorEmail: string,
): boolean {
  const norm = actorEmail.trim().toLowerCase();
  return Boolean(norm && uni.ownerEmail.toLowerCase() === norm);
}

export function canModerateReviewsForUniversity(
  uni: Pick<University, "ownerEmail">,
  actorEmail: string,
  actorIsAdmin = false,
): boolean {
  if (actorIsAdmin) return true;
  return isUniversityAdminForReviews(uni, actorEmail);
}

function parseReviewAnswers(raw: unknown): ReviewAnswers {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ReviewError("Answer each course review question.", 400);
  }
  const obj = raw as Record<string, unknown>;
  const result = {} as ReviewAnswers;
  for (const qid of REVIEW_QUESTION_IDS) {
    const val = obj[qid];
    if (
      typeof val !== "string" ||
      !(REVIEW_SCALE_VALUES as readonly string[]).includes(val)
    ) {
      throw new ReviewError(
        "Choose Yes, Partly, or Not really for every course question.",
        400,
      );
    }
    result[qid] = val as ReviewScaleValue;
  }
  return result;
}

function parseOptionalComment(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") {
    throw new ReviewError("Comment must be plain text.", 400);
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_REVIEW_COMMENT_LENGTH) {
    throw new ReviewError(
      `Keep your comment under ${MAX_REVIEW_COMMENT_LENGTH} characters.`,
      400,
    );
  }
  return trimmed;
}

function parseFlagReason(raw: unknown): ReviewFlagReason {
  if (
    typeof raw === "string" &&
    (REVIEW_FLAG_REASONS as readonly string[]).includes(raw)
  ) {
    return raw as ReviewFlagReason;
  }
  throw new ReviewError("Choose a valid reason for flagging this review.", 400);
}

function getServerCourseCompletion(
  uni: University,
  course: CourseModule,
  learnerEmail: string,
): { completedCount: number; totalItems: number; requiredCount: number; thresholdPercent: number } {
  const thresholdPercent = getUniversityReviewThreshold(uni);
  const totalItems = course.items.length;
  const requiredCount =
    totalItems > 0 ? Math.ceil((totalItems * thresholdPercent) / 100) : 0;

  if (!learnerEmail || totalItems === 0) {
    return { completedCount: 0, totalItems, requiredCount, thresholdPercent };
  }

  const courseItemIds = new Set(course.items.map((i) => i.id));
  const completedUnique = new Set(
    learnerCompletedItemIds(uni, learnerEmail).filter((id) =>
      courseItemIds.has(id),
    ),
  );

  return {
    completedCount: completedUnique.size,
    totalItems,
    requiredCount,
    thresholdPercent,
  };
}

/**
 * Evaluates whether a learner has earned the right to review a course.
 * Completion is always computed strictly on the server from `db` progress records.
 */
export function evaluateCourseReviewEligibility(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    learnerEmail: string;
    now?: Date | number;
  },
): CourseReviewEligibility {
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new ReviewError("University not found.", 404);
  const course = uni.courses.find((c) => c.id === params.courseId);
  if (!course) throw new ReviewError("Course not found.", 404);

  const normEmail = params.learnerEmail.trim().toLowerCase();
  const completion = getServerCourseCompletion(uni, course, normEmail);

  if (!normEmail) {
    return {
      eligible: false,
      reason: "guest",
      ...completion,
    };
  }

  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, params.now);
  const courseView = view?.courses.find((c) => c.id === course.id);

  if (view?.editor) {
    return {
      eligible: false,
      reason: "teacher",
      ...completion,
    };
  }

  const existing = (db.courseReviews ?? []).find(
    (r) =>
      r.universityId === uni.id &&
      r.courseId === course.id &&
      r.reviewerEmail.toLowerCase() === normEmail,
  );
  if (existing) {
    return {
      eligible: false,
      reason: "already-reviewed",
      existingReviewId: existing.id,
      ...completion,
    };
  }

  if (!courseView?.study) {
    return {
      eligible: false,
      reason: "not-enrolled",
      ...completion,
    };
  }

  if (completion.totalItems === 0) {
    return {
      eligible: false,
      reason: "no-items",
      ...completion,
    };
  }

  const met =
    completion.completedCount * 100 >=
    completion.totalItems * completion.thresholdPercent;

  if (!met) {
    return {
      eligible: false,
      reason: "below-threshold",
      ...completion,
    };
  }

  return {
    eligible: true,
    ...completion,
  };
}

/**
 * Computes per-question response summaries from visible reviews only.
 * Deliberately produces NO overall score or teacher star rating.
 */
export function computeQuestionSummaries(
  reviews: readonly Pick<CourseReview, "status" | "answers">[],
): CourseReviewQuestionSummary[] {
  const visible = reviews.filter((r) => r.status === "visible");
  return REVIEW_QUESTION_IDS.map((questionId: ReviewQuestionId) => {
    const counts: Record<ReviewScaleValue, number> = {
      yes: 0,
      partly: 0,
      no: 0,
    };
    for (const review of visible) {
      const ans = review.answers?.[questionId];
      if (ans === "yes" || ans === "partly" || ans === "no") {
        counts[ans] += 1;
      }
    }
    return {
      questionId,
      totalResponses: counts.yes + counts.partly + counts.no,
      counts,
    };
  });
}

function canViewerSeeReviewOnCourse(
  db: Database,
  uni: University,
  review: CourseReview,
  viewerEmail: string,
): boolean {
  if (review.status !== "visible") return false;
  const studentOnly = isStudentAccountReviewRecord(db, review);
  if (!studentOnly) return true;
  if (!viewerEmail) return false;
  if (!isMemberOfUniversity(db, uni, viewerEmail)) return false;
  const student = findUniversityStudentAccount(db, review.reviewerEmail);
  if (student && student.universityId !== uni.id) {
    const studentUni = db.universities.find((u) => u.id === student.universityId);
    if (!studentUni || !isMemberOfUniversity(db, studentUni, viewerEmail)) {
      return false;
    }
  }
  return true;
}

function toCourseReviewView(
  db: Database,
  review: CourseReview,
  viewerEmail: string,
  includeOpenFlagCount: boolean,
): CourseReviewView {
  const isOwnReview = Boolean(
    viewerEmail && review.reviewerEmail.toLowerCase() === viewerEmail,
  );
  const isUniversityOnly = isStudentAccountReviewRecord(db, review);
  const openFlags = (review.flags ?? []).filter((f) => !f.resolvedAt);
  const viewerHasFlagged = Boolean(
    viewerEmail &&
      openFlags.some((f) => f.reporterEmail.toLowerCase() === viewerEmail),
  );

  return {
    id: review.id,
    universityId: review.universityId,
    courseId: review.courseId,
    reviewerDisplayName: sanitizeStoredDisplayName(
      db,
      review.reviewerEmail,
      review.reviewerDisplayName,
      "Learner",
    ),
    isOwnReview,
    isUniversityOnly,
    answers: { ...review.answers },
    comment: review.comment,
    status: review.status,
    // Hidden reason is shown to the reviewer themselves (or moderators)
    hiddenReason:
      review.status === "hidden" && (isOwnReview || includeOpenFlagCount)
        ? review.hiddenReason
        : undefined,
    teacherReply: review.teacherReply
      ? {
          body: review.teacherReply.body,
          authorDisplayName: sanitizeStoredDisplayName(
            db,
            review.teacherReply.authorEmail,
            review.teacherReply.authorDisplayName,
            "Teacher",
          ),
          createdAt: review.teacherReply.createdAt,
          updatedAt: review.teacherReply.updatedAt,
        }
      : undefined,
    viewerHasFlagged,
    ...(includeOpenFlagCount ? { openFlagCount: openFlags.length } : {}),
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

/**
 * Builds the viewer-safe course reviews payload for a course page:
 * - Never includes hidden reviews in summaries or other viewers' lists.
 * - Never includes university-made student reviews for guests or outsiders.
 * - Shows the reviewer their own hidden review with the admin's reason.
 * - Never exposes emails or student IDs.
 */
export function getCourseReviewsView(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): CourseReviewsView {
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new ReviewError("University not found.", 404);
  const course = uni.courses.find((c) => c.id === params.courseId);
  if (!course) throw new ReviewError("Course not found.", 404);

  const normEmail = params.viewerEmail.trim().toLowerCase();
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, params.now);
  const courseView = view?.courses.find((c) => c.id === course.id);
  const canModerate = canModerateReviewsForUniversity(
    uni,
    normEmail,
    Boolean(params.viewerIsAdmin),
  );

  if (!view || !courseView) {
    if (!params.viewerIsAdmin) {
      throw new ReviewError("Course unavailable.", 404);
    }
  }

  const allCourseReviews = (db.courseReviews ?? []).filter(
    (r) => r.universityId === uni.id && r.courseId === course.id,
  );

  const visibleForViewer = allCourseReviews
    .filter((r) => canViewerSeeReviewOnCourse(db, uni, r, normEmail))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const summaries = computeQuestionSummaries(visibleForViewer);

  const ownRaw = normEmail
    ? allCourseReviews.find((r) => r.reviewerEmail.toLowerCase() === normEmail)
    : undefined;
  const myReview = ownRaw
    ? toCourseReviewView(db, ownRaw, normEmail, canModerate)
    : null;

  const eligibility = evaluateCourseReviewEligibility(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: normEmail,
    now: params.now,
  });

  const canReplyAsTeacher = Boolean(view?.editor);
  const canFlagReviews = Boolean(
    normEmail && (view?.editor || courseView?.study || (view && courseView && !courseView.locked)),
  );

  return {
    universityId: uni.id,
    courseId: course.id,
    thresholdPercent: getUniversityReviewThreshold(uni),
    totalVisibleReviews: visibleForViewer.length,
    summaries,
    reviews: visibleForViewer.map((r) =>
      toCourseReviewView(db, r, normEmail, canModerate),
    ),
    myReview,
    eligibility,
    canReplyAsTeacher,
    canFlagReviews,
    canModerateUniversity: canModerate,
  };
}

/**
 * Public-safe review summary for Discover / public listing pages.
 * Strictly excludes ALL hidden reviews AND ALL reviews from university-made
 * student accounts so children's reviews never appear on public pages or Discover.
 */
export function getPublicCourseReviewSummaryForDiscover(
  db: Database,
  uni: University,
  course: Pick<CourseModule, "id">,
): PublicCourseReviewSummary {
  const publicVisible = (db.courseReviews ?? []).filter(
    (r) =>
      r.universityId === uni.id &&
      r.courseId === course.id &&
      r.status === "visible" &&
      !isStudentAccountReviewRecord(db, r),
  );
  return {
    totalPublicReviews: publicVisible.length,
    summaries: computeQuestionSummaries(publicVisible),
  };
}

export function createCourseReview(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    reviewerEmail: string;
    reviewerName?: string;
    answers: unknown;
    comment?: unknown;
    now?: Date | number;
  },
): CourseReview {
  const normEmail = params.reviewerEmail.trim().toLowerCase();
  if (!normEmail) {
    throw new ReviewError("Sign in to post a course review.", 401);
  }

  const eligibility = evaluateCourseReviewEligibility(db, {
    universityId: params.universityId,
    courseId: params.courseId,
    learnerEmail: normEmail,
    now: params.now,
  });

  if (!eligibility.eligible) {
    switch (eligibility.reason) {
      case "teacher":
        throw new ReviewError(
          "Teachers and course editors cannot review their own course.",
          403,
        );
      case "already-reviewed":
        throw new ReviewError(
          "You have already reviewed this course. Edit your existing review instead.",
          409,
        );
      case "not-enrolled":
        throw new ReviewError(
          "Enrol in this course and work through its materials before reviewing.",
          403,
        );
      case "no-items":
        throw new ReviewError(
          "This course has no materials yet, so reviews are not open.",
          400,
        );
      case "below-threshold":
        throw new ReviewError(
          `Complete at least ${eligibility.requiredCount} of ${eligibility.totalItems} items (${eligibility.thresholdPercent}%) before reviewing this course.`,
          403,
        );
      default:
        throw new ReviewError("You are not eligible to review this course.", 403);
    }
  }

  const answers = parseReviewAnswers(params.answers);
  const comment = parseOptionalComment(params.comment);
  const isStudentAccountReview = Boolean(
    findUniversityStudentAccount(db, normEmail),
  );
  const reviewerDisplayName = resolveSafeReviewDisplayName(
    db,
    normEmail,
    params.reviewerName,
    "Learner",
  );
  const nowIso = new Date(params.now ?? Date.now()).toISOString();

  const review: CourseReview = {
    id: `rev-${crypto.randomUUID().slice(0, 10)}`,
    universityId: params.universityId,
    courseId: params.courseId,
    reviewerEmail: normEmail,
    reviewerDisplayName,
    isStudentAccountReview,
    answers,
    ...(comment ? { comment } : {}),
    status: "visible",
    flags: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.courseReviews ??= [];
  db.courseReviews.push(review);
  return review;
}

export function updateCourseReview(
  db: Database,
  params: {
    reviewId: string;
    reviewerEmail: string;
    reviewerName?: string;
    answers: unknown;
    comment?: unknown;
    now?: Date | number;
  },
): CourseReview {
  const normEmail = params.reviewerEmail.trim().toLowerCase();
  if (!normEmail) {
    throw new ReviewError("Sign in to edit your review.", 401);
  }

  const review = (db.courseReviews ?? []).find((r) => r.id === params.reviewId);
  if (!review) {
    throw new ReviewError("Review not found.", 404);
  }
  if (review.reviewerEmail.toLowerCase() !== normEmail) {
    throw new ReviewError("You can only edit your own review.", 403);
  }
  if (review.status === "hidden") {
    throw new ReviewError(
      "This review was hidden by an administrator and cannot be edited.",
      403,
    );
  }

  const uni = db.universities.find((u) => u.id === review.universityId);
  const course = uni?.courses.find((c) => c.id === review.courseId);
  if (!uni || !course) {
    throw new ReviewError("Course unavailable.", 404);
  }
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, params.now);
  const courseView = view?.courses.find((c) => c.id === course.id);
  if (!view || !courseView || view.editor) {
    throw new ReviewError("You no longer have access to edit this review.", 403);
  }

  review.answers = parseReviewAnswers(params.answers);
  const comment = parseOptionalComment(params.comment);
  if (comment) {
    review.comment = comment;
  } else {
    delete review.comment;
  }
  review.reviewerDisplayName = resolveSafeReviewDisplayName(
    db,
    normEmail,
    params.reviewerName,
    "Learner",
  );
  review.updatedAt = new Date(params.now ?? Date.now()).toISOString();
  return review;
}

export function upsertTeacherReply(
  db: Database,
  params: {
    reviewId: string;
    teacherEmail: string;
    teacherName?: string;
    body: unknown;
    now?: Date | number;
  },
): CourseReview {
  const normEmail = params.teacherEmail.trim().toLowerCase();
  if (!normEmail) {
    throw new ReviewError("Sign in first.", 401);
  }

  const review = (db.courseReviews ?? []).find((r) => r.id === params.reviewId);
  if (!review) {
    throw new ReviewError("Review not found.", 404);
  }

  const uni = db.universities.find((u) => u.id === review.universityId);
  if (!uni) {
    throw new ReviewError("University not found.", 404);
  }
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, params.now);
  if (!view?.editor) {
    throw new ReviewError(
      "Only the course's teacher can post or edit a teacher reply.",
      403,
    );
  }
  if (review.status === "hidden") {
    throw new ReviewError("Cannot reply to a hidden review.", 400);
  }

  if (typeof params.body !== "string") {
    throw new ReviewError("Write a reply before saving.", 400);
  }
  const trimmed = params.body.trim();
  if (!trimmed || trimmed.length > MAX_TEACHER_REPLY_LENGTH) {
    throw new ReviewError(
      `Write a reply between 1 and ${MAX_TEACHER_REPLY_LENGTH} characters.`,
      400,
    );
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const displayName = resolveSafeReviewDisplayName(
    db,
    normEmail,
    params.teacherName,
    "Teacher",
  );

  review.teacherReply = {
    body: trimmed,
    authorEmail: normEmail,
    authorDisplayName: displayName,
    createdAt: review.teacherReply?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  return review;
}

export function flagCourseReview(
  db: Database,
  params: {
    reviewId: string;
    reporterEmail: string;
    reporterIsAdmin?: boolean;
    reason: unknown;
    detail?: unknown;
    now?: Date | number;
  },
): { ok: true; flagId: string } {
  const normEmail = params.reporterEmail.trim().toLowerCase();
  if (!normEmail) {
    throw new ReviewError("Sign in to flag a review.", 401);
  }

  const review = (db.courseReviews ?? []).find((r) => r.id === params.reviewId);
  if (!review) {
    throw new ReviewError("Review not found.", 404);
  }
  if (review.status !== "visible") {
    throw new ReviewError("This review is already hidden.", 400);
  }
  if (review.reviewerEmail.toLowerCase() === normEmail) {
    throw new ReviewError("You cannot flag your own review.", 400);
  }

  const uni = db.universities.find((u) => u.id === review.universityId);
  if (!uni) {
    throw new ReviewError("University not found.", 404);
  }
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, params.now);
  const courseView = view?.courses.find((c) => c.id === review.courseId);

  if (!params.reporterIsAdmin) {
    if (!view || !courseView || courseView.locked) {
      throw new ReviewError("You do not have access to this course.", 403);
    }
    if (!canViewerSeeReviewOnCourse(db, uni, review, normEmail)) {
      throw new ReviewError("Review not found.", 404);
    }
  }

  const reason = parseFlagReason(params.reason);
  let detail: string | undefined;
  if (params.detail !== undefined && params.detail !== null && params.detail !== "") {
    if (typeof params.detail !== "string") {
      throw new ReviewError("Flag details must be plain text.", 400);
    }
    const trimmed = params.detail.trim();
    if (trimmed.length > MAX_FLAG_DETAIL_LENGTH) {
      throw new ReviewError(
        `Keep flag details under ${MAX_FLAG_DETAIL_LENGTH} characters.`,
        400,
      );
    }
    if (trimmed) detail = trimmed;
  }

  review.flags ??= [];
  const alreadyOpen = review.flags.some(
    (f) => !f.resolvedAt && f.reporterEmail.toLowerCase() === normEmail,
  );
  if (alreadyOpen) {
    throw new ReviewError("You have already flagged this review.", 409);
  }

  const flagId = `rflag-${crypto.randomUUID().slice(0, 8)}`;
  review.flags.push({
    id: flagId,
    reporterEmail: normEmail,
    reason,
    ...(detail ? { detail } : {}),
    createdAt: new Date(params.now ?? Date.now()).toISOString(),
  });
  return { ok: true, flagId };
}

/**
 * Returns the moderation queue of flagged or hidden reviews:
 * - Platform admins see flagged/hidden reviews across all universities (or filtered to one university).
 * - University admins (university owners) see flagged/hidden reviews ONLY for their own university.
 * - Anyone else receives 403.
 * Never exposes reviewer emails, reporter emails, or student IDs.
 */
export function getFlaggedReviewsQueue(
  db: Database,
  params: {
    actorEmail: string;
    actorIsAdmin?: boolean;
    universityId?: string;
  },
): FlaggedReviewQueueItem[] {
  const normActor = params.actorEmail.trim().toLowerCase();
  if (!normActor) {
    throw new ReviewError("Sign in first.", 401);
  }

  const allowedUniversityIds = new Set<string>();
  if (params.universityId) {
    const uni = db.universities.find((u) => u.id === params.universityId);
    if (!uni) {
      throw new ReviewError("University not found.", 404);
    }
    if (!canModerateReviewsForUniversity(uni, normActor, Boolean(params.actorIsAdmin))) {
      throw new ReviewError(
        "Only university admins and platform admins can view the review flag queue.",
        403,
      );
    }
    allowedUniversityIds.add(uni.id);
  } else if (params.actorIsAdmin) {
    for (const u of db.universities) {
      allowedUniversityIds.add(u.id);
    }
  } else {
    for (const u of db.universities) {
      if (isUniversityAdminForReviews(u, normActor)) {
        allowedUniversityIds.add(u.id);
      }
    }
    if (allowedUniversityIds.size === 0) {
      throw new ReviewError(
        "Only university admins and platform admins can view the review flag queue.",
        403,
      );
    }
  }

  const uniMap = new Map(db.universities.map((u) => [u.id, u]));
  const items: FlaggedReviewQueueItem[] = [];

  for (const review of db.courseReviews ?? []) {
    if (!allowedUniversityIds.has(review.universityId)) continue;
    const openFlags = (review.flags ?? []).filter((f) => !f.resolvedAt);
    const resolvedFlags = (review.flags ?? []).filter((f) => Boolean(f.resolvedAt));
    if (openFlags.length === 0 && review.status !== "hidden") continue;

    const uni = uniMap.get(review.universityId);
    const course = uni?.courses.find((c) => c.id === review.courseId);

    items.push({
      id: review.id,
      universityId: review.universityId,
      universityName: uni?.name ?? "University",
      courseId: review.courseId,
      courseTitle: course?.title ?? "Course",
      reviewerDisplayName: sanitizeStoredDisplayName(
        db,
        review.reviewerEmail,
        review.reviewerDisplayName,
        "Learner",
      ),
      isUniversityOnly: isStudentAccountReviewRecord(db, review),
      answers: { ...review.answers },
      comment: review.comment,
      teacherReply: review.teacherReply
        ? {
            body: review.teacherReply.body,
            authorDisplayName: sanitizeStoredDisplayName(
              db,
              review.teacherReply.authorEmail,
              review.teacherReply.authorDisplayName,
              "Teacher",
            ),
            createdAt: review.teacherReply.createdAt,
            updatedAt: review.teacherReply.updatedAt,
          }
        : undefined,
      status: review.status,
      hiddenReason: review.hiddenReason,
      hiddenAt: review.hiddenAt,
      openFlags: openFlags.map((f) => ({
        id: f.id,
        reason: f.reason,
        detail: f.detail,
        createdAt: f.createdAt,
      })),
      resolvedFlagCount: resolvedFlags.length,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    });
  }

  // Sort open flagged items first, then most recently updated/flagged
  return items.sort((a, b) => {
    const aOpen = a.openFlags.length > 0 ? 1 : 0;
    const bOpen = b.openFlags.length > 0 ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function moderateCourseReview(
  db: Database,
  params: {
    reviewId: string;
    action: "hide" | "restore" | "dismissFlags";
    reason?: unknown;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): CourseReview {
  const normActor = params.actorEmail.trim().toLowerCase();
  if (!normActor) {
    throw new ReviewError("Sign in first.", 401);
  }

  const review = (db.courseReviews ?? []).find((r) => r.id === params.reviewId);
  if (!review) {
    throw new ReviewError("Review not found.", 404);
  }

  const uni = db.universities.find((u) => u.id === review.universityId);
  if (!uni) {
    throw new ReviewError("University not found.", 404);
  }

  if (!canModerateReviewsForUniversity(uni, normActor, Boolean(params.actorIsAdmin))) {
    throw new ReviewError(
      "Only this university's admin or a platform admin can moderate this review.",
      403,
    );
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  review.flags ??= [];

  if (params.action === "hide") {
    if (typeof params.reason !== "string") {
      throw new ReviewError(
        "Enter a clear reason for hiding this review so the reviewer can see why.",
        400,
      );
    }
    const reason = params.reason.trim();
    if (!reason || reason.length > MAX_HIDE_REASON_LENGTH) {
      throw new ReviewError(
        `Enter a reason between 1 and ${MAX_HIDE_REASON_LENGTH} characters so the reviewer can see why.`,
        400,
      );
    }
    review.status = "hidden";
    review.hiddenReason = reason;
    review.hiddenBy = normActor;
    review.hiddenAt = nowIso;
    for (const flag of review.flags) {
      if (!flag.resolvedAt) {
        flag.resolvedAt = nowIso;
        flag.resolvedBy = normActor;
        flag.resolution = "hidden";
      }
    }
    return review;
  }

  if (params.action === "restore") {
    review.status = "visible";
    delete review.hiddenReason;
    delete review.hiddenBy;
    delete review.hiddenAt;
    for (const flag of review.flags) {
      if (!flag.resolvedAt) {
        flag.resolvedAt = nowIso;
        flag.resolvedBy = normActor;
        flag.resolution = "dismissed";
      }
    }
    return review;
  }

  if (params.action === "dismissFlags") {
    for (const flag of review.flags) {
      if (!flag.resolvedAt) {
        flag.resolvedAt = nowIso;
        flag.resolvedBy = normActor;
        flag.resolution = "dismissed";
      }
    }
    return review;
  }

  throw new ReviewError("Invalid moderation action.", 400);
}
