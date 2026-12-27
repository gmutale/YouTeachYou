import test from "node:test";
import assert from "node:assert/strict";
import { SEED_UNIVERSITIES } from "../src/lib/seed.ts";
import {
  createUniversity,
  universityView,
  changeUniversity,
} from "../src/lib/universities.ts";

const ada = "ada@example.org",
  ben = "ben@example.org",
  cal = "cal@example.org";
function school() {
  const uni = createUniversity(ada, "Ada", {
    name: "Field school",
    visibility: "public",
  });
  const change = (who, action, fields = {}) =>
    changeUniversity(uni, who, { action, ...fields });
  const view = (who) => universityView(uni, who);
  for (const offer of ["inherit", "university", "standalone", "private"]) {
    change(ada, "addCourse", { courseTitle: offer, visibilityOverride: offer });
    change(ada, "addItem", {
      courseId: uni.courses.at(-1).id,
      item: { title: "Lesson", type: "note", notes: "Shared with students" },
    });
  }
  return {
    uni,
    view,
    change,
    courseId: uni.courses[0].id,
    itemId: uni.courses[0].items[0].id,
  };
}

test("visitors see listing metadata, never the roster, staff courses or materials", () => {
  const { view, change } = school();
  change(ada, "inviteCollaborator", { email: cal });
  change(ben, "enrolUniversity");
  for (const who of ["", cal]) {
    const listing = view(who);
    assert.equal(listing.courses.length, 3);
    assert.equal(listing.courses.flatMap((c) => c.items).length, 0);
    for (const privateText of [
      ada,
      ben,
      cal,
      "Shared with students",
      "inviteCode",
    ])
      assert.ok(!JSON.stringify(listing).includes(privateText));
  }
  assert.throws(() => change("", "enrolUniversity"));
});

test("overlapping enrolments, dynamic inclusion, leaving and returning", () => {
  const { uni, change, view, courseId, itemId } = school();
  const available = () =>
    view(ben)
      .courses.filter((c) => c.study)
      .map((c) => c.title);
  change(ben, "enrolCourse", { courseId });
  change(ben, "enrolCourse", { courseId });
  assert.deepEqual(available(), ["inherit"]);
  assert.deepEqual(uni.courses[0].learners, [ben]);
  assert.throws(() =>
    change(ben, "enrolCourse", { courseId: uni.courses[1].id }),
  );
  change(ben, "enrolUniversity");
  change(ben, "enrolUniversity");
  assert.deepEqual(uni.learners, [ben]);
  change(ada, "addCourse", {
    courseTitle: "Later",
    visibilityOverride: "university",
  });
  assert.deepEqual(available(), ["inherit", "university", "Later"]);
  change(ben, "toggleItem", { courseId, itemId });
  change(ben, "leaveUniversity");
  assert.deepEqual(available(), ["inherit"]);
  change(ben, "leaveCourse", { courseId });
  assert.deepEqual(available(), []);
  assert.throws(() => change(ben, "toggleItem", { courseId, itemId }));
  change(ben, "enrolUniversity");
  change(cal, "enrolUniversity");
  for (const who of [ada, ben, cal])
    assert.equal(view(who).courses[0].items[0].completed, who === ben);
});

test("teaching elsewhere does not grant editing or enrolment here", () => {
  const { change, courseId, itemId, view } = school();
  const other = createUniversity(ben, "Ben", { name: "Ben’s school" });
  assert.ok(universityView(other, ben).owner);
  assert.equal(view(ben).mine, false);
  change(ben, "enrolUniversity");
  change(ada, "updateSettings", { collabMode: "open" });
  change(ben, "addItem", { courseId, item: { type: "reading", title: "Tip" } });
  for (const action of [
    "updateSettings",
    "removeItem",
    "updateCourse",
    "inviteCollaborator",
    "inviteLearner",
    "addCourse",
  ])
    assert.throws(
      () =>
        change(ben, action, {
          email: cal,
          courseId,
          itemId,
          courseTitle: "Test",
        }),
      { status: 403 },
    );
  change(ada, "inviteCollaborator", { email: cal });
  change(cal, "updateCourse", { courseId, courseTitle: "Edited" });
  assert.throws(
    () =>
      change(cal, "updateCourse", {
        courseId,
        courseTitle: "Draft",
        visibilityOverride: "private",
      }),
    { status: 403 },
  );
  change(ada, "updateSettings", { collabMode: "solo" });
  assert.equal(view(cal).editor, false);
});

test("invitations, retraction and privacy take effect on reads and writes", () => {
  const { change, view, courseId } = school();
  change(ada, "updateSettings", { visibility: "invite-only" });
  assert.equal(view(ben), null);
  assert.throws(() => change(ben, "enrolCourse", { courseId }));
  change(ada, "inviteLearner", { email: ben });
  assert.equal(view(ben).editor, false);
  change(ben, "enrolUniversity");
  change(ben, "enrolCourse", { courseId });
  change(ada, "updateCourse", {
    courseId,
    courseTitle: "Withdrawn",
    visibilityOverride: "private",
  });
  assert.ok(!view(ben).courses.some((c) => c.id === courseId));
  change(ada, "updateSettings", { visibility: "private" });
  assert.equal(view(ben), null);
  change(ada, "removeLearner", { email: ben });
  change(ada, "updateSettings", { visibility: "invite-only" });
  assert.equal(view(ben), null);
  assert.deepEqual(view(ada).roster.learners, []);
});

test("materials mix, move, update and reject invalid destinations and links", () => {
  const { change, view, courseId, itemId } = school();
  for (const type of ["lecture", "project", "reading"])
    change(ada, "addItem", { courseId, item: { type, title: type } });
  change(ada, "moveItem", { courseId, itemId, direction: "down" });
  change(ada, "updateItem", {
    courseId,
    itemId,
    item: { title: "Intro", type: "note", url: "https://example.org" },
  });
  const items = view(ada).courses[0].items;
  assert.deepEqual(
    items.map((i) => i.type),
    ["lecture", "note", "project", "reading"],
  );
  assert.equal(items[1].title, "Intro");
  assert.throws(() =>
    change(ada, "addItem", {
      courseId: "missing",
      item: { type: "note", title: "Lost" },
    }),
  );
  assert.throws(() =>
    change(ada, "addItem", {
      courseId,
      item: { type: "reading", title: "Link", url: "javascript:void(0)" },
    }),
  );
  change(ada, "removeItem", { courseId, itemId });
  assert.equal(view(ada).courses[0].count, 3);
});

test("legacy completion belongs to the owner only", () => {
  const uni = structuredClone(SEED_UNIVERSITIES[0]);
  const email = uni.ownerEmail;
  assert.equal(universityView(uni, ben), null);
  assert.equal(universityView(uni, email).courses[0].items[1].completed, true);
  assert.equal(
    universityView(uni, uni.collaborators[0]).courses[0].items[1].completed,
    false,
  );
  changeUniversity(uni, email, {
    action: "toggleItem",
    courseId: uni.courses[0].id,
    itemId: uni.courses[0].items[1].id,
  });
  assert.equal(universityView(uni, email).courses[0].items[1].completed, false);
});

test("only editors can order the curriculum and item progress survives a move", () => {
  const { change, view, courseId, itemId } = school();
  change(ben, "enrolUniversity");
  change(ben, "toggleItem", { courseId, itemId });
  assert.throws(
    () => change(ben, "moveCourse", { courseId, direction: "down" }),
    { status: 403 },
  );
  change(ada, "moveCourse", { courseId, direction: "down" });
  assert.equal(view(ben).courses[1].id, courseId);
  assert.equal(view(ben).courses[1].items[0].completed, true);
});

test("a course-only offer works without joining the university", () => {
  const { uni, change, view } = school();
  const courseId = uni.courses[2].id;
  change(ben, "enrolCourse", { courseId });
  assert.equal(view(ben).enrolled, false);
  assert.deepEqual(
    view(ben)
      .courses.filter((c) => c.study)
      .map((c) => c.id),
    [courseId],
  );
  change(ada, "updateCourse", {
    courseId,
    courseTitle: "Group",
    visibilityOverride: "university",
  });
  assert.equal(view(ben).courses.find((c) => c.id === courseId).study, false);
  change(ben, "leaveCourse", { courseId });
  assert.equal(view(ben).mine, false);
});
