import test from "node:test";
import assert from "node:assert/strict";
import {
  DELETED_RECORD_RETENTION_DAYS,
  DELETED_RECORD_RETENTION_MS,
  getCourseDeletionEligibility,
  purgeExpiredDeletedRecords,
} from "../src/lib/retention.ts";
import {
  attachCourseDeletionEligibilityToUniversityView,
  attachCourseWithdrawalsToUniversityView,
  deleteCourseFromUniversity,
  deleteUniversityById,
  universityView,
  withdrawCourseFromUniversity,
} from "../src/lib/universities.ts";

function makeDb() {
  return {
    universities: [
      {
        id: "uni-1",
        ownerEmail: "owner@example.org",
        ownerName: "Owner",
        name: "Test Academy",
        motto: "",
        manifesto: "",
        visibility: "public",
        collabMode: "solo",
        collaborators: [],
        learners: [],
        invitations: [],
        progress: {},
        createdAt: "2026-01-01T00:00:00.000Z",
        courses: [
          {
            id: "course-1",
            title: "Bookkeeping 101",
            department: "Finance",
            visibilityOverride: "private",
            learners: [],
            items: [
              {
                id: "item-1",
                type: "note",
                title: "Lesson 1",
                notes: "Intro",
                completed: false,
                addedAt: "2026-01-01T00:00:00.000Z",
              },
            ],
          },
        ],
      },
    ],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {},
    students: {},
    submissions: [],
    quizzes: [],
    quizAttempts: [],
    certificates: [],
    discussionPosts: [],
    studyCircles: [],
    studyCirclePosts: [],
    teachBacks: [],
    teachBackComments: [],
    courseReviews: [],
    portfolios: {},
    uploads: {},
    emailUpgrades: {},
    monetaryTransactions: [],
    creditLedger: [],
    deletedRecords: [],
  };
}

test("course deletion eligibility allows clean course and blocks courses with enrollments, activity, or transactions", () => {
  const db = makeDb();
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, true);

  // Direct learner enrolled
  db.universities[0].courses[0].learners = ["student@example.org"];
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, false);
  db.universities[0].courses[0].learners = [];

  // University learner enrolled while course is included
  db.universities[0].learners = ["student@example.org"];
  db.universities[0].courses[0].visibilityOverride = "inherit";
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, false);

  // University learner exists, but course is private (not offered to university learners)
  db.universities[0].courses[0].visibilityOverride = "private";
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, true);
  db.universities[0].learners = [];

  // Learner progress recorded on course item (owner progress doesn't block)
  db.universities[0].progress["owner@example.org"] = ["item-1"];
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, true);
  db.universities[0].progress["learner@example.org"] = ["item-1"];
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, false);
  db.universities[0].progress = {};

  // Monetary transaction against the course
  db.monetaryTransactions.push({
    id: "tx-1",
    universityId: "uni-1",
    universityName: "Test Academy",
    courseId: "course-1",
    sellerEmail: "owner@example.org",
    sellerName: "Owner",
    buyerEmail: "buyer@example.org",
    buyerName: "Buyer",
    provider: "manual",
    externalReference: "REF-1",
    normalizedReferenceKey: "manual:ref-1",
    currency: "USD",
    amountCents: 1000,
    fxRateToAud: 1.5,
    audCents: 1500,
    creditsCents: 1500,
    initiatedBy: "buyer",
    initiatedByEmail: "buyer@example.org",
    status: "pending-seller",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(getCourseDeletionEligibility(db, "uni-1", "course-1").canDelete, false);
  db.monetaryTransactions = [];

  // View attachment reflects eligibility for editors
  const view = attachCourseDeletionEligibilityToUniversityView(
    universityView(db.universities[0], "owner@example.org", true),
    db,
  );
  assert.equal(view?.courses[0]?.canDelete, true);
});

test("deleteCourseFromUniversity rejects courses with enrollments/transactions and retains deleted records for 30 days", () => {
  assert.equal(DELETED_RECORD_RETENTION_DAYS, 30);

  const db = makeDb();
  db.universities[0].courses[0].learners = ["student@example.org"];
  assert.throws(
    () =>
      deleteCourseFromUniversity(db, {
        universityId: "uni-1",
        courseId: "course-1",
        actorEmail: "owner@example.org",
      }),
    /enrolled/i,
  );

  db.universities[0].courses[0].learners = [];
  const deletedAtMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  const removed = deleteCourseFromUniversity(db, {
    universityId: "uni-1",
    courseId: "course-1",
    actorEmail: "owner@example.org",
    now: deletedAtMs,
  });

  assert.equal(removed.courseId, "course-1");
  assert.equal(db.universities[0].courses.length, 0);
  assert.equal(db.deletedRecords.length, 1);
  assert.equal(db.deletedRecords[0].recordType, "course");
  assert.equal(db.deletedRecords[0].recordId, "course-1");
  assert.equal(
    Date.parse(db.deletedRecords[0].purgeAfter),
    deletedAtMs + DELETED_RECORD_RETENTION_MS,
  );

  // Before 30 days: still retained
  assert.equal(
    purgeExpiredDeletedRecords(db, deletedAtMs + 29 * 24 * 60 * 60 * 1000),
    0,
  );
  assert.equal(db.deletedRecords.length, 1);

  // At 30 days: permanently purged
  assert.equal(
    purgeExpiredDeletedRecords(db, deletedAtMs + DELETED_RECORD_RETENTION_MS),
    1,
  );
  assert.equal(db.deletedRecords.length, 0);
});

test("deleteUniversityById archives deleted university for 30 days and purges after retention", () => {
  const db = makeDb();
  const deletedAtMs = Date.UTC(2027, 0, 1, 12, 0, 0);
  deleteUniversityById(db, {
    universityId: "uni-1",
    actorEmail: "owner@example.org",
    now: deletedAtMs,
  });
  assert.equal(db.universities.length, 0);
  assert.equal(db.deletedRecords.length, 2); // 1 course + 1 university
  assert.equal(
    purgeExpiredDeletedRecords(db, deletedAtMs + DELETED_RECORD_RETENTION_MS),
    2,
  );
  assert.equal(db.deletedRecords.length, 0);
});

test("withdrawCourseFromUniversity unenrolls direct and university learners and records withdrawal for both provider and student", () => {
  const db = makeDb();
  db.universities[0].courses[0].visibilityOverride = "inherit";
  db.universities[0].courses[0].learners = ["direct@example.org"];
  db.universities[0].learners = ["uni-learner@example.org"];

  const withdrawnAtMs = Date.UTC(2027, 0, 1, 15, 0, 0);
  const result = withdrawCourseFromUniversity(db, {
    universityId: "uni-1",
    courseId: "course-1",
    actorEmail: "owner@example.org",
    now: withdrawnAtMs,
  });

  assert.deepEqual(result.unenrolledLearners, [
    "direct@example.org",
    "uni-learner@example.org",
  ]);
  assert.equal(db.universities[0].courses[0].learners.length, 0);
  assert.equal(db.universities[0].courses[0].visibilityOverride, "private");
  assert.equal(
    db.universities[0].courses[0].withdrawnAt,
    new Date(withdrawnAtMs).toISOString(),
  );
  assert.equal(db.courseWithdrawals.length, 1);

  // Provider sees the withdrawal record and unenrolled learners
  const ownerView = attachCourseWithdrawalsToUniversityView(
    universityView(db.universities[0], "owner@example.org", true),
    db,
    "owner@example.org",
  );
  assert.equal(ownerView?.courseWithdrawals?.length, 1);
  assert.deepEqual(ownerView?.courseWithdrawals?.[0]?.unenrolledLearners, [
    "direct@example.org",
    "uni-learner@example.org",
  ]);

  // Unenrolled student sees their withdrawal notice (and not the full provider roster)
  const studentView = attachCourseWithdrawalsToUniversityView(
    universityView(db.universities[0], "direct@example.org", true),
    db,
    "direct@example.org",
  );
  assert.equal(studentView?.courseWithdrawals, undefined);
  assert.equal(studentView?.myCourseWithdrawals?.length, 1);
  assert.equal(studentView?.myCourseWithdrawals?.[0]?.courseId, "course-1");
});
