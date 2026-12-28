import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewLessonDiscussion,
  createDiscussionPost,
  DiscussionError,
  effectiveDiscussionVisibility,
  getLessonDiscussionThread,
  getOfflineDiscussionSnapshot,
  moderateDiscussionPost,
  reportDiscussionPost,
  setLearnerDiscussionPaused,
  setLessonThreadLocked,
  updateCourseDiscussionSettings,
} from "../src/lib/discussions.ts";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import { lockAllOfflineKeys, registerOfflineAccount } from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createStudentAccount, studentIdentifier } from "../src/lib/students.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function setupDiscussionScenario(db) {
  const teacher = "teacher@example.org";
  const classmate = "classmate@example.org";
  const uniOnlyMember = "unimember@example.org";
  const outsider = "outsider@example.org";

  db.accounts[teacher] = {
    email: teacher,
    name: "Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };

  const uni = createUniversity(teacher, "Teacher", {
    name: "Community School",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Intro Biology",
    visibilityOverride: "standalone",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "lecture", title: "Cell Structure" },
  });
  course.learners = [classmate];
  uni.learners = [uniOnlyMember];
  db.universities.push(uni);

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Zione",
    pin: "123456",
    studentId: "STU-4010",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const studentIdent = studentIdentifier(student);
  course.learners.push(studentIdent);

  return {
    teacher,
    classmate,
    uniOnlyMember,
    outsider,
    studentIdent,
    uni,
    course,
    item: course.items[0],
  };
}

test("class-only visibility isolates discussion, and courses with child student accounts can never be public", () => {
  const db = freshDb();
  const { teacher, classmate, uniOnlyMember, outsider, studentIdent, uni, course, item } =
    setupDiscussionScenario(db);

  // Courses with university-made student accounts default to class-only
  assert.equal(effectiveDiscussionVisibility(db, uni, course), "class");

  // Teacher CANNOT set visibility to "public" when child student accounts exist
  assert.throws(
    () =>
      updateCourseDiscussionSettings(db, {
        universityId: uni.id,
        courseId: course.id,
        visibility: "public",
        actorEmail: teacher,
      }),
    (err) => err instanceof DiscussionError && err.status === 400,
  );

  // Even if someone manually forces visibility="public" in stored data, effective visibility clamps away from public
  course.discussionSettings = { visibility: "public" };
  assert.equal(effectiveDiscussionVisibility(db, uni, course), "class");

  // Student and classmate can view and post; uniOnlyMember and outsider CANNOT
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: studentIdent,
    }),
    true,
  );
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: classmate,
    }),
    true,
  );
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: uniOnlyMember,
    }),
    false,
  );
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: outsider,
    }),
    false,
  );

  // Teacher can switch to "university" visibility so uniOnlyMember can read, while outsider still cannot
  updateCourseDiscussionSettings(db, {
    universityId: uni.id,
    courseId: course.id,
    visibility: "university",
    actorEmail: teacher,
  });
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: uniOnlyMember,
    }),
    true,
  );
  assert.equal(
    canViewLessonDiscussion(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      viewerEmail: outsider,
    }),
    false,
  );
});

test("children's safeguards block links/images by default, apply word filter, and expose display names only", () => {
  const db = freshDb();
  const { teacher, classmate, studentIdent, uni, course, item } =
    setupDiscussionScenario(db);

  updateCourseDiscussionSettings(db, {
    universityId: uni.id,
    courseId: course.id,
    visibility: "class",
    allowStudentLinks: false,
    allowStudentImages: false,
    blockedWords: ["spoiler", "rude"],
    actorEmail: teacher,
  });

  // Child student account cannot post links unless allowed
  assert.throws(
    () =>
      createDiscussionPost(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        body: "Check out https://external.example/page",
        authorEmail: studentIdent,
        authorDisplayName: "Zione",
      }),
    (err) => err instanceof DiscussionError && err.status === 400,
  );

  // Child student account cannot post images unless allowed
  assert.throws(
    () =>
      createDiscussionPost(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        body: "Look ![pic](https://example.org/a.png)",
        authorEmail: studentIdent,
        authorDisplayName: "Zione",
      }),
    (err) => err instanceof DiscussionError && err.status === 400,
  );

  // Word filter holds post for teacher review (hidden from classmates until approved)
  const held = createDiscussionPost(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    body: "Here is a spoiler about the lab!",
    authorEmail: studentIdent,
    authorDisplayName: "Zione",
  });
  assert.equal(held.status, "held");

  const peerThreadBefore = getLessonDiscussionThread(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  assert.equal(peerThreadBefore.posts.length, 0);

  // Teacher approves the held post -> classmate sees display name ONLY (no authorEmail!)
  moderateDiscussionPost(db, {
    postId: held.id,
    action: "approve",
    actorEmail: teacher,
  });
  const peerThreadAfter = getLessonDiscussionThread(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  assert.equal(peerThreadAfter.posts.length, 1);
  assert.equal(peerThreadAfter.posts[0].authorDisplayName, "Zione");
  assert.equal("authorEmail" in peerThreadAfter.posts[0], false);
  assert.equal(peerThreadAfter.posts[0].authorIdentForModeration, undefined);
});

test("moderation permissions, teacher answers, pinning, locking, pausing, and reporting work strictly", () => {
  const db = freshDb();
  const { teacher, classmate, studentIdent, uni, course, item } =
    setupDiscussionScenario(db);

  const studentPost = createDiscussionPost(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    body: "How does a cell membrane choose what passes through?",
    authorEmail: studentIdent,
    authorDisplayName: "Zione",
  });
  assert.equal(studentPost.isTeacherAnswer, false);

  const teacherReply = createDiscussionPost(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    parentPostId: studentPost.id,
    body: "Selective permeability lets small nonpolar molecules cross while transport proteins gate ions.",
    authorEmail: teacher,
    authorDisplayName: "Teacher",
  });
  assert.equal(teacherReply.isTeacherAnswer, true);

  // Learner CANNOT moderate or lock threads
  assert.throws(
    () =>
      moderateDiscussionPost(db, {
        postId: studentPost.id,
        action: "hide",
        actorEmail: classmate,
      }),
    (err) => err instanceof DiscussionError && err.status === 403,
  );
  assert.throws(
    () =>
      setLessonThreadLocked(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        locked: true,
        actorEmail: classmate,
      }),
    (err) => err instanceof DiscussionError && err.status === 403,
  );

  // Any member with read access can report a post -> reports visible ONLY to moderators
  reportDiscussionPost(db, {
    postId: studentPost.id,
    reason: "Off-topic question",
    reporterEmail: classmate,
  });
  const modThread = getLessonDiscussionThread(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: teacher,
  });
  assert.equal(
    modThread.posts.find((p) => p.id === studentPost.id)?.reportCount,
    1,
  );
  const learnerThread = getLessonDiscussionThread(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  assert.equal(
    learnerThread.posts.find((p) => p.id === studentPost.id)?.reports,
    undefined,
  );

  // Teacher pins helpful reply (pinned sorts first) and hides student post
  moderateDiscussionPost(db, {
    postId: teacherReply.id,
    action: "pin",
    actorEmail: teacher,
  });
  moderateDiscussionPost(db, {
    postId: studentPost.id,
    action: "hide",
    actorEmail: teacher,
  });
  const afterMod = getLessonDiscussionThread(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    viewerEmail: classmate,
  });
  assert.equal(afterMod.posts.length, 1);
  assert.equal(afterMod.posts[0].id, teacherReply.id);
  assert.equal(afterMod.posts[0].pinned, true);

  // Locking thread blocks learner posting
  setLessonThreadLocked(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    locked: true,
    actorEmail: teacher,
  });
  assert.throws(
    () =>
      createDiscussionPost(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        body: "Trying to post on locked thread",
        authorEmail: classmate,
        authorDisplayName: "Classmate",
      }),
    (err) => err instanceof DiscussionError && err.status === 403,
  );

  // Unlock thread, then pause learner -> paused learner cannot post
  setLessonThreadLocked(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    locked: false,
    actorEmail: teacher,
  });
  setLearnerDiscussionPaused(db, {
    universityId: uni.id,
    learnerEmail: classmate,
    paused: true,
    actorEmail: teacher,
  });
  assert.throws(
    () =>
      createDiscussionPost(db, {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        body: "Paused learner post",
        authorEmail: classmate,
        authorDisplayName: "Classmate",
      }),
    (err) => err instanceof DiscussionError && err.status === 403,
  );
});

test("offline discussion packages latest visible posts and queues new posts encrypted until reconnect", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const db = freshDb();
    const { teacher, studentIdent, uni, course, item } =
      setupDiscussionScenario(db);

    createDiscussionPost(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      body: "Welcome to this lesson thread!",
      authorEmail: teacher,
      authorDisplayName: "Teacher",
    });

    const snapshot = getOfflineDiscussionSnapshot(db, {
      universityId: uni.id,
      courseId: course.id,
      activeItemIds: new Set([item.id]),
      viewerEmail: studentIdent,
    });
    assert.equal(snapshot[item.id]?.length, 1);
    assert.equal(snapshot[item.id][0].isTeacherAnswer, true);
    assert.equal("authorEmail" in snapshot[item.id][0], false);

    // Queue a new post offline encrypted under student's device offline PIN
    const { key } = await registerOfflineAccount({
      email: studentIdent,
      displayName: "Zione",
      offlinePin: "baobab-tree-4010",
    });
    await enqueueSubmission(
      {
        kind: "discussion",
        ownerEmail: studentIdent,
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        postBody: "PRIVATE-OFFLINE-CLASS-QUESTION",
      },
      key,
    );

    const rawQueue = JSON.stringify(await idbGetAll("queue"));
    assert.equal(rawQueue.includes("PRIVATE-OFFLINE-CLASS-QUESTION"), false);

    const loaded = await loadSubmissionQueue(studentIdent, key);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].kind, "discussion");
    assert.equal(loaded[0].postBody, "PRIVATE-OFFLINE-CLASS-QUESTION");

    // On reconnect, flush posts it to /api/discussions and removes it from queue
    let postedBody = null;
    const flushed = await flushSubmissionQueue(
      studentIdent,
      async (url, init) => {
        assert.equal(String(url), "/api/discussions");
        postedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(JSON.stringify({ post: { id: "post-synced" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      },
      key,
    );
    assert.equal(flushed.sent, 1);
    assert.equal(flushed.remaining.length, 0);
    assert.equal(postedBody?.body, "PRIVATE-OFFLINE-CLASS-QUESTION");
    assert.equal(postedBody?.expectedOwnerEmail, studentIdent);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});
