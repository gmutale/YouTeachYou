import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createQuiz, submitQuizAttempt, updateQuiz } from "../src/lib/quizzes.ts";
import {
  attachRemixNoticesToUniversityView,
  canRemixCourse,
  formatRemixTermsDetail,
  formatRemixTermsLabel,
  getRemixChangeNotice,
  isCourseNotForSale,
  remixCourse,
} from "../src/lib/remix.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createStudentAccount, studentIdentifier } from "../src/lib/students.ts";
import {
  changeUniversity,
  CourseError,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canAccessUpload, extractUploadFilename } from "../src/lib/uploads.ts";
import { canPublishUniversity } from "../src/lib/vetting.ts";

const ADA = "ada@example.org";
const BEN = "ben@example.org";
const CARA = "cara@example.org";
const DAVE = "dave@example.org";
const LEARNER = "learner@example.org";
const COLLAB = "collab@example.org";

function makeApprovedAccount(email, name) {
  return {
    email,
    name,
    status: "approved",
    role: "member",
    publishingPaid: true,
    publisherPlan: "annual",
    requestedAt: "2026-01-01T00:00:00.000Z",
    reviewedAt: "2026-01-01T00:00:00.000Z",
    reviewedBy: "admin@example.org",
  };
}

function makeFreshDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.universities = [];
  db.quizzes = [];
  db.quizAttempts = [];
  db.submissions = [];
  db.discussionPosts = [];
  db.studyCircles = [];
  db.studyCirclePosts = [];
  db.teachBacks = [];
  db.teachBackComments = [];
  db.certificates = [];
  db.portfolios = {};
  db.uploads = {};
  db.students = {};
  db.accounts = {
    [ADA]: makeApprovedAccount(ADA, "Ada Lovelace"),
    [BEN]: makeApprovedAccount(BEN, "Ben Okafor"),
    [CARA]: makeApprovedAccount(CARA, "Cara Mensah"),
    [DAVE]: makeApprovedAccount(DAVE, "Dave Silva"),
    [LEARNER]: makeApprovedAccount(LEARNER, "Lin Learner"),
    [COLLAB]: makeApprovedAccount(COLLAB, "Sam Collaborator"),
  };
  return db;
}

function createPublishedCourse(db, ownerEmail, ownerName, uniName, courseTitle) {
  const uni = createUniversity(ownerEmail, ownerName, {
    name: uniName,
    motto: `${uniName} motto`,
    manifesto: `${uniName} manifesto`,
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);

  changeUniversity(uni, ownerEmail, {
    action: "addCourse",
    courseTitle,
    department: "Applied Sciences",
    language: "en",
    description: "Hands-on foundational syllabus",
    visibilityOverride: "inherit",
  });
  const course = uni.courses[0];

  changeUniversity(uni, ownerEmail, {
    action: "addItem",
    courseId: course.id,
    item: {
      type: "reading",
      title: "Lesson 1: Core ideas",
      notes: "Read carefully and sketch a diagram.",
      url: "https://example.org/core-ideas",
    },
  });
  changeUniversity(uni, ownerEmail, {
    action: "addItem",
    courseId: course.id,
    item: {
      type: "project",
      title: "Assignment 1: Build a prototype",
      notes: "Submit a short report and photos.",
      teachBackTask: { enabled: true, prompt: "Explain it in 3 steps." },
    },
  });

  return { uni, course };
}

test("remix setting defaults off, displays plain terms, and changing it later never affects existing remixes", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: adaCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Open College",
    "Solar Microgrids",
  );
  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben Tech Institute",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(benUni);

  // Off by default
  const initialView = universityView(adaUni, BEN, true);
  assert.equal(initialView.courses[0].remixSettings.terms, "not-remixable");
  assert.equal(initialView.courses[0].remixSettings.allowFileCopy, false);
  assert.equal(initialView.courses[0].isRemixable, false);
  assert.equal(
    formatRemixTermsLabel(initialView.courses[0].remixSettings),
    "Not remixable",
  );

  // Only owner can change remix settings (collaborator rejected)
  changeUniversity(adaUni, ADA, {
    action: "updateSettings",
    collabMode: "invite",
  });
  changeUniversity(adaUni, ADA, {
    action: "inviteCollaborator",
    email: COLLAB,
  });
  assert.throws(
    () =>
      changeUniversity(adaUni, COLLAB, {
        action: "updateCourse",
        courseId: adaCourse.id,
        remixTerms: "credit",
      }),
    (err) => err instanceof CourseError && err.status === 403,
  );

  // Author turns remixing on with plain terms
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit",
    remixAllowFileCopy: false,
  });
  assert.equal(
    formatRemixTermsLabel(adaCourse.remixSettings),
    "Remix with credit",
  );
  assert.equal(
    formatRemixTermsDetail(adaCourse.remixSettings),
    "Remix with credit · Uploaded files not copied",
  );
  assert.equal(universityView(adaUni, BEN, true).courses[0].isRemixable, true);

  // Ben remixes the course into his university
  const { course: remix } = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });

  // Author later turns remixing back OFF and changes to not-for-sale — existing remix is unaffected
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "not-remixable",
  });
  assert.equal(universityView(adaUni, BEN, true).courses[0].isRemixable, false);

  // New remixes are now blocked
  assert.throws(
    () =>
      remixCourse(db, {
        sourceUniversityId: adaUni.id,
        sourceCourseId: adaCourse.id,
        targetUniversityId: benUni.id,
        actorEmail: BEN,
      }),
    (err) => err instanceof CourseError && err.status === 403,
  );

  // Existing remix remains intact with its original remix terms at remix time
  const benView = universityView(benUni, BEN, true);
  assert.equal(benView.courses.length, 1);
  assert.equal(benView.courses[0].id, remix.id);
  assert.equal(benView.courses[0].remixAttribution.termsAtRemix, "credit");
  assert.equal(benView.courses[0].notForSale, false);

  // Also verify plain wording for noncommercial terms
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit-noncommercial",
    remixAllowFileCopy: true,
  });
  assert.equal(
    formatRemixTermsLabel(adaCourse.remixSettings),
    "Remix with credit, not for sale",
  );
  assert.equal(
    formatRemixTermsDetail(adaCourse.remixSettings),
    "Remix with credit, not for sale · Uploaded files can be copied",
  );
});

test("remix permission checks block off-by-default, private/unpublished/invite-only courses, guests, learners, and students", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: adaCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Open College",
    "Water Filtration",
  );
  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben Academy",
    visibility: "public",
    collabMode: "invite",
  });
  changeUniversity(benUni, BEN, {
    action: "inviteCollaborator",
    email: COLLAB,
  });
  db.universities.push(benUni);

  // 1. Off by default -> blocked
  const offCheck = canRemixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    actorEmail: BEN,
    targetUniversityId: benUni.id,
  });
  assert.equal(offCheck.allowed, false);
  assert.equal(offCheck.status, 403);

  // Enable remixing on Ada's course
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit",
  });

  // 2. Guest -> 401
  const guestCheck = canRemixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    actorEmail: "",
    targetUniversityId: benUni.id,
  });
  assert.equal(guestCheck.allowed, false);
  assert.equal(guestCheck.status, 401);

  // 3. Signed-in learner who owns/edits no university -> 403
  const learnerCheck = canRemixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    actorEmail: LEARNER,
  });
  assert.equal(learnerCheck.allowed, false);
  assert.equal(learnerCheck.status, 403);

  // Trying to target someone else's university -> 403
  const wrongTargetCheck = canRemixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    actorEmail: LEARNER,
    targetUniversityId: benUni.id,
  });
  assert.equal(wrongTargetCheck.allowed, false);
  assert.equal(wrongTargetCheck.status, 403);

  // 4. University-made student account -> 403
  const student = createStudentAccount(db, {
    universityId: benUni.id,
    studentId: "STU-777",
    displayName: "Junior Student",
    pin: "123456",
    consentConfirmed: true,
    createdBy: BEN,
  });
  const studentCheck = canRemixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    actorEmail: studentIdentifier(student),
    targetUniversityId: benUni.id,
  });
  assert.equal(studentCheck.allowed, false);
  assert.equal(studentCheck.status, 403);

  // 5. Private university -> NEVER remixable even when setting is on
  adaUni.visibility = "private";
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: BEN,
      targetUniversityId: benUni.id,
    }).allowed,
    false,
  );
  // Even the owner cannot remix a private university's course
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: ADA,
      targetUniversityId: adaUni.id,
    }).allowed,
    false,
  );

  // 6. Invite-only university -> NEVER remixable even when invited
  adaUni.visibility = "invite-only";
  adaUni.invitations = [BEN];
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: BEN,
      targetUniversityId: benUni.id,
    }).allowed,
    false,
  );
  adaUni.visibility = "public";

  // 7. Draft / teaching-team-only course -> NEVER remixable even when setting is on
  adaCourse.visibilityOverride = "private";
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: BEN,
      targetUniversityId: benUni.id,
    }).allowed,
    false,
  );
  adaCourse.visibilityOverride = "inherit";

  // 8. Unpublished university (owner not approved / unpaid) -> NEVER remixable
  db.accounts[ADA].publishingPaid = false;
  assert.equal(canPublishUniversity(db, ADA), false);
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: BEN,
      targetUniversityId: benUni.id,
    }).allowed,
    false,
  );
  db.accounts[ADA].publishingPaid = true;

  // 9. Upcoming scheduled / locked course -> blocked
  const futureStart = new Date(Date.now() + 86_400_000).toISOString();
  adaCourse.startsAt = futureStart;
  assert.equal(
    canRemixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      actorEmail: BEN,
      targetUniversityId: benUni.id,
    }).allowed,
    false,
  );
  adaCourse.startsAt = undefined;

  // 10. Signed-in teacher/editor at another university -> ALLOWED!
  const collabRemix = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: COLLAB,
  });
  assert.equal(collabRemix.course.visibilityOverride, "private");
  assert.equal(benUni.courses.length, 1);

  // Teacher can freely edit the draft (title, lessons, assignments, quizzes)
  changeUniversity(benUni, COLLAB, {
    action: "updateCourse",
    courseId: collabRemix.course.id,
    courseTitle: "Local Water Filtration Workshop",
  });
  assert.equal(collabRemix.course.title, "Local Water Filtration Workshop");
});

test("remix copies lessons, assignments, quizzes, and translations while NEVER copying learner data", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: adaCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Open College",
    "Community Radio",
  );
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit",
  });

  const readingItem = adaCourse.items[0];
  const projectItem = adaCourse.items[1];

  // Add course-level and item-level quizzes
  const courseQuiz = createQuiz(db, {
    universityId: adaUni.id,
    courseId: adaCourse.id,
    title: "Radio Basics Check",
    instructions: "Explain your reasoning.",
    questions: [
      {
        type: "mcq",
        prompt: "Why does antenna height matter?",
        options: ["Line of sight", "Colour of wire"],
        correctOptionIndex: 0,
        explanation: "VHF signals travel mostly line-of-sight.",
      },
      {
        type: "open",
        prompt: "Sketch a broadcast schedule for your neighbourhood.",
      },
    ],
    actorEmail: ADA,
  });
  const itemQuiz = createQuiz(db, {
    universityId: adaUni.id,
    courseId: adaCourse.id,
    itemId: readingItem.id,
    title: "Lesson 1 Reflection",
    questions: [
      {
        type: "short",
        prompt: "Name the unit of frequency.",
        acceptedAnswers: ["Hz", "Hertz"],
      },
    ],
    actorEmail: ADA,
  });

  // Add translations covering course, items, and quizzes
  changeUniversity(adaUni, ADA, {
    action: "setTranslation",
    courseId: adaCourse.id,
    language: "es",
    courseTitle: "Radio Comunitaria",
    description: "Plan de estudios práctico",
    certificateSummary: "Diseñó una emisora comunitaria",
    items: {
      [readingItem.id]: {
        title: "Lección 1: Ideas clave",
        notes: "Lee con cuidado.",
      },
      [projectItem.id]: {
        title: "Proyecto 1: Prototipo",
        teachBackPrompt: "Explícalo en 3 pasos.",
      },
    },
    quizzes: {
      [courseQuiz.id]: {
        title: "Prueba básica de radio",
        questions: {
          [courseQuiz.questions[0].id]: {
            prompt: "¿Por qué importa la altura de la antena?",
          },
        },
      },
    },
  });

  // Populate ALL kinds of learner data on the original course
  adaUni.learners = [LEARNER];
  adaUni.invitations = ["invited@example.org"];
  adaCourse.learners = [LEARNER];
  adaUni.progress = { [LEARNER]: [readingItem.id, projectItem.id] };
  readingItem.completed = true;
  adaCourse.lockedDiscussionItems = {
    [readingItem.id]: { locked: true, lockedBy: ADA },
  };
  db.submissions.push({
    id: "sub-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    itemId: projectItem.id,
    learnerEmail: LEARNER,
    learnerName: "Lin Learner",
    answerText: "My prototype report",
    status: "reviewed",
    teacherComment: "Great work!",
    reviewedBy: ADA,
    reviewedAt: "2026-02-01T00:00:00.000Z",
    createdAt: "2026-02-01T00:00:00.000Z",
  });
  submitQuizAttempt(db, {
    quizId: courseQuiz.id,
    learnerEmail: LEARNER,
    learnerName: "Lin Learner",
    responses: [
      { questionId: courseQuiz.questions[0].id, selectedOptionIndex: 0 },
      { questionId: courseQuiz.questions[1].id, openText: "Morning news" },
    ],
  });
  db.discussionPosts.push({
    id: "post-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    itemId: readingItem.id,
    authorEmail: LEARNER,
    authorDisplayName: "Lin",
    isTeacherAnswer: false,
    body: "Great lesson!",
    status: "visible",
    reports: [],
    createdAt: "2026-02-01T00:00:00.000Z",
  });
  db.studyCircles.push({
    id: "circle-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    name: "Weekend Listeners",
    joinPolicy: "open",
    createdBy: LEARNER,
    createdAt: "2026-02-01T00:00:00.000Z",
    progressSharingEnabled: false,
    members: [
      {
        email: LEARNER,
        displayName: "Lin",
        joinedAt: "2026-02-01T00:00:00.000Z",
        shareProgress: false,
      },
    ],
  });
  db.studyCirclePosts.push({
    id: "cpost-1",
    circleId: "circle-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    kind: "message",
    authorEmail: LEARNER,
    authorDisplayName: "Lin",
    body: "See you Saturday!",
    status: "visible",
    reports: [],
    createdAt: "2026-02-01T00:00:00.000Z",
  });
  db.teachBacks.push({
    id: "tb-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    itemId: readingItem.id,
    authorEmail: LEARNER,
    authorDisplayName: "Lin",
    title: "How antennas work",
    body: "A short learner lesson",
    photos: [],
    visibility: "class",
    requiresTeacherApproval: false,
    status: "published",
    reports: [],
    reviewStatus: "reviewed",
    teacherComment: "Clear explanation",
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
  });
  db.teachBackComments.push({
    id: "tbc-1",
    teachBackId: "tb-1",
    universityId: adaUni.id,
    courseId: adaCourse.id,
    itemId: readingItem.id,
    authorEmail: ADA,
    authorDisplayName: "Ada",
    isTeacherAnswer: true,
    body: "Helpful!",
    status: "visible",
    reports: [],
    createdAt: "2026-02-01T00:00:00.000Z",
  });
  db.certificates.push({
    id: "YTY-TEST-1111-2222-3333",
    universityId: adaUni.id,
    universityName: adaUni.name,
    courseId: adaCourse.id,
    courseTitle: adaCourse.title,
    learnerEmail: LEARNER,
    learnerDisplayName: "Lin",
    isUniversityManagedStudent: false,
    completionDate: "2026-02-10",
    summary: "Built a community radio plan",
    issuedBy: ADA,
    issuedByName: "Ada Lovelace",
    issuedAt: "2026-02-10T00:00:00.000Z",
    publicVerificationEnabled: false,
    publicFields: {
      learnerName: true,
      courseTitle: true,
      universityName: true,
      completionDate: true,
      summary: true,
    },
  });

  // Ben remixes the course
  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben Radio School",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(benUni);

  const result = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });
  const remix = result.course;

  // Verify course structure & quizzes copied with fresh IDs
  assert.notEqual(remix.id, adaCourse.id);
  assert.equal(remix.title, "Community Radio");
  assert.equal(remix.visibilityOverride, "private");
  assert.equal(remix.items.length, 2);
  assert.notEqual(remix.items[0].id, readingItem.id);
  assert.notEqual(remix.items[1].id, projectItem.id);
  assert.equal(remix.items[0].completed, false);
  assert.equal(remix.items[1].teachBackTask?.enabled, true);

  assert.equal(result.quizzes.length, 2);
  const copiedCourseQuiz = result.quizzes.find((q) => !q.itemId);
  const copiedItemQuiz = result.quizzes.find((q) => Boolean(q.itemId));
  assert.ok(copiedCourseQuiz);
  assert.ok(copiedItemQuiz);
  assert.equal(copiedCourseQuiz.universityId, benUni.id);
  assert.equal(copiedCourseQuiz.courseId, remix.id);
  assert.notEqual(copiedCourseQuiz.id, courseQuiz.id);
  assert.notEqual(copiedItemQuiz.id, itemQuiz.id);
  assert.equal(copiedItemQuiz.itemId, remix.items[0].id);

  // Verify translations copied with remapped item and quiz IDs
  const esTr = remix.translations?.es;
  assert.ok(esTr);
  assert.equal(esTr.title, "Radio Comunitaria");
  assert.equal(esTr.items?.[remix.items[0].id]?.title, "Lección 1: Ideas clave");
  assert.equal(esTr.items?.[readingItem.id], undefined);
  assert.equal(
    esTr.quizzes?.[copiedCourseQuiz.id]?.title,
    "Prueba básica de radio",
  );
  assert.equal(
    esTr.quizzes?.[copiedCourseQuiz.id]?.questions?.[
      copiedCourseQuiz.questions[0].id
    ]?.prompt,
    "¿Por qué importa la altura de la antena?",
  );

  // Verify remixing teacher can freely edit copied quiz without affecting original quiz
  updateQuiz(db, {
    quizId: copiedCourseQuiz.id,
    title: "Ben's Adapted Radio Check",
    actorEmail: BEN,
  });
  assert.equal(
    db.quizzes.find((q) => q.id === courseQuiz.id)?.title,
    "Radio Basics Check",
  );

  // Verify ZERO learner data was copied to the remix
  assert.deepEqual(remix.learners, []);
  assert.equal(benUni.learners, undefined);
  assert.equal(benUni.invitations, undefined);
  assert.equal(benUni.progress, undefined);
  assert.equal(remix.lockedDiscussionItems, undefined);
  assert.equal(
    db.submissions.filter((s) => s.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.quizAttempts.filter((a) => a.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.discussionPosts.filter((p) => p.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.studyCircles.filter((c) => c.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.studyCirclePosts.filter((p) => p.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.teachBacks.filter((t) => t.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.teachBackComments.filter((c) => c.courseId === remix.id).length,
    0,
  );
  assert.equal(
    db.certificates.filter((c) => c.courseId === remix.id).length,
    0,
  );
});

test("attribution shows original course, author, university, full multi-step chain, and cannot be removed", () => {
  const db = makeFreshDb();
  const { uni: uniA, course: courseA } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "University A",
    "Original Botany",
  );
  changeUniversity(uniA, ADA, {
    action: "updateCourse",
    courseId: courseA.id,
    remixTerms: "credit",
  });

  // Generation 1: Ben remixes A -> B
  const uniB = createUniversity(BEN, "Ben Okafor", {
    name: "University B",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uniB);
  const { course: courseB } = remixCourse(db, {
    sourceUniversityId: uniA.id,
    sourceCourseId: courseA.id,
    targetUniversityId: uniB.id,
    actorEmail: BEN,
  });

  // Attempt to tamper with / remove attribution via updateCourse -> must be ignored
  changeUniversity(uniB, BEN, {
    action: "updateCourse",
    courseId: courseB.id,
    courseTitle: "Tropical Botany (Ben Edition)",
    visibilityOverride: "inherit",
    remixTerms: "credit",
    remixOrigin: null,
  });
  assert.ok(courseB.remixOrigin);
  assert.equal(courseB.remixOrigin.sourceCourseId, courseA.id);
  assert.equal(courseB.remixOrigin.chain.length, 1);

  // Generation 2: Cara remixes B -> C
  const uniC = createUniversity(CARA, "Cara Mensah", {
    name: "University C",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uniC);
  const { course: courseC } = remixCourse(db, {
    sourceUniversityId: uniB.id,
    sourceCourseId: courseB.id,
    targetUniversityId: uniC.id,
    actorEmail: CARA,
  });

  // Publish C and enable remixing -> Generation 3: Dave remixes C -> D
  changeUniversity(uniC, CARA, {
    action: "updateCourse",
    courseId: courseC.id,
    courseTitle: "Highland Botany (Cara Edition)",
    visibilityOverride: "inherit",
    remixTerms: "credit",
  });
  const uniD = createUniversity(DAVE, "Dave Silva", {
    name: "University D",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(uniD);
  const { course: courseD } = remixCourse(db, {
    sourceUniversityId: uniC.id,
    sourceCourseId: courseC.id,
    targetUniversityId: uniD.id,
    actorEmail: DAVE,
  });

  // Verify attribution on B, C, and D via universityView (visible to visitors & editors)
  const viewB = universityView(uniB, LEARNER, true);
  assert.equal(viewB.courses[0].remixAttribution.sourceCourseTitle, "Original Botany");
  assert.equal(viewB.courses[0].remixAttribution.sourceAuthorName, "Ada Lovelace");
  assert.equal(viewB.courses[0].remixAttribution.sourceUniversityName, "University A");
  assert.equal(viewB.courses[0].remixAttribution.chain.length, 1);

  const viewC = universityView(uniC, LEARNER, true);
  assert.deepEqual(
    viewC.courses[0].remixAttribution.chain.map((step) => ({
      courseId: step.courseId,
      courseTitle: step.courseTitle,
      authorName: step.authorName,
      universityId: step.universityId,
      universityName: step.universityName,
    })),
    [
      {
        courseId: courseA.id,
        courseTitle: "Original Botany",
        authorName: "Ada Lovelace",
        universityId: uniA.id,
        universityName: "University A",
      },
      {
        courseId: courseB.id,
        courseTitle: "Tropical Botany (Ben Edition)",
        authorName: "Ben Okafor",
        universityId: uniB.id,
        universityName: "University B",
      },
    ],
  );

  const viewD = universityView(uniD, DAVE, true);
  assert.equal(viewD.courses[0].id, courseD.id);
  assert.equal(viewD.courses[0].remixAttribution.chain.length, 3);
  assert.deepEqual(
    viewD.courses[0].remixAttribution.chain.map((s) => s.universityName),
    ["University A", "University B", "University C"],
  );
});

test("remixes stay independent from later edits and show a dismissible 'original has changed' notice", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: adaCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Open College",
    "Soil Science",
  );
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit",
  });

  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben Agronomy",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(benUni);

  const { course: remix } = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });
  changeUniversity(benUni, BEN, {
    action: "updateCourse",
    courseId: remix.id,
    visibilityOverride: "inherit",
  });

  // Immediately after remixing -> no notice
  assert.equal(getRemixChangeNotice(db, remix, BEN), undefined);

  // Learner activity on original does NOT trigger change notice
  changeUniversity(adaUni, LEARNER, {
    action: "enrolCourse",
    courseId: adaCourse.id,
  });
  assert.equal(getRemixChangeNotice(db, remix, BEN), undefined);

  // Author edits original: renames course, adds a lesson, edits a lesson, adds a quiz, adds a translation
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    courseTitle: "Soil Science (2nd Edition)",
  });
  changeUniversity(adaUni, ADA, {
    action: "addItem",
    courseId: adaCourse.id,
    item: {
      type: "note",
      title: "Lesson 3: Composting",
      notes: "Carbon to nitrogen ratios",
    },
  });
  changeUniversity(adaUni, ADA, {
    action: "updateItem",
    courseId: adaCourse.id,
    itemId: adaCourse.items[0].id,
    item: {
      type: "reading",
      title: "Lesson 1: Core ideas",
      notes: "Updated notes with field test checklist.",
    },
  });
  createQuiz(db, {
    universityId: adaUni.id,
    courseId: adaCourse.id,
    title: "Soil pH Check",
    questions: [{ type: "open", prompt: "Why measure pH before planting?" }],
    actorEmail: ADA,
  });
  changeUniversity(adaUni, ADA, {
    action: "setTranslation",
    courseId: adaCourse.id,
    language: "fr",
    courseTitle: "Science du sol",
  });

  // Remix MUST remain completely unchanged (never auto-merged)
  assert.equal(remix.title, "Soil Science");
  assert.equal(remix.items.length, 2);
  assert.equal(remix.items[0].notes, "Read carefully and sketch a diagram.");
  assert.equal(db.quizzes.filter((q) => q.courseId === remix.id).length, 0);
  assert.equal(remix.translations?.fr, undefined);

  // Remixing teacher sees the quiet notice with a summary of what changed
  const benEditorView = attachRemixNoticesToUniversityView(
    universityView(benUni, BEN, true),
    db,
    BEN,
  );
  const notice = benEditorView.courses[0].originalChangeNotice;
  assert.ok(notice);
  assert.equal(notice.sourceCourseId, adaCourse.id);
  assert.equal(notice.sourceUniversityId, adaUni.id);
  assert.ok(notice.summary.some((s) => s.includes("Soil Science (2nd Edition)")));
  assert.ok(notice.summary.some((s) => s.includes("lesson added") && s.includes("Composting")));
  assert.ok(notice.summary.some((s) => s.includes("lesson updated")));
  assert.ok(notice.summary.some((s) => s.includes("quiz added") && s.includes("Soil pH Check")));
  assert.ok(notice.summary.some((s) => s.includes("Translations added") && s.includes("fr")));

  // Learners viewing the remix do NOT see the teacher notice
  const learnerView = attachRemixNoticesToUniversityView(
    universityView(benUni, LEARNER, true),
    db,
    LEARNER,
  );
  assert.equal(learnerView.courses[0].originalChangeNotice, undefined);

  // Teacher dismisses the notice -> hidden
  changeUniversity(benUni, BEN, {
    action: "dismissRemixNotice",
    courseId: remix.id,
    sourceHash: notice.sourceHash,
  });
  assert.equal(getRemixChangeNotice(db, remix, BEN), undefined);

  // Author makes another edit later -> notice reappears for the new version
  changeUniversity(adaUni, ADA, {
    action: "addItem",
    courseId: adaCourse.id,
    item: {
      type: "reading",
      title: "Lesson 4: Mulching",
      notes: "Retaining moisture",
    },
  });
  const secondNotice = getRemixChangeNotice(db, remix, BEN);
  assert.ok(secondNotice);
  assert.notEqual(secondNotice.sourceHash, notice.sourceHash);
  assert.ok(secondNotice.summary.some((s) => s.includes("Mulching")));

  // If the original becomes private, private edits are NOT leaked to the remix teacher
  adaCourse.visibilityOverride = "private";
  assert.equal(getRemixChangeNotice(db, remix, BEN), undefined);
});

test("uploaded files and derived variants are copied ONLY when allowed, as new private records owned by the remix", () => {
  const tmpUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-remix-uploads-"));
  try {
    const db = makeFreshDb();
    const { uni: adaUni, course: adaCourse } = createPublishedCourse(
      db,
      ADA,
      "Ada Lovelace",
      "Ada Open College",
      "Acoustic Carpentry",
    );
    adaUni.learners = [LEARNER];

    const origFile = "1111aaaa-handout.pdf";
    const origLightVariant = "1111aaaa-handout__transcript.txt";
    const origAudio = "2222bbbb-teacher-en.mp3";
    const origTrAudio = "3333cccc-teacher-sw.mp3";
    fs.writeFileSync(path.join(tmpUploadDir, origFile), "PDF_BYTES_ORIGINAL");
    fs.writeFileSync(path.join(tmpUploadDir, origLightVariant), "TRANSCRIPT_TEXT");
    fs.writeFileSync(path.join(tmpUploadDir, origAudio), "AUDIO_EN_BYTES");
    fs.writeFileSync(path.join(tmpUploadDir, origTrAudio), "AUDIO_SW_BYTES");

    db.uploads[origFile] = {
      filename: origFile,
      ownerEmail: ADA,
      scope: "course",
      universityId: adaUni.id,
      courseId: adaCourse.id,
      mimeType: "application/pdf",
      size: 18,
      createdAt: "2026-01-01T00:00:00.000Z",
      variant: "original",
      processingStatus: "ready",
      variants: { transcript: origLightVariant },
    };
    db.uploads[origLightVariant] = {
      filename: origLightVariant,
      ownerEmail: ADA,
      scope: "course",
      universityId: adaUni.id,
      courseId: adaCourse.id,
      mimeType: "text/plain; charset=utf-8",
      size: 15,
      createdAt: "2026-01-01T00:00:00.000Z",
      originalFilename: origFile,
      variant: "transcript",
    };
    db.uploads[origAudio] = {
      filename: origAudio,
      ownerEmail: ADA,
      scope: "course",
      universityId: adaUni.id,
      courseId: adaCourse.id,
      mimeType: "audio/mpeg",
      size: 14,
      createdAt: "2026-01-01T00:00:00.000Z",
      variant: "original",
    };
    db.uploads[origTrAudio] = {
      filename: origTrAudio,
      ownerEmail: ADA,
      scope: "course",
      universityId: adaUni.id,
      courseId: adaCourse.id,
      mimeType: "audio/mpeg",
      size: 14,
      createdAt: "2026-01-01T00:00:00.000Z",
      variant: "original",
    };

    const firstItem = adaCourse.items[0];
    firstItem.fileUrl = `/api/uploads/${origFile}`;
    firstItem.fileName = "handout.pdf";
    firstItem.fileSize = 18;
    firstItem.mimeType = "application/pdf";
    firstItem.teacherAudio = {
      fileUrl: `/api/uploads/${origAudio}`,
      fileName: "teacher-en.mp3",
      fileSize: 14,
      mimeType: "audio/mpeg",
    };
    changeUniversity(adaUni, ADA, {
      action: "setTranslation",
      courseId: adaCourse.id,
      language: "sw",
      courseTitle: "Useremala wa Sauti",
      items: {
        [firstItem.id]: {
          title: "Somo la 1",
          teacherAudio: {
            fileUrl: `/api/uploads/${origTrAudio}`,
            fileName: "teacher-sw.mp3",
            fileSize: 14,
            mimeType: "audio/mpeg",
          },
        },
      },
    });

    const benUni = createUniversity(BEN, "Ben Okafor", {
      name: "Ben Workshop",
      visibility: "private",
      collabMode: "solo",
    });
    db.universities.push(benUni);

    // Case 1: allowFileCopy = false -> NO uploaded files copied
    changeUniversity(adaUni, ADA, {
      action: "updateCourse",
      courseId: adaCourse.id,
      remixTerms: "credit",
      remixAllowFileCopy: false,
    });
    const noFilesResult = remixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      targetUniversityId: benUni.id,
      actorEmail: BEN,
      uploadDir: tmpUploadDir,
    });
    assert.equal(noFilesResult.copiedUploadFilenames.length, 0);
    assert.equal(noFilesResult.course.remixOrigin.filesCopied, false);
    assert.equal(noFilesResult.course.items[0].fileUrl, undefined);
    assert.equal(noFilesResult.course.items[0].fileName, undefined);
    assert.equal(noFilesResult.course.items[0].teacherAudio, undefined);
    assert.equal(
      noFilesResult.course.translations?.sw?.items?.[noFilesResult.course.items[0].id]
        ?.teacherAudio,
      undefined,
    );

    // Case 2: allowFileCopy = true -> files & variants copied as new private UploadRecords owned by the remix
    changeUniversity(adaUni, ADA, {
      action: "updateCourse",
      courseId: adaCourse.id,
      remixTerms: "credit",
      remixAllowFileCopy: true,
    });
    const withFilesResult = remixCourse(db, {
      sourceUniversityId: adaUni.id,
      sourceCourseId: adaCourse.id,
      targetUniversityId: benUni.id,
      actorEmail: BEN,
      uploadDir: tmpUploadDir,
    });
    const remix = withFilesResult.course;
    assert.equal(remix.remixOrigin.filesCopied, true);
    assert.ok(remix.items[0].fileUrl);
    assert.notEqual(remix.items[0].fileUrl, firstItem.fileUrl);
    assert.ok(remix.items[0].teacherAudio?.fileUrl);
    assert.notEqual(
      remix.items[0].teacherAudio.fileUrl,
      firstItem.teacherAudio.fileUrl,
    );
    const copiedTrAudioUrl =
      remix.translations?.sw?.items?.[remix.items[0].id]?.teacherAudio?.fileUrl;
    assert.ok(copiedTrAudioUrl);
    assert.notEqual(copiedTrAudioUrl, `/api/uploads/${origTrAudio}`);

    const copiedPdfName = extractUploadFilename(remix.items[0].fileUrl);
    const copiedPdfRecord = db.uploads[copiedPdfName];
    assert.ok(copiedPdfRecord);
    assert.equal(copiedPdfRecord.ownerEmail, BEN);
    assert.equal(copiedPdfRecord.scope, "course");
    assert.equal(copiedPdfRecord.universityId, benUni.id);
    assert.equal(copiedPdfRecord.courseId, remix.id);
    assert.equal(
      fs.readFileSync(path.join(tmpUploadDir, copiedPdfName), "utf8"),
      "PDF_BYTES_ORIGINAL",
    );

    // Derived variant was also copied and linked to the new remix upload record
    const copiedVariantName = copiedPdfRecord.variants?.transcript;
    assert.ok(copiedVariantName);
    assert.notEqual(copiedVariantName, origLightVariant);
    assert.equal(db.uploads[copiedVariantName].universityId, benUni.id);
    assert.equal(db.uploads[copiedVariantName].courseId, remix.id);
    assert.equal(db.uploads[copiedVariantName].originalFilename, copiedPdfName);
    assert.equal(
      fs.readFileSync(path.join(tmpUploadDir, copiedVariantName), "utf8"),
      "TRANSCRIPT_TEXT",
    );

    // Access control: Ben can access remix upload; Ada's enrolled learner CANNOT access Ben's private draft upload
    assert.equal(canAccessUpload(db, copiedPdfRecord, BEN), true);
    assert.equal(canAccessUpload(db, copiedPdfRecord, LEARNER), false);
    assert.equal(canAccessUpload(db, copiedPdfRecord, ADA), false);
    // Original learner still accesses Ada's original upload
    assert.equal(canAccessUpload(db, db.uploads[origFile], LEARNER), true);
  } finally {
    fs.rmSync(tmpUploadDir, { recursive: true, force: true });
  }
});

test("remixes use the new university's branding and keep translations that can be edited, removed, or added to", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: adaCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Green University",
    "Civic Geometry",
  );
  adaUni.logoUrl = "/api/uploads/ada-logo.png";
  adaUni.brandPrimary = "#174B41";
  adaUni.brandAccent = "#9B3318";

  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: adaCourse.id,
    remixTerms: "credit",
  });
  changeUniversity(adaUni, ADA, {
    action: "setTranslation",
    courseId: adaCourse.id,
    language: "es",
    courseTitle: "Geometría Cívica",
    items: {
      [adaCourse.items[0].id]: { title: "Lección 1" },
    },
  });
  changeUniversity(adaUni, ADA, {
    action: "setTranslation",
    courseId: adaCourse.id,
    language: "fr",
    courseTitle: "Géométrie Civique",
  });

  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben Indigo Academy",
    visibility: "public",
    collabMode: "solo",
  });
  benUni.brandingPass = { active: true, plan: "monthly" };
  benUni.logoUrl = "/api/uploads/ben-logo.png";
  benUni.brandPrimary = "#1E2D5A";
  benUni.brandAccent = "#7A2E62";
  db.universities.push(benUni);

  const { course: remix } = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: adaCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });

  // Branding comes strictly from the new university (Ben Indigo Academy), never Ada's
  const benView = universityView(benUni, BEN, true);
  assert.equal(benView.logoUrl, "/api/uploads/ben-logo.png");
  assert.equal(benView.brandPrimary, "#1E2D5A");
  assert.equal(benView.brandAccent, "#7A2E62");

  // Translations came with the remix
  assert.deepEqual(Object.keys(remix.translations ?? {}).sort(), ["es", "fr"]);

  // Edit existing translation (es)
  changeUniversity(benUni, BEN, {
    action: "setTranslation",
    courseId: remix.id,
    language: "es",
    courseTitle: "Geometría Cívica — Edición Local",
  });
  assert.equal(
    remix.translations.es.title,
    "Geometría Cívica — Edición Local",
  );
  // Original course's Spanish translation is untouched
  assert.equal(adaCourse.translations.es.title, "Geometría Cívica");

  // Remove existing translation (fr)
  changeUniversity(benUni, BEN, {
    action: "removeTranslation",
    courseId: remix.id,
    language: "fr",
  });
  assert.equal(remix.translations.fr, undefined);
  assert.equal(adaCourse.translations.fr.title, "Géométrie Civique");

  // Add a brand-new translation (sw)
  changeUniversity(benUni, BEN, {
    action: "setTranslation",
    courseId: remix.id,
    language: "sw",
    courseTitle: "Jiometria ya Jamii",
  });
  assert.equal(remix.translations.sw.title, "Jiometria ya Jamii");
  assert.equal(adaCourse.translations.sw, undefined);
});

test("not-for-sale terms prevent listing a remix (and its downstream remixes) as a paid course", () => {
  const db = makeFreshDb();
  const { uni: adaUni, course: ncCourse } = createPublishedCourse(
    db,
    ADA,
    "Ada Lovelace",
    "Ada Open College",
    "Open First Aid",
  );
  changeUniversity(adaUni, ADA, {
    action: "updateCourse",
    courseId: ncCourse.id,
    remixTerms: "credit-noncommercial",
  });

  // Also add a commercial-allowed course for contrast
  changeUniversity(adaUni, ADA, {
    action: "addCourse",
    courseTitle: "Open Typography",
    visibilityOverride: "inherit",
    remixTerms: "credit",
  });
  const commercialCourse = adaUni.courses[1];

  const benUni = createUniversity(BEN, "Ben Okafor", {
    name: "Ben School",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(benUni);

  const { course: ncRemix } = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: ncCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });
  const { course: commercialRemix } = remixCourse(db, {
    sourceUniversityId: adaUni.id,
    sourceCourseId: commercialCourse.id,
    targetUniversityId: benUni.id,
    actorEmail: BEN,
  });

  // Not-for-sale remix starts free and rejects paid listing
  assert.equal(isCourseNotForSale(ncRemix), true);
  assert.equal(ncRemix.listingType, "free");
  assert.throws(
    () =>
      changeUniversity(benUni, BEN, {
        action: "updateCourse",
        courseId: ncRemix.id,
        listingType: "paid",
        priceCents: 1500,
      }),
    (err) => err instanceof CourseError && err.status === 403,
  );
  assert.equal(ncRemix.listingType, "free");

  // Cannot launder not-for-sale remix into commercial "credit" remix terms
  assert.throws(
    () =>
      changeUniversity(benUni, BEN, {
        action: "updateCourse",
        courseId: ncRemix.id,
        remixTerms: "credit",
      }),
    (err) => err instanceof CourseError && err.status === 400,
  );

  // Can re-share with credit-noncommercial, and a 2nd-gen remix inherits not-for-sale
  changeUniversity(benUni, BEN, {
    action: "updateCourse",
    courseId: ncRemix.id,
    visibilityOverride: "inherit",
    remixTerms: "credit-noncommercial",
  });
  const caraUni = createUniversity(CARA, "Cara Mensah", {
    name: "Cara School",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(caraUni);

  const { course: secondGenNcRemix } = remixCourse(db, {
    sourceUniversityId: benUni.id,
    sourceCourseId: ncRemix.id,
    targetUniversityId: caraUni.id,
    actorEmail: CARA,
  });
  assert.equal(isCourseNotForSale(secondGenNcRemix), true);
  assert.throws(
    () =>
      changeUniversity(caraUni, CARA, {
        action: "updateCourse",
        courseId: secondGenNcRemix.id,
        listingType: "paid",
        priceDollars: "20",
      }),
    (err) => err instanceof CourseError && err.status === 403,
  );

  // Commercial-allowed remix CAN be listed as a paid course
  assert.equal(isCourseNotForSale(commercialRemix), false);
  changeUniversity(benUni, BEN, {
    action: "updateCourse",
    courseId: commercialRemix.id,
    listingType: "paid",
    priceCents: 2500,
    priceCurrency: "USD",
  });
  assert.equal(commercialRemix.listingType, "paid");
  assert.equal(commercialRemix.priceCents, 2500);
  const benView = universityView(benUni, BEN, true);
  const commercialView = benView.courses.find((c) => c.id === commercialRemix.id);
  assert.equal(commercialView.listingType, "paid");
  assert.equal(commercialView.priceCents, 2500);
});
