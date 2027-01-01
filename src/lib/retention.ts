import crypto from "node:crypto";
import type { Database, DeletedRecord, DeletedRecordType } from "./types.ts";

export const DELETED_RECORD_RETENTION_DAYS = 30;
export const DELETED_RECORD_RETENTION_MS =
  DELETED_RECORD_RETENTION_DAYS * 24 * 60 * 60 * 1000;

function normalizeEmail(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export function createDeletedRecord(params: {
  recordType: DeletedRecordType;
  recordId: string;
  universityId: string;
  universityName?: string;
  title: string;
  deletedBy: string;
  now?: number | Date;
  payload: DeletedRecord["payload"];
}): DeletedRecord {
  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  return {
    id: crypto.randomUUID(),
    recordType: params.recordType,
    recordId: params.recordId,
    universityId: params.universityId,
    ...(params.universityName
      ? { universityName: params.universityName }
      : {}),
    title: params.title,
    deletedBy: normalizeEmail(params.deletedBy) || params.deletedBy,
    deletedAt: new Date(nowMs).toISOString(),
    purgeAfter: new Date(nowMs + DELETED_RECORD_RETENTION_MS).toISOString(),
    payload: params.payload,
  };
}

/**
 * Permanently removes any soft-deleted records whose 30-day retention window
 * has elapsed. Returns the number of records permanently purged.
 */
export function purgeExpiredDeletedRecords(
  db: Database,
  now: number | Date = Date.now(),
): number {
  const records = db.deletedRecords;
  if (!records || records.length === 0) return 0;
  const nowMs = now instanceof Date ? now.getTime() : now;
  const kept: DeletedRecord[] = [];
  let purged = 0;
  for (const record of records) {
    const purgeAtMs = Date.parse(record.purgeAfter);
    if (Number.isFinite(purgeAtMs) && purgeAtMs <= nowMs) {
      purged += 1;
    } else {
      kept.push(record);
    }
  }
  if (purged > 0) {
    db.deletedRecords = kept;
  }
  return purged;
}

/**
 * Determines whether a course has no enrollments, learner activity, or
 * financial/credit transactions against it and can therefore be deleted.
 */
export function getCourseDeletionEligibility(
  db: Database,
  universityId: string,
  courseId: string,
): { canDelete: boolean; reason?: string } {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) {
    return { canDelete: false, reason: "University not found." };
  }
  const course = uni.courses.find((c) => c.id === courseId);
  if (!course) {
    return { canDelete: false, reason: "Course not found." };
  }

  if ((course.learners ?? []).length > 0) {
    return {
      canDelete: false,
      reason:
        "Students are enrolled in this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const includedInUniversity =
    course.visibilityOverride !== "private" &&
    course.visibilityOverride !== "standalone";
  if (includedInUniversity && (uni.learners ?? []).length > 0) {
    return {
      canDelete: false,
      reason:
        "University-enrolled students have access to this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const courseItemIds = new Set(course.items.map((item) => item.id));
  const staffEmails = new Set<string>([
    normalizeEmail(uni.ownerEmail),
    ...(uni.collaborators ?? []).map((e) => normalizeEmail(e)),
  ]);

  if (courseItemIds.size > 0 && uni.progress) {
    for (const [learnerKey, completed] of Object.entries(uni.progress)) {
      if (staffEmails.has(normalizeEmail(learnerKey))) continue;
      if (completed.some((itemId) => courseItemIds.has(itemId))) {
        return {
          canDelete: false,
          reason:
            "Students have recorded progress in this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
        };
      }
    }
  }

  const hasSubmission = (db.submissions ?? []).some(
    (s) => s.universityId === universityId && s.courseId === courseId,
  );
  if (hasSubmission) {
    return {
      canDelete: false,
      reason:
        "Students have submitted assignments for this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasQuizAttempt = (db.quizAttempts ?? []).some(
    (a) => a.universityId === universityId && a.courseId === courseId,
  );
  if (hasQuizAttempt) {
    return {
      canDelete: false,
      reason:
        "Students have quiz attempts in this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasCertificate = (db.certificates ?? []).some(
    (c) => c.universityId === universityId && c.courseId === courseId,
  );
  if (hasCertificate) {
    return {
      canDelete: false,
      reason:
        "Certificates have been issued for this course. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasDiscussion = (db.discussionPosts ?? []).some(
    (p) => p.universityId === universityId && p.courseId === courseId,
  );
  if (hasDiscussion) {
    return {
      canDelete: false,
      reason:
        "This course has discussion activity. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasStudyCircle = (db.studyCircles ?? []).some(
    (sc) => sc.universityId === universityId && sc.courseId === courseId,
  );
  if (hasStudyCircle) {
    return {
      canDelete: false,
      reason:
        "This course has study circles. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasTeachBack = (db.teachBacks ?? []).some(
    (tb) => tb.universityId === universityId && tb.courseId === courseId,
  );
  if (hasTeachBack) {
    return {
      canDelete: false,
      reason:
        "This course has student teach-backs. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasReview = (db.courseReviews ?? []).some(
    (r) => r.universityId === universityId && r.courseId === courseId,
  );
  if (hasReview) {
    return {
      canDelete: false,
      reason:
        "This course has student reviews. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasMonetaryTx = (db.monetaryTransactions ?? []).some(
    (tx) => tx.universityId === universityId && tx.courseId === courseId,
  );
  if (hasMonetaryTx) {
    return {
      canDelete: false,
      reason:
        "This course has payment transactions against it. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  const hasCreditEntry = (db.creditLedger ?? []).some(
    (entry) =>
      entry.universityId === universityId && entry.courseId === courseId,
  );
  if (hasCreditEntry) {
    return {
      canDelete: false,
      reason:
        "This course has credit transactions against it. Set 'Offer this course' to 'Teaching team only' to withdraw it instead.",
    };
  }

  return { canDelete: true };
}
