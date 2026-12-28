import assert from "node:assert/strict";
import test from "node:test";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  isScheduleActive,
  parseScheduleDate,
  parseScheduleWindow,
  resolveUpdatedSchedule,
  ScheduleError,
} from "../src/lib/schedule.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  canCloneUniversity,
  changeUniversity,
  cloneUniversity,
  copyCourseToUniversity,
  CourseError,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canAccessUpload, validateUploadRequest } from "../src/lib/uploads.ts";
import {
  canViewGoal,
  canViewStream,
  viewGoal,
  viewStream,
} from "../src/lib/vetting.ts";

const ada = "ada@example.org";
const ben = "ben@example.org";

const T_BEFORE = new Date("2026-09-01T07:59:59.000Z").getTime();
const T_START = new Date("2026-09-01T08:00:00.000Z").getTime();
const T_MID = new Date("2026-09-15T12:00:00.000Z").getTime();
const T_END = new Date("2026-09-30T17:00:00.000Z").getTime();
const T_AFTER = new Date("2026-09-30T17:00:01.000Z").getTime();

test("schedule parsing enforces strict ISO date+time+timezone, valid calendar dates, and start < end", () => {
  assert.equal(parseScheduleDate(""), undefined);
  assert.equal(parseScheduleDate(undefined), undefined);
  assert.equal(
    parseScheduleDate("2026-09-01T16:00:00+08:00"),
    "2026-09-01T08:00:00.000Z",
  );

  // Date-only or missing timezone must be rejected
  assert.throws(() => parseScheduleDate("2026-09-01"), ScheduleError);
  assert.throws(() => parseScheduleDate("2026-09-01T08:00"), ScheduleError);
  // Invalid calendar dates must be rejected (no silent JS rollover)
  assert.throws(
    () => parseScheduleDate("2026-02-30T08:00:00Z"),
    ScheduleError,
  );

  // End must be strictly after start
  assert.throws(
    () =>
      parseScheduleWindow(
        "2026-09-01T08:00:00Z",
        "2026-09-01T08:00:00Z",
      ),
    ScheduleError,
  );
  assert.throws(
    () =>
      parseScheduleWindow(
        "2026-09-10T08:00:00Z",
        "2026-09-01T08:00:00Z",
      ),
    ScheduleError,
  );

  const w = parseScheduleWindow(
    "2026-09-01T08:00:00Z",
    "2026-09-30T17:00:00Z",
  );
  assert.equal(w.startsAt, "2026-09-01T08:00:00.000Z");
  assert.equal(w.endsAt, "2026-09-30T17:00:00.000Z");

  // Exact half-open boundary [startsAt, endsAt)
  assert.equal(evaluateSchedule(w, T_BEFORE).state, "upcoming");
  assert.equal(isScheduleActive(w, T_BEFORE), false);
  assert.equal(evaluateSchedule(w, T_START).state, "active");
  assert.equal(isScheduleActive(w, T_START), true);
  assert.equal(evaluateSchedule(w, T_MID).state, "active");
  assert.equal(evaluateSchedule(w, T_END).state, "ended");
  assert.equal(isScheduleActive(w, T_END), false);
  assert.equal(evaluateSchedule(w, T_AFTER).state, "ended");

  // Updating and clearing bounds via resolveUpdatedSchedule
  const clearedEnd = resolveUpdatedSchedule(w, { endsAt: "" });
  assert.equal(clearedEnd.startsAt, "2026-09-01T08:00:00.000Z");
  assert.equal(clearedEnd.endsAt, undefined);
});

test("effectiveScheduleWindow intersects nested windows strictly", () => {
  const uni = {
    startsAt: "2026-09-01T08:00:00.000Z",
    endsAt: "2026-09-30T17:00:00.000Z",
  };
  const course = {
    startsAt: "2026-09-05T00:00:00.000Z",
    endsAt: "2026-10-15T00:00:00.000Z", // extends past uni
  };
  const item = {
    startsAt: "2026-09-03T00:00:00.000Z", // earlier than course
    endsAt: "2026-09-20T12:00:00.000Z",
  };
  const eff = effectiveScheduleWindow(uni, course, item);
  assert.equal(eff.startsAt, "2026-09-05T00:00:00.000Z");
  assert.equal(eff.endsAt, "2026-09-20T12:00:00.000Z");

  // Disjoint parent & child windows are never active
  const disjoint = effectiveScheduleWindow(
    { startsAt: "2026-10-01T00:00:00.000Z" },
    { endsAt: "2026-09-15T00:00:00.000Z" },
  );
  assert.equal(
    isScheduleActive(disjoint, new Date("2026-09-20T00:00:00.000Z")),
    false,
  );
});

test("strict university, course, and material schedules gate non-editors while editors retain full access", () => {
  const uni = createUniversity(ada, "Ada", {
    name: "Autumn Cohort",
    visibility: "public",
    startsAt: "2026-09-01T08:00:00Z",
    endsAt: "2026-09-30T17:00:00Z",
  });
  changeUniversity(uni, ada, {
    action: "updateSettings",
    clonePolicy: "everyone",
  });

  // Add a course open Sept 10 – Sept 25
  changeUniversity(uni, ada, {
    action: "addCourse",
    courseTitle: "Algorithms",
    visibilityOverride: "inherit",
    startsAt: "2026-09-10T09:00:00Z",
    endsAt: "2026-09-25T17:00:00Z",
  });
  const courseId = uni.courses[0].id;

  // Add an active-always item and a strictly timed assignment (Sept 12 – Sept 18)
  changeUniversity(uni, ada, {
    action: "addItem",
    courseId,
    item: { type: "reading", title: "Syllabus" },
  });
  changeUniversity(uni, ada, {
    action: "addItem",
    courseId,
    item: {
      type: "project",
      title: "Timed Exam",
      startsAt: "2026-09-12T10:00:00Z",
      endsAt: "2026-09-18T10:00:00Z",
    },
  });
  const examId = uni.courses[0].items[1].id;

  // Before university starts: owner sees everything; learner sees null and cannot enrol or clone
  assert.ok(universityView(uni, ada, true, T_BEFORE));
  assert.equal(universityView(uni, ada, true, T_BEFORE).courses.length, 1);
  assert.equal(
    universityView(uni, ada, true, T_BEFORE).courses[0].items.length,
    2,
  );
  assert.equal(universityView(uni, ben, true, T_BEFORE), null);
  assert.equal(canCloneUniversity(uni, ben, true, T_BEFORE), false);
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "enrolUniversity" },
        { now: T_BEFORE },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );

  // Sept 2 (uni active, course upcoming): learner sees university, but NOT the upcoming course
  const tSept2 = new Date("2026-09-02T12:00:00Z").getTime();
  const vSept2 = universityView(uni, ben, true, tSept2);
  assert.ok(vSept2);
  assert.equal(vSept2.courses.length, 0);
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "enrolCourse", courseId },
        { now: tSept2 },
      ),
    (e) => e instanceof CourseError && e.status === 404,
  );

  // Sept 11 (course active, exam upcoming): learner can enrol and sees Syllabus only (count=1)
  const tSept11 = new Date("2026-09-11T12:00:00Z").getTime();
  changeUniversity(uni, ben, { action: "enrolCourse", courseId }, { now: tSept11 });
  const vSept11 = universityView(uni, ben, true, tSept11);
  assert.equal(vSept11.courses.length, 1);
  assert.equal(vSept11.courses[0].count, 1);
  assert.deepEqual(
    vSept11.courses[0].items.map((i) => i.title),
    ["Syllabus"],
  );
  // Learner cannot toggle upcoming exam item directly
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "toggleItem", courseId, itemId: examId },
        { now: tSept11 },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );
  // Non-editor cloning/copying on Sept 11 must NOT leak the upcoming exam
  const clonedEarly = cloneUniversity(uni, ben, "Ben", {}, true, tSept11);
  assert.deepEqual(
    clonedEarly.courses[0].items.map((i) => i.title),
    ["Syllabus"],
  );

  // Sept 15 (exam active): learner sees both items and can toggle exam
  const vSept15 = universityView(uni, ben, true, T_MID);
  assert.equal(vSept15.courses[0].count, 2);
  changeUniversity(
    uni,
    ben,
    { action: "toggleItem", courseId, itemId: examId },
    { now: T_MID },
  );
  assert.equal(universityView(uni, ben, true, T_MID).courses[0].items[1].completed, true);

  // Sept 19 (exam ended, course still active): exam hidden again, cannot toggle, cannot copy exam
  const tSept19 = new Date("2026-09-19T12:00:00Z").getTime();
  assert.equal(universityView(uni, ben, true, tSept19).courses[0].count, 1);
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "toggleItem", courseId, itemId: examId },
        { now: tSept19 },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );
  const benUni = createUniversity(ben, "Ben", { name: "Ben's Uni" });
  const copied = copyCourseToUniversity(uni, courseId, benUni, ben, true, tSept19);
  assert.deepEqual(
    copied.items.map((i) => i.title),
    ["Syllabus"],
  );

  // After university ends: university completely hidden from learner; owner still sees & can edit
  assert.equal(universityView(uni, ben, true, T_END), null);
  assert.ok(universityView(uni, ada, true, T_END));

  // Invalid date update throws CourseError (400)
  assert.throws(
    () =>
      changeUniversity(uni, ada, {
        action: "updateSettings",
        startsAt: "2026-10-10T00:00:00Z",
        endsAt: "2026-10-01T00:00:00Z",
      }),
    (e) => e instanceof CourseError && e.status === 400,
  );
});

test("strict schedules also gate course file downloads and assignment attachment uploads", () => {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.accounts = {
    [ada]: {
      email: ada,
      name: "Ada",
      status: "approved",
      role: "member",
      publishingPaid: true,
      requestedAt: "2026-01-01T00:00:00Z",
    },
  };
  const uni = createUniversity(ada, "Ada", {
    name: "Lab",
    visibility: "public",
  });
  changeUniversity(uni, ada, {
    action: "addCourse",
    courseTitle: "Physics",
    visibilityOverride: "inherit",
  });
  const courseId = uni.courses[0].id;
  changeUniversity(uni, ada, {
    action: "addItem",
    courseId,
    item: {
      type: "project",
      title: "Lab Sheet",
      fileUrl: "/api/uploads/lab-sheet.pdf",
      fileName: "lab-sheet.pdf",
      startsAt: "2026-09-12T10:00:00Z",
      endsAt: "2026-09-18T10:00:00Z",
    },
  });
  const itemId = uni.courses[0].items[0].id;
  changeUniversity(uni, ben, { action: "enrolUniversity" }, { now: T_MID });
  db.universities = [uni];
  const record = {
    filename: "lab-sheet.pdf",
    ownerEmail: ada,
    scope: "course",
    universityId: uni.id,
    courseId,
    mimeType: "application/pdf",
    size: 1200,
    createdAt: "2026-09-01T00:00:00Z",
  };
  db.uploads = { "lab-sheet.pdf": record };

  const tBeforeItem = new Date("2026-09-11T00:00:00Z").getTime();
  const tAfterItem = new Date("2026-09-19T00:00:00Z").getTime();

  // Course file attached to timed item: strictly blocked before & after, allowed during
  assert.equal(canAccessUpload(db, record, ben, false, tBeforeItem), false);
  assert.equal(canAccessUpload(db, record, ben, false, T_MID), true);
  assert.equal(canAccessUpload(db, record, ben, false, tAfterItem), false);
  // Owner can always access
  assert.equal(canAccessUpload(db, record, ada, false, tAfterItem), true);

  // Assignment attachment upload with itemId: blocked outside window, allowed during
  const upBefore = validateUploadRequest(db, {
    uploaderEmail: ben,
    rawScope: "submission",
    universityId: uni.id,
    courseId,
    itemId,
    mimeType: "application/pdf",
    now: tBeforeItem,
  });
  assert.equal(upBefore.ok, false);
  assert.equal(upBefore.status, 403);

  const upDuring = validateUploadRequest(db, {
    uploaderEmail: ben,
    rawScope: "submission",
    universityId: uni.id,
    courseId,
    itemId,
    mimeType: "application/pdf",
    now: T_MID,
  });
  assert.equal(upDuring.ok, true);

  const upAfter = validateUploadRequest(db, {
    uploaderEmail: ben,
    rawScope: "submission",
    universityId: uni.id,
    courseId,
    itemId,
    mimeType: "application/pdf",
    now: tAfterItem,
  });
  assert.equal(upAfter.ok, false);
  assert.equal(upAfter.status, 403);
});

test("strict schedules gate lecture streams and public goals for non-owners while owners retain access", () => {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.accounts = {
    [ada]: {
      email: ada,
      name: "Ada",
      status: "approved",
      role: "member",
      publishingPaid: true,
      requestedAt: "2026-01-01T00:00:00Z",
    },
  };

  const stream = {
    ...db.streams[0],
    id: "str-timed",
    ownerEmail: ada,
    visibility: "public",
    startsAt: "2026-09-01T08:00:00.000Z",
    endsAt: "2026-09-30T17:00:00.000Z",
  };
  assert.equal(canViewStream(db, stream, ada, T_BEFORE), true);
  assert.equal(canViewStream(db, stream, ben, T_BEFORE), false);
  assert.equal(canViewStream(db, stream, "", T_BEFORE), false);
  assert.equal(canViewStream(db, stream, ben, T_START), true);
  assert.equal(canViewStream(db, stream, "", T_MID), true);
  assert.equal(canViewStream(db, stream, ben, T_END), false);
  assert.equal(canViewStream(db, stream, ada, T_AFTER), true);

  const goal = {
    ...db.goals[0],
    id: "goal-timed",
    ownerEmail: ada,
    isPublic: true,
    startsAt: "2026-09-01T08:00:00.000Z",
    endsAt: "2026-09-30T17:00:00.000Z",
  };
  assert.equal(canViewGoal(db, goal, ada, T_BEFORE), true);
  assert.equal(canViewGoal(db, goal, ben, T_BEFORE), false);
  assert.equal(canViewGoal(db, goal, ben, T_MID), true);
  assert.equal(canViewGoal(db, goal, ben, T_END), false);
  assert.equal(canViewGoal(db, goal, ada, T_AFTER), true);
});

test("allowPreview exposes sanitized locked teasers before start without leaking content or allowing actions", () => {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.accounts = {
    [ada]: {
      email: ada,
      name: "Ada",
      status: "approved",
      role: "member",
      publishingPaid: true,
      requestedAt: "2026-01-01T00:00:00Z",
    },
  };

  // 1. University preview before start
  const uni = createUniversity(ada, "Ada", {
    name: "Winter Term",
    motto: "Open inquiry",
    manifesto: "Secret full syllabus overview",
    visibility: "public",
    startsAt: "2026-09-01T08:00:00Z",
    endsAt: "2026-09-30T17:00:00Z",
    allowPreview: true,
  });
  changeUniversity(uni, ada, {
    action: "updateSettings",
    clonePolicy: "everyone",
  });
  changeUniversity(uni, ada, {
    action: "addCourse",
    courseTitle: "Preview Course",
    description: "Hidden course body",
    visibilityOverride: "inherit",
    startsAt: "2026-09-10T09:00:00Z",
    endsAt: "2026-09-25T17:00:00Z",
    allowPreview: true,
  });
  const courseId = uni.courses[0].id;
  changeUniversity(uni, ada, {
    action: "addItem",
    courseId,
    item: {
      type: "lecture",
      title: "Upcoming Keynote",
      notes: "Confidential lecture transcript",
      url: "https://example.org/secret-lecture",
      fileUrl: "/api/uploads/keynote.pdf",
      fileName: "keynote.pdf",
      startsAt: "2026-09-12T10:00:00Z",
      endsAt: "2026-09-18T10:00:00Z",
      allowPreview: true,
    },
  });
  const itemId = uni.courses[0].items[0].id;
  changeUniversity(uni, ada, {
    action: "setTranslation",
    courseId,
    language: "es",
    courseTitle: "Curso de vista previa",
    description: "Descripción secreta",
    items: {
      [itemId]: {
        title: "Conferencia próxima",
        notes: "Transcripción secreta",
      },
    },
  });

  // Before university starts: learner gets locked preview, zero secrets, cannot enrol or clone
  const uniPreview = universityView(uni, ben, true, T_BEFORE);
  assert.ok(uniPreview);
  assert.equal(uniPreview.locked, true);
  assert.equal(uniPreview.manifesto, "");
  assert.equal(uniPreview.canClone, false);
  assert.equal(uniPreview.courses.length, 1);
  assert.equal(uniPreview.courses[0].locked, true);
  assert.equal(uniPreview.courses[0].study, false);
  assert.equal(uniPreview.courses[0].description, "");
  assert.deepEqual(uniPreview.courses[0].items, []);
  assert.deepEqual(uniPreview.courses[0].translations, {});
  assert.ok(!JSON.stringify(uniPreview).includes("Confidential lecture transcript"));
  assert.ok(!JSON.stringify(uniPreview).includes("Transcripción secreta"));
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "enrolUniversity" },
        { now: T_BEFORE },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );

  // Sept 2 (uni active, course upcoming with allowPreview): course shows as locked preview, cannot enrol/copy
  const tSept2 = new Date("2026-09-02T12:00:00Z").getTime();
  const vSept2 = universityView(uni, ben, true, tSept2);
  assert.equal(vSept2.locked, false);
  assert.equal(vSept2.courses.length, 1);
  assert.equal(vSept2.courses[0].locked, true);
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "enrolCourse", courseId },
        { now: tSept2 },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );
  const benUni = createUniversity(ben, "Ben", { name: "Ben's Uni" });
  assert.throws(
    () => copyCourseToUniversity(uni, courseId, benUni, ben, true, tSept2),
    (e) => e instanceof CourseError && e.status === 403,
  );

  // Sept 11 (course active, item upcoming with allowPreview): enrolled learner sees sanitized preview stub ONLY
  const tSept11 = new Date("2026-09-11T12:00:00Z").getTime();
  changeUniversity(uni, ben, { action: "enrolCourse", courseId }, { now: tSept11 });
  const vSept11 = universityView(uni, ben, true, tSept11);
  const cSept11 = vSept11.courses[0];
  assert.equal(cSept11.locked, false);
  assert.equal(cSept11.study, true);
  assert.equal(cSept11.count, 0);
  assert.equal(cSept11.previewCount, 1);
  assert.equal(cSept11.items.length, 1);
  assert.equal(cSept11.items[0].locked, true);
  assert.equal(cSept11.items[0].title, "Upcoming Keynote");
  assert.equal(cSept11.items[0].notes, undefined);
  assert.equal(cSept11.items[0].url, undefined);
  assert.equal(cSept11.items[0].fileUrl, undefined);
  // Translated title is allowed, translated notes MUST be stripped
  assert.equal(cSept11.translations.es.items[itemId].title, "Conferencia próxima");
  assert.equal(cSept11.translations.es.items[itemId].notes, undefined);
  // Cannot toggle locked preview item
  assert.throws(
    () =>
      changeUniversity(
        uni,
        ben,
        { action: "toggleItem", courseId, itemId },
        { now: tSept11 },
      ),
    (e) => e instanceof CourseError && e.status === 403,
  );

  // After end date: preview does NOT keep expired content visible
  assert.equal(universityView(uni, ben, true, T_END), null);

  // 2. LectureStream preview before start
  const stream = {
    ...db.streams[0],
    id: "str-preview",
    ownerEmail: ada,
    visibility: "public",
    title: "Live Seminar",
    description: "Private seminar notes before start",
    syllabusPoints: ["Secret point 1"],
    streamNotes: [
      { id: "n1", authorName: "Ada", timestamp: "00:01", text: "Prep note" },
    ],
    startsAt: "2026-09-01T08:00:00.000Z",
    endsAt: "2026-09-30T17:00:00.000Z",
    allowPreview: true,
  };
  const sPreview = viewStream(db, stream, ben, T_BEFORE);
  assert.ok(sPreview);
  assert.equal(sPreview.locked, true);
  assert.equal(sPreview.title, "Live Seminar");
  assert.equal(sPreview.description, "");
  assert.deepEqual(sPreview.syllabusPoints, []);
  assert.deepEqual(sPreview.streamNotes, []);
  // Full view / note posting remains strictly blocked before start
  assert.equal(canViewStream(db, stream, ben, T_BEFORE), false);
  // Unlocks at start time
  const sActive = viewStream(db, stream, ben, T_START);
  assert.equal(sActive.locked, false);
  assert.equal(sActive.description, "Private seminar notes before start");
  // Hidden completely after end time
  assert.equal(viewStream(db, stream, ben, T_END), null);

  // 3. Goal preview before start
  const goal = {
    ...db.goals[0],
    id: "goal-preview",
    ownerEmail: ada,
    isPublic: true,
    title: "Autumn Reading Goal",
    description: "Detailed private goal description",
    startsAt: "2026-09-01T08:00:00.000Z",
    endsAt: "2026-09-30T17:00:00.000Z",
    allowPreview: true,
  };
  const gPreview = viewGoal(db, goal, ben, T_BEFORE);
  assert.ok(gPreview);
  assert.equal(gPreview.locked, true);
  assert.equal(gPreview.title, "Autumn Reading Goal");
  assert.equal(gPreview.description, "");
  assert.deepEqual(gPreview.milestones, []);
  assert.equal(viewGoal(db, goal, ben, T_START).locked, false);
  assert.equal(viewGoal(db, goal, ben, T_END), null);
});
