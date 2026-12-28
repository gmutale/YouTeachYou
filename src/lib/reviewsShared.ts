import type {
  ReviewAnswers,
  ReviewFlagReason,
  ReviewQuestionId,
  ReviewScaleValue,
} from "./types.ts";

export const DEFAULT_REVIEW_COMPLETION_THRESHOLD_PERCENT = 50;
export const MIN_REVIEW_THRESHOLD_PERCENT = 1;
export const MAX_REVIEW_THRESHOLD_PERCENT = 100;
export const MAX_REVIEW_COMMENT_LENGTH = 2000;
export const MAX_TEACHER_REPLY_LENGTH = 2000;
export const MAX_FLAG_DETAIL_LENGTH = 500;
export const MAX_HIDE_REASON_LENGTH = 500;

export const REVIEW_QUESTION_IDS: readonly ReviewQuestionId[] = [
  "instructionsClear",
  "projectsUseful",
  "paceManageable",
  "recommendToFriend",
] as const;

export const REVIEW_SCALE_VALUES: readonly ReviewScaleValue[] = [
  "yes",
  "partly",
  "no",
] as const;

export const REVIEW_FLAG_REASONS: readonly ReviewFlagReason[] = [
  "personal-attack",
  "guideline-breach",
  "spam-or-off-topic",
  "privacy-concern",
] as const;

export interface CourseReviewQuestionSummary {
  questionId: ReviewQuestionId;
  totalResponses: number;
  counts: Record<ReviewScaleValue, number>;
}

export interface CourseReviewTeacherReplyView {
  body: string;
  authorDisplayName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourseReviewView {
  id: string;
  universityId: string;
  courseId: string;
  reviewerDisplayName: string;
  isOwnReview: boolean;
  isUniversityOnly: boolean;
  answers: ReviewAnswers;
  comment?: string;
  status: "visible" | "hidden";
  hiddenReason?: string;
  teacherReply?: CourseReviewTeacherReplyView;
  viewerHasFlagged: boolean;
  openFlagCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseReviewEligibility {
  eligible: boolean;
  reason?:
    | "guest"
    | "teacher"
    | "not-enrolled"
    | "no-items"
    | "below-threshold"
    | "already-reviewed";
  completedCount: number;
  totalItems: number;
  requiredCount: number;
  thresholdPercent: number;
  existingReviewId?: string;
}

export interface CourseReviewsView {
  universityId: string;
  courseId: string;
  thresholdPercent: number;
  totalVisibleReviews: number;
  summaries: CourseReviewQuestionSummary[];
  reviews: CourseReviewView[];
  myReview: CourseReviewView | null;
  eligibility: CourseReviewEligibility;
  canReplyAsTeacher: boolean;
  canFlagReviews: boolean;
  canModerateUniversity: boolean;
}

export interface FlaggedReviewQueueFlag {
  id: string;
  reason: ReviewFlagReason;
  detail?: string;
  createdAt: string;
  resolvedAt?: string;
  resolution?: "dismissed" | "hidden";
}

export interface FlaggedReviewQueueItem {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  reviewerDisplayName: string;
  isUniversityOnly: boolean;
  answers: ReviewAnswers;
  comment?: string;
  teacherReply?: CourseReviewTeacherReplyView;
  status: "visible" | "hidden";
  hiddenReason?: string;
  hiddenAt?: string;
  openFlags: FlaggedReviewQueueFlag[];
  resolvedFlagCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicCourseReviewSummary {
  totalPublicReviews: number;
  summaries: CourseReviewQuestionSummary[];
}
