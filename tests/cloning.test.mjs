import assert from "node:assert/strict";
import test from "node:test";
import {
  canCloneUniversity,
  changeUniversity,
  cloneUniversity,
  copyCourseToUniversity,
  CourseError,
  createUniversity,
} from "../src/lib/universities.ts";

function buildSourceUniversity() {
  const uni = createUniversity("alice@example.org", "Alice", {
    name: "Alice's Systems Guild",
    motto: "First principles",
    manifesto: "Deep systems study",
    visibility: "public",
    collabMode: "open",
  });
  uni.learners = ["student1@example.org", "student2@example.org"];
  uni.collaborators = ["editor@example.org"];
  uni.invitations = ["invited@example.org"];
  uni.progress = { "student1@example.org": ["item-1"] };

  changeUniversity(uni, "alice@example.org", {
    action: "addCourse",
    courseTitle: "Distributed Consensus",
    department: "Systems",
    description: "Raft and Paxos from scratch",
    visibilityOverride: "inherit",
  });
  const courseId = uni.courses[0].id;
  uni.courses[0].learners = ["student1@example.org"];
  changeUniversity(uni, "alice@example.org", {
    action: "addItem",
    courseId,
    item: {
      type: "reading",
      title: "Raft Paper",
      notes: "Read section 5 carefully",
    },
  });
  return uni;
}

test("copyCourseToUniversity copies course and materials without learners or progress", () => {
  const source = buildSourceUniversity();
  const target = createUniversity("bob@example.org", "Bob", {
    name: "Bob's Private Study",
    visibility: "private",
    collabMode: "solo",
  });

  const copied = copyCourseToUniversity(
    source,
    source.courses[0].id,
    target,
    "bob@example.org",
  );

  assert.equal(target.courses.length, 1);
  assert.notEqual(copied.id, source.courses[0].id);
  assert.equal(copied.title, "Distributed Consensus");
  assert.equal(copied.visibilityOverride, "private");
  assert.deepEqual(copied.learners, []);
  assert.equal(copied.items.length, 1);
  assert.notEqual(copied.items[0].id, source.courses[0].items[0].id);
  assert.equal(copied.items[0].completed, false);
});

test("cloneUniversity enforces clonePolicy and strips learners and progress", () => {
  const source = buildSourceUniversity();

  // Default: clonePolicy = none
  assert.equal(canCloneUniversity(source, "bob@example.org"), false);
  assert.throws(
    () =>
      cloneUniversity(source, "bob@example.org", "Bob", {
        name: "Bob's Clone",
      }),
    (err) => err instanceof CourseError && err.status === 403,
  );

  // Selected people only
  changeUniversity(source, "alice@example.org", {
    action: "updateSettings",
    clonePolicy: "selected",
    allowedCloners: "carol@example.org",
  });
  assert.equal(canCloneUniversity(source, "bob@example.org"), false);
  assert.equal(canCloneUniversity(source, "carol@example.org"), true);

  // Everyone
  changeUniversity(source, "alice@example.org", {
    action: "updateSettings",
    clonePolicy: "everyone",
  });
  const cloned = cloneUniversity(source, "bob@example.org", "Bob", {
    name: "Bob's Systems University",
    motto: "My own motto",
    manifesto: "Adapted for my pace",
  });

  assert.equal(cloned.name, "Bob's Systems University");
  assert.equal(cloned.motto, "My own motto");
  assert.equal(cloned.ownerEmail, "bob@example.org");
  assert.equal(cloned.visibility, "private");
  assert.equal(cloned.collabMode, "solo");
  assert.deepEqual(cloned.learners, []);
  assert.deepEqual(cloned.collaborators, []);
  assert.deepEqual(cloned.invitations, []);
  assert.deepEqual(cloned.progress, {});
  assert.equal(cloned.clonedFrom?.id, source.id);
  assert.equal(cloned.courses.length, 1);
  assert.equal(cloned.courses[0].items.length, 1);
});
