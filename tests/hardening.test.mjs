import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  checkRateLimit,
  clearRateLimitsForTest,
  DEFAULT_SIGNIN_RATE_LIMIT_MAX,
  DEFAULT_SIGNIN_RATE_LIMIT_WINDOW_MS,
  getSignInRateLimitConfig,
  getTrustedClientIp,
} from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  authenticateStudent,
  authorizeStudentSignIn,
  confirmEmailUpgrade,
  createStudentAccount,
  GENERIC_STUDENT_AUTH_ERROR,
  MAX_PIN_ATTEMPTS,
  requestEmailUpgrade,
  StudentError,
  touchStudentActivity,
} from "../src/lib/students.ts";
import {
  changeUniversity,
  CourseError,
  createUniversity,
  hasReadableContrast,
} from "../src/lib/universities.ts";
import { canAccessUpload, isAllowedUploadType } from "../src/lib/uploads.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

test("trusted proxy IP defaults safely to rightmost X-Forwarded-For and only trusts CF-Connecting-IP when configured", () => {
  const spoofedDirect = new Headers({
    "cf-connecting-ip": "9.9.9.9",
    "x-real-ip": "8.8.8.8",
    "x-forwarded-for": "1.2.3.4, 198.51.100.12",
  });
  // Safe default (unset or "apache"): ignores forged CF-Connecting-IP, X-Real-IP, and leftmost XFF
  assert.equal(getTrustedClientIp(spoofedDirect, ""), "198.51.100.12");
  assert.equal(getTrustedClientIp(spoofedDirect, "apache"), "198.51.100.12");
  assert.equal(getTrustedClientIp(spoofedDirect, "auto"), "198.51.100.12");

  // Only trusts CF-Connecting-IP when YTY_TRUSTED_PROXY=cloudflare
  const cloudflareBehindApache = new Headers({
    "cf-connecting-ip": "203.0.113.44",
    "x-real-ip": "8.8.8.8",
    "x-forwarded-for": "1.2.3.4, 203.0.113.44, 172.70.1.5",
  });
  assert.equal(
    getTrustedClientIp(cloudflareBehindApache, "cloudflare"),
    "203.0.113.44",
  );
  // Without YTY_TRUSTED_PROXY=cloudflare, CF-Connecting-IP is ignored
  assert.equal(
    getTrustedClientIp(cloudflareBehindApache, ""),
    "172.70.1.5",
  );

  // If CF-Connecting-IP is absent in cloudflare mode, falls back to rightmost XFF (never X-Real-IP)
  const missingCfHeader = new Headers({
    "x-real-ip": "8.8.8.8",
    "x-forwarded-for": "1.2.3.4, 198.51.100.22",
  });
  assert.equal(
    getTrustedClientIp(missingCfHeader, "cloudflare"),
    "198.51.100.22",
  );

  // None mode ignores all proxy headers
  assert.equal(getTrustedClientIp(spoofedDirect, "none"), "local");

  // Invalid IP strings fall back cleanly
  const badHeaders = new Headers({
    "cf-connecting-ip": "not-an-ip",
    "x-forwarded-for": "spoofed, garbage",
  });
  assert.equal(getTrustedClientIp(badHeaders, "cloudflare"), "local");
  assert.equal(getTrustedClientIp(badHeaders, ""), "local");
});

test("student sign-in rate limit, generic error, minPinLength, and throttled lastActiveAt", () => {
  clearRateLimitsForTest();
  const now = 1_700_000_000_000;
  for (let i = 0; i < 15; i++) {
    assert.equal(checkRateLimit("10.0.0.1", 15, 300_000, now + i).allowed, true);
  }
  assert.equal(checkRateLimit("10.0.0.1", 15, 300_000, now + 20).allowed, false);

  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Hardened Uni",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(uni);

  // Default minPinLength is 6
  assert.throws(
    () =>
      createStudentAccount(db, {
        universityId: uni.id,
        displayName: "Ada",
        pin: "1234",
        consentConfirmed: true,
        createdBy: "teacher@example.org",
      }),
    (err) => err instanceof StudentError && err.status === 400,
  );

  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Ada",
    pin: "123456",
    studentId: "STU-900",
    consentConfirmed: true,
    createdBy: "teacher@example.org",
  });

  // Error message is identical for missing ID, wrong PIN, and locked account
  const missing = authenticateStudent(db, "STU-NONE", "123456", now);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error, GENERIC_STUDENT_AUTH_ERROR);

  for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) {
    const bad = authenticateStudent(db, "STU-900", "000000", now + i);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.error, GENERIC_STUDENT_AUTH_ERROR);
  }
  const locked = authenticateStudent(db, "STU-900", "123456", now + 1000);
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.error, GENERIC_STUDENT_AUTH_ERROR);

  // Throttled lastActiveAt
  stu.lastActiveAt = new Date(now).toISOString();
  assert.equal(touchStudentActivity(db, "student:stu-900", now + 60_000), false);
  assert.equal(
    touchStudentActivity(db, "student:stu-900", now + 6 * 60_000),
    true,
  );
});

test("self-serve email upgrade refuses taken email and moves every record", () => {
  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Upgrade Uni",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, "teacher@example.org", {
    action: "addCourse",
    courseTitle: "Course 1",
    visibilityOverride: "standalone",
  });
  const course = uni.courses[0];
  db.universities.push(uni);

  createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Banda",
    pin: "654321",
    studentId: "STU-200",
    consentConfirmed: true,
    createdBy: "teacher@example.org",
  });

  const oldIdent = "student:stu-200";
  course.learners = [oldIdent];
  uni.progress = { [oldIdent]: ["item-1"] };
  uni.progressSharing = {
    [oldIdent]: { teacherRequested: true, learnerApproved: true },
  };
  db.submissions.push({
    id: "sub-1",
    universityId: uni.id,
    courseId: course.id,
    itemId: "item-1",
    learnerEmail: oldIdent,
    learnerName: "Banda",
    answerText: "My work",
    status: "submitted",
    createdAt: new Date().toISOString(),
  });
  db.goals.push({
    id: "g-1",
    ownerEmail: oldIdent,
    title: "Finish",
    description: "",
    discipline: "Math",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    createdAt: new Date().toISOString(),
  });
  db.uploads["u1.pdf"] = {
    filename: "u1.pdf",
    ownerEmail: oldIdent,
    scope: "submission",
    universityId: uni.id,
    courseId: course.id,
    mimeType: "application/pdf",
    size: 100,
    createdAt: new Date().toISOString(),
  };

  // Refuse existing account email
  assert.throws(
    () => requestEmailUpgrade(db, oldIdent, "scholar@youteachyou.edu"),
    (err) => err instanceof StudentError && err.status === 409,
  );

  const { code } = requestEmailUpgrade(db, oldIdent, "banda@example.org");
  const upgraded = confirmEmailUpgrade(db, oldIdent, code);
  assert.equal(upgraded.email, "banda@example.org");
  assert.ok(uni.learners?.includes("banda@example.org"));
  assert.ok(course.learners?.includes("banda@example.org"));
  assert.deepEqual(uni.progress?.["banda@example.org"], ["item-1"]);
  assert.equal(uni.progress?.[oldIdent], undefined);
  assert.equal(db.submissions.find((s) => s.id === "sub-1")?.learnerEmail, "banda@example.org");
  assert.equal(db.goals.find((g) => g.id === "g-1")?.ownerEmail, "banda@example.org");
  assert.equal(db.uploads["u1.pdf"].ownerEmail, "banda@example.org");
});

test("private uploads enforce scope access and safe MIME types", () => {
  assert.equal(isAllowedUploadType("application/pdf"), true);
  assert.equal(isAllowedUploadType("image/svg+xml"), false);
  assert.equal(isAllowedUploadType("text/html"), false);

  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Private Files Uni",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, "teacher@example.org", {
    action: "addCourse",
    courseTitle: "Bio",
    visibilityOverride: "university",
  });
  uni.learners = ["student@example.org"];
  db.universities.push(uni);
  db.accounts["teacher@example.org"] = {
    email: "teacher@example.org",
    name: "Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: new Date().toISOString(),
  };

  const ngoUpload = {
    filename: "proof.pdf",
    ownerEmail: "ngo@example.org",
    scope: "ngo",
    mimeType: "application/pdf",
    size: 100,
    createdAt: new Date().toISOString(),
  };
  assert.equal(canAccessUpload(db, ngoUpload, "", false), false);
  assert.equal(canAccessUpload(db, ngoUpload, "stranger@example.org", false), false);
  assert.equal(canAccessUpload(db, ngoUpload, "ngo@example.org", false), true);
  assert.equal(canAccessUpload(db, ngoUpload, "admin@example.org", true), true);

  const subUpload = {
    filename: "hw.png",
    ownerEmail: "student@example.org",
    scope: "submission",
    universityId: uni.id,
    courseId: uni.courses[0].id,
    mimeType: "image/png",
    size: 100,
    createdAt: new Date().toISOString(),
  };
  assert.equal(canAccessUpload(db, subUpload, "other@example.org", false), false);
  assert.equal(canAccessUpload(db, subUpload, "student@example.org", false), true);
  assert.equal(canAccessUpload(db, subUpload, "teacher@example.org", false), true);
});

test("university brand colour contrast check rejects low-contrast colours and outside logo links", () => {
  assert.equal(hasReadableContrast("#174B41"), true);
  assert.equal(hasReadableContrast("#F0F0F0"), false);
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Brand Uni",
    visibility: "private",
    collabMode: "solo",
  });
  uni.brandingPass = { active: true, plan: "monthly" };
  assert.throws(
    () =>
      changeUniversity(uni, "teacher@example.org", {
        action: "updateSettings",
        brandPrimary: "#F0F0F0",
      }),
    (err) => err instanceof CourseError,
  );
  assert.throws(
    () =>
      changeUniversity(uni, "teacher@example.org", {
        action: "updateSettings",
        logoUrl: "https://external.example/logo.png",
      }),
    (err) => err instanceof CourseError,
  );
  changeUniversity(uni, "teacher@example.org", {
    action: "updateSettings",
    logoUrl: "/api/uploads/abc-logo.png",
    brandPrimary: "#174B41",
    brandAccent: "#8F2D19",
  });
  assert.equal(uni.logoUrl, "/api/uploads/abc-logo.png");
  assert.equal(uni.brandPrimary, "#174B41");
  assert.equal(uni.brandAccent, "#8F2D19");
});

test("30 students signing in correctly from one address within 5 minutes all succeed while repeated wrong PINs are rate-limited", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const uni = createUniversity("teacher@example.org", "Teacher", {
    name: "Shared Class Uni",
    visibility: "private",
    collabMode: "solo",
  });
  db.universities.push(uni);

  for (let i = 1; i <= 30; i++) {
    createStudentAccount(db, {
      universityId: uni.id,
      displayName: `Student ${i}`,
      pin: `pin-${String(i).padStart(4, "0")}`,
      studentId: `STU-${1000 + i}`,
      consentConfirmed: true,
      createdBy: "teacher@example.org",
    });
  }

  // Defaults are suited to shared connections and configurable via env vars
  assert.equal(DEFAULT_SIGNIN_RATE_LIMIT_MAX >= 30, true);
  assert.deepEqual(getSignInRateLimitConfig({}), {
    maxAttempts: DEFAULT_SIGNIN_RATE_LIMIT_MAX,
    windowMs: DEFAULT_SIGNIN_RATE_LIMIT_WINDOW_MS,
  });
  assert.deepEqual(
    getSignInRateLimitConfig({
      YTY_SIGNIN_RATE_LIMIT_MAX: "10",
      YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS: "120",
    }),
    { maxAttempts: 10, windowMs: 120_000 },
  );
  // Invalid config falls back cleanly to defaults
  assert.deepEqual(
    getSignInRateLimitConfig({
      YTY_SIGNIN_RATE_LIMIT_MAX: "0",
      YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS: "-5",
    }),
    {
      maxAttempts: DEFAULT_SIGNIN_RATE_LIMIT_MAX,
      windowMs: DEFAULT_SIGNIN_RATE_LIMIT_WINDOW_MS,
    },
  );

  const sharedHeaders = new Headers({
    "x-forwarded-for": "198.51.100.50",
  });
  const now = 1_700_000_000_000;

  // All 30 students signing in correctly from one shared IP within 5 minutes succeed
  // (even when configured max failed attempts is lower than 30!)
  for (let i = 1; i <= 30; i++) {
    const res = authorizeStudentSignIn(db, {
      studentId: `STU-${1000 + i}`,
      pin: `pin-${String(i).padStart(4, "0")}`,
      headers: sharedHeaders,
      env: { YTY_SIGNIN_RATE_LIMIT_MAX: "10" },
      nowMs: now + i * 1000,
    });
    assert.equal(res.ok, true);
  }

  // Repeated wrong PINs from that address consume the failure budget and slow down the address
  const tightEnv = {
    YTY_SIGNIN_RATE_LIMIT_MAX: "8",
    YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS: "300",
  };
  for (let i = 1; i <= 8; i++) {
    const bad = authorizeStudentSignIn(db, {
      studentId: `STU-${1000 + i}`,
      pin: "wrong-pin-999",
      headers: sharedHeaders,
      env: tightEnv,
      nowMs: now + 40_000 + i * 100,
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) {
      assert.equal(bad.error, GENERIC_STUDENT_AUTH_ERROR);
      assert.notEqual(bad.rateLimited, true);
    }
  }

  // Next attempt from that same IP is blocked by the per-address failure limit
  const throttled = authorizeStudentSignIn(db, {
    studentId: "STU-1020",
    pin: "pin-0020",
    headers: sharedHeaders,
    env: tightEnv,
    nowMs: now + 50_000,
  });
  assert.equal(throttled.ok, false);
  if (!throttled.ok) {
    assert.equal(throttled.rateLimited, true);
    assert.equal(throttled.error, GENERIC_STUDENT_AUTH_ERROR);
  }

  // A different IP is unaffected
  const otherIp = authorizeStudentSignIn(db, {
    studentId: "STU-1020",
    pin: "pin-0020",
    headers: new Headers({ "x-forwarded-for": "203.0.113.99" }),
    env: tightEnv,
    nowMs: now + 50_000,
  });
  assert.equal(otherIp.ok, true);

  // Once the rate-limit window expires, the original IP recovers cleanly
  const afterWindow = authorizeStudentSignIn(db, {
    studentId: "STU-1020",
    pin: "pin-0020",
    headers: sharedHeaders,
    env: tightEnv,
    nowMs: now + 40_000 + 301_000,
  });
  assert.equal(afterWindow.ok, true);

  // README documents Cloudflare proxy requirement and origin lockdown
  const readme = fs.readFileSync(
    path.join(process.cwd(), "README.md"),
    "utf8",
  );
  assert.ok(readme.includes("YTY_TRUSTED_PROXY=cloudflare"));
  assert.match(readme, /behind Cloudflare must set `YTY_TRUSTED_PROXY=cloudflare`/i);
  assert.ok(readme.includes("YTY_SIGNIN_RATE_LIMIT_MAX"));
});
