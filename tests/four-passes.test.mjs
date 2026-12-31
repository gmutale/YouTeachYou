import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Set isolated YTY_DATA_DIR before importing store/apiV1 so we never touch ./data/db.json
const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "yty-four-passes-store-"));
process.env.YTY_DATA_DIR = TEST_DATA_DIR;

const { createApiToken, createBuildApiToken } = await import("../src/lib/apiTokens.ts");
const { buildApiMePayload, handleApiV1 } = await import("../src/lib/apiV1.ts");
const {
  CertificateError,
  issueCertificate,
  lookupCertificateById,
  updateCertificateVerification,
} = await import("../src/lib/certificates.ts");
const {
  createSwapOffer,
  CreditError,
  executeDirectAdminSwap,
  grantEngagementCredit,
  requestCreditSwap,
  settleCreditSwapRequest,
} = await import("../src/lib/credits.ts");
const {
  CREDIT_SWAP_CATEGORIES,
  passKindForSwapCategory,
  swapCategoryLabel,
} = await import("../src/lib/creditsShared.ts");
const { migratePasses } = await import("../src/lib/migrations.ts");
const { getPassesUiStrings, resolvePassesUiLanguage } = await import(
  "../src/lib/passesI18n.ts"
);
const {
  computePassExpiry,
  createStripeCheckoutSession,
  getAllPassPricing,
  getPassPricing,
  isPassPriceConfigured,
  PASS_KINDS,
  PaymentConfigError,
  verifyStripeCheckoutSession,
} = await import("../src/lib/payments.ts");
const { PublishError, publishUniversityAll } = await import("../src/lib/publish.ts");
const { clearRateLimitsForTest } = await import("../src/lib/rateLimit.ts");
const { INITIAL_DB } = await import("../src/lib/seed.ts");
const { createStudentAccount, studentIdentifier } = await import("../src/lib/students.ts");
const { createElevenLabsAdapter } = await import(
  "../src/lib/tts/adapters/elevenlabs.ts"
);
const {
  checkEnhancedAudioPass,
  resolveOrGenerateLessonAudio,
} = await import("../src/lib/tts/service.ts");
const { changeUniversity, createUniversity } = await import("../src/lib/universities.ts");
const { canAccessUpload, validateUploadRequest } = await import("../src/lib/uploads.ts");
const {
  canIssueCertificates,
  canPublishUniversity,
  canUseEnhancedVoice,
  canUsePromptToBuild,
  ensureAccount,
  extendPass,
  getPassStatus,
  grantNgoFreePasses,
  grantPass,
  hasPass,
  revokePass,
} = await import("../src/lib/vetting.ts");

test.after(() => {
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});

function freshDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.creditLedger = [];
  db.monetaryTransactions = [];
  db.creditSwapOffers = [];
  db.creditSwapRequests = [];
  db.ttsAudioCache = {};
  db.ttsUsageLogs = [];
  db.aiBuilds = [];
  db.aiUsageLogs = [];
  db.apiTokens = [];
  db.apiAuditLogs = [];
  return db;
}

function makeTempDir(prefix = "yty-four-passes-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockElevenLabsFetch() {
  let synthCalls = 0;
  const fakeMp3 = Buffer.from("ID3MOCK-AUDIO");
  const fetchImpl = async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("/with-timestamps")) {
      synthCalls += 1;
      return Response.json({
        audio_base64: fakeMp3.toString("base64"),
        alignment: null,
      });
    }
    return Response.json({ voices: [] });
  };
  return { fetchImpl, getSynthCalls: () => synthCalls };
}

test("hasPass and getPassStatus cover every kind and state (no-pass, active, expired, NGO, admin, student, pending approval, guest)", () => {
  const db = freshDb();
  const now = Date.parse("2026-06-15T12:00:00.000Z");

  // Guest
  for (const kind of PASS_KINDS) {
    assert.equal(hasPass(db, "", kind, now), false);
    assert.equal(getPassStatus(db, "", kind, now).reason, "guest");
  }

  // Student ID/PIN account can never hold a pass
  const studentEmail = "student:stu-4001";
  for (const kind of PASS_KINDS) {
    assert.equal(hasPass(db, studentEmail, kind, now), false);
    assert.equal(
      getPassStatus(db, studentEmail, kind, now).reason,
      "student-account",
    );
    assert.throws(() =>
      grantPass(db, studentEmail, { kind, plan: "monthly", now }),
    );
  }
  assert.throws(() => grantNgoFreePasses(db, studentEmail, now));

  // Regular user with no passes
  const freeAcc = ensureAccount(db, "free@example.org", "Free User").account;
  freeAcc.status = "approved";
  for (const kind of PASS_KINDS) {
    assert.equal(hasPass(db, "free@example.org", kind, now), false);
    assert.equal(getPassStatus(db, "free@example.org", kind, now).reason, "no-pass");
  }

  // Pending (unapproved) user granted each pass:
  // publishing & certificates require creator approval; voice & builder do NOT!
  const pendingAcc = ensureAccount(db, "pending@example.org", "Pending User").account;
  pendingAcc.status = "pending";
  for (const kind of PASS_KINDS) {
    grantPass(db, "pending@example.org", { kind, plan: "monthly", now });
  }
  assert.equal(hasPass(db, "pending@example.org", "publishing", now), false);
  assert.equal(
    getPassStatus(db, "pending@example.org", "publishing", now).reason,
    "not-approved",
  );
  assert.equal(hasPass(db, "pending@example.org", "certificates", now), false);
  assert.equal(
    getPassStatus(db, "pending@example.org", "certificates", now).reason,
    "not-approved",
  );
  assert.equal(hasPass(db, "pending@example.org", "voice", now), true);
  assert.equal(getPassStatus(db, "pending@example.org", "voice", now).reason, "active");
  assert.equal(hasPass(db, "pending@example.org", "builder", now), true);
  assert.equal(
    getPassStatus(db, "pending@example.org", "builder", now).reason,
    "active",
  );

  // Active & expired per pass independently
  for (const kind of PASS_KINDS) {
    const email = `only-${kind}@example.org`;
    const acc = ensureAccount(db, email, `Only ${kind}`).account;
    acc.status = "approved";
    grantPass(db, email, { kind, plan: "monthly", now });

    for (const checkKind of PASS_KINDS) {
      assert.equal(
        hasPass(db, email, checkKind, now),
        checkKind === kind,
        `expected ${email} to have only ${kind}, checked ${checkKind}`,
      );
    }

    // After expiry (2 months later), the pass is expired
    const afterExpiry = Date.parse("2026-08-15T12:00:00.000Z");
    assert.equal(hasPass(db, email, kind, afterExpiry), false);
    assert.equal(getPassStatus(db, email, kind, afterExpiry).reason, "expired");

    // Extend pass restores active state
    extendPass(db, email, { kind, plan: "annual", now: afterExpiry });
    assert.equal(hasPass(db, email, kind, afterExpiry), true);

    // Revoke pass turns it back to no-pass
    revokePass(db, email, kind);
    assert.equal(hasPass(db, email, kind, afterExpiry), false);
    assert.equal(getPassStatus(db, email, kind, afterExpiry).reason, "no-pass");
  }

  // Approved NGO gets ALL FOUR passes free (Builder included!)
  grantNgoFreePasses(db, "ngo@trust.org", now);
  for (const kind of PASS_KINDS) {
    const st = getPassStatus(db, "ngo@trust.org", kind, now);
    assert.equal(st.active, true);
    assert.equal(st.reason, "active");
    assert.equal(st.plan, "ngo-free");
    assert.equal(st.expiresAt, undefined);
  }

  // Site admin always has all four passes active
  ensureAccount(db, "gmutale@gmail.com", "Admin");
  for (const kind of PASS_KINDS) {
    assert.equal(hasPass(db, "gmutale@gmail.com", kind, now), true);
  }
});

test("each of the four features is refused without its own pass and allowed with it (cert-only user isolation + expired cert verification)", async () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const now = Date.parse("2026-06-15T12:00:00.000Z");
  const uploadDir = makeTempDir();

  // Create an approved user with ONLY a Certificate Pass
  const certOnly = "certonly@example.org";
  const certOnlyAcc = ensureAccount(db, certOnly, "Cert Only").account;
  certOnlyAcc.status = "approved";
  grantPass(db, certOnly, { kind: "certificates", plan: "monthly", now });

  // Collaborator (teacher) who has NO passes of their own
  const teacher = "collab@example.org";
  const teacherAcc = ensureAccount(db, teacher, "Collab Teacher").account;
  teacherAcc.status = "approved";

  // Learner
  const learner = "learner@example.org";
  ensureAccount(db, learner, "Learner").account.status = "approved";

  const uni = createUniversity(certOnly, "Cert Only", {
    name: "Cert Only School",
    visibility: "private",
    collabMode: "invite",
  });
  uni.collaborators.push(teacher);
  changeUniversity(uni, certOnly, {
    action: "addCourse",
    courseTitle: "Drafting 101",
    visibilityOverride: "private",
  });
  const course = uni.courses[0];
  changeUniversity(uni, certOnly, {
    action: "addItem",
    courseId: course.id,
    item: { type: "project", title: "Final Build", notes: "Build a wooden stool." },
  });
  uni.learners = [learner];
  uni.progressSharing = {
    [learner]: { teacherRequested: true, learnerApproved: true },
  };
  uni.progress = { [learner]: [course.items[0].id] };
  db.universities.push(uni);

  // 1. Cert-only user CANNOT publish university
  assert.equal(canPublishUniversity(db, certOnly, now), false);
  assert.throws(
    () =>
      publishUniversityAll(db, {
        universityId: uni.id,
        actorEmail: certOnly,
      }),
    (err) => err instanceof PublishError && err.code === "PUBLISHER_PASS_REQUIRED",
  );

  // 2. Cert-only user CANNOT upload course files (requires Publishing Pass)
  const uploadDenied = validateUploadRequest(db, {
    uploaderEmail: certOnly,
    rawScope: "course",
    universityId: uni.id,
    courseId: course.id,
    mimeType: "application/pdf",
    now,
  });
  assert.equal(uploadDenied.ok, false);
  if (!uploadDenied.ok) assert.equal(uploadDenied.status, 403);

  // 3. Cert-only user CANNOT use Enhanced Voice
  assert.equal(canUseEnhancedVoice(db, certOnly, now), false);
  const mockTts = createMockElevenLabsFetch();
  const ttsEnv = { ELEVENLABS_API_KEY: "sk_test_mock_key_12345" };
  const ttsAdapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: ttsEnv.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mockTts.fetchImpl,
  });
  const ttsDenied = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: course.items[0].id,
    viewerEmail: certOnly,
    adapter: ttsAdapter,
    uploadDir,
    env: ttsEnv,
    now,
  });
  assert.equal(ttsDenied.ok, false);
  assert.equal(ttsDenied.httpStatus, 403);
  assert.equal(mockTts.getSynthCalls(), 0);

  // 4. Cert-only user CANNOT use Prompt-to-Build
  assert.equal(canUsePromptToBuild(db, certOnly, now), false);

  // 5. Cert-only user AND their collaborator CAN issue certificates!
  assert.equal(canIssueCertificates(db, certOnly, now), true);
  const cert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: learner,
    summary: "Designed and built a sturdy stool.",
    actorEmail: teacher,
    actorName: "Collab Teacher",
    now,
  });
  assert.ok(cert.id.startsWith("YTY-"));
  updateCertificateVerification(db, {
    certificateId: cert.id,
    actorEmail: learner,
    publicVerificationEnabled: true,
    now,
  });

  // 6. When Certificate Pass expires, issuing NEW certificates is refused,
  //    while the OLD certificate STILL verifies at /verify!
  const afterCertExpiry = Date.parse("2026-09-01T12:00:00.000Z");
  assert.throws(
    () =>
      issueCertificate(db, {
        universityId: uni.id,
        courseId: course.id,
        learnerEmail: learner,
        summary: "Second attempt after expiry",
        actorEmail: certOnly,
        actorName: "Cert Only",
        now: afterCertExpiry,
      }),
    (err) => err instanceof CertificateError && err.status === 403,
  );
  const lookup = lookupCertificateById(db, {
    certificateId: cert.id,
    nowMs: afterCertExpiry,
  });
  assert.equal(lookup.status, "valid");
  assert.equal(lookup.certificateId, cert.id);

  // 7. A user with ONLY a Publishing Pass CANNOT issue certificates or use Enhanced Voice
  const pubOnly = "pubonly@example.org";
  ensureAccount(db, pubOnly, "Pub Only").account.status = "approved";
  grantPass(db, pubOnly, { kind: "publishing", plan: "annual", now });
  const pubUni = createUniversity(pubOnly, "Pub Only", {
    name: "Pub Only Uni",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(pubUni, pubOnly, {
    action: "addCourse",
    courseTitle: "Open Reading",
    visibilityOverride: "public",
  });
  changeUniversity(pubUni, pubOnly, {
    action: "addItem",
    courseId: pubUni.courses[0].id,
    item: { type: "reading", title: "Chapter 1", notes: "Welcome to reading." },
  });
  pubUni.learners = [learner];
  pubUni.progressSharing = {
    [learner]: { teacherRequested: true, learnerApproved: true },
  };
  pubUni.progress = { [learner]: [pubUni.courses[0].items[0].id] };
  db.universities.push(pubUni);

  // Allowed: publish + course upload
  const pubRes = publishUniversityAll(db, {
    universityId: pubUni.id,
    actorEmail: pubOnly,
    dryRun: true,
    now,
  });
  assert.equal(pubRes.university.visibility, "public");
  const uploadOk = validateUploadRequest(db, {
    uploaderEmail: pubOnly,
    rawScope: "course",
    universityId: pubUni.id,
    courseId: pubUni.courses[0].id,
    mimeType: "application/pdf",
    now,
  });
  assert.equal(uploadOk.ok, true);

  // Refused: certificates + enhanced voice + builder
  assert.throws(
    () =>
      issueCertificate(db, {
        universityId: pubUni.id,
        courseId: pubUni.courses[0].id,
        learnerEmail: learner,
        summary: "Completed chapter",
        actorEmail: pubOnly,
        actorName: "Pub Only",
        now,
      }),
    (err) => err instanceof CertificateError && err.status === 403,
  );
  assert.equal(checkEnhancedAudioPass(db, pubOnly, now).active, false);
  assert.equal(canUsePromptToBuild(db, pubOnly, now), false);

  // 8. Voice-only user can generate and play enhanced audio; when expired,
  //    cached audio stays playable for another voice pass holder!
  const voiceOnlyA = "voice-a@example.org";
  const voiceOnlyB = "voice-b@example.org";
  ensureAccount(db, voiceOnlyA, "Voice A"); // intentionally pending (voice needs pass only!)
  ensureAccount(db, voiceOnlyB, "Voice B");
  grantPass(db, voiceOnlyA, { kind: "voice", plan: "monthly", now });
  grantPass(db, voiceOnlyB, { kind: "voice", plan: "annual", now });
  pubUni.learners.push(voiceOnlyA, voiceOnlyB);

  const generated = await resolveOrGenerateLessonAudio(db, {
    universityId: pubUni.id,
    courseId: pubUni.courses[0].id,
    itemId: pubUni.courses[0].items[0].id,
    viewerEmail: voiceOnlyA,
    adapter: ttsAdapter,
    uploadDir,
    env: ttsEnv,
    now,
  });
  assert.equal(generated.ok, true);
  assert.equal(mockTts.getSynthCalls(), 1);
  const ttsUpload = db.uploads[generated.status.uploadFilename];

  // After Voice A's monthly pass ends, Voice A loses access (falls back to device voice),
  // while Voice B (annual pass) STILL plays the cached audio!
  const afterMonth = Date.parse("2026-08-01T12:00:00.000Z");
  assert.equal(canAccessUpload(db, ttsUpload, voiceOnlyA, false, afterMonth), false);
  assert.equal(canAccessUpload(db, ttsUpload, voiceOnlyB, false, afterMonth), true);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("migration script (dry run, apply with backup, idempotent second run) preserves every pass and expiry", () => {
  const tmpDir = makeTempDir("yty-migrate-passes-");
  const dbPath = path.join(tmpDir, "db.json");
  const scriptPath = path.join(process.cwd(), "scripts", "migrate-passes.mjs");

  const legacyDb = freshDb();
  legacyDb.accounts = {
    "gmutale@gmail.com": {
      email: "gmutale@gmail.com",
      name: "Site Admin",
      status: "approved",
      role: "admin",
      publishingPaid: true,
      builderPaid: true,
      requestedAt: "2026-01-01T00:00:00.000Z",
    },
    "publisher@example.org": {
      email: "publisher@example.org",
      name: "Paid Publisher",
      status: "approved",
      role: "member",
      publishingPaid: true,
      publisherPlan: "annual",
      paidAt: "2026-02-01T00:00:00.000Z",
      publisherPassExpiresAt: "2027-02-01T00:00:00.000Z",
      paymentRef: "cs_legacy_pub_1",
      requestedAt: "2026-01-15T00:00:00.000Z",
    },
    "ngo@charity.org": {
      email: "ngo@charity.org",
      name: "Community Trust",
      status: "approved",
      role: "member",
      ngoStatus: "approved",
      publishingPaid: true,
      publisherPlan: "ngo-free",
      paidAt: "2026-03-01T00:00:00.000Z",
      requestedAt: "2026-02-20T00:00:00.000Z",
    },
    "builder-mo@example.org": {
      email: "builder-mo@example.org",
      name: "Monthly Builder",
      status: "approved",
      role: "member",
      publishingPaid: false,
      builderPaid: true,
      builderPlan: "monthly",
      builderPaidAt: "2026-04-01T00:00:00.000Z",
      builderPaymentRef: "cs_legacy_bld_1",
      requestedAt: "2026-03-20T00:00:00.000Z",
    },
    "builder-yr@example.org": {
      email: "builder-yr@example.org",
      name: "Annual Builder",
      status: "approved",
      role: "member",
      publishingPaid: false,
      builderPaid: true,
      builderPlan: "annual",
      builderPaidAt: "2026-04-10T00:00:00.000Z",
      requestedAt: "2026-03-25T00:00:00.000Z",
    },
    "student:stu-9001": {
      email: "student:stu-9001",
      name: "Student Account",
      status: "pending",
      role: "member",
      requestedAt: "2026-05-01T00:00:00.000Z",
    },
  };
  legacyDb.creditSwapOffers = [
    {
      id: "swo-legacy-1",
      title: "1 Month Publisher Pass",
      description: "Swap credits for a pass",
      category: "publisher-pass",
      creditsRequiredCents: 1800,
      active: true,
      createdBy: "gmutale@gmail.com",
      createdAt: "2026-05-01T00:00:00.000Z",
      updatedAt: "2026-05-01T00:00:00.000Z",
    },
  ];
  legacyDb.creditSwapRequests = [
    {
      id: "swr-legacy-1",
      offerTitle: "1 Month Publisher Pass",
      category: "publisher-pass",
      userEmail: "publisher@example.org",
      userName: "Paid Publisher",
      creditsCents: 1800,
      audEquivalentCents: 1800,
      status: "settled",
      initiatedBy: "user",
      createdAt: "2026-05-02T00:00:00.000Z",
      updatedAt: "2026-05-02T00:00:00.000Z",
    },
  ];

  // Runtime backward compatibility BEFORE migration script runs:
  const checkNow = Date.parse("2026-06-15T12:00:00.000Z");
  assert.equal(hasPass(legacyDb, "publisher@example.org", "publishing", checkNow), true);
  assert.equal(hasPass(legacyDb, "publisher@example.org", "voice", checkNow), true);
  assert.equal(hasPass(legacyDb, "publisher@example.org", "certificates", checkNow), true);
  assert.equal(hasPass(legacyDb, "publisher@example.org", "builder", checkNow), false);
  assert.equal(hasPass(legacyDb, "ngo@charity.org", "builder", checkNow), true);
  assert.equal(hasPass(legacyDb, "builder-mo@example.org", "builder", checkNow), true);
  assert.equal(hasPass(legacyDb, "builder-mo@example.org", "publishing", checkNow), false);

  fs.writeFileSync(dbPath, JSON.stringify(legacyDb, null, 2), "utf8");
  const originalContent = fs.readFileSync(dbPath, "utf8");

  // 1. Dry run: writes nothing and creates no backup
  const dryOut = execFileSync("node", [scriptPath, "--data-dir", tmpDir], {
    encoding: "utf8",
  });
  assert.match(dryOut, /DRY-RUN/);
  assert.equal(fs.readFileSync(dbPath, "utf8"), originalContent);
  const filesAfterDry = fs.readdirSync(tmpDir);
  assert.equal(filesAfterDry.filter((f) => f.includes(".bak-")).length, 0);

  // 2. Apply: creates timestamped backup and migrates cleanly
  const applyOut = execFileSync(
    "node",
    [scriptPath, "--data-dir", tmpDir, "--apply"],
    { encoding: "utf8" },
  );
  assert.match(applyOut, /APPLY/);
  assert.match(applyOut, /Backup written to/);
  const filesAfterApply = fs.readdirSync(tmpDir);
  assert.equal(filesAfterApply.filter((f) => f.includes(".bak-")).length, 1);

  const migrated = JSON.parse(fs.readFileSync(dbPath, "utf8"));

  // Publisher holder got publishing, voice, and certificates with exact plan & expiry, NOT builder
  const pubAcc = migrated.accounts["publisher@example.org"];
  for (const k of ["publishing", "voice", "certificates"]) {
    assert.equal(pubAcc.passes[k].active, true);
    assert.equal(pubAcc.passes[k].plan, "annual");
    assert.equal(pubAcc.passes[k].expiresAt, "2027-02-01T00:00:00.000Z");
  }
  assert.equal(pubAcc.passes.builder, undefined);

  // NGO got all four passes free (Builder included)
  const ngoAcc = migrated.accounts["ngo@charity.org"];
  for (const k of PASS_KINDS) {
    assert.equal(ngoAcc.passes[k].active, true);
    assert.equal(ngoAcc.passes[k].plan, "ngo-free");
  }

  // Monthly & annual Builder holders kept Builder with full plan expiry from migration day
  const bldMo = migrated.accounts["builder-mo@example.org"];
  assert.equal(bldMo.passes.builder.active, true);
  assert.equal(bldMo.passes.builder.plan, "monthly");
  assert.ok(bldMo.passes.builder.expiresAt);
  const moExpMs = Date.parse(bldMo.passes.builder.expiresAt);
  assert.ok(moExpMs > Date.now() + 27 * 24 * 60 * 60 * 1000);

  const bldYr = migrated.accounts["builder-yr@example.org"];
  assert.equal(bldYr.passes.builder.active, true);
  assert.equal(bldYr.passes.builder.plan, "annual");
  const yrExpMs = Date.parse(bldYr.passes.builder.expiresAt);
  assert.ok(yrExpMs > Date.now() + 360 * 24 * 60 * 60 * 1000);

  // Site admin has all four
  const adminAcc = migrated.accounts["gmutale@gmail.com"];
  for (const k of PASS_KINDS) {
    assert.equal(adminAcc.passes[k].active, true);
  }

  // Student PIN account still has no passes
  assert.equal(migrated.accounts["student:stu-9001"].passes, undefined);

  // Swap offers and requests migrated from publisher-pass -> publishing-pass
  assert.equal(migrated.creditSwapOffers[0].category, "publishing-pass");
  assert.equal(migrated.creditSwapRequests[0].category, "publishing-pass");

  // 3. Idempotent second run: changes nothing, creates no extra backup
  const snapshotAfterRun1 = fs.readFileSync(dbPath, "utf8");
  const run2Out = execFileSync(
    "node",
    [scriptPath, "--data-dir", tmpDir, "--apply"],
    { encoding: "utf8" },
  );
  assert.match(run2Out, /already up to date/i);
  assert.equal(fs.readFileSync(dbPath, "utf8"), snapshotAfterRun1);
  assert.equal(
    fs.readdirSync(tmpDir).filter((f) => f.includes(".bak-")).length,
    1,
  );

  // Also test pure function migratePasses idempotency directly with fixed clock
  const clone = JSON.parse(JSON.stringify(legacyDb));
  const fixedNow = Date.parse("2026-06-15T00:00:00.000Z");
  const r1 = migratePasses(clone, { now: fixedNow });
  assert.equal(r1.changed, true);
  assert.equal(
    clone.accounts["builder-mo@example.org"].passes.builder.expiresAt,
    computePassExpiry("monthly", fixedNow),
  );
  assert.equal(
    clone.accounts["builder-yr@example.org"].passes.builder.expiresAt,
    computePassExpiry("annual", fixedNow),
  );
  const r2 = migratePasses(clone, { now: fixedNow + 86_400_000 });
  assert.equal(r2.changed, false);
  assert.equal(r2.migratedAccounts, 0);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("Stripe checkout & verify support all four passes, hide Buy buttons when price is unset, and refuse student accounts", async () => {
  // Default env: all four account-level passes have default prices
  const defaultPricing = getAllPassPricing({});
  assert.equal(defaultPricing.publishing.hasAnyPrice, true);
  assert.equal(defaultPricing.publishing.monthlyCents, 700);
  assert.equal(defaultPricing.publishing.annualCents, 5900);
  assert.equal(defaultPricing.voice.hasAnyPrice, true);
  assert.equal(defaultPricing.voice.monthlyCents, 1000);
  assert.equal(defaultPricing.voice.annualCents, 8900);
  assert.equal(defaultPricing.certificates.hasAnyPrice, true);
  assert.equal(defaultPricing.certificates.monthlyCents, 500);
  assert.equal(defaultPricing.certificates.annualCents, 4200);
  assert.equal(defaultPricing.builder.hasAnyPrice, true);
  assert.equal(defaultPricing.builder.monthlyCents, 1200);
  assert.equal(defaultPricing.builder.annualCents, 9900);

  // Explicitly unsetting Voice & Certificate prices hides Buy buttons (`hasAnyPrice === false`)
  const mockEnvUnset = {
    STRIPE_SECRET_KEY: "sk_test_fake",
    YTY_PASS_VOICE_MONTHLY_CENTS: "unset",
    YTY_PASS_VOICE_ANNUAL_CENTS: "unset",
    YTY_PASS_CERTIFICATES_MONTHLY_CENTS: "none",
    YTY_PASS_CERTIFICATES_ANNUAL_CENTS: "none",
  };
  assert.equal(isPassPriceConfigured("voice", mockEnvUnset), false);
  assert.equal(isPassPriceConfigured("certificates", mockEnvUnset), false);
  let stripePostCalls = 0;
  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (init?.method === "POST" && urlStr.includes("/v1/checkout/sessions")) {
      stripePostCalls += 1;
      const params = new URLSearchParams(String(init.body ?? ""));
      return Response.json({
        id: `cs_test_${params.get("metadata[pass]")}_${params.get("metadata[plan]")}`,
        url: `https://checkout.stripe.test/pay/${params.get("metadata[pass]")}`,
      });
    }
    if (urlStr.includes("/v1/checkout/sessions/")) {
      const id = decodeURIComponent(urlStr.split("/").pop() ?? "");
      const parts = id.split("_"); // cs, test, <pass>, <plan>
      return Response.json({
        payment_status: "paid",
        customer_email: "buyer@example.org",
        metadata: {
          email: "buyer@example.org",
          pass: parts[2] || "publisher",
          plan: parts[3] || "monthly",
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // Unset Voice & Certificate prices refuse checkout without calling Stripe
  await assert.rejects(
    () =>
      createStripeCheckoutSession({
        email: "buyer@example.org",
        plan: "monthly",
        pass: "voice",
        origin: "https://youteachyou.com",
        env: mockEnvUnset,
        fetchImpl: mockFetch,
      }),
    (err) => err instanceof PaymentConfigError && err.code === "PASS_PRICE_NOT_SET",
  );
  await assert.rejects(
    () =>
      createStripeCheckoutSession({
        email: "buyer@example.org",
        plan: "annual",
        pass: "certificates",
        origin: "https://youteachyou.com",
        env: mockEnvUnset,
        fetchImpl: mockFetch,
      }),
    (err) => err instanceof PaymentConfigError && err.code === "PASS_PRICE_NOT_SET",
  );
  assert.equal(stripePostCalls, 0);

  // Student ID/PIN account is refused checkout
  await assert.rejects(
    () =>
      createStripeCheckoutSession({
        email: "student:stu-1001",
        plan: "monthly",
        pass: "publishing",
        origin: "https://youteachyou.com",
        env: mockEnvUnset,
        fetchImpl: mockFetch,
      }),
    (err) =>
      err instanceof PaymentConfigError &&
      err.code === "STUDENT_ACCOUNT_FORBIDDEN",
  );

  // When Voice & Certificate prices ARE configured in env, all four passes check out and verify cleanly
  const configuredEnv = {
    STRIPE_SECRET_KEY: "sk_test_fake",
    YTY_PASS_VOICE_MONTHLY_CENTS: "700",
    YTY_PASS_VOICE_ANNUAL_CENTS: "6900",
    YTY_PASS_CERTIFICATES_MONTHLY_CENTS: "900",
    YTY_PASS_CERTIFICATES_ANNUAL_CENTS: "8900",
  };
  assert.equal(getPassPricing("voice", configuredEnv).hasAnyPrice, true);
  assert.equal(getPassPricing("certificates", configuredEnv).hasAnyPrice, true);

  for (const kind of PASS_KINDS) {
    for (const plan of ["monthly", "annual"]) {
      const session = await createStripeCheckoutSession({
        email: "buyer@example.org",
        plan,
        pass: kind,
        origin: "https://youteachyou.com",
        env: configuredEnv,
        fetchImpl: mockFetch,
      });
      assert.equal(session.id, `cs_test_${kind}_${plan}`);
      const verified = await verifyStripeCheckoutSession(session.id, {
        env: configuredEnv,
        fetchImpl: mockFetch,
      });
      assert.equal(verified.paid, true);
      assert.equal(verified.pass, kind);
      assert.equal(verified.plan, plan);
      assert.equal(verified.email, "buyer@example.org");
    }
  }

  // Legacy Stripe metadata pass="publisher" normalizes to "publishing"
  const legacyVerified = await verifyStripeCheckoutSession(
    "cs_test_publisher_annual",
    { env: configuredEnv, fetchImpl: mockFetch },
  );
  assert.equal(legacyVerified.pass, "publishing");
  assert.equal(legacyVerified.plan, "annual");
});

test("University credit swaps can grant each of the four passes and refuse student PIN accounts", () => {
  const db = freshDb();
  const admin = "gmutale@gmail.com";
  const creator = "creator@example.org";
  const owner = "uniowner@example.org";
  ensureAccount(db, admin, "Admin");
  ensureAccount(db, creator, "Creator").account.status = "approved";
  const ownerAcc = ensureAccount(db, owner, "Owner").account;
  ownerAcc.status = "approved";
  grantPass(db, owner, { kind: "publishing", plan: "annual" });

  const uni = createUniversity(owner, "Owner", {
    name: "Credit School",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);

  // Give creator 10 University credits
  for (let i = 1; i <= 10; i++) {
    grantEngagementCredit(db, {
      actorEmail: owner,
      universityId: uni.id,
      recipientEmail: creator,
      engagementKind: "lesson",
      engagementRefId: `les-${i}`,
    });
  }

  // Verify swap categories include all four passes
  const catValues = new Set(CREDIT_SWAP_CATEGORIES.map((c) => c.value));
  assert.ok(catValues.has("publishing-pass"));
  assert.ok(catValues.has("voice-pass"));
  assert.ok(catValues.has("certificates-pass"));
  assert.ok(catValues.has("builder-pass"));
  assert.equal(passKindForSwapCategory("publisher-pass"), "publishing");
  assert.equal(swapCategoryLabel("publisher-pass"), "Publishing Pass");

  // Create and settle a swap offer for each of the four passes
  const mapping = [
    ["publishing-pass", "publishing"],
    ["voice-pass", "voice"],
    ["certificates-pass", "certificates"],
    ["builder-pass", "builder"],
  ];

  for (const [category, expectedKind] of mapping) {
    const offer = createSwapOffer(db, {
      adminEmail: admin,
      title: `1 month ${expectedKind} pass`,
      description: `Swap credits for ${expectedKind}`,
      category,
      creditsRequiredCents: 100,
    });
    const req = requestCreditSwap(db, {
      userEmail: creator,
      offerId: offer.id,
    });
    settleCreditSwapRequest(db, {
      swapId: req.id,
      adminEmail: admin,
      settlementReference: `SWAP-${expectedKind}`,
    });
    const status = getPassStatus(db, creator, expectedKind);
    assert.equal(status.active, true);
    assert.equal(status.plan, "monthly");
    assert.ok(status.expiresAt, `${expectedKind} pass from credit swap should have expiry`);
  }

  // Direct admin swap for Voice Pass on a fresh user
  const directUser = "direct@example.org";
  ensureAccount(db, directUser, "Direct User").account.status = "approved";
  grantEngagementCredit(db, {
    actorEmail: owner,
    universityId: uni.id,
    recipientEmail: directUser,
    engagementKind: "assignment",
    engagementRefId: "asg-1",
  });
  executeDirectAdminSwap(db, {
    adminEmail: admin,
    userEmail: directUser,
    creditsCents: 100,
    category: "voice-pass",
    offerTitle: "Direct Voice Pass",
    passPlan: "annual",
  });
  assert.equal(hasPass(db, directUser, "voice"), true);
  assert.equal(getPassStatus(db, directUser, "voice").plan, "annual");
  assert.equal(hasPass(db, directUser, "publishing"), false);

  // Student PIN account cannot request a pass swap
  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Young Learner",
    pin: "123456",
    studentId: "STU-7777",
    consentConfirmed: true,
    createdBy: owner,
  });
  const stuIdent = studentIdentifier(stu);
  grantEngagementCredit(db, {
    actorEmail: owner,
    universityId: uni.id,
    recipientEmail: stuIdent,
    engagementKind: "lesson",
    engagementRefId: "stu-les-1",
  });
  const voiceOffer = db.creditSwapOffers.find((o) => o.category === "voice-pass");
  assert.throws(
    () =>
      requestCreditSwap(db, {
        userEmail: stuIdent,
        offerId: voiceOffer.id,
      }),
    (err) => err instanceof CreditError && err.status === 403,
  );
});

test("/api/v1/me returns all four pass statuses and expiry, and build tokens enforce Builder Pass on every v1 request", async () => {
  const db = freshDb();
  const userEmail = "apiuser@example.org";
  const acc = ensureAccount(db, userEmail, "API User").account;
  acc.status = "approved";
  const now = Date.now();
  grantPass(db, userEmail, {
    kind: "publishing",
    plan: "annual",
    expiresAt: "2027-06-01T00:00:00.000Z",
    now,
  });
  grantPass(db, userEmail, {
    kind: "builder",
    plan: "monthly",
    expiresAt: "2025-01-01T00:00:00.000Z", // already expired
    now,
  });

  const normalToken = createApiToken(db, {
    userEmail,
    name: "Normal token",
    scopes: ["read", "content:write"],
  });
  const buildToken = createBuildApiToken(db, {
    userEmail,
    buildId: "bld_expired_test",
    buildName: "Build: Test",
  });

  fs.writeFileSync(
    path.join(TEST_DATA_DIR, "db.json"),
    JSON.stringify(db, null, 2),
    "utf8",
  );

  const meRes = await handleApiV1(
    new Request("http://localhost:3000/api/v1/me", {
      headers: { Authorization: `Bearer ${normalToken.rawToken}` },
    }),
    { route: "/api/v1/me", requiredScope: "read" },
    (ctx) => ({ status: 200, body: buildApiMePayload(ctx) }),
  );
  assert.equal(meRes.status, 200);
  const meBody = await meRes.json();
  assert.equal(meBody.user.passes.publishing.active, true);
  assert.equal(meBody.user.passes.publishing.status, "active");
  assert.equal(meBody.user.passes.publishing.plan, "annual");
  assert.equal(meBody.user.passes.publishing.expiresAt, "2027-06-01T00:00:00.000Z");
  assert.equal(meBody.user.passes.voice.active, false);
  assert.equal(meBody.user.passes.voice.status, "no-pass");
  assert.equal(meBody.user.passes.certificates.active, false);
  assert.equal(meBody.user.passes.certificates.status, "no-pass");
  assert.equal(meBody.user.passes.builder.active, false);
  assert.equal(meBody.user.passes.builder.status, "expired");
  assert.equal(meBody.user.passes.builder.expiresAt, "2025-01-01T00:00:00.000Z");

  // Build token MUST be refused by handleApiV1 when Builder Pass is expired
  const buildRes = await handleApiV1(
    new Request("http://localhost:3000/api/v1/me", {
      headers: { Authorization: `Bearer ${buildToken.rawToken}` },
    }),
    { route: "/api/v1/me", requiredScope: "read" },
    () => ({ status: 200, body: { ok: true } }),
  );
  assert.equal(buildRes.status, 403);
  const buildErr = await buildRes.json();
  assert.equal(buildErr.error, "BUILDER_PASS_REQUIRED");
});

test("pass UI translation system resolves all 7 languages cleanly", () => {
  for (const lang of ["en", "es", "fr", "pt", "sw", "ny", "bem"]) {
    assert.equal(resolvePassesUiLanguage(lang), lang);
    const strings = getPassesUiStrings(lang);
    for (const kind of PASS_KINDS) {
      assert.ok(strings.passNames[kind].trim().length > 0);
      assert.ok(strings.passDescriptions[kind].trim().length > 0);
    }
    assert.ok(strings.studentAccountFreeNote.trim().length > 0);
    assert.ok(strings.priceNotSetNote.trim().length > 0);
  }
  assert.equal(resolvePassesUiLanguage("es-MX"), "es");
  assert.equal(resolvePassesUiLanguage("nya"), "ny");
  assert.equal(resolvePassesUiLanguage("unknown"), "en");
});
