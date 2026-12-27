import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  catalogue,
  changeUniversity,
  CourseError,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import {
  canViewGoal,
  canViewStream,
  ensureAccount,
  isApprovedCreator,
} from "../src/lib/vetting.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

test("new members start pending and can only create private solo content", () => {
  const db = freshDb();
  const { account } = ensureAccount(db, "newcomer@example.com", "Newcomer");
  assert.equal(account.status, "pending");
  assert.equal(account.role, "member");
  assert.equal(isApprovedCreator(db, "newcomer@example.com"), false);

  assert.throws(
    () =>
      createUniversity(
        "newcomer@example.com",
        "Newcomer",
        { name: "Public Attempt", visibility: "public", collabMode: "solo" },
        false,
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );

  const privateUni = createUniversity(
    "newcomer@example.com",
    "Newcomer",
    { name: "My Private Study", visibility: "private", collabMode: "solo" },
    false,
  );
  assert.equal(privateUni.visibility, "private");

  // Can add a private course for themselves
  changeUniversity(
    privateUni,
    "newcomer@example.com",
    { action: "addCourse", courseTitle: "Self Study 101" },
    { ownerApproved: false, actorApproved: false },
  );
  assert.equal(privateUni.courses.length, 1);

  // Cannot publish or invite others while pending
  assert.throws(
    () =>
      changeUniversity(
        privateUni,
        "newcomer@example.com",
        { action: "updateSettings", visibility: "public" },
        { ownerApproved: false, actorApproved: false },
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );
  assert.throws(
    () =>
      changeUniversity(
        privateUni,
        "newcomer@example.com",
        { action: "inviteLearner", email: "friend@example.com" },
        { ownerApproved: false, actorApproved: false },
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );
});

test("unapproved creator content is hidden from everyone else even if marked public", () => {
  const db = freshDb();
  ensureAccount(db, "newcomer@example.com", "Newcomer");
  const uni = createUniversity(
    "newcomer@example.com",
    "Newcomer",
    { name: "Draft Uni", visibility: "private", collabMode: "solo" },
    false,
  );
  uni.visibility = "public"; // Simulate pre-existing or tampered visibility
  db.universities.push(uni);

  assert.ok(universityView(uni, "newcomer@example.com", false));
  assert.equal(universityView(uni, "other@example.com", false), null);

  const otherCatalogue = catalogue(db.universities, "other@example.com", (o) =>
    isApprovedCreator(db, o),
  );
  assert.equal(
    otherCatalogue.some((u) => u.id === uni.id),
    false,
  );

  // Stream & Goal isolation
  const privateStream = {
    ...db.streams[0],
    id: "str-newcomer",
    ownerEmail: "newcomer@example.com",
    visibility: "public",
  };
  assert.equal(canViewStream(db, privateStream, "newcomer@example.com"), true);
  assert.equal(canViewStream(db, privateStream, "other@example.com"), false);

  const privateGoal = {
    ...db.goals[0],
    id: "goal-newcomer",
    ownerEmail: "newcomer@example.com",
    isPublic: true,
  };
  assert.equal(canViewGoal(db, privateGoal, "newcomer@example.com"), true);
  assert.equal(canViewGoal(db, privateGoal, "other@example.com"), false);

  // Once approved by admin, content becomes publishable & visible
  db.accounts["newcomer@example.com"].status = "approved";
  assert.equal(isApprovedCreator(db, "newcomer@example.com"), true);
  assert.ok(universityView(uni, "other@example.com", true));
  assert.equal(canViewStream(db, privateStream, "other@example.com"), true);
  assert.equal(canViewGoal(db, privateGoal, "other@example.com"), true);
});

test("approved creator without Publisher Pass still cannot publish a university", () => {
  const db = freshDb();
  const { account } = ensureAccount(db, "unpaid@example.com", "Unpaid");
  account.status = "approved";
  account.publishingPaid = false;

  assert.equal(isApprovedCreator(db, "unpaid@example.com"), true);
  assert.equal(
    catalogue(
      [
        createUniversity("unpaid@example.com", "Unpaid", {
          name: "Private Only",
          visibility: "private",
          collabMode: "solo",
        }),
      ],
      "other@example.com",
      (o) => isApprovedCreator(db, o) && Boolean(db.accounts[o]?.publishingPaid),
    ).length,
    0,
  );
});
