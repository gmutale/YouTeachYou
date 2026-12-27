import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  authenticateStudent,
  confirmEmailUpgrade,
  createStudentAccount,
  MAX_PIN_ATTEMPTS,
  requestEmailUpgrade,
  resetStudentPin,
  StudentError,
  studentIdentifier,
} from "../src/lib/students.ts";
import {
  changeUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canPublishUniversity, ensureAccount } from "../src/lib/vetting.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

test("student accounts require consent, ID + PIN, lock out after wrong PINs, and support PIN reset and later email", () => {
  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Community School",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(uni);

  // Consent tick box required
  assert.throws(
    () =>
      createStudentAccount(db, {
        universityId: uni.id,
        displayName: "Chanda",
        pin: "4321",
        consentConfirmed: false,
        createdBy: "teacher@example.org",
      }),
    (err) => err instanceof StudentError && err.status === 400,
  );

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Chanda",
    pin: "432100",
    studentId: "STU-101",
    consentConfirmed: true,
    createdBy: "teacher@example.org",
  });
  assert.equal(student.id, "STU-101");
  assert.equal(student.email, undefined);
  assert.ok(uni.learners?.includes("student:stu-101"));

  // ID alone fails
  assert.equal(authenticateStudent(db, "STU-101", "").ok, false);

  // Lockout after 5 wrong PINs
  const baseNow = Date.now();
  for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) {
    const res = authenticateStudent(db, "STU-101", "999999", baseNow + i * 100);
    assert.equal(res.ok, false);
  }
  const lockedRes = authenticateStudent(db, "STU-101", "432100", baseNow + 1000);
  assert.equal(lockedRes.ok, false);

  // Volunteer PIN reset clears lockout
  resetStudentPin(db, uni.id, "STU-101", "778899");
  const okRes = authenticateStudent(db, "STU-101", "778899", baseNow + 2000);
  assert.equal(okRes.ok, true);
  assert.ok(student.lastActiveAt);

  // Email can be added later via confirmation code
  const { code } = requestEmailUpgrade(
    db,
    "student:stu-101",
    "chanda@example.org",
    baseNow + 3000,
  );
  confirmEmailUpgrade(db, "student:stu-101", code, baseNow + 4000);
  assert.equal(studentIdentifier(student), "chanda@example.org");
  assert.ok(uni.learners?.includes("chanda@example.org"));
});

test("multi-language translations are saved and exposed on course views", () => {
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Polyglot School",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, "teacher@example.org", {
    action: "addCourse",
    courseTitle: "Solar Basics",
    department: "Energy",
    visibilityOverride: "inherit",
  });
  const courseId = uni.courses[0].id;
  changeUniversity(uni, "teacher@example.org", {
    action: "addItem",
    courseId,
    item: { type: "reading", title: "Panel wiring", notes: "Keep dry" },
  });
  const itemId = uni.courses[0].items[0].id;

  changeUniversity(uni, "teacher@example.org", {
    action: "setTranslation",
    courseId,
    language: "ny",
    courseTitle: "Maphunziro a Dzuwa",
    description: "Zofunikira za mphamvu ya dzuwa",
    items: {
      [itemId]: { title: "Kulumikiza mawaya", notes: "Sungani pamalo owuma" },
    },
  });

  const view = universityView(uni, "teacher@example.org", true);
  assert.equal(
    view?.courses[0].translations?.ny?.title,
    "Maphunziro a Dzuwa",
  );
  assert.equal(
    view?.courses[0].translations?.ny?.items?.[itemId]?.title,
    "Kulumikiza mawaya",
  );
});

test("approved NGO account can publish with free pass", () => {
  const db = freshDb();
  const { account } = ensureAccount(db, "ngo@trust.org", "Trust Org");
  assert.equal(canPublishUniversity(db, "ngo@trust.org"), false);

  account.ngoStatus = "approved";
  account.status = "approved";
  account.publishingPaid = true;
  account.publisherPlan = "ngo-free";

  assert.equal(canPublishUniversity(db, "ngo@trust.org"), true);
});
