import assert from "node:assert/strict";
import test from "node:test";
import { useMemoryIdbForTest } from "../src/lib/idb.ts";
import {
  lockAllOfflineKeys,
  registerOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  flushSubmissionQueue,
} from "../src/lib/offlineQueue.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";
import {
  canAccessUpload,
  extractUploadFilename,
  validateAssignmentAttachmentUrl,
  validateNgoProofUrl,
  validateUniversityLogoUrl,
  validateUploadRequest,
} from "../src/lib/uploads.ts";

function setupCourseDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  const teacher = "teacher@example.org";
  const learner = "learner@example.org";
  const stranger = "stranger@example.org";

  db.accounts[teacher] = {
    email: teacher,
    name: "Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
  db.accounts[learner] = {
    email: learner,
    name: "Learner",
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00Z",
  };
  db.accounts[stranger] = {
    email: stranger,
    name: "Stranger",
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00Z",
  };

  const uni = createUniversity(teacher, "Teacher", {
    name: "Science Uni",
    visibility: "public",
    collabMode: "solo",
  });
  uni.brandingPass = { active: true, plan: "monthly" };
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Chemistry",
    visibilityOverride: "university",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Biology",
    visibilityOverride: "university",
  });
  uni.learners = [learner];
  db.universities.push(uni);

  return {
    db,
    uni,
    chem: uni.courses[0],
    bio: uni.courses[1],
    teacher,
    learner,
    stranger,
  };
}

test("upload tag checks enforce university/course write, learner submission, and logo ownership", () => {
  const { db, uni, chem, teacher, learner, stranger } = setupCourseDb();

  // Stranger cannot upload to someone else's course
  const strangerCourse = validateUploadRequest(db, {
    uploaderEmail: stranger,
    rawScope: "course",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "application/pdf",
  });
  assert.equal(strangerCourse.ok, false);
  if (!strangerCourse.ok) assert.equal(strangerCourse.status, 403);

  // Enrolled learner cannot upload a course file in solo mode
  const learnerCourse = validateUploadRequest(db, {
    uploaderEmail: learner,
    rawScope: "course",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "application/pdf",
  });
  assert.equal(learnerCourse.ok, false);
  if (!learnerCourse.ok) assert.equal(learnerCourse.status, 403);

  // Teacher can upload a course file to their own course
  const teacherCourse = validateUploadRequest(db, {
    uploaderEmail: teacher,
    rawScope: "course",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "application/pdf",
  });
  assert.equal(teacherCourse.ok, true);

  // Unenrolled stranger cannot upload a submission for the course
  const strangerSub = validateUploadRequest(db, {
    uploaderEmail: stranger,
    rawScope: "submission",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "image/png",
  });
  assert.equal(strangerSub.ok, false);
  if (!strangerSub.ok) assert.equal(strangerSub.status, 403);

  // Enrolled learner CAN upload a submission for their course
  const learnerSub = validateUploadRequest(db, {
    uploaderEmail: learner,
    rawScope: "submission",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "image/png",
  });
  assert.equal(learnerSub.ok, true);

  // Logo upload requires owner + image MIME type
  const strangerLogo = validateUploadRequest(db, {
    uploaderEmail: stranger,
    rawScope: "logo",
    universityId: uni.id,
    mimeType: "image/png",
  });
  assert.equal(strangerLogo.ok, false);
  if (!strangerLogo.ok) assert.equal(strangerLogo.status, 403);

  const badLogoMime = validateUploadRequest(db, {
    uploaderEmail: teacher,
    rawScope: "logo",
    universityId: uni.id,
    mimeType: "application/pdf",
  });
  assert.equal(badLogoMime.ok, false);
  if (!badLogoMime.ok) assert.equal(badLogoMime.status, 400);

  const okLogo = validateUploadRequest(db, {
    uploaderEmail: teacher,
    rawScope: "logo",
    universityId: uni.id,
    mimeType: "image/png",
  });
  assert.equal(okLogo.ok, true);

  // NGO scope strips forged universityId/courseId
  const ngoCheck = validateUploadRequest(db, {
    uploaderEmail: stranger,
    rawScope: "ngo",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "application/pdf",
  });
  assert.equal(ngoCheck.ok, true);
  if (ngoCheck.ok) {
    assert.equal(ngoCheck.universityId, undefined);
    assert.equal(ngoCheck.courseId, undefined);
  }

  // Unknown scope rejected
  const badScope = validateUploadRequest(db, {
    uploaderEmail: teacher,
    rawScope: "admin",
    mimeType: "application/pdf",
  });
  assert.equal(badScope.ok, false);
});

test("NGO proof URL must belong to applicant's own NGO upload", () => {
  const { db, learner, stranger } = setupCourseDb();

  db.uploads["ngo-mine.pdf"] = {
    filename: "ngo-mine.pdf",
    ownerEmail: learner,
    scope: "ngo",
    mimeType: "application/pdf",
    size: 500,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["ngo-other.pdf"] = {
    filename: "ngo-other.pdf",
    ownerEmail: stranger,
    scope: "ngo",
    mimeType: "application/pdf",
    size: 500,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["course-file.pdf"] = {
    filename: "course-file.pdf",
    ownerEmail: learner,
    scope: "course",
    mimeType: "application/pdf",
    size: 500,
    createdAt: "2026-12-28T00:00:00Z",
  };

  assert.equal(
    validateNgoProofUrl(db, learner, "https://evil.example/proof.pdf").ok,
    false,
  );
  assert.equal(
    validateNgoProofUrl(db, learner, "/api/uploads/ngo-other.pdf").ok,
    false,
  );
  assert.equal(
    validateNgoProofUrl(db, learner, "/api/uploads/course-file.pdf").ok,
    false,
  );
  assert.equal(
    validateNgoProofUrl(db, learner, "/api/uploads/ngo-mine.pdf").ok,
    true,
  );
});

test("assignment attachment must be a submission upload by that learner for that course", () => {
  const { db, uni, chem, bio, learner, stranger } = setupCourseDb();

  db.uploads["sub-chem.png"] = {
    filename: "sub-chem.png",
    ownerEmail: learner,
    scope: "submission",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "image/png",
    size: 1200,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["sub-bio.png"] = {
    filename: "sub-bio.png",
    ownerEmail: learner,
    scope: "submission",
    universityId: uni.id,
    courseId: bio.id,
    mimeType: "image/png",
    size: 1200,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["sub-stranger.png"] = {
    filename: "sub-stranger.png",
    ownerEmail: stranger,
    scope: "submission",
    universityId: uni.id,
    courseId: chem.id,
    mimeType: "image/png",
    size: 1200,
    createdAt: "2026-12-28T00:00:00Z",
  };

  assert.equal(extractUploadFilename("/api/uploads/../secret.txt"), null);
  assert.equal(extractUploadFilename("https://example.org/file.pdf"), null);
  assert.equal(extractUploadFilename("/api/uploads/sub-chem.png?x=1"), null);

  // External link rejected
  assert.equal(
    validateAssignmentAttachmentUrl(
      db,
      learner,
      uni.id,
      chem.id,
      "https://example.org/hw.pdf",
    ).ok,
    false,
  );
  // Another user's upload rejected
  assert.equal(
    validateAssignmentAttachmentUrl(
      db,
      learner,
      uni.id,
      chem.id,
      "/api/uploads/sub-stranger.png",
    ).ok,
    false,
  );
  // Upload for a different course rejected
  assert.equal(
    validateAssignmentAttachmentUrl(
      db,
      learner,
      uni.id,
      chem.id,
      "/api/uploads/sub-bio.png",
    ).ok,
    false,
  );
  // Learner's own upload for the matching course accepted
  assert.equal(
    validateAssignmentAttachmentUrl(
      db,
      learner,
      uni.id,
      chem.id,
      "/api/uploads/sub-chem.png",
    ).ok,
    true,
  );
});

test("logo uploads are visible on public listings and private otherwise, and external links are rejected", () => {
  const { db, uni, teacher } = setupCourseDb();
  const logoRecord = {
    filename: "crest.png",
    ownerEmail: teacher,
    scope: "logo",
    universityId: uni.id,
    mimeType: "image/png",
    size: 800,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["crest.png"] = logoRecord;

  assert.equal(
    validateUniversityLogoUrl(db, uni.id, "https://example.org/logo.png").ok,
    false,
  );
  assert.equal(
    validateUniversityLogoUrl(db, uni.id, "/api/uploads/crest.png").ok,
    true,
  );
  // Public university logo is visible even to guests on Discover
  assert.equal(canAccessUpload(db, logoRecord, "", false), true);

  // Private university logo is hidden from guests and strangers, visible to owner
  uni.visibility = "private";
  assert.equal(canAccessUpload(db, logoRecord, "", false), false);
  assert.equal(
    canAccessUpload(db, logoRecord, "stranger@example.org", false),
    false,
  );
  assert.equal(canAccessUpload(db, logoRecord, teacher, false), true);
});

test("queued hand-in refused with 403 (not enrolled) is dropped and reported, while 401 stays queued", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const learner = "student:stu-777";
    const { key } = await registerOfflineAccount({
      email: learner,
      displayName: "Learner 777",
      offlinePin: "maple-creek-7777",
    });
    await enqueueSubmission(
      {
        ownerEmail: learner,
        universityId: "uni-1",
        courseId: "course-1",
        itemId: "item-1",
        answerText: "My essay",
      },
      key,
    );

    // 401 (signed out / wrong account) keeps the hand-in queued
    const unauth = await flushSubmissionQueue(
      learner,
      async () =>
        new Response(JSON.stringify({ error: "Sign in first." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      key,
    );
    assert.equal(unauth.sent, 0);
    assert.equal(unauth.remaining.length, 1);
    assert.equal(unauth.droppedErrors.length, 0);

    // 403 (not enrolled) removes from queue and reports the reason to the learner
    const refused = await flushSubmissionQueue(
      learner,
      async () =>
        new Response(
          JSON.stringify({
            error: "Enrol in this course before handing in work.",
            code: "NOT_ENROLLED",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
      key,
    );
    assert.equal(refused.sent, 0);
    assert.equal(refused.remaining.length, 0);
    assert.equal(refused.droppedErrors.length, 1);
    assert.match(refused.droppedErrors[0], /Enrol in this course/i);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});
