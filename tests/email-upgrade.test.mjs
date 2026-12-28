import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  isEmailDeliveryConfigured,
  sendEmail,
  setEmailSenderForTest,
} from "../src/lib/email.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  adminConfirmStudentEmail,
  confirmEmailUpgrade,
  createStudentAccount,
  EMAIL_UPGRADE_TTL_MS,
  MAX_EMAIL_UPGRADE_ATTEMPTS,
  requestEmailUpgrade,
  StudentError,
} from "../src/lib/students.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

test("email upgrade hashes code at rest, limits wrong attempts to 5, and expires codes", () => {
  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Confirm Uni",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);

  createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Learner A",
    pin: "654321",
    studentId: "STU-501",
    consentConfirmed: true,
    createdBy: "teacher@example.org",
  });

  const oldIdent = "student:stu-501";
  const t0 = 1_700_000_000_000;
  const { code } = requestEmailUpgrade(db, oldIdent, "learner-a@example.org", t0);

  // Code must not be stored in plaintext inside db.emailUpgrades
  const stored = db.emailUpgrades[oldIdent];
  assert.ok(stored.codeHash);
  assert.equal(stored.code, undefined);
  assert.equal(JSON.stringify(stored).includes(code), false);

  // 4 wrong attempts keep the token alive with decremented attempts
  for (let i = 1; i < MAX_EMAIL_UPGRADE_ATTEMPTS; i++) {
    assert.throws(
      () => confirmEmailUpgrade(db, oldIdent, "000000", t0 + i * 1000),
      (err) => err instanceof StudentError && err.status === 400,
    );
    assert.equal(db.emailUpgrades[oldIdent].attempts, i);
  }

  // 5th wrong attempt invalidates the token with 429
  assert.throws(
    () => confirmEmailUpgrade(db, oldIdent, "000000", t0 + 10_000),
    (err) => err instanceof StudentError && err.status === 429,
  );
  assert.equal(db.emailUpgrades[oldIdent], undefined);

  // Even the real code no longer works after exhaustion
  assert.throws(
    () => confirmEmailUpgrade(db, oldIdent, code, t0 + 11_000),
    (err) => err instanceof StudentError && err.status === 404,
  );

  // Expired code is rejected and deleted
  const second = requestEmailUpgrade(db, oldIdent, "learner-a@example.org", t0);
  assert.throws(
    () =>
      confirmEmailUpgrade(
        db,
        oldIdent,
        second.code,
        t0 + EMAIL_UPGRADE_TTL_MS + 1,
      ),
    (err) => err instanceof StudentError && err.status === 400,
  );
  assert.equal(db.emailUpgrades[oldIdent], undefined);
});

test("email delivery configuration check and inbox delivery", async () => {
  setEmailSenderForTest(null);
  assert.equal(isEmailDeliveryConfigured({}), false);
  assert.equal(
    isEmailDeliveryConfigured({ EMAIL_FROM: "noreply@example.org" }),
    false,
  );
  assert.equal(
    isEmailDeliveryConfigured({
      EMAIL_FROM: "noreply@example.org",
      RESEND_API_KEY: "re_test",
    }),
    true,
  );
  assert.equal(
    isEmailDeliveryConfigured({
      EMAIL_FROM: "noreply@example.org",
      SMTP_HOST: "smtp.example.org",
    }),
    true,
  );

  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });
  try {
    assert.equal(isEmailDeliveryConfigured({}), true);
    await sendEmail({
      to: "student@example.org",
      subject: "Confirm",
      text: "Code: 123456",
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "student@example.org");
    assert.ok(sent[0].text.includes("123456"));
  } finally {
    setEmailSenderForTest(null);
  }
});

test("adminConfirmStudentEmail migrates all student records in person and refuses taken emails", () => {
  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "In-Person Uni",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, "teacher@example.org", {
    action: "addCourse",
    courseTitle: "Physics",
    visibilityOverride: "university",
  });
  db.universities.push(uni);

  createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Learner B",
    pin: "654321",
    studentId: "STU-502",
    consentConfirmed: true,
    createdBy: "teacher@example.org",
  });

  const oldIdent = "student:stu-502";
  uni.progress = { [oldIdent]: ["item-1"] };
  db.submissions.push({
    id: "sub-502",
    universityId: uni.id,
    courseId: uni.courses[0].id,
    itemId: "item-1",
    learnerEmail: oldIdent,
    learnerName: "Learner B",
    answerText: "Lab notes",
    status: "submitted",
    createdAt: new Date().toISOString(),
  });

  assert.throws(
    () =>
      adminConfirmStudentEmail(
        db,
        uni.id,
        "STU-502",
        "scholar@youteachyou.edu",
      ),
    (err) => err instanceof StudentError && err.status === 409,
  );

  const { student } = adminConfirmStudentEmail(
    db,
    uni.id,
    "STU-502",
    "learner-b@example.org",
  );
  assert.equal(student.email, "learner-b@example.org");
  assert.deepEqual(uni.progress["learner-b@example.org"], ["item-1"]);
  assert.equal(
    db.submissions.find((s) => s.id === "sub-502")?.learnerEmail,
    "learner-b@example.org",
  );
});

test("email-upgrade route and panel never return or display the confirmation code", () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/account/email-upgrade/route.ts"),
    "utf8",
  );
  const panelSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/EmailUpgradePanel.tsx"),
    "utf8",
  );

  assert.equal(routeSrc.includes("confirmationCode"), false);
  assert.equal(panelSrc.includes("confirmationCode"), false);
  assert.equal(panelSrc.includes("devCode"), false);
  assert.ok(routeSrc.includes("isEmailDeliveryConfigured"));
  assert.ok(routeSrc.includes("sendEmail"));
  assert.ok(routeSrc.includes("unstable_update"));
});
