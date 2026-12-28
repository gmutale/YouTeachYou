import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { generateCertificatePdfBytes } from "../src/lib/certificatePdf.ts";
import {
  CertificateError,
  getVisibleCertificates,
  issueCertificate,
  lookupCertificateById,
  updateCertificateVerification,
} from "../src/lib/certificates.ts";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import {
  setLearnerDiscussionPaused,
  setLessonThreadLocked,
  updateCourseDiscussionSettings,
} from "../src/lib/discussions.ts";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import { buildLearningPathView } from "../src/lib/learningPaths.ts";
import {
  learningPathViewToOfflineSnapshot,
  offlineSnapshotToPathView,
} from "../src/lib/learningPathsShared.ts";
import {
  lockAllOfflineKeys,
  registerOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  flushSubmissionQueue,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";
import {
  loadOfflineTeachBackDrafts,
  queueOfflineTeachBackDraftForSend,
  saveOfflineTeachBackDraft,
} from "../src/lib/offlineTeachBacks.ts";
import { clearRateLimitsForTest } from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  studentIdentifier,
} from "../src/lib/students.ts";
import { createTeachBackTranslator } from "../src/lib/teachBackI18n.ts";
import {
  canViewTeachBack,
  createTeachBack,
  createTeachBackComment,
  effectiveTeachBackVisibility,
  getLessonTeachBacks,
  moderateTeachBack,
  moderateTeachBackComment,
  reportTeachBack,
  reportTeachBackComment,
  reviewTeachBack,
  TeachBackError,
  updateTeachBack,
  updateTeachBackTranslation,
} from "../src/lib/teachBacks.ts";
import { resolveTeachBackContent } from "../src/lib/teachBacksShared.ts";
import {
  changeUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canAccessUpload, validateUploadRequest } from "../src/lib/uploads.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function registerTeachBackUpload(
  db,
  { filename, ownerEmail, universityId, courseId, mimeType, size = 1024, dir },
) {
  db.uploads[filename] = {
    filename,
    ownerEmail: ownerEmail.toLowerCase(),
    scope: "teachback",
    universityId,
    courseId,
    mimeType,
    size,
    createdAt: "2026-12-20T00:00:00Z",
    variant: "original",
    processingStatus: "none",
  };
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, filename), Buffer.from("sample-media-bytes"));
  }
  return `/api/uploads/${encodeURIComponent(filename)}`;
}

function setupScenario(db) {
  const teacher = "teacher@example.org";
  const adultA = "ada@example.org";
  const classmate = "ben@example.org";
  const uniOnlyMember = "member@example.org";
  const outsider = "outsider@example.org";
  const admin = "admin@example.org";

  for (const [email, name, role] of [
    [teacher, "Dr. Teacher", "member"],
    [adultA, "Ada Learner", "member"],
    [classmate, "Ben Classmate", "member"],
    [uniOnlyMember, "Mina University", "member"],
    [outsider, "Ollie Outsider", "member"],
    [admin, "Site Admin", "admin"],
  ]) {
    db.accounts[email] = {
      email,
      name,
      status: "approved",
      role,
      publishingPaid: true,
      requestedAt: "2026-12-01T00:00:00Z",
    };
  }

  const uni = createUniversity(teacher, "Dr. Teacher", {
    name: "Open Field Academy",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Practical Optics",
    visibilityOverride: "standalone",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: {
      type: "reading",
      title: "Refraction and Lenses",
      notes: "Read how light bends across glass.",
      teachBackTask: {
        enabled: true,
        prompt: "Explain refraction using a glass of water and a pencil.",
      },
    },
  });
  course.learners = [adultA, classmate];
  uni.learners = [uniOnlyMember];
  db.universities.push(uni);

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Tandi",
    pin: "123456",
    studentId: "STU-5501",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const childIdent = studentIdentifier(student);
  course.learners.push(childIdent);

  return {
    teacher,
    adultA,
    classmate,
    uniOnlyMember,
    outsider,
    admin,
    student,
    childIdent,
    uni,
    course,
    item: course.items[0],
  };
}

test("visibility rules enforce class, university, and public boundaries for adult teach-backs", () => {
  const db = freshDb();
  const { teacher, adultA, classmate, uniOnlyMember, outsider, uni, course, item } =
    setupScenario(db);

  // Class-only teach-back
  const classTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Class-only lens notes",
    body: "Light bends toward the normal when entering glass.",
    visibility: "class",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(classTb.status, "published");
  assert.equal(canViewTeachBack(db, classTb, adultA), true);
  assert.equal(canViewTeachBack(db, classTb, classmate), true);
  assert.equal(canViewTeachBack(db, classTb, teacher), true);
  assert.equal(canViewTeachBack(db, classTb, uniOnlyMember), false);
  assert.equal(canViewTeachBack(db, classTb, outsider), false);
  assert.equal(canViewTeachBack(db, classTb, ""), false);

  // Whole-university teach-back
  const uniTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "University-wide lens guide",
    body: "Focal length depends on curvature.",
    visibility: "university",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(canViewTeachBack(db, uniTb, classmate), true);
  assert.equal(canViewTeachBack(db, uniTb, uniOnlyMember), true);
  assert.equal(canViewTeachBack(db, uniTb, outsider), false);
  assert.equal(canViewTeachBack(db, uniTb, ""), false);

  // Public teach-back on a public university
  const pubTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Public lens explainer",
    body: "Convex lenses converge parallel rays to a focus.",
    visibility: "public",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(canViewTeachBack(db, pubTb, outsider), true);
  assert.equal(canViewTeachBack(db, pubTb, ""), true);

  // If the university becomes private, public visibility no longer exposes to outsiders
  uni.visibility = "private";
  assert.equal(canViewTeachBack(db, pubTb, outsider), false);
  assert.equal(canViewTeachBack(db, pubTb, ""), false);
  assert.equal(canViewTeachBack(db, pubTb, teacher), true);
});

test("children's teach-backs require teacher approval before classmates see them and can never be public", () => {
  const db = freshDb();
  const { teacher, classmate, uniOnlyMember, outsider, childIdent, uni, course, item } =
    setupScenario(db);

  // Child CANNOT create a public teach-back
  assert.throws(
    () =>
      createTeachBack(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        title: "Public attempt",
        body: "Trying to publish publicly.",
        visibility: "public",
        authorEmail: childIdent,
        authorDisplayName: "Tandi",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  // Child creates a class-only teach-back -> starts pending-approval
  const childTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Pencil in water trick",
    body: "The pencil looks bent because water slows down light.",
    visibility: "class",
    authorEmail: childIdent,
    authorDisplayName: "Tandi",
  });
  assert.equal(childTb.requiresTeacherApproval, true);
  assert.equal(childTb.status, "pending-approval");

  // Author and teacher can see it; classmates, uni members, and outsiders CANNOT
  assert.equal(canViewTeachBack(db, childTb, childIdent), true);
  assert.equal(canViewTeachBack(db, childTb, teacher), true);
  assert.equal(canViewTeachBack(db, childTb, classmate), false);
  assert.equal(canViewTeachBack(db, childTb, uniOnlyMember), false);
  assert.equal(canViewTeachBack(db, childTb, outsider), false);

  const classmateViewBefore = getLessonTeachBacks(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  assert.equal(classmateViewBefore.teachBacks.length, 0);

  // Child CANNOT approve their own teach-back, and classmate CANNOT approve it
  assert.throws(
    () =>
      moderateTeachBack(db, {
        teachBackId: childTb.id,
        action: "approve",
        actorEmail: childIdent,
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );
  assert.throws(
    () =>
      moderateTeachBack(db, {
        teachBackId: childTb.id,
        action: "approve",
        actorEmail: classmate,
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );

  // Child CANNOT change visibility to public via update
  assert.throws(
    () =>
      updateTeachBack(db, {
        teachBackId: childTb.id,
        actorEmail: childIdent,
        visibility: "public",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  // Teacher approves -> now classmates can see it!
  moderateTeachBack(db, {
    teachBackId: childTb.id,
    action: "approve",
    actorEmail: teacher,
  });
  assert.equal(childTb.status, "published");
  assert.equal(canViewTeachBack(db, childTb, classmate), true);
  assert.equal(canViewTeachBack(db, childTb, outsider), false);

  // Defense-in-depth: even if stored data is manually mutated to "public", effective visibility clamps away from public
  childTb.visibility = "public";
  assert.equal(effectiveTeachBackVisibility(db, childTb), "class");
  assert.equal(canViewTeachBack(db, childTb, outsider), false);
  assert.equal(canViewTeachBack(db, childTb, ""), false);

  // Editing content by the child resets status to pending-approval until re-approved
  updateTeachBack(db, {
    teachBackId: childTb.id,
    actorEmail: childIdent,
    body: "Updated explanation of light bending in water.",
  });
  assert.equal(childTb.status, "pending-approval");
  assert.equal(canViewTeachBack(db, childTb, classmate), false);
});

test("photos, audio with mandatory transcript, optional task review flow, and translations work", () => {
  const db = freshDb();
  const { teacher, adultA, classmate, uni, course, item } = setupScenario(db);

  assert.equal(item.teachBackTask?.enabled, true);

  const photoUrls = [];
  for (let i = 1; i <= 5; i++) {
    photoUrls.push(
      registerTeachBackUpload(db, {
        filename: `tb-photo-${i}.jpg`,
        ownerEmail: adultA,
        universityId: uni.id,
        courseId: course.id,
        mimeType: "image/jpeg",
      }),
    );
  }
  const audioUrl = registerTeachBackUpload(db, {
    filename: "tb-voice.webm",
    ownerEmail: adultA,
    universityId: uni.id,
    courseId: course.id,
    mimeType: "audio/webm",
  });

  // Rejects >4 photos
  assert.throws(
    () =>
      createTeachBack(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        title: "Too many photos",
        body: "Five photos attached.",
        photos: photoUrls.map((u) => ({ fileUrl: u })),
        authorEmail: adultA,
        authorDisplayName: "Ada Learner",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  // Rejects audio WITHOUT a text summary/transcript
  assert.throws(
    () =>
      createTeachBack(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        title: "Missing transcript",
        body: "Listen to my explanation.",
        audio: { fileUrl: audioUrl, durationSeconds: 45 },
        audioTranscript: "   ",
        authorEmail: adultA,
        authorDisplayName: "Ada Learner",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  // Succeeds with 2 photos + audio + transcript; enters submitted review flow for optional task
  const tb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Refraction in a cup",
    body: "Place a pencil in water and view from the side.",
    language: "en",
    photos: [
      { fileUrl: photoUrls[0], altText: "Pencil in empty glass" },
      { fileUrl: photoUrls[1], altText: "Pencil appearing bent in water" },
    ],
    audio: { fileUrl: audioUrl, durationSeconds: 42 },
    audioTranscript: "Summary: light slows down in water so the pencil appears shifted.",
    visibility: "class",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(tb.photos.length, 2);
  assert.equal(tb.audio?.durationSeconds, 42);
  assert.equal(tb.submittedForReview, true);
  assert.equal(tb.reviewStatus, "submitted");

  // Classmate cannot review
  assert.throws(
    () =>
      reviewTeachBack(db, {
        teachBackId: tb.id,
        status: "reviewed",
        actorEmail: classmate,
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );

  // Teacher returns for changes -> learner edits & resubmits -> teacher marks reviewed
  reviewTeachBack(db, {
    teachBackId: tb.id,
    status: "returned",
    teacherComment: "Great start! Add one sentence about why light slows down.",
    actorEmail: teacher,
  });
  assert.equal(tb.reviewStatus, "returned");

  updateTeachBack(db, {
    teachBackId: tb.id,
    actorEmail: adultA,
    body: "Water has a higher refractive index than air, so light slows down and bends.",
    resubmit: true,
  });
  assert.equal(tb.reviewStatus, "submitted");

  reviewTeachBack(db, {
    teachBackId: tb.id,
    status: "reviewed",
    teacherComment: "Clear and accurate explanation!",
    actorEmail: teacher,
  });
  assert.equal(tb.reviewStatus, "reviewed");

  // Translations work on teach-backs and UI strings
  updateTeachBackTranslation(db, {
    teachBackId: tb.id,
    language: "es",
    title: "Refracción en un vaso",
    body: "El agua frena la luz y hace que el lápiz parezca doblado.",
    audioTranscript: "Resumen: la luz viaja más lento en el agua.",
    actorEmail: adultA,
  });
  const localized = resolveTeachBackContent(tb, "es-MX");
  assert.equal(localized.title, "Refracción en un vaso");
  assert.equal(localized.audioTranscript, "Resumen: la luz viaja más lento en el agua.");
  assert.equal(localized.isTranslated, true);

  const esTranslator = createTeachBackTranslator("es");
  assert.equal(esTranslator.t("visClass"), "Solo la clase");
  const swTranslator = createTeachBackTranslator("sw");
  assert.equal(swTranslator.t("approveButton"), "Idhinisha");
});

test("peer comments reuse discussion rules, reporting, moderation permissions, and display-name privacy", () => {
  const db = freshDb();
  const { teacher, adultA, classmate, outsider, admin, childIdent, student, uni, course, item } =
    setupScenario(db);

  // Configure course discussion word filter
  updateCourseDiscussionSettings(db, {
    universityId: uni.id,
    courseId: course.id,
    blockedWords: ["badword"],
    allowStudentLinks: false,
    allowStudentImages: false,
    actorEmail: teacher,
  });

  const tb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Lens focal point",
    body: "Parallel sunlight meets at the focal point.",
    visibility: "class",
    authorEmail: childIdent,
    authorDisplayName: "Tandi",
  });
  moderateTeachBack(db, {
    teachBackId: tb.id,
    action: "approve",
    actorEmail: teacher,
  });

  // Classmate can comment; outsider CANNOT
  const comment1 = createTeachBackComment(db, {
    teachBackId: tb.id,
    body: "This example helped me picture focal length!",
    authorEmail: classmate,
    authorDisplayName: "Ben Classmate",
  });
  assert.equal(comment1.status, "visible");
  assert.equal(comment1.isTeacherAnswer, false);

  assert.throws(
    () =>
      createTeachBackComment(db, {
        teachBackId: tb.id,
        body: "Outsider trying to comment",
        authorEmail: outsider,
        authorDisplayName: "Ollie",
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );

  // Child comment with link is blocked by reused discussion safeguards
  assert.throws(
    () =>
      createTeachBackComment(db, {
        teachBackId: tb.id,
        body: "See https://example.com for more",
        authorEmail: childIdent,
        authorDisplayName: "Tandi",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  // Word filter holds comment for teacher review
  const heldComment = createTeachBackComment(db, {
    teachBackId: tb.id,
    body: "That was a badword mistake",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(heldComment.status, "held");

  // Teacher comment is marked as isTeacherAnswer
  const teacherComment = createTeachBackComment(db, {
    teachBackId: tb.id,
    body: "Great job explaining this clearly!",
    authorEmail: teacher,
    authorDisplayName: "Dr. Teacher",
  });
  assert.equal(teacherComment.isTeacherAnswer, true);

  // Reporting works; learners cannot see reports or emails/student IDs
  reportTeachBack(db, {
    teachBackId: tb.id,
    reason: "Needs quick check",
    reporterEmail: classmate,
  });
  reportTeachBackComment(db, {
    commentId: comment1.id,
    reason: "Checking report flow",
    reporterEmail: adultA,
  });

  const learnerThread = getLessonTeachBacks(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  const serializedForLearner = JSON.stringify(learnerThread);
  assert.equal(serializedForLearner.includes(childIdent), false);
  assert.equal(serializedForLearner.includes(student.id), false);
  assert.equal(serializedForLearner.includes(adultA), false);
  assert.equal(serializedForLearner.includes(teacher), false);
  assert.equal(serializedForLearner.includes("Tandi"), true);
  assert.equal(learnerThread.teachBacks[0].reports, undefined);
  assert.equal(learnerThread.teachBacks[0].authorIdentForModeration, undefined);

  // Non-moderator cannot hide a comment or teach-back
  assert.throws(
    () =>
      moderateTeachBackComment(db, {
        commentId: comment1.id,
        action: "hide",
        actorEmail: classmate,
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );
  assert.throws(
    () =>
      moderateTeachBack(db, {
        teachBackId: tb.id,
        action: "hide",
        actorEmail: classmate,
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );

  // Teacher can hide comment, pin teacher reply, and hide teach-back; platform admin can restore/hide
  moderateTeachBackComment(db, {
    commentId: comment1.id,
    action: "hide",
    actorEmail: teacher,
  });
  assert.equal(comment1.status, "hidden");
  moderateTeachBackComment(db, {
    commentId: teacherComment.id,
    action: "pin",
    actorEmail: teacher,
  });
  assert.equal(teacherComment.pinned, true);

  // Locked lesson discussion thread blocks new comments by learners
  setLessonThreadLocked(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    locked: true,
    actorEmail: teacher,
  });
  assert.throws(
    () =>
      createTeachBackComment(db, {
        teachBackId: tb.id,
        body: "Locked out comment",
        authorEmail: classmate,
        authorDisplayName: "Ben Classmate",
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );
  setLessonThreadLocked(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    locked: false,
    actorEmail: teacher,
  });

  // Pausing learner via discussions blocks them in teach-backs too
  setLearnerDiscussionPaused(db, {
    universityId: uni.id,
    learnerEmail: classmate,
    paused: true,
    actorEmail: teacher,
  });
  assert.throws(
    () =>
      createTeachBackComment(db, {
        teachBackId: tb.id,
        body: "Paused learner comment",
        authorEmail: classmate,
        authorDisplayName: "Ben Classmate",
      }),
    (err) => err instanceof TeachBackError && err.status === 403,
  );

  // Admin can hide the teach-back -> hidden from classmates immediately
  moderateTeachBack(db, {
    teachBackId: tb.id,
    action: "hide",
    actorEmail: admin,
    actorIsAdmin: true,
  });
  assert.equal(tb.status, "hidden");
  assert.equal(canViewTeachBack(db, tb, classmate), false);
  assert.equal(canViewTeachBack(db, tb, teacher), true);

  // Identity migration updates teach-backs and comments when student upgrades to email
  adminConfirmStudentEmail(db, uni.id, student.id, "tandi@example.org");
  assert.equal(tb.authorEmail, "tandi@example.org");
});

test("upload access checks strictly gate teach-back photos and audio by approval, hiding, and visibility", () => {
  const db = freshDb();
  const { teacher, adultA, classmate, uniOnlyMember, outsider, childIdent, uni, course, item } =
    setupScenario(db);

  // Upload validation accepts normalized MediaRecorder MIME types and rejects PDFs / unenrolled users
  const okAudio = validateUploadRequest(db, {
    uploaderEmail: childIdent,
    rawScope: "teachback",
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    mimeType: "audio/webm;codecs=opus",
  });
  assert.equal(okAudio.ok, true);

  const badPdf = validateUploadRequest(db, {
    uploaderEmail: adultA,
    rawScope: "teachback",
    universityId: uni.id,
    courseId: course.id,
    mimeType: "application/pdf",
  });
  assert.equal(badPdf.ok, false);

  const unenrolled = validateUploadRequest(db, {
    uploaderEmail: outsider,
    rawScope: "teachback",
    universityId: uni.id,
    courseId: course.id,
    mimeType: "image/jpeg",
  });
  assert.equal(unenrolled.ok, false);
  if (!unenrolled.ok) assert.equal(unenrolled.status, 403);

  // Child uploads a photo and audio and attaches to a pending-approval teach-back
  const childPhotoUrl = registerTeachBackUpload(db, {
    filename: "child-lens.jpg",
    ownerEmail: childIdent,
    universityId: uni.id,
    courseId: course.id,
    mimeType: "image/jpeg",
  });
  const childAudioUrl = registerTeachBackUpload(db, {
    filename: "child-voice.webm",
    ownerEmail: childIdent,
    universityId: uni.id,
    courseId: course.id,
    mimeType: "audio/webm",
  });

  // Another learner CANNOT attach child's upload to their own teach-back
  assert.throws(
    () =>
      createTeachBack(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        title: "Stolen photo attempt",
        body: "Trying to attach someone else's upload.",
        photos: [{ fileUrl: childPhotoUrl }],
        authorEmail: adultA,
        authorDisplayName: "Ada Learner",
      }),
    (err) => err instanceof TeachBackError && err.status === 400,
  );

  const childTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Child experiment",
    body: "With photo and voice.",
    photos: [{ fileUrl: childPhotoUrl }],
    audio: { fileUrl: childAudioUrl, durationSeconds: 20 },
    audioTranscript: "I shone a torch through a magnifying glass.",
    visibility: "class",
    authorEmail: childIdent,
    authorDisplayName: "Tandi",
  });

  const photoRecord = db.uploads["child-lens.jpg"];
  const audioRecord = db.uploads["child-voice.webm"];

  // Pending approval: owner and teacher CAN access; classmate and outsider CANNOT!
  assert.equal(canAccessUpload(db, photoRecord, childIdent), true);
  assert.equal(canAccessUpload(db, photoRecord, teacher), true);
  assert.equal(canAccessUpload(db, photoRecord, classmate), false);
  assert.equal(canAccessUpload(db, audioRecord, classmate), false);
  assert.equal(canAccessUpload(db, photoRecord, outsider), false);

  // After teacher approves: classmate CAN access; university-only member & outsider still CANNOT!
  moderateTeachBack(db, {
    teachBackId: childTb.id,
    action: "approve",
    actorEmail: teacher,
  });
  assert.equal(canAccessUpload(db, photoRecord, classmate), true);
  assert.equal(canAccessUpload(db, audioRecord, classmate), true);
  assert.equal(canAccessUpload(db, photoRecord, uniOnlyMember), false);
  assert.equal(canAccessUpload(db, photoRecord, outsider), false);

  // After teacher hides the teach-back: classmate access to media is immediately revoked!
  moderateTeachBack(db, {
    teachBackId: childTb.id,
    action: "hide",
    actorEmail: teacher,
  });
  assert.equal(canAccessUpload(db, photoRecord, classmate), false);
  assert.equal(canAccessUpload(db, audioRecord, classmate), false);
  assert.equal(canAccessUpload(db, photoRecord, teacher), true);

  // Adult public teach-back upload is accessible publicly on a public university
  const pubPhotoUrl = registerTeachBackUpload(db, {
    filename: "public-lens.png",
    ownerEmail: adultA,
    universityId: uni.id,
    courseId: course.id,
    mimeType: "image/png",
  });
  createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Public diagram",
    body: "Open diagram.",
    photos: [{ fileUrl: pubPhotoUrl }],
    visibility: "public",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(canAccessUpload(db, db.uploads["public-lens.png"], ""), true);
  assert.equal(
    canAccessUpload(db, db.uploads["public-lens.png"], outsider),
    true,
  );
});

test("opt-in certificate and learning path credit default off and respect publishing and child rules", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { teacher, adultA, childIdent, uni, course, item } = setupScenario(db);

  uni.progressSharing = {
    [adultA]: { teacherRequested: true, learnerApproved: true },
    [childIdent]: { teacherRequested: true, learnerApproved: true },
  };
  uni.progress = {
    [adultA]: [item.id],
    [childIdent]: [item.id],
  };

  // Adult creates a published teach-back — credit defaults OFF!
  const adultTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "How Convex Lenses Focus Light",
    body: "Step by step lens guide.",
    visibility: "class",
    authorEmail: adultA,
    authorDisplayName: "Ada Learner",
  });
  assert.equal(adultTb.creditOnCertificate, false);
  assert.equal(adultTb.creditOnLearningPath, false);

  const adultCert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: adultA,
    summary: "Completed all optics readings and experiments.",
    actorEmail: teacher,
    actorName: "Dr. Teacher",
  });
  assert.equal(adultCert.showTeachBacks, false);
  assert.equal(adultCert.publicFields.teachBacks, false);
  assert.equal(adultCert.creditedTeachBacks?.length, 0);

  // PDF does NOT include teach-backs while credit is off
  const pdfBefore = Buffer.from(generateCertificatePdfBytes(adultCert)).toString(
    "latin1",
  );
  assert.equal(pdfBefore.includes("How Convex Lenses Focus Light"), false);

  // Learner opts in to show their teach-back on their certificate and learning path
  updateTeachBack(db, {
    teachBackId: adultTb.id,
    actorEmail: adultA,
    creditOnCertificate: true,
    creditOnLearningPath: true,
  });
  const hydratedCerts = getVisibleCertificates(db, { viewerEmail: adultA });
  assert.equal(hydratedCerts[0].creditedTeachBacks?.length, 1);
  assert.equal(
    hydratedCerts[0].creditedTeachBacks?.[0].title,
    "How Convex Lenses Focus Light",
  );

  // PDF now includes the credited teach-back title
  const pdfAfter = Buffer.from(
    generateCertificatePdfBytes(hydratedCerts[0]),
  ).toString("latin1");
  assert.equal(pdfAfter.includes("How Convex Lenses Focus Light"), true);

  // Public verification does NOT expose teach-backs until learner explicitly enables publicFields.teachBacks
  const headers = new Headers({ "x-forwarded-for": "198.51.100.88" });
  updateCertificateVerification(db, {
    certificateId: adultCert.id,
    actorEmail: adultA,
    publicVerificationEnabled: true,
  });
  const verifyWithoutTb = lookupCertificateById(db, {
    certificateId: adultCert.id,
    headers,
  });
  assert.equal(verifyWithoutTb.status, "valid");
  if (verifyWithoutTb.status === "valid") {
    assert.equal(verifyWithoutTb.fields.teachBacks, undefined);
  }

  // Enabling publicFields.teachBacks exposes the credited published teach-back title
  updateCertificateVerification(db, {
    certificateId: adultCert.id,
    actorEmail: adultA,
    publicFields: { teachBacks: true },
  });
  const verifyWithTb = lookupCertificateById(db, {
    certificateId: adultCert.id,
    headers,
  });
  assert.equal(verifyWithTb.status, "valid");
  if (verifyWithTb.status === "valid") {
    assert.equal(verifyWithTb.fields.teachBacks?.length, 1);
    assert.equal(
      verifyWithTb.fields.teachBacks?.[0].title,
      "How Convex Lenses Focus Light",
    );
  }

  // Learning path credit appears on buildLearningPathView and offline path snapshot
  const goal = {
    id: "goal-optics",
    ownerEmail: adultA,
    title: "Master Optics",
    description: "Learn optics from scratch.",
    discipline: "Physics",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: [{ id: "step-1", universityId: uni.id, courseId: course.id }],
    createdAt: "2026-12-20T00:00:00Z",
  };
  db.goals.push(goal);
  const pathView = buildLearningPathView(db, goal, adultA);
  assert.equal(pathView.steps[0].creditedTeachBacks?.length, 1);
  assert.equal(
    pathView.steps[0].creditedTeachBacks?.[0].title,
    "How Convex Lenses Focus Light",
  );
  const roundTripped = offlineSnapshotToPathView(
    learningPathViewToOfflineSnapshot(pathView),
  );
  assert.equal(roundTripped.steps[0].creditedTeachBacks?.length, 1);

  // If teacher hides the teach-back, it immediately disappears from certificate & learning path
  moderateTeachBack(db, {
    teachBackId: adultTb.id,
    action: "hide",
    actorEmail: teacher,
  });
  assert.equal(
    getVisibleCertificates(db, { viewerEmail: adultA })[0].creditedTeachBacks
      ?.length,
    0,
  );
  assert.equal(
    buildLearningPathView(db, goal, adultA).steps[0].creditedTeachBacks,
    undefined,
  );

  // Child account: pending teach-back is NOT credited even if opted in; once approved,
  // learner can list it on their OWN certificate, but it can NEVER be made public on /verify!
  const childTb = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "My Glass Prism Lesson",
    body: "White light splits into colours.",
    visibility: "class",
    creditOnCertificate: true,
    authorEmail: childIdent,
    authorDisplayName: "Tandi",
  });
  const childCert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: childIdent,
    summary: "Completed optics module.",
    actorEmail: teacher,
    actorName: "Dr. Teacher",
  });
  // Still pending approval -> 0 credited
  assert.equal(childCert.creditedTeachBacks?.length, 0);

  // Approve -> credited on child's own certificate
  moderateTeachBack(db, {
    teachBackId: childTb.id,
    action: "approve",
    actorEmail: teacher,
  });
  const childCertsAfter = getVisibleCertificates(db, {
    viewerEmail: childIdent,
  });
  assert.equal(childCertsAfter[0].creditedTeachBacks?.length, 1);

  // Even the university CANNOT enable publicFields.teachBacks for a university-made student certificate!
  assert.throws(
    () =>
      updateCertificateVerification(db, {
        certificateId: childCert.id,
        actorEmail: teacher,
        publicVerificationEnabled: true,
        publicFields: { teachBacks: true },
      }),
    (err) => err instanceof CertificateError && err.status === 400,
  );
});

test("offline drafts encrypt per-account, queue uploads photo + audio on reconnect, and course downloads include only published visible teach-backs", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();

  const db = freshDb();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-tb-"));
  try {
    const { teacher, adultA, classmate, childIdent, uni, course, item } =
      setupScenario(db);

    const { key: keyA } = await registerOfflineAccount({
      email: adultA,
      displayName: "Ada Learner",
      offlinePin: "offline-pass-ada-1234",
    });
    const { key: keyB } = await registerOfflineAccount({
      email: classmate,
      displayName: "Ben Classmate",
      offlinePin: "offline-pass-ben-5678",
    });

    // 1. Save an encrypted offline draft with text, a photo Blob, and an audio Blob
    const photoBlob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: "image/jpeg",
    });
    const audioBlob = new Blob([new Uint8Array([5, 6, 7, 8])], {
      type: "audio/webm",
    });

    const savedDraft = await saveOfflineTeachBackDraft(
      {
        ownerEmail: adultA,
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        title: "Offline Prism Walkthrough",
        body: "Recorded offline without internet.",
        photos: [
          {
            fileName: "prism.jpg",
            altText: "Light splitting through prism",
            file: photoBlob,
          },
        ],
        audio: {
          fileName: "prism-voice.webm",
          file: audioBlob,
          durationSeconds: 35,
        },
        audioTranscript: "White light splits into a rainbow in a glass prism.",
        visibility: "class",
        submitForReview: true,
        creditOnCertificate: false,
        creditOnLearningPath: false,
      },
      keyA,
    );

    // Raw IndexedDB record is encrypted — plaintext title/body/transcript do NOT appear
    const rawDrafts = await idbGetAll("teachbacks");
    assert.equal(rawDrafts.length, 1);
    const rawJson = JSON.stringify(rawDrafts[0]);
    assert.equal(rawJson.includes("Offline Prism Walkthrough"), false);
    assert.equal(rawJson.includes("rainbow"), false);

    // Another account on the same shared device CANNOT read Ada's draft
    const benDrafts = await loadOfflineTeachBackDrafts(classmate, keyB);
    assert.equal(benDrafts.length, 0);

    // Ada can read back her draft including photo & audio Blobs
    const adaDrafts = await loadOfflineTeachBackDrafts(adultA, keyA);
    assert.equal(adaDrafts.length, 1);
    assert.equal(adaDrafts[0].title, "Offline Prism Walkthrough");
    assert.equal(adaDrafts[0].photos[0].file?.size, 4);
    assert.equal(adaDrafts[0].audio?.file?.size, 4);

    // 2. Move draft to outbound queue and reconnect -> uploads photo + audio + creates teach-back
    await queueOfflineTeachBackDraftForSend(savedDraft, keyA);
    assert.equal((await loadOfflineTeachBackDrafts(adultA, keyA)).length, 0);
    assert.equal((await loadSubmissionQueue(adultA, keyA)).length, 1);

    const calls = [];
    const mockFetch = async (url, init) => {
      if (url === "/api/uploads") {
        const fd = init.body;
        const scope = fd.get("scope");
        const file = fd.get("file");
        const expected = fd.get("expectedOwnerEmail");
        assert.equal(scope, "teachback");
        assert.equal(expected, adultA);
        const storedName = `up-${calls.length}-${file.name}`;
        calls.push({ url, scope, fileName: file.name });
        const uploadedUrl = registerTeachBackUpload(db, {
          filename: storedName,
          ownerEmail: adultA,
          universityId: uni.id,
          courseId: course.id,
          mimeType: file.type || "image/jpeg",
          dir: tmpDir,
        });
        return new Response(JSON.stringify({ url: uploadedUrl }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/teach-backs") {
        const payload = JSON.parse(init.body);
        assert.equal(payload.expectedOwnerEmail, adultA);
        calls.push({ url, payload });
        const created = createTeachBack(db, {
          universityId: payload.universityId,
          courseId: payload.courseId,
          itemId: payload.itemId,
          title: payload.title,
          body: payload.body,
          photos: payload.photos,
          audio: payload.audio,
          audioTranscript: payload.audioTranscript,
          visibility: payload.visibility,
          submitForReview: payload.submitForReview,
          creditOnCertificate: payload.creditOnCertificate,
          creditOnLearningPath: payload.creditOnLearningPath,
          authorEmail: adultA,
          authorDisplayName: "Ada Learner",
        });
        return new Response(JSON.stringify({ teachBack: created }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
      });
    };

    const flushRes = await flushSubmissionQueue(adultA, mockFetch, keyA);
    assert.equal(flushRes.sent, 1);
    assert.equal(flushRes.remaining.length, 0);
    assert.equal(flushRes.droppedErrors.length, 0);
    assert.equal(calls.length, 3); // 1 photo upload + 1 audio upload + 1 teach-back POST

    // Also create a pending-approval child teach-back and a hidden teach-back to verify exclusion from course downloads
    createTeachBack(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      title: "Unapproved Child Draft",
      body: "Must NOT appear in classmate offline download.",
      visibility: "class",
      authorEmail: childIdent,
      authorDisplayName: "Tandi",
    });
    const hiddenTb = createTeachBack(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      title: "Hidden Lesson",
      body: "Must NOT appear in offline download.",
      visibility: "class",
      authorEmail: adultA,
      authorDisplayName: "Ada Learner",
    });
    moderateTeachBack(db, {
      teachBackId: hiddenTb.id,
      action: "hide",
      actorEmail: teacher,
    });

    // 3. Build offline course download for classmate Ben
    const view = universityView(uni, classmate, true);
    const viewCourse = view.courses.find((c) => c.id === course.id);
    const pkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse,
      viewerEmail: classmate,
      uploadDir: tmpDir,
    });

    const itemTeachBacks = pkg.teachBacks?.[item.id] ?? [];
    assert.equal(itemTeachBacks.length, 1);
    assert.equal(itemTeachBacks[0].title, "Offline Prism Walkthrough");
    assert.equal(itemTeachBacks[0].authorDisplayName, "Ada Learner");
    assert.equal(itemTeachBacks[0].photos.length, 1);
    assert.ok(itemTeachBacks[0].photos[0].dataUrl.startsWith("data:image/jpeg;base64,"));
    assert.ok(itemTeachBacks[0].audio?.dataUrl.startsWith("data:audio/webm;base64,"));
    assert.equal(
      itemTeachBacks[0].audioTranscript,
      "White light splits into a rainbow in a glass prism.",
    );

    // Verify no emails, student IDs, pending child teach-backs, or hidden teach-backs leaked into package
    const pkgJson = JSON.stringify(pkg);
    assert.equal(pkgJson.includes("Unapproved Child Draft"), false);
    assert.equal(pkgJson.includes("Hidden Lesson"), false);
    assert.equal(pkgJson.includes(adultA), false);
    assert.equal(pkgJson.includes(childIdent), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    useMemoryIdbForTest(false);
    lockAllOfflineKeys();
  }
});
