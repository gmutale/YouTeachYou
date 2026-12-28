import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  migrateLegacyUploads,
  removeDemoContent,
} from "../src/lib/migrations.ts";
import {
  SEED_AUTHOR_IDS,
  SEED_GOAL_IDS,
  SEED_STREAM_IDS,
  SEED_UNIVERSITY_IDS,
} from "../scripts/migrations-core.mjs";
import {
  INITIAL_DB,
  SEED_AUTHORS,
  SEED_GOALS,
  SEED_STREAMS,
  SEED_UNIVERSITIES,
} from "../src/lib/seed.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";
import { canAccessUpload } from "../src/lib/uploads.ts";

test("migrateLegacyUploads backfills missing records so old course files open for the right people", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-mig-"));
  try {
    fs.writeFileSync(path.join(tmpDir, "old-notes.pdf"), "PDFBYTES");
    fs.writeFileSync(path.join(tmpDir, "old-logo.png"), "PNGBYTES");
    fs.writeFileSync(path.join(tmpDir, "old-sub.jpg"), "JPGBYTES");

    const db = JSON.parse(JSON.stringify(INITIAL_DB));
    const teacher = "realteacher@example.org";
    const learner = "reallearner@example.org";
    const stranger = "stranger@example.org";

    db.accounts[teacher] = {
      email: teacher,
      name: "Real Teacher",
      status: "approved",
      role: "member",
      publishingPaid: true,
      requestedAt: "2026-12-01T00:00:00Z",
    };

    const uni = createUniversity(teacher, "Real Teacher", {
      name: "Legacy Uni",
      visibility: "public",
      collabMode: "solo",
    });
    uni.logoUrl = "/api/uploads/old-logo.png";
    uni.learners = [learner];
    changeUniversity(uni, teacher, {
      action: "addCourse",
      courseTitle: "Legacy Course",
      visibilityOverride: "university",
    });
    const course = uni.courses[0];
    course.items.push({
      id: "itm-old",
      type: "reading",
      title: "Old Handout",
      fileUrl: "/api/uploads/old-notes.pdf",
      fileName: "old-notes.pdf",
      completed: false,
      addedAt: "2026-12-10T00:00:00Z",
    });
    db.universities.push(uni);
    db.submissions.push({
      id: "sub-old",
      universityId: uni.id,
      courseId: course.id,
      itemId: "itm-old",
      learnerEmail: learner,
      learnerName: "Real Learner",
      attachmentUrl: "/api/uploads/old-sub.jpg",
      attachmentName: "old-sub.jpg",
      status: "submitted",
      createdAt: "2026-12-11T00:00:00Z",
    });

    // Before migration, old files have no db.uploads record and return false (403) to everyone.
    assert.equal(canAccessUpload(db, db.uploads["old-notes.pdf"], learner, false), false);
    assert.equal(canAccessUpload(db, db.uploads["old-notes.pdf"], teacher, false), false);

    const first = migrateLegacyUploads(db, tmpDir);
    assert.equal(first.added, 3);
    assert.equal(first.byScope.course, 1);
    assert.equal(first.byScope.logo, 1);
    assert.equal(first.byScope.submission, 1);

    // After migration, course file opens for teacher & enrolled learner, not stranger.
    assert.equal(db.uploads["old-notes.pdf"].mimeType, "application/pdf");
    assert.equal(db.uploads["old-notes.pdf"].size, 8);
    assert.equal(canAccessUpload(db, db.uploads["old-notes.pdf"], teacher, false), true);
    assert.equal(canAccessUpload(db, db.uploads["old-notes.pdf"], learner, false), true);
    assert.equal(canAccessUpload(db, db.uploads["old-notes.pdf"], stranger, false), false);

    // Logo opens for public visitors; submission opens for learner & teacher, not stranger.
    assert.equal(canAccessUpload(db, db.uploads["old-logo.png"], "", false), true);
    assert.equal(canAccessUpload(db, db.uploads["old-sub.jpg"], learner, false), true);
    assert.equal(canAccessUpload(db, db.uploads["old-sub.jpg"], teacher, false), true);
    assert.equal(canAccessUpload(db, db.uploads["old-sub.jpg"], stranger, false), false);

    // Re-running migration is idempotent and does not duplicate or overwrite.
    const second = migrateLegacyUploads(db, tmpDir);
    assert.equal(second.added, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("removeDemoContent strips seeded demo data while preserving real production data", () => {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));

  // Add real user data alongside seeded demo records
  const realOwner = "founder@realcollege.org";
  db.accounts[realOwner] = {
    email: realOwner,
    name: "Real Founder",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-20T00:00:00Z",
  };
  const realUni = createUniversity(realOwner, "Real Founder", {
    name: "Real Community College",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(realUni);
  db.authors.push({
    id: "auth-real",
    name: "Real Lecturer",
    handle: "@real",
    bio: "Teaches practical engineering.",
    disciplines: ["Engineering"],
    lectureCount: 2,
    followerCount: 10,
  });
  db.streams.push({
    id: "str-real-1",
    title: "Real Lecture",
    ownerEmail: realOwner,
    visibility: "public",
    authorId: "auth-real",
    authorName: "Real Lecturer",
    authorHandle: "@real",
    topic: "Engineering",
    discipline: "Engineering",
    mode: "recorded",
    durationMinutes: 45,
    viewersCount: 5,
    description: "Real lecture description.",
    syllabusPoints: [],
    streamNotes: [],
    createdAt: "2026-12-21T00:00:00Z",
  });
  db.goals.push({
    id: "goal-real-1",
    ownerEmail: realOwner,
    title: "Real Study Goal",
    description: "Keep going",
    discipline: "Engineering",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    createdAt: "2026-12-21T00:00:00Z",
  });
  db.preferences[realOwner] = {
    email: realOwner,
    trackedTopics: ["Engineering"],
    trackedAuthorIds: ["auth-elena", "auth-real"],
    activeUniversityId: "uni-public-commons",
  };

  const summary = removeDemoContent(db);
  assert.equal(summary.removedUniversities, 2);
  assert.equal(summary.removedAuthors, 6);
  assert.equal(summary.removedStreams, 8);
  assert.equal(summary.removedGoals, 3);
  assert.equal(summary.removedDemoAccounts, 3);

  // Real data is completely intact, including the real admin account
  assert.deepEqual(
    db.universities.map((u) => u.id),
    [realUni.id],
  );
  assert.deepEqual(
    db.authors.map((a) => a.id),
    ["auth-real"],
  );
  assert.deepEqual(
    db.streams.map((s) => s.id),
    ["str-real-1"],
  );
  assert.deepEqual(
    db.goals.map((g) => g.id),
    ["goal-real-1"],
  );
  assert.ok(db.accounts["gmutale@gmail.com"]);
  assert.ok(db.accounts[realOwner]);
  assert.equal(db.accounts["scholar@youteachyou.edu"], undefined);

  // Real user's preferences have dangling demo IDs cleaned up
  assert.deepEqual(db.preferences[realOwner].trackedAuthorIds, ["auth-real"]);
  assert.equal(db.preferences[realOwner].activeUniversityId, realUni.id);

  // Second run is a no-op
  const repeat = removeDemoContent(db);
  assert.equal(repeat.removedUniversities, 0);
  assert.equal(repeat.removedAuthors, 0);
  assert.equal(repeat.removedStreams, 0);
  assert.equal(repeat.removedGoals, 0);
});

test("pure-JS CLI migration core stays in sync with seeded IDs", () => {
  assert.deepEqual(
    [...SEED_UNIVERSITY_IDS].sort(),
    SEED_UNIVERSITIES.map((u) => u.id).sort(),
  );
  assert.deepEqual(
    [...SEED_AUTHOR_IDS].sort(),
    SEED_AUTHORS.map((a) => a.id).sort(),
  );
  assert.deepEqual(
    [...SEED_STREAM_IDS].sort(),
    SEED_STREAMS.map((s) => s.id).sort(),
  );
  assert.deepEqual(
    [...SEED_GOAL_IDS].sort(),
    SEED_GOALS.map((g) => g.id).sort(),
  );
});
