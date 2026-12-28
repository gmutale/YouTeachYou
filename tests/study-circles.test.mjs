import assert from "node:assert/strict";
import test from "node:test";
import {
  createCircleTranslator,
  resolveCircleLanguage,
} from "../src/lib/circleI18n.ts";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import {
  setLearnerDiscussionPaused,
  updateCourseDiscussionSettings,
} from "../src/lib/discussions.ts";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import {
  changeOfflinePin,
  lockAllOfflineKeys,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  loadOfflineCircles,
  mergeOfflineCircles,
  saveOfflineCircle,
} from "../src/lib/offlineCircles.ts";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  studentIdentifier,
} from "../src/lib/students.ts";
import {
  allowStudyCircleMember,
  CIRCLE_NUDGE_WINDOW_MS,
  createStudyCircle,
  createStudyCirclePost,
  DEFAULT_CIRCLE_MAX_MEMBERS,
  formatMeetupInTimeZone,
  getMeetupReminderStatus,
  getOfflineStudyCirclesSnapshot,
  getStudyCircleView,
  getUpcomingMeetupRemindersForUser,
  hasMutualCircleProgressConsent,
  inviteToStudyCircle,
  joinStudyCircle,
  leaveStudyCircle,
  listCourseStudyCircles,
  listUniversityStudyCirclesForOversight,
  MEMBER_NUDGE_COOLDOWN_MS,
  moderateStudyCirclePost,
  removeStudyCircleMember,
  reportStudyCirclePost,
  setCircleProgressSharingEnabled,
  setMemberProgressSharing,
  setStudyCircleMeetup,
  StudyCircleError,
} from "../src/lib/studyCircles.ts";
import {
  changeUniversity,
  cloneUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function addApprovedAccount(db, email, name) {
  db.accounts[email] = {
    email,
    name,
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
}

function setupCourseScenario(db) {
  const teacher = "teacher@example.org";
  const learnerA = "ada@example.org";
  const learnerB = "ben@example.org";
  const learnerC = "chloe@example.org";
  const outsider = "outsider@example.org";

  addApprovedAccount(db, teacher, "Prof. Rivera");
  addApprovedAccount(db, learnerA, "Ada");
  addApprovedAccount(db, learnerB, "Ben");
  addApprovedAccount(db, learnerC, "Chloe");
  addApprovedAccount(db, outsider, "Outsider");

  const uni = createUniversity(teacher, "Prof. Rivera", {
    name: "Open Mechanics School",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Sound Design",
    visibilityOverride: "public",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "reading", title: "Lesson 1: Waves" },
  });
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "reading", title: "Lesson 2: Resonance" },
  });
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "project", title: "Lesson 3: Field Recording" },
  });

  uni.learners = [learnerA, learnerB, learnerC];
  db.universities.push(uni);

  return {
    teacher,
    learnerA,
    learnerB,
    learnerC,
    outsider,
    uni,
    course,
  };
}

test("creating, joining, leaving, open vs invite-only, and university-configurable size cap", () => {
  const db = freshDb();
  const { teacher, learnerA, learnerB, learnerC, uni, course } =
    setupCourseScenario(db);

  // Default size cap is 8
  const listedDefault = listCourseStudyCircles(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: learnerA,
  });
  assert.equal(listedDefault.maxMembers, DEFAULT_CIRCLE_MAX_MEMBERS);
  assert.equal(listedDefault.maxMembers, 8);

  // University owner changes cap to 2
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    studyCircleMaxMembers: 2,
  });
  assert.equal(uni.studyCircleMaxMembers, 2);

  // Open circle: learnerA starts, learnerB joins, learnerC blocked by cap (2)
  const openCircle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Evening Acoustics Club",
    joinPolicy: "open",
    creatorEmail: learnerA,
    creatorDisplayName: "Ada",
  });
  assert.equal(openCircle.members.length, 1);

  joinStudyCircle(db, {
    circleId: openCircle.id,
    learnerEmail: learnerB,
    learnerDisplayName: "Ben",
  });
  assert.equal(openCircle.members.length, 2);

  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: openCircle.id,
        learnerEmail: learnerC,
        learnerDisplayName: "Chloe",
      }),
    (err) => err instanceof StudyCircleError && err.status === 409,
  );

  // LearnerA leaves -> creator transfers to Ben, and Chloe can now join
  leaveStudyCircle(db, { circleId: openCircle.id, learnerEmail: learnerA });
  assert.equal(openCircle.createdBy, learnerB);
  assert.equal(openCircle.members.length, 1);

  joinStudyCircle(db, {
    circleId: openCircle.id,
    learnerEmail: learnerC,
    learnerDisplayName: "Chloe",
  });
  assert.equal(openCircle.members.length, 2);

  // Raise cap back to 5 and test invite-only circle
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    studyCircleMaxMembers: 5,
  });
  const inviteCircle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Quiet Lab Group",
    joinPolicy: "invite-only",
    creatorEmail: learnerA,
    creatorDisplayName: "Ada",
  });
  assert.ok(inviteCircle.inviteCode?.startsWith("CIRC-"));

  // Non-invited learnerB cannot join without invite or code
  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: inviteCircle.id,
        learnerEmail: learnerB,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Wrong code is rejected
  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: inviteCircle.id,
        learnerEmail: learnerB,
        inviteCode: "CIRC-0000-0000",
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Non-member enrolled learner CANNOT see invite code
  const nonMemberView = getStudyCircleView(db, {
    circleId: inviteCircle.id,
    viewerEmail: learnerB,
  });
  assert.equal(nonMemberView.inviteCode, undefined);

  // Direct invite allows learnerB to join
  inviteToStudyCircle(db, {
    circleId: inviteCircle.id,
    inviteeIdentifier: learnerB,
    actorEmail: learnerA,
  });
  joinStudyCircle(db, {
    circleId: inviteCircle.id,
    learnerEmail: learnerB,
  });
  assert.equal(inviteCircle.members.length, 2);

  // Valid invite code allows learnerC to join (case-insensitive)
  joinStudyCircle(db, {
    circleId: inviteCircle.id,
    learnerEmail: learnerC,
    inviteCode: inviteCircle.inviteCode.toLowerCase(),
  });
  assert.equal(inviteCircle.members.length, 3);
});

test("meetup storage normalizes UTC ISO, displays in each member's time zone, and triggers quiet reminders", () => {
  const db = freshDb();
  const { learnerA, learnerB, uni, course } = setupCourseScenario(db);

  const circle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Timezone Check-in Circle",
    creatorEmail: learnerA,
  });
  joinStudyCircle(db, { circleId: circle.id, learnerEmail: learnerB });

  // Member sets meetup using a +02:00 local offset -> stored canonically in UTC
  const meetup = setStudyCircleMeetup(db, {
    circleId: circle.id,
    startsAt: "2026-10-15T18:00:00+02:00",
    mode: "online",
    note: "Study room B",
    actorEmail: learnerA,
    actorDisplayName: "Ada",
    now: Date.parse("2026-10-15T12:00:00Z"),
  });
  assert.equal(meetup?.startsAt, "2026-10-15T16:00:00.000Z");
  assert.equal(meetup?.mode, "online");
  assert.equal(meetup?.note, "Study room B");

  // Same UTC instant renders in each member's own time zone
  const ny = formatMeetupInTimeZone(meetup.startsAt, "America/New_York", "en-US");
  const lusaka = formatMeetupInTimeZone(meetup.startsAt, "Africa/Lusaka", "en-US");
  const tokyo = formatMeetupInTimeZone(meetup.startsAt, "Asia/Tokyo", "en-US");

  assert.match(ny.timePart, /12:00/);
  assert.equal(ny.timeZone, "America/New_York");
  assert.match(lusaka.timePart, /6:00/);
  assert.equal(lusaka.timeZone, "Africa/Lusaka");
  assert.match(tokyo.timePart, /1:00/);
  assert.equal(tokyo.timeZone, "Asia/Tokyo");
  assert.notEqual(ny.datePart, tokyo.datePart); // Oct 15 in NY vs Oct 16 in Tokyo

  // Quiet reminder window: off 5 hours before, ON 45 min before, ON at start, off 30 min after
  const fiveHoursBefore = Date.parse("2026-10-15T11:00:00Z");
  const fortyFiveMinBefore = Date.parse("2026-10-15T15:15:00Z");
  const fiveMinAfter = Date.parse("2026-10-15T16:05:00Z");
  const thirtyMinAfter = Date.parse("2026-10-15T16:30:00Z");

  assert.equal(
    getMeetupReminderStatus(meetup, fiveHoursBefore).showReminder,
    false,
  );
  const soon = getMeetupReminderStatus(meetup, fortyFiveMinBefore);
  assert.equal(soon.showReminder, true);
  assert.equal(soon.state, "soon");
  assert.equal(soon.minutesUntilStart, 45);

  const nowState = getMeetupReminderStatus(meetup, fiveMinAfter);
  assert.equal(nowState.showReminder, true);
  assert.equal(nowState.state, "now");

  assert.equal(
    getMeetupReminderStatus(meetup, thirtyMinAfter).showReminder,
    false,
  );

  // User reminder lookup returns the upcoming meetup for members only
  const remindersB = getUpcomingMeetupRemindersForUser(db, {
    viewerEmail: learnerB,
    now: fortyFiveMinBefore,
  });
  assert.equal(remindersB.length, 1);
  assert.equal(remindersB[0].circleId, circle.id);
  assert.equal(remindersB[0].minutesUntilStart, 45);

  // Clearing meetup works
  const cleared = setStudyCircleMeetup(db, {
    circleId: circle.id,
    startsAt: null,
    actorEmail: learnerB,
  });
  assert.equal(cleared, null);
  assert.equal(circle.nextMeetup, undefined);
});

test("check-ins and nudges are shared between members and nudges are rate-limited", () => {
  const db = freshDb();
  const { learnerA, learnerB, learnerC, uni, course } = setupCourseScenario(db);
  const t0 = Date.parse("2026-10-20T10:00:00Z");

  const circle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Lesson 3 Crew",
    creatorEmail: learnerA,
    now: t0,
  });
  joinStudyCircle(db, { circleId: circle.id, learnerEmail: learnerB, now: t0 });
  joinStudyCircle(db, { circleId: circle.id, learnerEmail: learnerC, now: t0 });

  // Learner A posts a gentle nudge; Learner B sees it
  const nudge1 = createStudyCirclePost(db, {
    circleId: circle.id,
    kind: "nudge",
    body: "Who's finished lesson 3?",
    authorEmail: learnerA,
    now: t0,
  });
  assert.equal(nudge1.kind, "nudge");

  const viewForB = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerB,
    now: t0 + 1000,
  });
  assert.equal(viewForB.posts.length, 1);
  assert.equal(viewForB.posts[0].body, "Who's finished lesson 3?");
  assert.equal(viewForB.posts[0].authorDisplayName, "Ada");
  assert.equal("authorEmail" in viewForB.posts[0], false);

  // Learner A CANNOT spam another nudge 10 minutes later (4h per-member cooldown -> 429)
  assert.throws(
    () =>
      createStudyCirclePost(db, {
        circleId: circle.id,
        kind: "nudge",
        body: "Anyone finished yet?",
        authorEmail: learnerA,
        now: t0 + 10 * 60 * 1000,
      }),
    (err) => err instanceof StudyCircleError && err.status === 429,
  );

  // Learner A CAN still post a normal check-in message
  const msg = createStudyCirclePost(db, {
    circleId: circle.id,
    kind: "message",
    body: "I just uploaded my field recording notes.",
    authorEmail: learnerA,
    now: t0 + 11 * 60 * 1000,
  });
  assert.equal(msg.kind, "message");

  // Learner B and Learner C send nudges 2 & 3 -> hits circle-wide cap (3 nudges / 24h)
  createStudyCirclePost(db, {
    circleId: circle.id,
    kind: "nudge",
    body: "Ready for tomorrow's meetup?",
    authorEmail: learnerB,
    now: t0 + 20 * 60 * 1000,
  });
  createStudyCirclePost(db, {
    circleId: circle.id,
    kind: "nudge",
    body: "Shall we review resonance together?",
    authorEmail: learnerC,
    now: t0 + 30 * 60 * 1000,
  });

  // Even after Learner A's 4h cooldown passes, the 24h circle-wide cap still prevents nagging
  assert.throws(
    () =>
      createStudyCirclePost(db, {
        circleId: circle.id,
        kind: "nudge",
        body: "Fourth nudge in 24h",
        authorEmail: learnerA,
        now: t0 + MEMBER_NUDGE_COOLDOWN_MS + 60_000,
      }),
    (err) => err instanceof StudyCircleError && err.status === 429,
  );

  // Once 24h window passes, nudges are allowed again
  const nudgeAfterWindow = createStudyCirclePost(db, {
    circleId: circle.id,
    kind: "nudge",
    body: "Fresh week — how is everyone doing?",
    authorEmail: learnerA,
    now: t0 + CIRCLE_NUDGE_WINDOW_MS + 60_000,
  });
  assert.equal(nudgeAfterWindow.kind, "nudge");
});

test("progress sharing follows both-sides consent, defaults off, and never leaks outside the circle", () => {
  const db = freshDb();
  const { teacher, learnerA, learnerB, learnerC, uni, course } =
    setupCourseScenario(db);

  // Learner A completed 2 of 3 items; Learner B completed 1 of 3 items
  uni.progress = {
    [learnerA]: [course.items[0].id, course.items[1].id],
    [learnerB]: [course.items[0].id],
  };

  const circle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Progress Choice Circle",
    creatorEmail: learnerA,
  });
  joinStudyCircle(db, { circleId: circle.id, learnerEmail: learnerB });

  // Off by default on both sides
  assert.equal(circle.progressSharingEnabled, false);
  assert.equal(
    hasMutualCircleProgressConsent(circle, circle.members[0]),
    false,
  );

  // Member A turns on their own sharing, but circle-side is still off -> NOT shown yet
  setMemberProgressSharing(db, {
    circleId: circle.id,
    shareProgress: true,
    learnerEmail: learnerA,
  });
  const viewBeforeCircleSide = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerB,
  });
  assert.equal(
    viewBeforeCircleSide.members.find((m) => m.displayName === "Ada")?.progress,
    undefined,
  );

  // Turn on circle-side consent -> Ada's progress IS shown to circle member Ben; Ben's (off) is NOT shown
  setCircleProgressSharingEnabled(db, {
    circleId: circle.id,
    enabled: true,
    actorEmail: learnerA,
  });
  const viewForBen = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerB,
  });
  const adaForBen = viewForBen.members.find((m) => m.displayName === "Ada");
  const benForBen = viewForBen.members.find((m) => m.displayName === "Ben");
  assert.deepEqual(adaForBen?.progress, { completedCount: 2, totalCount: 3 });
  assert.equal(benForBen?.progress, undefined);

  // Non-member enrolled learner Chloe NEVER sees Ada's progress outside the circle
  const viewForChloe = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerC,
  });
  assert.equal(
    viewForChloe.members.find((m) => m.displayName === "Ada")?.progress,
    undefined,
  );

  // Non-member teacher oversight NEVER leaks circle-only progress outside the circle
  const viewForTeacher = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: teacher,
  });
  assert.equal(
    viewForTeacher.members.find((m) => m.displayName === "Ada")?.progress,
    undefined,
  );
  const oversight = listUniversityStudyCirclesForOversight(db, {
    universityId: uni.id,
    viewerEmail: teacher,
  });
  assert.equal("progress" in oversight.circles[0].members[0], false);

  // Ada can turn off sharing at any time -> immediately hidden
  setMemberProgressSharing(db, {
    circleId: circle.id,
    shareProgress: false,
    learnerEmail: learnerA,
  });
  const viewAfterOff = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerB,
  });
  assert.equal(
    viewAfterOff.members.find((m) => m.displayName === "Ada")?.progress,
    undefined,
  );

  // Turning Ada back on and then turning off circle-side also hides it immediately
  setMemberProgressSharing(db, {
    circleId: circle.id,
    shareProgress: true,
    learnerEmail: learnerA,
  });
  setCircleProgressSharingEnabled(db, {
    circleId: circle.id,
    enabled: false,
    actorEmail: learnerB,
  });
  const viewAfterCircleOff = getStudyCircleView(db, {
    circleId: circle.id,
    viewerEmail: learnerB,
  });
  assert.equal(
    viewAfterCircleOff.members.find((m) => m.displayName === "Ada")?.progress,
    undefined,
  );
});

test("children's accounts stay within their university, discussion safeguards apply, and teachers have full oversight", () => {
  const db = freshDb();
  const { teacher: teacherA, uni: uniA, course: courseA } =
    setupCourseScenario(db);

  // Second public university with a public open circle
  const teacherB = "teacherb@example.org";
  const adultB = "adultb@example.org";
  addApprovedAccount(db, teacherB, "Teacher B");
  addApprovedAccount(db, adultB, "Adult B");
  const uniB = createUniversity(teacherB, "Teacher B", {
    name: "Other Public University",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uniB, teacherB, {
    action: "addCourse",
    courseTitle: "Public Astronomy",
    visibilityOverride: "public",
  });
  const courseB = uniB.courses[0];
  uniB.learners = [adultB];
  db.universities.push(uniB);

  const outsideCircle = createStudyCircle(db, {
    universityId: uniB.id,
    courseId: courseB.id,
    name: "Star Gazers",
    joinPolicy: "open",
    creatorEmail: adultB,
  });

  // Create two child student accounts in University A
  const stu1 = createStudentAccount(db, {
    universityId: uniA.id,
    displayName: "Zione",
    pin: "123456",
    studentId: "STU-8101",
    consentConfirmed: true,
    createdBy: teacherA,
  });
  const stu2 = createStudentAccount(db, {
    universityId: uniA.id,
    displayName: "Tadala",
    pin: "654321",
    studentId: "STU-8102",
    consentConfirmed: true,
    createdBy: teacherA,
  });
  const child1 = studentIdentifier(stu1);
  const child2 = studentIdentifier(stu2);

  // Even if child1 were somehow listed on uniB, child1 CANNOT view, list, create, or join a circle outside uniA
  uniB.learners.push(child1);
  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: outsideCircle.id,
        learnerEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      listCourseStudyCircles(db, {
        universityId: uniB.id,
        courseId: courseB.id,
        viewerEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      createStudyCircle(db, {
        universityId: uniB.id,
        courseId: courseB.id,
        name: "Outside Attempt",
        creatorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      inviteToStudyCircle(db, {
        circleId: outsideCircle.id,
        inviteeIdentifier: child1,
        actorEmail: adultB,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Configure lesson discussion safeguards on courseA
  updateCourseDiscussionSettings(db, {
    universityId: uniA.id,
    courseId: courseA.id,
    visibility: "class",
    allowStudentLinks: false,
    allowStudentImages: false,
    blockedWords: ["spoiler", "bully"],
    actorEmail: teacherA,
  });

  // Child1 & Child2 form a circle inside uniA
  const classCircle = createStudyCircle(db, {
    universityId: uniA.id,
    courseId: courseA.id,
    name: "Class Study Group",
    joinPolicy: "invite-only",
    creatorEmail: child1,
  });
  inviteToStudyCircle(db, {
    circleId: classCircle.id,
    inviteeIdentifier: stu2.id, // can invite classmate by student ID within same uni
    actorEmail: child1,
  });
  joinStudyCircle(db, { circleId: classCircle.id, learnerEmail: child2 });

  // Child account cannot post external links or images in circle posts or meetup notes
  assert.throws(
    () =>
      createStudyCirclePost(db, {
        circleId: classCircle.id,
        body: "Visit https://outside.example/chat",
        authorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 400,
  );
  assert.throws(
    () =>
      createStudyCirclePost(db, {
        circleId: classCircle.id,
        body: "Look ![img](https://outside.example/x.png)",
        authorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 400,
  );
  assert.throws(
    () =>
      setStudyCircleMeetup(db, {
        circleId: classCircle.id,
        startsAt: "2026-10-25T14:00:00Z",
        mode: "online",
        note: "https://external.example/meet",
        actorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 400,
  );

  // Word filter holds child post for teacher review (hidden from peer until approved)
  const heldPost = createStudyCirclePost(db, {
    circleId: classCircle.id,
    body: "Here is a big spoiler for the quiz",
    authorEmail: child1,
  });
  assert.equal(heldPost.status, "held");
  const child2ViewBefore = getStudyCircleView(db, {
    circleId: classCircle.id,
    viewerEmail: child2,
  });
  assert.equal(child2ViewBefore.posts.length, 0);

  // Normal post + reporting (reports visible ONLY to teacher/admin)
  const normalPost = createStudyCirclePost(db, {
    circleId: classCircle.id,
    body: "Let's practice lesson 2 together!",
    authorEmail: child2,
  });
  reportStudyCirclePost(db, {
    postId: normalPost.id,
    reason: "Please check this message",
    reporterEmail: child1,
  });

  // Teacher oversight sees EVERY circle in their university (including invite-only circles),
  // all members, held posts, and reports
  const oversight = listUniversityStudyCirclesForOversight(db, {
    universityId: uniA.id,
    viewerEmail: teacherA,
  });
  assert.equal(oversight.circles.length, 1);
  assert.equal(oversight.circles[0].id, classCircle.id);
  assert.equal(oversight.circles[0].members.length, 2);
  assert.equal(oversight.circles[0].heldPostCount, 1);
  assert.equal(oversight.circles[0].reportedPostCount, 1);

  // Non-teacher cannot access university oversight or moderate posts
  assert.throws(
    () =>
      listUniversityStudyCirclesForOversight(db, {
        universityId: uniA.id,
        viewerEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      moderateStudyCirclePost(db, {
        postId: normalPost.id,
        action: "remove",
        actorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Teacher approves held post and removes reported post
  moderateStudyCirclePost(db, {
    postId: heldPost.id,
    action: "approve",
    actorEmail: teacherA,
  });
  moderateStudyCirclePost(db, {
    postId: normalPost.id,
    action: "remove",
    actorEmail: teacherA,
  });

  const child2ViewAfter = getStudyCircleView(db, {
    circleId: classCircle.id,
    viewerEmail: child2,
  });
  assert.equal(child2ViewAfter.posts.length, 1);
  assert.equal(child2ViewAfter.posts[0].id, heldPost.id);
  assert.equal(child2ViewAfter.posts[0].reports, undefined);

  // Teacher pauses learner -> paused learner cannot post in circles either
  setLearnerDiscussionPaused(db, {
    universityId: uniA.id,
    learnerEmail: child1,
    paused: true,
    actorEmail: teacherA,
  });
  assert.throws(
    () =>
      createStudyCirclePost(db, {
        circleId: classCircle.id,
        body: "Paused student trying to post",
        authorEmail: child1,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Teacher removes member from circle -> removed member cannot silently rejoin
  removeStudyCircleMember(db, {
    circleId: classCircle.id,
    memberEmail: child2,
    reason: "Disruptive",
    actorEmail: teacherA,
  });
  assert.equal(classCircle.members.length, 1);
  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: classCircle.id,
        learnerEmail: child2,
        inviteCode: classCircle.inviteCode,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Teacher can restore access later if desired
  allowStudyCircleMember(db, {
    circleId: classCircle.id,
    memberEmail: child2,
    actorEmail: teacherA,
  });
  joinStudyCircle(db, {
    circleId: classCircle.id,
    learnerEmail: child2,
    inviteCode: classCircle.inviteCode,
  });
  assert.equal(classCircle.members.length, 2);
});

test("access checks block guests and unenrolled users, and email upgrade migrates circle identity", () => {
  const db = freshDb();
  const { teacher, learnerA, outsider, uni, course } = setupCourseScenario(db);

  const circle = createStudyCircle(db, {
    universityId: uni.id,
    courseId: course.id,
    name: "Enrolled Only Circle",
    creatorEmail: learnerA,
  });
  createStudyCirclePost(db, {
    circleId: circle.id,
    body: "Secret group check-in",
    authorEmail: learnerA,
  });

  // Guest rejected with 401
  assert.throws(
    () =>
      listCourseStudyCircles(db, {
        universityId: uni.id,
        courseId: course.id,
        viewerEmail: "",
      }),
    (err) => err instanceof StudyCircleError && err.status === 401,
  );

  // Unenrolled user rejected with 403 on list, view, create, join, post
  assert.throws(
    () =>
      listCourseStudyCircles(db, {
        universityId: uni.id,
        courseId: course.id,
        viewerEmail: outsider,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      getStudyCircleView(db, {
        circleId: circle.id,
        viewerEmail: outsider,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );
  assert.throws(
    () =>
      joinStudyCircle(db, {
        circleId: circle.id,
        learnerEmail: outsider,
      }),
    (err) => err instanceof StudyCircleError && err.status === 403,
  );

  // Cloning a university never copies circles
  uni.clonePolicy = "everyone";
  const cloned = cloneUniversity(uni, outsider, "Outsider", {
    name: "Cloned School",
  });
  db.universities.push(cloned);
  const clonedCircles = listCourseStudyCircles(db, {
    universityId: cloned.id,
    courseId: cloned.courses[0].id,
    viewerEmail: outsider,
  });
  assert.equal(clonedCircles.circles.length, 0);

  // Student email upgrade migrates circle membership and posts cleanly
  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Chanda",
    pin: "123456",
    studentId: "STU-9009",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const oldIdent = studentIdentifier(stu);
  joinStudyCircle(db, { circleId: circle.id, learnerEmail: oldIdent });
  createStudyCirclePost(db, {
    circleId: circle.id,
    body: "Post before email upgrade",
    authorEmail: oldIdent,
  });

  adminConfirmStudentEmail(db, uni.id, stu.id, "chanda@example.org");
  assert.equal(
    circle.members.some((m) => m.email === "chanda@example.org"),
    true,
  );
  assert.equal(
    circle.members.some((m) => m.email === oldIdent),
    false,
  );
  assert.equal(
    db.studyCirclePosts.some((p) => p.authorEmail === "chanda@example.org"),
    true,
  );
});

test("offline circle reading, encrypted storage, course packaging, and offline post queue sync", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const db = freshDb();
    const { learnerA, learnerB, uni, course } = setupCourseScenario(db);
    uni.progress = {
      [learnerA]: [course.items[0].id],
      [learnerB]: [course.items[0].id, course.items[1].id],
    };

    const circle = createStudyCircle(db, {
      universityId: uni.id,
      courseId: course.id,
      name: "Offline Study Circle",
      progressSharingEnabled: true,
      creatorEmail: learnerA,
    });
    joinStudyCircle(db, { circleId: circle.id, learnerEmail: learnerB });
    setMemberProgressSharing(db, {
      circleId: circle.id,
      shareProgress: true,
      learnerEmail: learnerA,
    });
    // learnerB leaves shareProgress off
    setStudyCircleMeetup(db, {
      circleId: circle.id,
      startsAt: "2026-11-01T15:00:00Z",
      mode: "in-person",
      note: "Library study table 4",
      actorEmail: learnerA,
    });
    createStudyCirclePost(db, {
      circleId: circle.id,
      body: "PRIVATE-CIRCLE-CHECKIN-FOR-OFFLINE",
      authorEmail: learnerB,
    });

    // 1. Offline snapshot includes member list, meetup, recent posts, and ONLY consented progress
    const snapshots = getOfflineStudyCirclesSnapshot(db, {
      universityId: uni.id,
      courseId: course.id,
      viewerEmail: learnerA,
    });
    assert.equal(snapshots.length, 1);
    const snap = snapshots[0];
    assert.equal(snap.name, "Offline Study Circle");
    assert.equal(snap.nextMeetup?.note, "Library study table 4");
    assert.equal(snap.posts.length, 1);
    assert.equal("authorEmail" in snap.posts[0], false);
    assert.deepEqual(
      snap.members.find((m) => m.displayName === "Ada")?.progress,
      { completedCount: 1, totalCount: 3 },
    );
    assert.equal(
      snap.members.find((m) => m.displayName === "Ben")?.progress,
      undefined,
    );

    // 2. Course package also embeds the learner's study circles
    const uniView = universityView(uni, learnerA, true);
    const pkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse: uniView.courses[0],
      viewerEmail: learnerA,
    });
    assert.equal(pkg.studyCircles?.length, 1);
    assert.equal(pkg.studyCircles?.[0].circleId, circle.id);

    // 3. Save standalone offline circle encrypted under separate device offline PIN
    const pin1 = "baobab-shade-4411";
    const pin2 = "acacia-breeze-8822";
    const { key } = await registerOfflineAccount({
      email: learnerA,
      displayName: "Ada",
      offlinePin: pin1,
    });
    await saveOfflineCircle(snap, learnerA, key);

    // Raw IndexedDB contains NO plaintext circle name, meetup note, or posts
    const rawCircles = JSON.stringify(await idbGetAll("circles"));
    assert.equal(rawCircles.includes("Offline Study Circle"), false);
    assert.equal(rawCircles.includes("Library study table 4"), false);
    assert.equal(
      rawCircles.includes("PRIVATE-CIRCLE-CHECKIN-FOR-OFFLINE"),
      false,
    );

    const loadedCircles = await loadOfflineCircles(learnerA, key);
    assert.equal(loadedCircles.length, 1);
    assert.equal(loadedCircles[0].name, "Offline Study Circle");
    assert.equal(loadedCircles[0].members.length, 2);

    // Merge deduplicates standalone + package snapshots cleanly
    const merged = mergeOfflineCircles(loadedCircles, pkg.studyCircles ?? []);
    assert.equal(merged.length, 1);

    // Changing offline PIN re-encrypts saved circles too
    const changed = await changeOfflinePin({
      email: learnerA,
      currentOfflinePin: pin1,
      newOfflinePin: pin2,
    });
    assert.equal(changed.ok, true);
    lockAllOfflineKeys();
    const unlocked = await unlockOfflineAccount(learnerA, pin2);
    assert.equal(unlocked.ok, true);
    if (!unlocked.ok) return;
    const afterPinChange = await loadOfflineCircles(learnerA, unlocked.key);
    assert.equal(afterPinChange.length, 1);
    assert.equal(afterPinChange[0].name, "Offline Study Circle");

    // 4. Queue a circle post offline (encrypted) and flush once online
    await enqueueSubmission(
      {
        kind: "circle-post",
        ownerEmail: learnerA,
        universityId: uni.id,
        courseId: course.id,
        itemId: circle.id,
        circleId: circle.id,
        circleName: circle.name,
        postKind: "nudge",
        postBody: "OFFLINE-QUEUED-CIRCLE-NUDGE",
      },
      unlocked.key,
    );

    const rawQueue = JSON.stringify(await idbGetAll("queue"));
    assert.equal(rawQueue.includes("OFFLINE-QUEUED-CIRCLE-NUDGE"), false);

    const queuedItems = await loadSubmissionQueue(learnerA, unlocked.key);
    assert.equal(queuedItems.length, 1);
    assert.equal(queuedItems[0].kind, "circle-post");
    assert.equal(queuedItems[0].circleId, circle.id);
    assert.equal(queuedItems[0].postKind, "nudge");

    // 401 (not signed in as matching account) keeps item queued
    const mismatchFlush = await flushSubmissionQueue(
      learnerA,
      async () => new Response(JSON.stringify({ error: "Mismatch" }), { status: 401 }),
      unlocked.key,
    );
    assert.equal(mismatchFlush.sent, 0);
    assert.equal(mismatchFlush.remaining.length, 1);

    // Online reconnect posts to /api/circles/[id]/posts with expectedOwnerEmail and clears queue
    let postedUrl = "";
    let postedPayload = null;
    const synced = await flushSubmissionQueue(
      learnerA,
      async (url, init) => {
        postedUrl = String(url);
        postedPayload = JSON.parse(String(init?.body ?? "{}"));
        return new Response(JSON.stringify({ post: { id: "cpost-synced" } }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      },
      unlocked.key,
    );
    assert.equal(synced.sent, 1);
    assert.equal(synced.remaining.length, 0);
    assert.equal(postedUrl, `/api/circles/${encodeURIComponent(circle.id)}/posts`);
    assert.equal(postedPayload?.body, "OFFLINE-QUEUED-CIRCLE-NUDGE");
    assert.equal(postedPayload?.kind, "nudge");
    assert.equal(postedPayload?.expectedOwnerEmail, learnerA);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("study circle translation system resolves language tags, interpolates values, and falls back to English", () => {
  assert.equal(resolveCircleLanguage("es-MX"), "es");
  assert.equal(resolveCircleLanguage("French"), "fr");
  assert.equal(resolveCircleLanguage("Kiswahili"), "sw");
  assert.equal(resolveCircleLanguage("unknown-zz"), "en");

  const es = createCircleTranslator("es");
  assert.equal(es.t("studyCircles"), "Círculos de estudio");
  assert.equal(es.t("memberCount", { count: 3, max: 8 }), "3 de 8 miembros");

  const sw = createCircleTranslator("sw");
  assert.equal(sw.t("studyCircles"), "Vikundi vya masomo");

  // Unknown language falls back cleanly to English
  const fallback = createCircleTranslator("tlh");
  assert.equal(fallback.lang, "en");
  assert.equal(fallback.t("studyCircles"), "Study circles");
});
