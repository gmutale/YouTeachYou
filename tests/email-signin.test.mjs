import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { setEmailSenderForTest } from "../src/lib/email.ts";
import {
  authorizeEmailSignInCode,
  buildEmailSignInMessage,
  EMAIL_SIGNIN_CODE_TTL_MS,
  EMAIL_SIGNIN_MAX_ATTEMPTS,
  EMAIL_SIGNIN_SENT_MESSAGE,
  GENERIC_EMAIL_CODE_AUTH_ERROR,
  isEmailSignInEnabled,
  requestEmailSignInCode,
  resetEmailSignInWarningForTest,
} from "../src/lib/emailSignIn.ts";
import {
  clearRateLimitsForTest,
  DEFAULT_EMAIL_CODE_EMAIL_RATE_LIMIT_MAX,
  DEFAULT_EMAIL_CODE_EMAIL_RATE_LIMIT_WINDOW_MS,
  DEFAULT_EMAIL_CODE_IP_RATE_LIMIT_MAX,
  DEFAULT_EMAIL_CODE_IP_RATE_LIMIT_WINDOW_MS,
  DEFAULT_EMAIL_CODE_VERIFY_RATE_LIMIT_MAX,
  DEFAULT_EMAIL_CODE_VERIFY_RATE_LIMIT_WINDOW_MS,
  getEmailCodeRateLimitConfig,
} from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  createSignInTranslator,
  pickPreferredSignInLanguage,
  SUPPORTED_SIGNIN_LANGUAGES,
} from "../src/lib/signInI18n.ts";
import {
  authenticateStudent,
  confirmEmailUpgrade,
  createStudentAccount,
  requestEmailUpgrade,
} from "../src/lib/students.ts";
import {
  catalogue,
  changeUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canPublishUniversity, ensureAccount, isAdminEmail } from "../src/lib/vetting.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function extractCodeFromMessage(msg) {
  const match = msg.text.match(/\b(\d{6})\b/);
  assert.ok(match, `Expected a 6-digit code in email text: ${msg.text}`);
  return match[1];
}

test("code creation, hashing at rest, expiry after 10 minutes, and single use", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });

  try {
    const t0 = 1_750_000_000_000;
    const headers = new Headers({ "x-forwarded-for": "198.51.100.10" });

    // Request code for a brand-new address
    const reqRes = await requestEmailSignInCode(db, {
      email: "  New.Staff@School.EDU ",
      headers,
      nowMs: t0,
    });
    assert.equal(reqRes.ok, true);
    assert.equal(reqRes.status, 200);
    assert.equal(reqRes.message, EMAIL_SIGNIN_SENT_MESSAGE);
    // Response never exposes the code
    assert.equal(JSON.stringify(reqRes).includes("code"), true); // "a code is on its way"
    assert.equal(/\d{6}/.test(JSON.stringify(reqRes)), false);

    // Account is NOT created yet on code request
    assert.equal(db.accounts["new.staff@school.edu"], undefined);

    assert.equal(sent.length, 1);
    const code = extractCodeFromMessage(sent[0]);
    assert.match(code, /^\d{6}$/);

    // Stored only as a hash in lowercase key, never plaintext
    const stored = db.emailSignInCodes["new.staff@school.edu"];
    assert.ok(stored);
    assert.ok(stored.codeHash && stored.codeHash.includes(":"));
    assert.equal(stored.attempts, 0);
    assert.equal(JSON.stringify(stored).includes(code), false);
    assert.equal(Date.parse(stored.expiresAt), t0 + EMAIL_SIGNIN_CODE_TTL_MS);
    assert.equal(EMAIL_SIGNIN_CODE_TTL_MS, 10 * 60 * 1000);

    // Pasted code with spaces works and creates account on first successful sign-in
    const authRes = authorizeEmailSignInCode(db, {
      email: "NEW.STAFF@school.edu",
      code: ` ${code.slice(0, 3)} ${code.slice(3)} `,
      headers,
      nowMs: t0 + 9 * 60 * 1000 + 59 * 1000, // 9m59s -> valid
    });
    assert.equal(authRes.ok, true);
    if (authRes.ok) {
      assert.equal(authRes.user.email, "new.staff@school.edu");
      assert.equal(authRes.user.id, "new.staff@school.edu");
    }
    assert.ok(db.accounts["new.staff@school.edu"]);

    // Single use: code is deleted immediately and reusing it is refused
    assert.equal(db.emailSignInCodes["new.staff@school.edu"], undefined);
    const reuse = authorizeEmailSignInCode(db, {
      email: "new.staff@school.edu",
      code,
      headers,
      nowMs: t0 + 9 * 60 * 1000 + 59 * 1000 + 500,
    });
    assert.equal(reuse.ok, false);
    if (!reuse.ok) {
      assert.equal(reuse.error, GENERIC_EMAIL_CODE_AUTH_ERROR);
    }

    // Expiry: code is refused and deleted after 10 minutes
    const req2 = await requestEmailSignInCode(db, {
      email: "expiry@school.edu",
      headers,
      nowMs: t0,
    });
    assert.equal(req2.ok, true);
    const code2 = extractCodeFromMessage(sent[1]);
    const expiredRes = authorizeEmailSignInCode(db, {
      email: "expiry@school.edu",
      code: code2,
      headers,
      nowMs: t0 + EMAIL_SIGNIN_CODE_TTL_MS + 1,
    });
    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) {
      assert.equal(expiredRes.reason, "expired");
      assert.equal(expiredRes.error, GENERIC_EMAIL_CODE_AUTH_ERROR);
    }
    assert.equal(db.emailSignInCodes["expiry@school.edu"], undefined);
  } finally {
    setEmailSenderForTest(null);
  }
});

test("wrong-try lockout invalidates code after 5 wrong attempts and replacement cancels old code", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });

  try {
    const t0 = 1_750_000_100_000;
    const headers = new Headers({ "x-forwarded-for": "198.51.100.11" });

    // Wrong-try lockout
    await requestEmailSignInCode(db, {
      email: "lockout@school.edu",
      headers,
      nowMs: t0,
    });
    const realCode = extractCodeFromMessage(sent[0]);

    // 4 wrong tries keep code alive and increment attempts
    for (let i = 1; i < EMAIL_SIGNIN_MAX_ATTEMPTS; i++) {
      const bad = authorizeEmailSignInCode(db, {
        email: "lockout@school.edu",
        code: "000000",
        headers,
        nowMs: t0 + i * 1000,
      });
      assert.equal(bad.ok, false);
      assert.equal(db.emailSignInCodes["lockout@school.edu"].attempts, i);
    }

    // 5th wrong try locks and deletes that code
    const fifth = authorizeEmailSignInCode(db, {
      email: "lockout@school.edu",
      code: "000000",
      headers,
      nowMs: t0 + 10_000,
    });
    assert.equal(fifth.ok, false);
    if (!fifth.ok) {
      assert.equal(fifth.reason, "locked");
    }
    assert.equal(db.emailSignInCodes["lockout@school.edu"], undefined);

    // Real code no longer works after 5th wrong attempt
    const afterLock = authorizeEmailSignInCode(db, {
      email: "lockout@school.edu",
      code: realCode,
      headers,
      nowMs: t0 + 11_000,
    });
    assert.equal(afterLock.ok, false);

    // Sending a new code cancels the old one
    await requestEmailSignInCode(db, {
      email: "replace@school.edu",
      headers,
      nowMs: t0,
    });
    const firstCode = extractCodeFromMessage(sent[1]);

    await requestEmailSignInCode(db, {
      email: "replace@school.edu",
      headers,
      nowMs: t0 + 20_000,
    });
    const secondCode = extractCodeFromMessage(sent[2]);

    // Old code is refused (unless by 1-in-900000 chance identical, check different or test safely)
    if (firstCode !== secondCode) {
      const oldAttempt = authorizeEmailSignInCode(db, {
        email: "replace@school.edu",
        code: firstCode,
        headers,
        nowMs: t0 + 21_000,
      });
      assert.equal(oldAttempt.ok, false);
    }

    // New code succeeds
    const newAttempt = authorizeEmailSignInCode(db, {
      email: "replace@school.edu",
      code: secondCode,
      headers,
      nowMs: t0 + 22_000,
    });
    assert.equal(newAttempt.ok, true);
  } finally {
    setEmailSenderForTest(null);
  }
});

test("rate limits per email, per IP, failed code entries, env vars, and YTY_TRUSTED_PROXY", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });

  try {
    // Default config & env overrides
    assert.deepEqual(getEmailCodeRateLimitConfig({}), {
      emailMaxRequests: DEFAULT_EMAIL_CODE_EMAIL_RATE_LIMIT_MAX,
      emailWindowMs: DEFAULT_EMAIL_CODE_EMAIL_RATE_LIMIT_WINDOW_MS,
      ipMaxRequests: DEFAULT_EMAIL_CODE_IP_RATE_LIMIT_MAX,
      ipWindowMs: DEFAULT_EMAIL_CODE_IP_RATE_LIMIT_WINDOW_MS,
      verifyMaxFailures: DEFAULT_EMAIL_CODE_VERIFY_RATE_LIMIT_MAX,
      verifyWindowMs: DEFAULT_EMAIL_CODE_VERIFY_RATE_LIMIT_WINDOW_MS,
    });
    assert.deepEqual(
      getEmailCodeRateLimitConfig({
        YTY_EMAIL_CODE_EMAIL_RATE_LIMIT_MAX: "3",
        YTY_EMAIL_CODE_EMAIL_RATE_LIMIT_WINDOW_SECONDS: "1800",
        YTY_EMAIL_CODE_IP_RATE_LIMIT_MAX: "8",
        YTY_EMAIL_CODE_IP_RATE_LIMIT_WINDOW_SECONDS: "600",
        YTY_EMAIL_CODE_VERIFY_RATE_LIMIT_MAX: "4",
        YTY_EMAIL_CODE_VERIFY_RATE_LIMIT_WINDOW_SECONDS: "120",
      }),
      {
        emailMaxRequests: 3,
        emailWindowMs: 1_800_000,
        ipMaxRequests: 8,
        ipWindowMs: 600_000,
        verifyMaxFailures: 4,
        verifyWindowMs: 120_000,
      },
    );

    const t0 = 1_750_000_200_000;
    const tightEnv = {
      YTY_TRUSTED_PROXY: "cloudflare",
      YTY_EMAIL_CODE_EMAIL_RATE_LIMIT_MAX: "2",
      YTY_EMAIL_CODE_EMAIL_RATE_LIMIT_WINDOW_SECONDS: "3600",
      YTY_EMAIL_CODE_IP_RATE_LIMIT_MAX: "4",
      YTY_EMAIL_CODE_IP_RATE_LIMIT_WINDOW_SECONDS: "3600",
      YTY_EMAIL_CODE_VERIFY_RATE_LIMIT_MAX: "3",
      YTY_EMAIL_CODE_VERIFY_RATE_LIMIT_WINDOW_SECONDS: "900",
    };

    // Per-email limit: 2 requests succeed, 3rd returns 429 even from a different IP
    const ipA = new Headers({ "cf-connecting-ip": "203.0.113.10" });
    const ipB = new Headers({ "cf-connecting-ip": "203.0.113.11" });
    const ipC = new Headers({ "cf-connecting-ip": "203.0.113.12" });

    assert.equal(
      (
        await requestEmailSignInCode(db, {
          email: "staff@school.edu",
          headers: ipA,
          env: tightEnv,
          nowMs: t0,
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await requestEmailSignInCode(db, {
          email: "staff@school.edu",
          headers: ipB,
          env: tightEnv,
          nowMs: t0 + 1000,
        })
      ).ok,
      true,
    );
    const emailBlocked = await requestEmailSignInCode(db, {
      email: "staff@school.edu",
      headers: ipC,
      env: tightEnv,
      nowMs: t0 + 2000,
    });
    assert.equal(emailBlocked.ok, false);
    if (!emailBlocked.ok) {
      assert.equal(emailBlocked.status, 429);
      assert.equal(emailBlocked.rateLimited, true);
    }

    // Per-IP limit: 4 total requests across different emails from ipD succeed, 5th returns 429
    const ipD = new Headers({ "cf-connecting-ip": "203.0.113.20" });
    for (let i = 1; i <= 4; i++) {
      const r = await requestEmailSignInCode(db, {
        email: `person${i}@school.edu`,
        headers: ipD,
        env: tightEnv,
        nowMs: t0 + i * 1000,
      });
      assert.equal(r.ok, true);
    }
    const ipBlocked = await requestEmailSignInCode(db, {
      email: "person5@school.edu",
      headers: ipD,
      env: tightEnv,
      nowMs: t0 + 6000,
    });
    assert.equal(ipBlocked.ok, false);
    if (!ipBlocked.ok) {
      assert.equal(ipBlocked.status, 429);
    }

    // In default apache mode, forged cf-connecting-ip is ignored and rightmost XFF is used
    const apacheEnv = {
      YTY_TRUSTED_PROXY: "apache",
      YTY_EMAIL_CODE_IP_RATE_LIMIT_MAX: "1",
      YTY_EMAIL_CODE_IP_RATE_LIMIT_WINDOW_SECONDS: "3600",
    };
    const r1 = await requestEmailSignInCode(db, {
      email: "apache1@school.edu",
      headers: new Headers({
        "cf-connecting-ip": "1.1.1.1",
        "x-forwarded-for": "9.9.9.9, 198.51.100.88",
      }),
      env: apacheEnv,
      nowMs: t0,
    });
    assert.equal(r1.ok, true);
    const r2 = await requestEmailSignInCode(db, {
      email: "apache2@school.edu",
      headers: new Headers({
        "cf-connecting-ip": "2.2.2.2", // spoofed differently, same rightmost XFF
        "x-forwarded-for": "8.8.8.8, 198.51.100.88",
      }),
      env: apacheEnv,
      nowMs: t0 + 1000,
    });
    assert.equal(r2.ok, false);
    if (!r2.ok) assert.equal(r2.status, 429);

    // Failed code entries per-IP rate limit (successful entries do NOT consume budget)
    const verifyIp = new Headers({ "cf-connecting-ip": "203.0.113.55" });
    const person1Code = extractCodeFromMessage(
      sent.find((m) => m.to === "person1@school.edu"),
    );
    const person2Code = extractCodeFromMessage(
      sent.find((m) => m.to === "person2@school.edu"),
    );
    const person3Code = extractCodeFromMessage(
      sent.find((m) => m.to === "person3@school.edu"),
    );
    const person4Code = extractCodeFromMessage(
      sent.find((m) => m.to === "person4@school.edu"),
    );

    // 3 successful sign-ins do NOT consume the 3-failure verify limit
    assert.equal(
      authorizeEmailSignInCode(db, {
        email: "person1@school.edu",
        code: person1Code,
        headers: verifyIp,
        env: tightEnv,
        nowMs: t0 + 10_000,
      }).ok,
      true,
    );
    assert.equal(
      authorizeEmailSignInCode(db, {
        email: "person2@school.edu",
        code: person2Code,
        headers: verifyIp,
        env: tightEnv,
        nowMs: t0 + 11_000,
      }).ok,
      true,
    );
    assert.equal(
      authorizeEmailSignInCode(db, {
        email: "person3@school.edu",
        code: person3Code,
        headers: verifyIp,
        env: tightEnv,
        nowMs: t0 + 12_000,
      }).ok,
      true,
    );

    // 3 failed attempts exhaust the per-IP verify failure limit
    for (let i = 0; i < 3; i++) {
      const fail = authorizeEmailSignInCode(db, {
        email: "person4@school.edu",
        code: "000000",
        headers: verifyIp,
        env: tightEnv,
        nowMs: t0 + 15_000 + i * 1000,
      });
      assert.equal(fail.ok, false);
      if (!fail.ok) assert.notEqual(fail.rateLimited, true);
    }

    // 4th attempt (even with valid code) is blocked by per-IP failed-entry rate limit
    const throttled = authorizeEmailSignInCode(db, {
      email: "person4@school.edu",
      code: person4Code,
      headers: verifyIp,
      env: tightEnv,
      nowMs: t0 + 20_000,
    });
    assert.equal(throttled.ok, false);
    if (!throttled.ok) {
      assert.equal(throttled.rateLimited, true);
      assert.equal(throttled.error, GENERIC_EMAIL_CODE_AUTH_ERROR);
    }
  } finally {
    setEmailSenderForTest(null);
  }
});

test("same-account matching with Google, staff invite pickup and editing, learner invite, student upgrade, and admin", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });

  try {
    const t0 = 1_750_000_300_000;
    const headers = new Headers({ "x-forwarded-for": "198.51.100.30" });

    // Owner (approved publisher) creates an invite-collaborative university and invites a school staff address
    const ownerEmail = "scholar@youteachyou.edu";
    const uni = createUniversity(ownerEmail, "Sovereign Scholar", {
      name: "Riverside Community College",
      visibility: "invite-only",
      collabMode: "invite",
    });
    changeUniversity(uni, ownerEmail, {
      action: "addCourse",
      courseTitle: "Intro Biology",
      visibilityOverride: "university",
    });
    changeUniversity(uni, ownerEmail, {
      action: "inviteCollaborator",
      email: "Staff.Teacher@School.ORG",
    });
    changeUniversity(uni, ownerEmail, {
      action: "inviteLearner",
      email: "Learner@School.ORG",
    });
    db.universities.push(uni);

    // 1. Staff member with ONLY a school address signs in by code
    const staffReq = await requestEmailSignInCode(db, {
      email: "staff.teacher@school.org",
      headers,
      nowMs: t0,
    });
    assert.equal(staffReq.ok, true);
    const staffCode = extractCodeFromMessage(sent.at(-1));
    const staffAuth = authorizeEmailSignInCode(db, {
      email: "STAFF.TEACHER@school.org",
      code: staffCode,
      headers,
      nowMs: t0 + 1000,
    });
    assert.equal(staffAuth.ok, true);
    assert.equal(staffAuth.user.email, "staff.teacher@school.org");

    // Staff member finds the university waiting in their catalogue and edits it (even while newly created account is pending)
    const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
    assert.equal(ownerApproved, true);
    const staffCatalogue = catalogue(
      db.universities,
      staffAuth.user.email,
      (o) => canPublishUniversity(db, o),
    );
    const staffUniView = staffCatalogue.find((u) => u.id === uni.id);
    assert.ok(staffUniView);
    assert.equal(staffUniView.editor, true);
    assert.equal(staffUniView.mine, true);

    // Staff member edits the university: adds a new course and adds a lesson item
    changeUniversity(
      uni,
      staffAuth.user.email,
      { action: "addCourse", courseTitle: "Field Botany" },
      { ownerApproved, actorApproved: false },
    );
    assert.equal(uni.courses.length, 2);
    changeUniversity(
      uni,
      staffAuth.user.email,
      {
        action: "addItem",
        courseId: uni.courses[0].id,
        item: { type: "reading", title: "Cell Structure Notes" },
      },
      { ownerApproved, actorApproved: false },
    );
    assert.equal(uni.courses[0].items.length, 1);

    // Staff marks progress on an item
    changeUniversity(
      uni,
      staffAuth.user.email,
      {
        action: "toggleItem",
        courseId: uni.courses[0].id,
        itemId: uni.courses[0].items[0].id,
      },
      { ownerApproved, actorApproved: false },
    );

    // 2. Later, the SAME address signs in with Google (mixed case + full name)
    const googleEmail = "Staff.Teacher@School.org".toLowerCase();
    const { account: googleAccount, created: googleCreated } = ensureAccount(
      db,
      googleEmail,
      "Ms. Grace Banda",
    );
    assert.equal(googleCreated, false); // Same account, NOT a duplicate!
    assert.equal(googleAccount.email, "staff.teacher@school.org");
    assert.equal(googleAccount.name, "Ms. Grace Banda");

    // Same university editor access, courses, and progress are preserved
    const afterGoogleView = universityView(uni, "Staff.Teacher@School.org", ownerApproved);
    assert.ok(afterGoogleView);
    assert.equal(afterGoogleView.editor, true);
    assert.equal(afterGoogleView.courses[0].items[0].completed, true);

    // Signing in by code AGAIN preserves the Google full name instead of clobbering it
    await requestEmailSignInCode(db, {
      email: "staff.teacher@school.org",
      headers,
      nowMs: t0 + 5000,
    });
    const staffCode2 = extractCodeFromMessage(sent.at(-1));
    const staffAuth2 = authorizeEmailSignInCode(db, {
      email: "staff.teacher@school.org",
      code: staffCode2,
      headers,
      nowMs: t0 + 6000,
    });
    assert.equal(staffAuth2.ok, true);
    if (staffAuth2.ok) {
      assert.equal(staffAuth2.user.name, "Ms. Grace Banda");
    }

    // 3. Learner invite pickup via code sign-in
    await requestEmailSignInCode(db, {
      email: "learner@school.org",
      headers,
      nowMs: t0 + 7000,
    });
    const learnerAuth = authorizeEmailSignInCode(db, {
      email: "learner@school.org",
      code: extractCodeFromMessage(sent.at(-1)),
      headers,
      nowMs: t0 + 8000,
    });
    assert.equal(learnerAuth.ok, true);
    const learnerView = universityView(uni, learnerAuth.user.email, ownerApproved);
    assert.ok(learnerView);
    assert.equal(learnerView.invited, true);
    changeUniversity(uni, learnerAuth.user.email, { action: "enrolUniversity" }, { ownerApproved });
    assert.ok(uni.learners?.includes("learner@school.org"));

    // 4. Student who upgraded to a confirmed email can sign in by code AND ID+PIN still works
    createStudentAccount(db, {
      universityId: uni.id,
      displayName: "Chanda Phiri",
      pin: "654321",
      studentId: "STU-777",
      consentConfirmed: true,
      createdBy: ownerEmail,
    });
    const { code: upgradeCode } = requestEmailUpgrade(
      db,
      "student:stu-777",
      "chanda@school.org",
      t0,
    );
    confirmEmailUpgrade(db, "student:stu-777", upgradeCode, t0 + 1000);

    // ID & PIN sign-in still works
    const pinAuth = authenticateStudent(db, "STU-777", "654321", t0 + 2000);
    assert.equal(pinAuth.ok, true);

    // Code sign-in works at upgraded email and preserves student display name
    await requestEmailSignInCode(db, {
      email: "chanda@school.org",
      headers,
      nowMs: t0 + 9000,
    });
    const studentCodeAuth = authorizeEmailSignInCode(db, {
      email: "chanda@school.org",
      code: extractCodeFromMessage(sent.at(-1)),
      headers,
      nowMs: t0 + 10_000,
    });
    assert.equal(studentCodeAuth.ok, true);
    if (studentCodeAuth.ok) {
      assert.equal(studentCodeAuth.user.email, "chanda@school.org");
      assert.equal(studentCodeAuth.user.name, "Chanda Phiri");
    }

    // 5. Site admin listed in YTY_ADMIN_EMAILS can sign in by code
    const prevAdmins = process.env.YTY_ADMIN_EMAILS;
    process.env.YTY_ADMIN_EMAILS = "director@school.org,gmutale@gmail.com";
    try {
      await requestEmailSignInCode(db, {
        email: "director@school.org",
        headers,
        nowMs: t0 + 11_000,
      });
      const adminAuth = authorizeEmailSignInCode(db, {
        email: "director@school.org",
        code: extractCodeFromMessage(sent.at(-1)),
        headers,
        nowMs: t0 + 12_000,
      });
      assert.equal(adminAuth.ok, true);
      assert.equal(isAdminEmail("director@school.org"), true);
      assert.equal(db.accounts["director@school.org"].role, "admin");
      assert.equal(db.accounts["director@school.org"].status, "approved");
    } finally {
      if (prevAdmins === undefined) delete process.env.YTY_ADMIN_EMAILS;
      else process.env.YTY_ADMIN_EMAILS = prevAdmins;
    }
  } finally {
    setEmailSenderForTest(null);
  }
});

test("no-hints response is identical for known and unknown addresses and email format has no sign-in links", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const sent = [];
  setEmailSenderForTest(async (msg) => {
    sent.push(msg);
  });

  try {
    const t0 = 1_750_000_400_000;
    const headers = new Headers({ "x-forwarded-for": "198.51.100.40" });

    // Known account (seeded scholar@youteachyou.edu)
    const knownRes = await requestEmailSignInCode(db, {
      email: "scholar@youteachyou.edu",
      headers,
      nowMs: t0,
    });
    // Unknown account (not in db.accounts)
    const unknownRes = await requestEmailSignInCode(db, {
      email: "never-seen-before@school.edu",
      headers,
      nowMs: t0 + 1000,
    });

    assert.deepEqual(knownRes, unknownRes);
    assert.equal(knownRes.ok, true);
    assert.equal(knownRes.message, EMAIL_SIGNIN_SENT_MESSAGE);
    assert.match(knownRes.message, /If that address can sign in, a code is on its way/);

    // Verify email template content & platform look
    const msg = buildEmailSignInMessage("person@school.edu", "482917");
    assert.equal(msg.to, "person@school.edu");
    assert.ok(msg.text.includes("482917"));
    assert.ok(msg.text.includes("This code works for 10 minutes"));
    assert.ok(msg.text.includes("If you didn't ask for this, you can ignore this email"));
    assert.ok(msg.html);
    assert.ok(msg.html.includes("482917"));
    assert.ok(msg.html.includes("#FAF9F4")); // Warm ivory
    assert.ok(msg.html.includes("#174B41")); // Forest green
    assert.ok(msg.html.includes("#DF6131")); // Burnt orange
    assert.ok(msg.html.includes("This code works for 10 minutes"));
    assert.ok(msg.html.includes("If you didn't ask for this, you can ignore this email"));
    // No sign-in links anywhere in plain text or HTML
    assert.equal(/https?:\/\//i.test(msg.text), false);
    assert.equal(/https?:\/\//i.test(msg.html), false);
    assert.equal(/<a\b/i.test(msg.html), false);
  } finally {
    setEmailSenderForTest(null);
  }
});

test("when no email delivery is configured, email sign-in is disabled, logs an admin warning, and refuses requests", async () => {
  setEmailSenderForTest(null);
  resetEmailSignInWarningForTest();

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.join(" "));
  };

  try {
    const emptyEnv = {};
    assert.equal(isEmailSignInEnabled(emptyEnv), false);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Email code sign-in is hidden/i);
    assert.match(warnings[0], /RESEND_API_KEY|SMTP_HOST/);

    // Second check does not spam warnings
    assert.equal(isEmailSignInEnabled(emptyEnv), false);
    assert.equal(warnings.length, 1);

    // Configured via Resend or SMTP enables it
    assert.equal(
      isEmailSignInEnabled({
        EMAIL_FROM: "You Teach You <noreply@example.org>",
        RESEND_API_KEY: "re_test_123",
      }),
      true,
    );
    assert.equal(
      isEmailSignInEnabled({
        EMAIL_FROM: "You Teach You <noreply@example.org>",
        SMTP_HOST: "smtp.example.org",
      }),
      true,
    );

    // Server refuses both request and authorize when email delivery is not configured
    const db = freshDb();
    const reqRes = await requestEmailSignInCode(db, {
      email: "user@school.org",
      env: emptyEnv,
    });
    assert.equal(reqRes.ok, false);
    if (!reqRes.ok) assert.equal(reqRes.status, 503);

    const authRes = authorizeEmailSignInCode(db, {
      email: "user@school.org",
      code: "123456",
      env: emptyEnv,
    });
    assert.equal(authRes.ok, false);
    if (!authRes.ok) assert.equal(authRes.reason, "unconfigured");
  } finally {
    console.warn = origWarn;
    resetEmailSignInWarningForTest();
  }
});

test("sign-in translations cover all 7 languages and UI includes OTP autofill and hides email option when disabled", () => {
  const expectedLangs = ["en", "es", "fr", "pt", "sw", "ny", "bem"];
  assert.deepEqual(
    SUPPORTED_SIGNIN_LANGUAGES.map((l) => l.code),
    expectedLangs,
  );

  for (const code of expectedLangs) {
    const { language, t } = createSignInTranslator(code);
    assert.equal(language, code);
    assert.ok(t("signInWithEmail").length > 0);
    assert.ok(t("emailCodeSentMessage").length > 0);
    assert.ok(t("codeInputLabel").length > 0);
    assert.ok(
      t("emailCodeSentDetail", { email: "a@b.org" }).includes("a@b.org"),
    );
  }

  assert.equal(pickPreferredSignInLanguage("sw-KE,sw;q=0.9,en;q=0.8"), "sw");
  assert.equal(pickPreferredSignInLanguage("en-US", "bem"), "bem");
  assert.equal(pickPreferredSignInLanguage("de-DE"), "en");

  // Inspect SignInClient & SignInPage source for OTP autofill, paste support, and hidden-when-disabled gating
  const clientSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/SignInClient.tsx"),
    "utf8",
  );
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/(site)/signin/page.tsx"),
    "utf8",
  );
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/signin/email-code/route.ts"),
    "utf8",
  );

  assert.ok(clientSrc.includes('autoComplete="one-time-code"'));
  assert.ok(clientSrc.includes('inputMode="numeric"'));
  assert.ok(clientSrc.includes("onPaste="));
  assert.ok(clientSrc.includes("emailSignInEnabled && ("));
  assert.ok(clientSrc.includes('role="status"'));
  assert.ok(clientSrc.includes('aria-live="polite"'));
  assert.equal(/remember.*code/i.test(clientSrc), false);
  assert.ok(pageSrc.includes("isEmailSignInEnabled"));
  assert.equal(routeSrc.includes("codeHash"), false);
});
