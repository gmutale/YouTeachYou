import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { remixCourse } from "../src/lib/remix.ts";
import {
  createReviewTranslator,
  reviewQuestionKey,
  SUPPORTED_REVIEW_UI_LANGUAGES,
} from "../src/lib/reviewI18n.ts";
import {
  computeQuestionSummaries,
  createCourseReview,
  evaluateCourseReviewEligibility,
  flagCourseReview,
  getCourseReviewsView,
  getFlaggedReviewsQueue,
  getPublicCourseReviewSummaryForDiscover,
  moderateCourseReview,
  ReviewError,
  updateCourseReview,
  upsertTeacherReply,
} from "../src/lib/reviews.ts";
import { REVIEW_QUESTION_IDS } from "../src/lib/reviewsShared.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  studentIdentifier,
} from "../src/lib/students.ts";
import {
  changeUniversity,
  cloneUniversity,
  CourseError,
  createUniversity,
} from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function approveUser(db, email, name, role = "member") {
  db.accounts[email] = {
    email,
    name,
    status: "approved",
    role,
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
}

function setupCourseScenario(db, itemCount = 4) {
  const owner = "owner@example.org";
  const teacher = "collab-teacher@example.org";
  const learnerA = "learner-a@example.org";
  const learnerB = "learner-b@example.org";
  const outsider = "outsider@example.org";
  const otherUniOwner = "other-uni@example.org";
  const platformAdmin = "platform-admin@example.org";

  approveUser(db, owner, "Dr. Ada");
  approveUser(db, teacher, "Prof. Ben");
  approveUser(db, learnerA, "Maya");
  approveUser(db, learnerB, "Taro");
  approveUser(db, outsider, "Sam");
  approveUser(db, otherUniOwner, "Nia");
  approveUser(db, platformAdmin, "Platform Admin", "admin");

  const uni = createUniversity(owner, "Dr. Ada", {
    name: "Open Craft University",
    visibility: "public",
    collabMode: "invite",
  });
  uni.collaborators.push(teacher);
  changeUniversity(uni, owner, {
    action: "addCourse",
    courseTitle: "Solar Electronics",
    visibilityOverride: "inherit",
    remixTerms: "credit",
  });
  const course = uni.courses[0];
  for (let i = 1; i <= itemCount; i++) {
    changeUniversity(uni, owner, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: i % 2 === 0 ? "project" : "reading",
        title: `Module ${i}`,
      },
    });
  }
  uni.learners = [learnerA, learnerB];
  db.universities.push(uni);

  const otherUni = createUniversity(otherUniOwner, "Nia", {
    name: "Other University",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(otherUni);

  return {
    owner,
    teacher,
    learnerA,
    learnerB,
    outsider,
    otherUniOwner,
    platformAdmin,
    uni,
    otherUni,
    course,
  };
}

const GOOD_ANSWERS = {
  instructionsClear: "yes",
  projectsUseful: "yes",
  paceManageable: "partly",
  recommendToFriend: "yes",
};

const MIXED_ANSWERS = {
  instructionsClear: "partly",
  projectsUseful: "no",
  paceManageable: "yes",
  recommendToFriend: "partly",
};

test("completion threshold defaults to 50%, is configurable per university, and blocks learners below it", () => {
  const db = freshDb();
  const { owner, learnerA, learnerB, uni, course } = setupCourseScenario(db, 4);

  // 0 of 4 completed -> blocked
  let elig = evaluateCourseReviewEligibility(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: learnerA,
  });
  assert.equal(elig.eligible, false);
  assert.equal(elig.reason, "below-threshold");
  assert.equal(elig.thresholdPercent, 50);
  assert.equal(elig.requiredCount, 2);
  assert.equal(elig.completedCount, 0);

  // Complete 1 of 4 -> still blocked
  changeUniversity(uni, learnerA, {
    action: "toggleItem",
    courseId: course.id,
    itemId: course.items[0].id,
  });
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: learnerA,
        reviewerName: "Maya",
        answers: GOOD_ANSWERS,
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Complete 2 of 4 (50%) -> allowed!
  changeUniversity(uni, learnerA, {
    action: "toggleItem",
    courseId: course.id,
    itemId: course.items[1].id,
  });
  const revA = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: GOOD_ANSWERS,
    comment: "Clear diagrams and practical wiring tasks.",
  });
  assert.equal(revA.status, "visible");

  // Configure university threshold to 75% (requires 3 of 4 items)
  changeUniversity(uni, owner, {
    action: "updateSettings",
    reviewCompletionThresholdPercent: 75,
  });
  assert.equal(uni.reviewCompletionThresholdPercent, 75);

  // Reject invalid threshold values
  assert.throws(
    () =>
      changeUniversity(uni, owner, {
        action: "updateSettings",
        reviewCompletionThresholdPercent: 0,
      }),
    (err) => err instanceof CourseError,
  );
  assert.throws(
    () =>
      changeUniversity(uni, owner, {
        action: "updateSettings",
        reviewCompletionThresholdPercent: 101,
      }),
    (err) => err instanceof CourseError,
  );

  // learnerB completes 2 of 4 -> blocked under 75% threshold
  uni.progress[learnerB] = [course.items[0].id, course.items[1].id];
  elig = evaluateCourseReviewEligibility(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: learnerB,
  });
  assert.equal(elig.eligible, false);
  assert.equal(elig.reason, "below-threshold");
  assert.equal(elig.requiredCount, 3);

  // learnerB completes 3 of 4 -> allowed
  uni.progress[learnerB].push(course.items[2].id);
  const revB = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerB,
    reviewerName: "Taro",
    answers: MIXED_ANSWERS,
  });
  assert.equal(revB.status, "visible");

  // Course with 0 items cannot be reviewed
  changeUniversity(uni, owner, {
    action: "addCourse",
    courseTitle: "Empty Course",
    visibilityOverride: "inherit",
  });
  const emptyCourse = uni.courses[1];
  const emptyElig = evaluateCourseReviewEligibility(db, {
    universityId: uni.id,
    courseId: emptyCourse.id,
    learnerEmail: learnerA,
  });
  assert.equal(emptyElig.eligible, false);
  assert.equal(emptyElig.reason, "no-items");
});

test("one review per learner per course, learner can edit later, and teachers cannot review their own course", () => {
  const db = freshDb();
  const { owner, teacher, learnerA, learnerB, uni, course } =
    setupCourseScenario(db, 4);

  uni.progress = {
    [owner]: course.items.map((i) => i.id),
    [teacher]: course.items.map((i) => i.id),
    [learnerA]: [course.items[0].id, course.items[1].id],
    [learnerB]: [course.items[0].id, course.items[1].id],
  };

  // Owner and collaborating teacher cannot review their own course
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: owner,
        answers: GOOD_ANSWERS,
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: teacher,
        answers: GOOD_ANSWERS,
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  const review = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: GOOD_ANSWERS,
    comment: "First draft review",
    now: Date.parse("2026-12-20T10:00:00Z"),
  });

  // Second review by same learner on same course is rejected with 409
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: learnerA,
        reviewerName: "Maya",
        answers: MIXED_ANSWERS,
      }),
    (err) => err instanceof ReviewError && err.status === 409,
  );

  // Another learner cannot edit learnerA's review
  assert.throws(
    () =>
      updateCourseReview(db, {
        reviewId: review.id,
        reviewerEmail: learnerB,
        answers: MIXED_ANSWERS,
        comment: "Tampered",
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Original learner CAN edit their own review
  const updated = updateCourseReview(db, {
    reviewId: review.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: MIXED_ANSWERS,
    comment: "Updated after finishing the final build.",
    now: Date.parse("2026-12-21T10:00:00Z"),
  });
  assert.equal(updated.answers.projectsUseful, "no");
  assert.equal(updated.comment, "Updated after finishing the final build.");
  assert.notEqual(updated.updatedAt, updated.createdAt);
});

test("completion is strictly verified on the server using this course's items only", () => {
  const db = freshDb();
  const { owner, learnerA, outsider, uni, course } = setupCourseScenario(db, 4);

  // Add a second course and mark all its items complete for learnerA
  changeUniversity(uni, owner, {
    action: "addCourse",
    courseTitle: "Other Course",
    visibilityOverride: "inherit",
  });
  const otherCourse = uni.courses[1];
  for (let i = 0; i < 4; i++) {
    changeUniversity(uni, owner, {
      action: "addItem",
      courseId: otherCourse.id,
      item: { type: "reading", title: `Other ${i}` },
    });
  }

  // Progress has 4 items from otherCourse + duplicate of 1 item from target course -> still only 1/4!
  uni.progress = {
    [learnerA]: [
      ...otherCourse.items.map((i) => i.id),
      course.items[0].id,
      course.items[0].id,
      course.items[0].id,
    ],
    // Outsider has completed IDs stored but is NOT enrolled in the university/course
    [outsider]: course.items.map((i) => i.id),
  };

  // Passing forged client-like fields cannot bypass server check
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: learnerA,
        answers: GOOD_ANSWERS,
        // Extra forged fields ignored by server:
        .../** @type {any} */ ({
          completedCount: 4,
          eligible: true,
          completionPercent: 100,
        }),
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Unenrolled outsider is blocked even with stray progress entries
  assert.throws(
    () =>
      createCourseReview(db, {
        universityId: uni.id,
        courseId: course.id,
        reviewerEmail: outsider,
        answers: GOOD_ANSWERS,
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Verify the API route reads completion solely from server-side createCourseReview
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/reviews/route.ts"),
    "utf8",
  );
  assert.equal(routeSrc.includes("completedCount"), false);
  assert.equal(routeSrc.includes("completionPercent"), false);
  assert.equal(routeSrc.includes("isStudentAccountReview"), false);
});

test("reviews rate the course via per-question summaries with no overall star score, and teachers can post and edit one public reply", () => {
  const db = freshDb();
  const { owner, teacher, learnerA, learnerB, outsider, uni, course } =
    setupCourseScenario(db, 4);

  uni.progress = {
    [learnerA]: [course.items[0].id, course.items[1].id],
    [learnerB]: [course.items[0].id, course.items[1].id, course.items[2].id],
  };

  const revA = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: GOOD_ANSWERS,
    comment: "Great hands-on projects.",
  });
  createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerB,
    reviewerName: "Taro",
    answers: MIXED_ANSWERS,
    comment: "Module 2 needed clearer steps.",
  });

  // Invalid answers rejected
  assert.throws(
    () =>
      updateCourseReview(db, {
        reviewId: revA.id,
        reviewerEmail: learnerA,
        answers: { instructionsClear: "5-stars" },
      }),
    (err) => err instanceof ReviewError && err.status === 400,
  );

  // Learner and outsider cannot post teacher replies
  assert.throws(
    () =>
      upsertTeacherReply(db, {
        reviewId: revA.id,
        teacherEmail: learnerB,
        body: "Fake teacher reply",
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );
  assert.throws(
    () =>
      upsertTeacherReply(db, {
        reviewId: revA.id,
        teacherEmail: outsider,
        body: "Outsider reply",
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Course teacher (collaborator) posts one public reply, then owner edits it
  const replied = upsertTeacherReply(db, {
    reviewId: revA.id,
    teacherEmail: teacher,
    teacherName: "Prof. Ben",
    body: "Thank you for the feedback on the projects!",
    now: Date.parse("2026-12-22T09:00:00Z"),
  });
  assert.equal(replied.teacherReply?.authorDisplayName, "Prof. Ben");

  const editedReply = upsertTeacherReply(db, {
    reviewId: revA.id,
    teacherEmail: owner,
    teacherName: "Dr. Ada",
    body: "Thank you — we also added a wiring diagram to Module 2.",
    now: Date.parse("2026-12-23T09:00:00Z"),
  });
  assert.equal(
    editedReply.teacherReply?.createdAt,
    "2026-12-22T09:00:00.000Z",
  );
  assert.equal(
    editedReply.teacherReply?.updatedAt,
    "2026-12-23T09:00:00.000Z",
  );

  const view = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: "",
  });

  // Per-question summaries only — no overall score / average / stars
  assert.equal(view.totalVisibleReviews, 2);
  assert.equal(view.summaries.length, REVIEW_QUESTION_IDS.length);
  assert.equal("overallScore" in view, false);
  assert.equal("averageRating" in view, false);
  assert.equal("stars" in view, false);

  const instructionsSummary = view.summaries.find(
    (s) => s.questionId === "instructionsClear",
  );
  assert.deepEqual(instructionsSummary?.counts, { yes: 1, partly: 1, no: 0 });
  const projectsSummary = view.summaries.find(
    (s) => s.questionId === "projectsUseful",
  );
  assert.deepEqual(projectsSummary?.counts, { yes: 1, partly: 0, no: 1 });

  // Teacher reply appears publicly with display name only (never email)
  const publicRevA = view.reviews.find((r) => r.id === revA.id);
  assert.equal(
    publicRevA?.teacherReply?.body,
    "Thank you — we also added a wiring diagram to Module 2.",
  );
  assert.equal(publicRevA?.teacherReply?.authorDisplayName, "Dr. Ada");
  assert.equal(JSON.stringify(view).includes("@"), false);
});

test("flagging, admin queue permissions, hiding with reason, summary exclusion, and reviewer visibility", () => {
  const db = freshDb();
  const {
    owner,
    teacher,
    learnerA,
    learnerB,
    outsider,
    otherUniOwner,
    platformAdmin,
    uni,
    course,
  } = setupCourseScenario(db, 4);

  uni.progress = {
    [learnerA]: [course.items[0].id, course.items[1].id],
    [learnerB]: [course.items[0].id, course.items[1].id],
  };

  const revA = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: GOOD_ANSWERS,
    comment: "Personal attack against the teacher",
  });
  createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerB,
    reviewerName: "Taro",
    answers: MIXED_ANSWERS,
    comment: "Helpful course with clear readings.",
  });

  // Reviewer cannot flag their own review
  assert.throws(
    () =>
      flagCourseReview(db, {
        reviewId: revA.id,
        reporterEmail: learnerA,
        reason: "personal-attack",
      }),
    (err) => err instanceof ReviewError && err.status === 400,
  );

  // Teacher and learnerB can flag revA
  flagCourseReview(db, {
    reviewId: revA.id,
    reporterEmail: teacher,
    reason: "personal-attack",
    detail: "Attacks the instructor personally instead of discussing the course.",
  });
  flagCourseReview(db, {
    reviewId: revA.id,
    reporterEmail: learnerB,
    reason: "guideline-breach",
  });

  // Duplicate open flag from same user rejected with 409
  assert.throws(
    () =>
      flagCourseReview(db, {
        reviewId: revA.id,
        reporterEmail: teacher,
        reason: "personal-attack",
      }),
    (err) => err instanceof ReviewError && err.status === 409,
  );

  // Non-admins, non-owner collaborators, and other university owners CANNOT view flag queue or hide
  for (const unauthorized of [learnerB, outsider, teacher, otherUniOwner]) {
    assert.throws(
      () =>
        getFlaggedReviewsQueue(db, {
          actorEmail: unauthorized,
          universityId: uni.id,
        }),
      (err) => err instanceof ReviewError && err.status === 403,
    );
    assert.throws(
      () =>
        moderateCourseReview(db, {
          reviewId: revA.id,
          action: "hide",
          reason: "Should not be allowed",
          actorEmail: unauthorized,
        }),
      (err) => err instanceof ReviewError && err.status === 403,
    );
  }

  // University admin (owner) sees the flagged review for their university
  const uniQueue = getFlaggedReviewsQueue(db, {
    actorEmail: owner,
    universityId: uni.id,
  });
  assert.equal(uniQueue.length, 1);
  assert.equal(uniQueue[0].id, revA.id);
  assert.equal(uniQueue[0].openFlags.length, 2);
  // Queue never exposes reviewer or reporter emails
  assert.equal(JSON.stringify(uniQueue).includes("@"), false);

  // Platform admin also sees the flagged review across universities
  const platformQueue = getFlaggedReviewsQueue(db, {
    actorEmail: platformAdmin,
    actorIsAdmin: true,
  });
  assert.equal(platformQueue.length, 1);
  assert.equal(platformQueue[0].id, revA.id);

  // Hiding requires a reason
  assert.throws(
    () =>
      moderateCourseReview(db, {
        reviewId: revA.id,
        action: "hide",
        reason: "   ",
        actorEmail: owner,
      }),
    (err) => err instanceof ReviewError && err.status === 400,
  );

  // University admin hides review with a clear reason
  const hideReason =
    "Removed because it contained personal remarks instead of feedback on the course.";
  moderateCourseReview(db, {
    reviewId: revA.id,
    action: "hide",
    reason: hideReason,
    actorEmail: owner,
  });

  // Other learners & visitors no longer see revA and summaries exclude it completely
  const outsiderView = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: outsider,
  });
  assert.equal(outsiderView.totalVisibleReviews, 1);
  assert.equal(
    outsiderView.reviews.some((r) => r.id === revA.id),
    false,
  );
  const clearSummary = outsiderView.summaries.find(
    (s) => s.questionId === "instructionsClear",
  );
  // Only learnerB's MIXED_ANSWERS (partly) remains!
  assert.deepEqual(clearSummary?.counts, { yes: 0, partly: 1, no: 0 });
  assert.equal(clearSummary?.totalResponses, 1);

  // Reviewer themselves sees their hidden review AND the reason why it was hidden
  const reviewerView = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: learnerA,
  });
  assert.equal(reviewerView.myReview?.id, revA.id);
  assert.equal(reviewerView.myReview?.status, "hidden");
  assert.equal(reviewerView.myReview?.hiddenReason, hideReason);

  // Reviewer cannot edit a hidden review to unhide it
  assert.throws(
    () =>
      updateCourseReview(db, {
        reviewId: revA.id,
        reviewerEmail: learnerA,
        answers: GOOD_ANSWERS,
        comment: "Trying to bypass hide",
      }),
    (err) => err instanceof ReviewError && err.status === 403,
  );

  // Teacher cannot reply to a hidden review
  assert.throws(
    () =>
      upsertTeacherReply(db, {
        reviewId: revA.id,
        teacherEmail: owner,
        body: "Reply on hidden review",
      }),
    (err) => err instanceof ReviewError && err.status === 400,
  );

  // Platform admin can restore the review; it returns to summaries
  moderateCourseReview(db, {
    reviewId: revA.id,
    action: "restore",
    actorEmail: platformAdmin,
    actorIsAdmin: true,
  });
  const afterRestore = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: "",
  });
  assert.equal(afterRestore.totalVisibleReviews, 2);

  // Dismiss flags keeps a review visible while clearing open flags
  flagCourseReview(db, {
    reviewId: revA.id,
    reporterEmail: learnerB,
    reason: "spam-or-off-topic",
  });
  moderateCourseReview(db, {
    reviewId: revA.id,
    action: "dismissFlags",
    actorEmail: owner,
  });
  const afterDismissQueue = getFlaggedReviewsQueue(db, {
    actorEmail: owner,
    universityId: uni.id,
  });
  assert.equal(afterDismissQueue.length, 0);
});

test("children's (university-made student) reviews stay strictly inside their university, show display name only, and never appear publicly or on Discover", () => {
  const db = freshDb();
  const { owner, learnerA, outsider, uni, course } = setupCourseScenario(db, 4);

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Chisomo",
    pin: "654321",
    studentId: "STU-5010",
    consentConfirmed: true,
    createdBy: owner,
  });
  const studentIdent = studentIdentifier(student);

  uni.progress = {
    [studentIdent]: [course.items[0].id, course.items[1].id],
    [learnerA]: [course.items[0].id, course.items[1].id],
  };

  const studentReview = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: studentIdent,
    reviewerName: "STU-5010", // even if caller passes ID, server resolves displayName
    answers: GOOD_ANSWERS,
    comment: "The solar lamp project was fun to build.",
  });
  assert.equal(studentReview.isStudentAccountReview, true);
  assert.equal(studentReview.reviewerDisplayName, "Chisomo");

  // Adult learner inside the university ALSO leaves a review
  createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: MIXED_ANSWERS,
    comment: "Clear structure overall.",
  });

  // 1. Guest visitor on public course page: NEVER sees the student review or counts it in summaries
  const guestView = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: "",
  });
  assert.equal(guestView.totalVisibleReviews, 1);
  assert.equal(guestView.reviews.length, 1);
  assert.equal(guestView.reviews[0].reviewerDisplayName, "Maya");
  const guestJson = JSON.stringify(guestView);
  assert.equal(guestJson.includes("Chisomo"), false);
  assert.equal(guestJson.includes("STU-5010"), false);
  assert.equal(guestJson.includes("student:"), false);

  // 2. Signed-in outsider (not a member of uni): NEVER sees the student review
  const outsiderView = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: outsider,
  });
  assert.equal(outsiderView.totalVisibleReviews, 1);
  assert.equal(
    outsiderView.reviews.some((r) => r.id === studentReview.id),
    false,
  );
  // Outsider cannot flag the hidden-to-outsiders student review
  assert.throws(
    () =>
      flagCourseReview(db, {
        reviewId: studentReview.id,
        reporterEmail: outsider,
        reason: "guideline-breach",
      }),
    (err) => err instanceof ReviewError && err.status === 404,
  );

  // 3. Discover public summary NEVER includes the student's review
  const discoverSummary = getPublicCourseReviewSummaryForDiscover(
    db,
    uni,
    course,
  );
  assert.equal(discoverSummary.totalPublicReviews, 1);
  assert.deepEqual(
    discoverSummary.summaries.find((s) => s.questionId === "instructionsClear")
      ?.counts,
    { yes: 0, partly: 1, no: 0 },
  );

  // 4. Inside the university (enrolled classmate & teacher): student review IS visible with display name only
  const insideView = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: learnerA,
  });
  assert.equal(insideView.totalVisibleReviews, 2);
  const visibleStudentRev = insideView.reviews.find(
    (r) => r.id === studentReview.id,
  );
  assert.ok(visibleStudentRev);
  assert.equal(visibleStudentRev.reviewerDisplayName, "Chisomo");
  assert.equal(visibleStudentRev.isUniversityOnly, true);
  const insideJson = JSON.stringify(insideView);
  assert.equal(insideJson.includes("STU-5010"), false);
  assert.equal(insideJson.includes("student:stu-5010"), false);
  assert.equal(insideJson.includes("@"), false);

  // 5. After email upgrade, review migrates to new email AND still stays university-only with no email leaked
  adminConfirmStudentEmail(db, uni.id, "STU-5010", "chisomo@example.org");
  assert.equal(studentReview.reviewerEmail, "chisomo@example.org");
  const guestAfterUpgrade = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: "",
  });
  assert.equal(guestAfterUpgrade.totalVisibleReviews, 1);
  assert.equal(JSON.stringify(guestAfterUpgrade).includes("chisomo@example.org"), false);
  const insideAfterUpgrade = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: learnerA,
  });
  assert.equal(JSON.stringify(insideAfterUpgrade).includes("chisomo@example.org"), false);
});

test("display name sanitization never leaks emails or student IDs even if account name looks like one", () => {
  const db = freshDb();
  const { learnerA, uni, course } = setupCourseScenario(db, 4);
  db.accounts[learnerA].name = "learner-a@example.org";
  uni.progress = { [learnerA]: [course.items[0].id, course.items[1].id] };

  const rev = createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "STU-9999",
    answers: GOOD_ANSWERS,
  });
  assert.equal(rev.reviewerDisplayName, "Learner");

  // Even if corrupted directly in storage, views still sanitize it
  rev.reviewerDisplayName = "leaked@example.org";
  const view = getCourseReviewsView(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: "",
  });
  assert.equal(view.reviews[0].reviewerDisplayName, "Learner");
  assert.equal(JSON.stringify(view).includes("@"), false);
});

test("review translation system translates questions and UI strings across supported languages and falls back cleanly", () => {
  for (const { code } of SUPPORTED_REVIEW_UI_LANGUAGES) {
    const { t } = createReviewTranslator(code);
    for (const qid of REVIEW_QUESTION_IDS) {
      const text = t(reviewQuestionKey(qid));
      assert.ok(text.length > 0, `Missing translation for ${code}.${qid}`);
    }
  }

  const es = createReviewTranslator("es-MX");
  assert.equal(es.language, "es");
  assert.equal(
    es.t("question_instructionsClear"),
    "¿Fueron claras las instrucciones?",
  );
  assert.equal(
    es.t("thresholdNotMet", { required: 2, total: 4, threshold: 50, completed: 1 }),
    "Completa al menos 2 de 4 elementos (50%) para reseñar — llevas 1 de 4.",
  );

  const sw = createReviewTranslator("sw");
  assert.equal(sw.t("scale_yes"), "Ndiyo");

  const fallback = createReviewTranslator("xx-UNKNOWN");
  assert.equal(fallback.t("sectionHeading"), "Course reviews");
});

test("computeQuestionSummaries excludes hidden reviews and remix/clone never copy reviews", () => {
  const db = freshDb();
  const { owner, learnerA, otherUniOwner, uni, otherUni, course } =
    setupCourseScenario(db, 4);
  uni.clonePolicy = "everyone";
  uni.progress = { [learnerA]: [course.items[0].id, course.items[1].id] };

  createCourseReview(db, {
    universityId: uni.id,
    courseId: course.id,
    reviewerEmail: learnerA,
    reviewerName: "Maya",
    answers: GOOD_ANSWERS,
    comment: "Original course review",
  });

  const summaries = computeQuestionSummaries([
    { status: "visible", answers: GOOD_ANSWERS },
    { status: "hidden", answers: MIXED_ANSWERS },
  ]);
  assert.deepEqual(
    summaries.find((s) => s.questionId === "instructionsClear")?.counts,
    { yes: 1, partly: 0, no: 0 },
  );

  // Remixing never copies reviews
  const remixed = remixCourse(db, {
    sourceUniversityId: uni.id,
    sourceCourseId: course.id,
    targetUniversityId: otherUni.id,
    actorEmail: otherUniOwner,
  });
  const remixedReviews = getCourseReviewsView(db, {
    universityId: otherUni.id,
    courseId: remixed.course.id,
    viewerEmail: otherUniOwner,
  });
  assert.equal(remixedReviews.totalVisibleReviews, 0);

  // Cloning never copies reviews
  const clonedUni = cloneUniversity(uni, otherUniOwner, "Nia", {});
  db.universities.push(clonedUni);
  const clonedReviews = getCourseReviewsView(db, {
    universityId: clonedUni.id,
    courseId: clonedUni.courses[0].id,
    viewerEmail: otherUniOwner,
  });
  assert.equal(clonedReviews.totalVisibleReviews, 0);
  // Original course still has its own review intact
  assert.equal(
    getCourseReviewsView(db, {
      universityId: uni.id,
      courseId: course.id,
      viewerEmail: owner,
    }).totalVisibleReviews,
    1,
  );
});
