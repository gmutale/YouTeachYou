import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApiToken } from "../src/lib/apiTokens.ts";
import { clearApiRateLimitsForTest } from "../src/lib/apiRateLimit.ts";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import { calculateCoursePackageSizes } from "../src/lib/coursePackageSizes.ts";
import { clearRateLimitsForTest } from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  clearElevenLabsVoiceCacheForTest,
  createElevenLabsAdapter,
} from "../src/lib/tts/adapters/elevenlabs.ts";
import {
  buildSentenceTimingsFromAlignment,
  findActiveParagraphRangeForTime,
  findActiveSentenceForTime,
} from "../src/lib/tts/alignment.ts";
import {
  isEnhancedTtsConfigured,
  sanitizeTtsLogMessage,
} from "../src/lib/tts/config.ts";
import { getTtsStrings, TTS_UI_LANGUAGES } from "../src/lib/tts/i18n.ts";
import {
  getTtsAdapter,
  listTtsAdapters,
  registerTtsAdapter,
  unregisterTtsAdapter,
} from "../src/lib/tts/registry.ts";
import {
  checkEnhancedAudioPass,
  computeTtsCacheKey,
  computeTtsTextHash,
  generateCourseEnhancedAudio,
  getAdminTtsUsageReport,
  getLessonTtsStatus,
  listFreshCourseEnhancedAudio,
  listProviderVoices,
  resolveOrGenerateLessonAudio,
  syncCourseTtsAudioStaleness,
} from "../src/lib/tts/service.ts";
import {
  changeUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import { canAccessUpload } from "../src/lib/uploads.ts";
import { canPublishUniversity, ensureAccount } from "../src/lib/vetting.ts";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "yty-tts-test-"));
}

function makeFreshDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.ttsAudioCache = {};
  db.ttsUsageLogs = [];
  db.apiTokens = [];
  db.apiAuditLogs = [];
  db.apiIdempotency = {};
  return db;
}

function setupPassUsersAndCourse(db) {
  const author = ensureAccount(db, "author@example.org", "Ada Author").account;
  author.status = "approved";
  author.publishingPaid = true;
  author.publisherPlan = "monthly";

  const ngo = ensureAccount(db, "ngo@example.org", "Nadia NGO").account;
  ngo.status = "approved";
  ngo.publishingPaid = true;
  ngo.publisherPlan = "ngo-free";
  ngo.ngoStatus = "approved";

  const expired = ensureAccount(
    db,
    "expired@example.org",
    "Evan Expired",
  ).account;
  expired.status = "approved";
  expired.publishingPaid = true;
  expired.publisherPlan = "monthly";
  expired.publisherPassExpiresAt = "2025-01-01T00:00:00.000Z";

  const noPass = ensureAccount(db, "free@example.org", "Frank Free").account;
  noPass.status = "approved";
  noPass.publishingPaid = false;

  const pendingPaid = ensureAccount(
    db,
    "pending@example.org",
    "Pat Pending",
  ).account;
  pendingPaid.status = "pending";
  pendingPaid.publishingPaid = true;

  const uni = createUniversity(
    "author@example.org",
    "Ada Author",
    {
      name: "Open Science Guild",
      motto: "Learn by building",
      manifesto: "Hands-on science lessons.",
      visibility: "public",
      collabMode: "solo",
    },
    true,
  );
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "addCourse",
      courseTitle: "Sound & Waves",
      department: "Physics",
      language: "en",
      description: "Understanding how sound moves through air.",
      visibilityOverride: "public",
    },
    { ownerApproved: true, actorApproved: true },
  );
  const course = uni.courses[0];
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "reading",
        title: "Lesson 1: Sound Waves",
        notes: "Sound travels through air as a wave. Faster vibrations make higher pitch.",
      },
    },
    { ownerApproved: true, actorApproved: true },
  );
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "reading",
        title: "Lesson 2: Echoes",
        notes: "Echoes happen when waves bounce off a hard surface.",
      },
    },
    { ownerApproved: true, actorApproved: true },
  );

  // Enrol everyone in the course so course access is isolated from pass checks
  course.learners = [
    "ngo@example.org",
    "expired@example.org",
    "free@example.org",
    "pending@example.org",
    "student:stu-1042",
  ];
  db.students["stu-1042"] = {
    id: "STU-1042",
    universityId: uni.id,
    displayName: "Sam Student",
    pinHash: "hash",
    pinLoginEnabled: true,
    isChildAccount: true,
    consentConfirmed: true,
    consentAt: "2026-01-01T00:00:00.000Z",
    createdBy: "author@example.org",
    createdAt: "2026-01-01T00:00:00.000Z",
    failedAttempts: 0,
  };
  db.universities.push(uni);

  return { uni, course, item1: course.items[0], item2: course.items[1] };
}

function makeCharAlignment(text) {
  const characters = [...text];
  const starts = [];
  const ends = [];
  for (let i = 0; i < characters.length; i += 1) {
    const st = Number((i * 0.05).toFixed(3));
    const et = Number(((i + 1) * 0.05).toFixed(3));
    starts.push(st);
    ends.push(et);
  }
  return {
    characters,
    character_start_times_seconds: starts,
    character_end_times_seconds: ends,
  };
}

function createMockElevenLabsFetch(options = {}) {
  let synthCalls = 0;
  let voicesCalls = 0;
  const fakeMp3 = Buffer.from("ID3MOCK-ELEVENLABS-AUDIO-DATA");

  const fetchImpl = async (url, init) => {
    const urlStr = String(url);
    if (options.networkError) {
      throw new Error(`Network failed with key ${options.secretKey ?? ""}`);
    }
    if (urlStr.endsWith("/voices")) {
      voicesCalls += 1;
      if (options.voicesStatus && options.voicesStatus !== 200) {
        return new Response("unauthorized", { status: options.voicesStatus });
      }
      return Response.json({
        voices: [
          {
            voice_id: "voice-rachel",
            name: "Rachel",
            category: "premade",
            description: "Warm narrator",
          },
          {
            voice_id: "voice-adam",
            name: "Adam",
            category: "premade",
            description: "Clear teacher",
          },
        ],
      });
    }
    if (urlStr.includes("/with-timestamps")) {
      synthCalls += 1;
      if (options.synthStatus && options.synthStatus !== 200) {
        return new Response(
          options.synthErrorBody ?? `Upstream error for key ${options.secretKey ?? ""}`,
          { status: options.synthStatus },
        );
      }
      const parsedBody = JSON.parse(String(init?.body ?? "{}"));
      const text = String(parsedBody.text ?? "");
      return Response.json({
        audio_base64: fakeMp3.toString("base64"),
        alignment: options.omitAlignment ? null : makeCharAlignment(text),
      });
    }
    return new Response("not found", { status: 404 });
  };

  return {
    fetchImpl,
    getSynthCalls: () => synthCalls,
    getVoicesCalls: () => voicesCalls,
    fakeMp3,
  };
}

test("server-side pass check enforces paid pass, NGO free pass, expired pass, unapproved, free user, guest, and student PIN accounts", async () => {
  clearRateLimitsForTest();
  const db = makeFreshDb();
  const { uni, course, item1 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const now = Date.parse("2026-06-15T12:00:00.000Z");

  // Reuse canonical canPublishUniversity
  assert.equal(canPublishUniversity(db, "author@example.org", now), true);
  assert.equal(canPublishUniversity(db, "ngo@example.org", now), true);
  assert.equal(canPublishUniversity(db, "expired@example.org", now), false);
  assert.equal(canPublishUniversity(db, "free@example.org", now), false);
  assert.equal(canPublishUniversity(db, "pending@example.org", now), false);
  assert.equal(canPublishUniversity(db, "student:stu-1042", now), false);
  assert.equal(canPublishUniversity(db, "", now), false);

  assert.equal(checkEnhancedAudioPass(db, "author@example.org", now).reason, "active");
  assert.equal(checkEnhancedAudioPass(db, "ngo@example.org", now).reason, "active");
  assert.equal(checkEnhancedAudioPass(db, "pending@example.org", now).reason, "active");
  assert.equal(checkEnhancedAudioPass(db, "expired@example.org", now).reason, "expired");
  assert.equal(checkEnhancedAudioPass(db, "free@example.org", now).reason, "no-pass");
  assert.equal(checkEnhancedAudioPass(db, "student:stu-1042", now).reason, "student-account");
  assert.equal(checkEnhancedAudioPass(db, "", now).reason, "guest");

  const mock = createMockElevenLabsFetch();
  const env = { ELEVENLABS_API_KEY: "sk_test_secret_12345678" };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  // Denied for guest, free user, expired pass, and student PIN account
  // (Enhanced Voice Pass does not require creator vetting approval.)
  for (const [email, expectedStatus, expectedCode] of [
    ["", 401, "TTS_PASS_REQUIRED"],
    ["free@example.org", 403, "TTS_PASS_REQUIRED"],
    ["expired@example.org", 403, "TTS_PASS_EXPIRED"],
    ["student:stu-1042", 403, "TTS_PASS_REQUIRED"],
  ]) {
    const res = await resolveOrGenerateLessonAudio(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item1.id,
      viewerEmail: email,
      adapter,
      uploadDir,
      env,
      now,
    });
    assert.equal(res.ok, false);
    assert.equal(res.httpStatus, expectedStatus);
    assert.equal(res.code, expectedCode);
    assert.equal(res.fallbackToDevice, true);
  }
  assert.equal(mock.getSynthCalls(), 0);

  // Allowed for NGO free pass holder — generates once
  const ngoRes = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "ngo@example.org",
    adapter,
    uploadDir,
    env,
    now,
  });
  assert.equal(ngoRes.ok, true);
  assert.equal(ngoRes.cached, false);
  assert.equal(mock.getSynthCalls(), 1);

  // Upload access check enforces active pass on EVERY play (even for the uploader if pass later expires!)
  const uploadRec = db.uploads[ngoRes.status.uploadFilename];
  assert.ok(uploadRec);
  assert.equal(uploadRec.scope, "tts");
  assert.equal(canAccessUpload(db, uploadRec, "ngo@example.org", false, now), true);
  assert.equal(canAccessUpload(db, uploadRec, "author@example.org", false, now), true);
  assert.equal(canAccessUpload(db, uploadRec, "free@example.org", false, now), false);
  assert.equal(canAccessUpload(db, uploadRec, "expired@example.org", false, now), false);
  assert.equal(canAccessUpload(db, uploadRec, "student:stu-1042", false, now), false);
  assert.equal(canAccessUpload(db, uploadRec, "", false, now), false);

  // If the original uploader's pass expires later, they lose playback access too
  db.accounts["ngo@example.org"].publisherPassExpiresAt = "2026-06-01T00:00:00.000Z";
  assert.equal(canAccessUpload(db, uploadRec, "ngo@example.org", false, now), false);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("swappable TTS provider interface supports built-in device, ElevenLabs, and custom registered providers", async () => {
  assert.ok(listTtsAdapters().includes("device"));
  assert.ok(listTtsAdapters().includes("elevenlabs"));

  const device = getTtsAdapter({ provider: "device" });
  assert.equal(device.id, "device");
  assert.equal(device.isCloud, false);
  await assert.rejects(() =>
    device.synthesize({ text: "Hello", languageTag: "en" }),
  );

  // Register a custom provider without touching any lesson or service code
  let customCalled = 0;
  registerTtsAdapter("custom-test-tts", () => ({
    id: "custom-test-tts",
    displayName: "Custom Test TTS",
    isCloud: true,
    isConfigured: () => true,
    supportsLanguage: (lang) => lang.startsWith("en"),
    getSupportedLanguages: () => ["en"],
    listVoices: async () => [
      { id: "v-custom", name: "Custom Voice", provider: "custom-test-tts", languageTags: ["en"] },
    ],
    getDefaultVoiceId: () => "v-custom",
    synthesize: async (input) => {
      customCalled += 1;
      return {
        audioBuffer: Buffer.from("CUSTOM-AUDIO"),
        mimeType: "audio/mpeg",
        voiceId: input.voiceId || "v-custom",
        voiceName: "Custom Voice",
        durationSeconds: 2,
        sentenceTimings: [],
        charCount: input.text.length,
      };
    },
  }));

  try {
    const db = makeFreshDb();
    const { uni, course, item1 } = setupPassUsersAndCourse(db);
    const uploadDir = makeTempDir();
    const customEnv = { YTY_TTS_PROVIDER: "custom-test-tts" };
    assert.equal(isEnhancedTtsConfigured(customEnv), true);

    const res = await resolveOrGenerateLessonAudio(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item1.id,
      viewerEmail: "author@example.org",
      env: customEnv,
      uploadDir,
      skipRateLimit: true,
    });
    assert.equal(res.ok, true);
    assert.equal(customCalled, 1);
    assert.equal(res.status.provider, "custom-test-tts");
    fs.rmSync(uploadDir, { recursive: true, force: true });
  } finally {
    unregisterTtsAdapter("custom-test-tts");
  }
});

test("ELEVENLABS_API_KEY is hidden when unset and never leaked to responses or logs", async () => {
  assert.equal(isEnhancedTtsConfigured({}), false);
  assert.equal(isEnhancedTtsConfigured({ ELEVENLABS_API_KEY: "" }), false);
  assert.equal(
    isEnhancedTtsConfigured({ ELEVENLABS_API_KEY: "sk_live_abc123456789" }),
    true,
  );

  const secret = "sk_super_secret_elevenlabs_999999";
  const sanitized = sanitizeTtsLogMessage(
    `Request failed xi-api-key=${secret} token ${secret}`,
    { ELEVENLABS_API_KEY: secret },
  );
  assert.equal(sanitized.includes(secret), false);
  assert.match(sanitized, /\[REDACTED\]/);

  // Simulate provider returning an error message containing the key
  const db = makeFreshDb();
  const { uni, course, item1 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch({
    synthStatus: 401,
    secretKey: secret,
  });
  const env = { ELEVENLABS_API_KEY: secret };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: secret,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  const res = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "TTS_AUTH_ERROR");
  assert.equal(res.fallbackToDevice, true);
  assert.equal(JSON.stringify(res).includes(secret), false);
  assert.equal(JSON.stringify(db.ttsUsageLogs).includes(secret), false);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("cache keys depend on text, language, and voice; second pass holder reuses saved file with zero new ElevenLabs calls", async () => {
  const hash1 = computeTtsTextHash("Hello world.");
  const hash2 = computeTtsTextHash("Hello universe.");
  const k1 = computeTtsCacheKey({ provider: "elevenlabs", languageTag: "en", voiceId: "v1", textHash: hash1 });
  const k2 = computeTtsCacheKey({ provider: "elevenlabs", languageTag: "en", voiceId: "v2", textHash: hash1 });
  const k3 = computeTtsCacheKey({ provider: "elevenlabs", languageTag: "es", voiceId: "v1", textHash: hash1 });
  const k4 = computeTtsCacheKey({ provider: "elevenlabs", languageTag: "en", voiceId: "v1", textHash: hash2 });
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);

  const db = makeFreshDb();
  const { uni, course, item1 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch();
  const env = { ELEVENLABS_API_KEY: "sk_test_cache_key_1234" };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  // First pass holder presses Listen -> calls ElevenLabs once
  const first = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(mock.getSynthCalls(), 1);
  assert.ok(first.status.sentenceTimings && first.status.sentenceTimings.length === 2);

  // Second pass holder (NGO) plays the same lesson -> hits cache, 0 new calls!
  const second = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "ngo@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(second.status.uploadFilename, first.status.uploadFilename);
  assert.equal(mock.getSynthCalls(), 1);

  // Sentence timing lookup and paragraph fallback highlighting
  const activeSentence = findActiveSentenceForTime(
    first.status.sentenceTimings,
    first.status.sentenceTimings[1].startTimeSeconds + 0.05,
  );
  assert.equal(activeSentence, 1);

  const paraText = "First paragraph here.\n\nSecond paragraph here.";
  const para1 = findActiveParagraphRangeForTime(paraText, 1, 10);
  const para2 = findActiveParagraphRangeForTime(paraText, 8, 10);
  assert.equal(para1?.index, 0);
  assert.equal(para2?.index, 1);

  // Verify alignment helper also handles missing alignment cleanly
  assert.deepEqual(buildSentenceTimingsFromAlignment("Hello.", null), []);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("editing a lesson or translation marks enhanced audio out of date and falls back to device voice until regenerated", async () => {
  const db = makeFreshDb();
  const { uni, course, item1 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch();
  const env = { ELEVENLABS_API_KEY: "sk_test_stale_1234" };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  const initial = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(initial.ok, true);
  assert.equal(mock.getSynthCalls(), 1);
  const originalFilename = initial.status.uploadFilename;

  // Author edits lesson text
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "updateItem",
      courseId: course.id,
      itemId: item1.id,
      item: {
        type: "reading",
        title: item1.title,
        notes: "Updated lesson text explaining longitudinal sound waves.",
      },
    },
    { ownerApproved: true, actorApproved: true },
  );
  const marked = syncCourseTtsAudioStaleness(db, uni.id, course.id);
  assert.equal(marked, 1);

  // Status is out-of-date and stale file cannot be served directly either
  const staleStatus = getLessonTtsStatus(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    adapter,
    uploadDir,
    env,
  });
  assert.equal(staleStatus?.status, "out-of-date");
  assert.equal(
    canAccessUpload(db, db.uploads[originalFilename], "ngo@example.org", false),
    false,
  );

  // Learner pressing Listen does NOT receive stale audio -> falls back to device voice
  const playStale = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "ngo@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(playStale.ok, false);
  assert.equal(playStale.code, "TTS_OUT_OF_DATE");
  assert.equal(playStale.fallbackToDevice, true);
  assert.equal(mock.getSynthCalls(), 1);

  // Non-editor cannot force regenerate
  const learnerRegen = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "ngo@example.org",
    regenerate: true,
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(learnerRegen.ok, false);
  assert.equal(learnerRegen.httpStatus, 403);

  // Author regenerates -> fresh audio is now ready!
  const regen = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    regenerate: true,
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(regen.ok, true);
  assert.equal(regen.cached, false);
  assert.equal(regen.status.status, "ready");
  assert.equal(mock.getSynthCalls(), 2);

  // Translation edit also marks translation audio out of date
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "setTranslation",
      courseId: course.id,
      language: "es",
      items: {
        [item1.id]: {
          title: "Lección 1",
          notes: "El sonido viaja por el aire.",
        },
      },
    },
    { ownerApproved: true, actorApproved: true },
  );
  const esGen = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    languageKey: "es",
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(esGen.ok, true);

  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "setTranslation",
      courseId: course.id,
      language: "es",
      items: {
        [item1.id]: {
          title: "Lección 1",
          notes: "El sonido viaja como una onda por el aire.",
        },
      },
    },
    { ownerApproved: true, actorApproved: true },
  );
  syncCourseTtsAudioStaleness(db, uni.id, course.id);
  const esStatus = getLessonTtsStatus(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    languageKey: "es",
    adapter,
    uploadDir,
    env,
  });
  assert.equal(esStatus?.status, "out-of-date");

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("unsupported languages (Bemba, Nyanja) are refused cleanly with device fallback and never read in wrong voice", async () => {
  clearElevenLabsVoiceCacheForTest();
  const db = makeFreshDb();
  const { uni, course, item1 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch();
  const env = { ELEVENLABS_API_KEY: "sk_test_lang_1234" };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  // Add Bemba and Nyanja translations
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "setTranslation",
      courseId: course.id,
      language: "bem",
      items: { [item1.id]: { notes: "Ishiwi liya mu mwela." } },
    },
    { ownerApproved: true, actorApproved: true },
  );
  changeUniversity(
    uni,
    "author@example.org",
    {
      action: "setTranslation",
      courseId: course.id,
      language: "ny",
      items: { [item1.id]: { notes: "Mawu amayenda mumlengalenga." } },
    },
    { ownerApproved: true, actorApproved: true },
  );

  for (const lang of ["bem", "ny"]) {
    const voices = await listProviderVoices({ languageTag: lang, adapter, env });
    assert.equal(voices.supported, false);
    assert.deepEqual(voices.voices, []);

    const res = await resolveOrGenerateLessonAudio(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item1.id,
      languageKey: lang,
      viewerEmail: "author@example.org",
      adapter,
      uploadDir,
      env,
      skipRateLimit: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, "TTS_UNSUPPORTED_LANGUAGE");
    assert.equal(res.fallbackToDevice, true);
  }

  // Supported language returns voices
  const enVoices = await listProviderVoices({ languageTag: "en", adapter, env });
  assert.equal(enVoices.supported, true);
  assert.ok(enVoices.voices.length > 0);
  assert.equal(mock.getSynthCalls(), 0);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("monthly character limits stop new audio, keep playing cached audio, and report usage to site admins", async () => {
  const db = makeFreshDb();
  const { uni, course, item1, item2 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch();
  // Set per-pass limit just high enough for item1 (~73 chars) but not item1 + item2 (~125 chars)
  const env = {
    ELEVENLABS_API_KEY: "sk_test_limits_1234",
    YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS: "100",
    YTY_TTS_PLATFORM_MONTHLY_CHAR_LIMIT: "1000",
  };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  // Item 1 succeeds within monthly limit
  const r1 = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(r1.ok, true);
  assert.equal(mock.getSynthCalls(), 1);

  // Item 2 exceeds monthly per-pass limit -> refused with fallback to device voice
  const r2 = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item2.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.code, "TTS_LIMIT_REACHED");
  assert.equal(r2.fallbackToDevice, true);
  assert.equal(mock.getSynthCalls(), 1);

  // Saved item 1 STILL plays from cache even though the limit is reached!
  const r1Cached = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(r1Cached.ok, true);
  assert.equal(r1Cached.cached, true);
  assert.equal(mock.getSynthCalls(), 1);

  // Platform monthly limit also blocks other pass holders from new generations
  const platformCapEnv = {
    ELEVENLABS_API_KEY: "sk_test_limits_1234",
    YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS: "1000",
    YTY_TTS_PLATFORM_MONTHLY_CHAR_LIMIT: "100",
  };
  const r2Platform = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item2.id,
    viewerEmail: "ngo@example.org",
    adapter,
    uploadDir,
    env: platformCapEnv,
    skipRateLimit: true,
  });
  assert.equal(r2Platform.ok, false);
  assert.equal(r2Platform.code, "TTS_LIMIT_REACHED");

  // Site admin report shows characters used this month
  const adminReport = getAdminTtsUsageReport(db, { env });
  assert.equal(adminReport.platformCharsUsed, r1.status.charCount);
  assert.equal(adminReport.generationsThisMonth, 1);
  assert.equal(adminReport.byUser[0].userEmail, "author@example.org");
  assert.equal(JSON.stringify(adminReport).includes(env.ELEVENLABS_API_KEY), false);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("rate limiting and provider outages fall back to device voice cleanly", async () => {
  clearRateLimitsForTest();
  const db = makeFreshDb();
  const { uni, course, item1, item2 } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const env = {
    ELEVENLABS_API_KEY: "sk_test_rate_1234",
    YTY_TTS_RATE_LIMIT_MAX: "1",
    YTY_TTS_RATE_LIMIT_WINDOW_SECONDS: "300",
  };

  // Outage / network failure
  const outageMock = createMockElevenLabsFetch({
    networkError: true,
    secretKey: env.ELEVENLABS_API_KEY,
  });
  const outageAdapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: outageMock.fetchImpl,
  });
  const outageRes = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter: outageAdapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(outageRes.ok, false);
  assert.equal(outageRes.code, "TTS_PROVIDER_UNAVAILABLE");
  assert.equal(outageRes.fallbackToDevice, true);

  // Rate limit triggers after max requests per window
  const okMock = createMockElevenLabsFetch();
  const okAdapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: okMock.fetchImpl,
  });
  const first = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item1.id,
    viewerEmail: "author@example.org",
    adapter: okAdapter,
    uploadDir,
    env,
  });
  assert.equal(first.ok, true);

  const second = await resolveOrGenerateLessonAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item2.id,
    viewerEmail: "author@example.org",
    adapter: okAdapter,
    uploadDir,
    env,
  });
  assert.equal(second.ok, false);
  assert.equal(second.code, "TTS_RATE_LIMITED");
  assert.equal(second.fallbackToDevice, true);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("offline course downloads omit enhanced audio by default, show size, and include it only when ticked by a pass holder", async () => {
  const db = makeFreshDb();
  const { uni, course } = setupPassUsersAndCourse(db);
  const uploadDir = makeTempDir();
  const mock = createMockElevenLabsFetch();
  const env = { ELEVENLABS_API_KEY: "sk_test_offline_1234" };
  const adapter = createElevenLabsAdapter({
    provider: "elevenlabs",
    apiKey: env.ELEVENLABS_API_KEY,
    baseUrl: "https://api.elevenlabs.io/v1",
    modelId: "eleven_multilingual_v2",
    fetchImpl: mock.fetchImpl,
  });

  // Author pre-generates enhanced audio for the whole course (estimate first, then generate)
  const estimate = await generateCourseEnhancedAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    actorEmail: "author@example.org",
    estimateOnly: true,
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(estimate.ok, true);
  assert.equal(estimate.estimateOnly, true);
  assert.equal(estimate.summary.lessonsToGenerateCount, 2);
  assert.ok(estimate.summary.estimatedCharsToGenerate > 100);
  assert.equal(mock.getSynthCalls(), 0);

  const gen = await generateCourseEnhancedAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    actorEmail: "author@example.org",
    estimateOnly: false,
    adapter,
    uploadDir,
    env,
    skipRateLimit: true,
  });
  assert.equal(gen.ok, true);
  assert.equal(gen.generatedCount, 2);
  assert.equal(mock.getSynthCalls(), 2);

  const view = universityView(uni, "ngo@example.org", true);
  const viewCourse = view.courses[0];
  const unlockedIds = new Set(viewCourse.items.map((i) => i.id));
  const freshRecords = listFreshCourseEnhancedAudio(db, {
    universityId: uni.id,
    courseId: course.id,
    activeItemIds: unlockedIds,
    uploadDir,
    env,
  });
  assert.equal(freshRecords.length, 2);

  const sizeSummary = calculateCoursePackageSizes(viewCourse.items, db.uploads, {
    enhancedAudioRecords: freshRecords,
  });
  assert.equal(sizeSummary.hasEnhancedAudio, true);
  assert.equal(sizeSummary.enhancedAudioCount, 2);
  assert.equal(sizeSummary.enhancedAudioBytes, mock.fakeMp3.length * 2);

  // Default download (includeEnhancedAudio omitted / false) -> NO enhanced audio embedded
  const pkgDefault = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse: course,
    viewCourse,
    viewerEmail: "ngo@example.org",
    mode: "light",
    uploadDir,
    env,
  });
  assert.equal(pkgDefault.includesEnhancedAudio, undefined);
  assert.equal(pkgDefault.items[0].enhancedAudio, undefined);

  // Pass holder explicitly ticks includeEnhancedAudio: true -> embedded with timings!
  const pkgWithEnhanced = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse: course,
    viewCourse,
    viewerEmail: "ngo@example.org",
    mode: "light",
    includeEnhancedAudio: true,
    uploadDir,
    env,
  });
  assert.equal(pkgWithEnhanced.includesEnhancedAudio, true);
  assert.ok(pkgWithEnhanced.items[0].enhancedAudio?.dataUrl.startsWith("data:audio/mpeg;base64,"));
  assert.ok((pkgWithEnhanced.items[0].enhancedAudio?.sentenceTimings?.length ?? 0) > 0);

  // User without a pass ticking includeEnhancedAudio: true -> server still excludes it!
  const freeView = universityView(uni, "free@example.org", true);
  const pkgFree = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse: course,
    viewCourse: freeView.courses[0],
    viewerEmail: "free@example.org",
    mode: "full",
    includeEnhancedAudio: true,
    uploadDir,
    env,
  });
  assert.equal(pkgFree.includesEnhancedAudio, undefined);
  assert.equal(pkgFree.items[0].enhancedAudio, undefined);

  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test("all 7 UI languages have complete enhanced audio translations", () => {
  const enKeys = Object.keys(getTtsStrings("en"));
  assert.deepEqual([...TTS_UI_LANGUAGES], ["en", "es", "fr", "pt", "sw", "ny", "bem"]);
  for (const lang of TTS_UI_LANGUAGES) {
    const dict = getTtsStrings(lang);
    for (const key of enKeys) {
      assert.equal(typeof dict[key], "string", `Missing key "${key}" for ${lang}`);
      assert.ok(dict[key].trim().length > 0, `Empty key "${key}" for ${lang}`);
    }
  }
});

test("v1 API enhanced audio endpoints enforce tokens, scopes, pass checks, estimation, generation, and status", async () => {
  clearApiRateLimitsForTest();
  clearRateLimitsForTest();

  const tmpDataDir = makeTempDir();
  const prevDataDir = process.env.YTY_DATA_DIR;
  const prevProvider = process.env.YTY_TTS_PROVIDER;
  const prevKey = process.env.ELEVENLABS_API_KEY;
  process.env.YTY_DATA_DIR = tmpDataDir;
  process.env.ELEVENLABS_API_KEY = "sk_test_v1_api_key_9999";

  // Register a fast mock adapter so v1 route handlers never call real ElevenLabs
  let mockCalls = 0;
  registerTtsAdapter("mock-v1-elevenlabs", () => ({
    id: "mock-v1-elevenlabs",
    displayName: "ElevenLabs (mock)",
    isCloud: true,
    isConfigured: () => Boolean(process.env.ELEVENLABS_API_KEY),
    supportsLanguage: (lang) => !["bem", "ny"].includes(lang.split("-")[0].toLowerCase()),
    getSupportedLanguages: () => ["en", "es", "fr"],
    listVoices: async () => [
      { id: "v-mock", name: "Mock Rachel", provider: "mock-v1-elevenlabs", languageTags: ["en"] },
    ],
    getDefaultVoiceId: () => "v-mock",
    synthesize: async (input) => {
      mockCalls += 1;
      return {
        audioBuffer: Buffer.from("ID3MOCK-V1-MP3"),
        mimeType: "audio/mpeg",
        voiceId: input.voiceId || "v-mock",
        voiceName: "Mock Rachel",
        durationSeconds: 3.2,
        sentenceTimings: [
          { index: 0, startChar: 0, endChar: input.text.length, startTimeSeconds: 0, endTimeSeconds: 3.2 },
        ],
        charCount: input.text.length,
      };
    },
  }));
  process.env.YTY_TTS_PROVIDER = "mock-v1-elevenlabs";

  try {
    const db = makeFreshDb();
    const { uni, course, item1 } = setupPassUsersAndCourse(db);
    const authorToken = createApiToken(db, {
      userEmail: "author@example.org",
      name: "Author TTS token",
      scopes: ["read", "content:write"],
    });
    const readOnlyToken = createApiToken(db, {
      userEmail: "author@example.org",
      name: "Read-only token",
      scopes: ["read"],
    });
    const freeToken = createApiToken(db, {
      userEmail: "free@example.org",
      name: "Free user token",
      scopes: ["read", "content:write"],
    });
    fs.writeFileSync(
      path.join(tmpDataDir, "db.json"),
      JSON.stringify(db, null, 2),
      "utf8",
    );

    const {
      handleV1CourseAudioGet,
      handleV1CourseAudioPost,
      handleV1LessonAudioGet,
      handleV1LessonAudioPost,
    } = await import("../src/lib/tts/v1Handlers.ts");
    const { readDb, writeDb } = await import("../src/lib/store.ts");

    // Snapshot & restore current db so test is completely isolated
    const originalDb = readDb();
    writeDb(db);
    try {
      const baseCourseUrl = `http://localhost:3000/api/v1/universities/${uni.id}/courses/${course.id}/audio`;
      const baseItemUrl = `http://localhost:3000/api/v1/universities/${uni.id}/courses/${course.id}/items/${item1.id}/audio`;

      // 1. Free user without pass is refused (403 TTS_PASS_REQUIRED)
      const freeRes = await handleV1CourseAudioGet(
        new Request(baseCourseUrl, {
          headers: { Authorization: `Bearer ${freeToken.rawToken}` },
        }),
        uni.id,
        course.id,
      );
      assert.equal(freeRes.status, 403);
      const freeBody = await freeRes.json();
      assert.equal(freeBody.error, "TTS_PASS_REQUIRED");

      // 2. Read-only token cannot POST (403 INSUFFICIENT_SCOPE)
      const scopeRes = await handleV1LessonAudioPost(
        new Request(baseItemUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${readOnlyToken.rawToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ language: "en" }),
        }),
        uni.id,
        course.id,
        item1.id,
      );
      assert.equal(scopeRes.status, 403);
      const scopeBody = await scopeRes.json();
      assert.equal(scopeBody.error, "INSUFFICIENT_SCOPE");

      // 3. Author checks status via GET -> none ready yet
      const statusBefore = await handleV1CourseAudioGet(
        new Request(`${baseCourseUrl}?language=en`, {
          headers: { Authorization: `Bearer ${authorToken.rawToken}` },
        }),
        uni.id,
        course.id,
      );
      assert.equal(statusBefore.status, 200);
      const statusBeforeBody = await statusBefore.json();
      assert.equal(statusBeforeBody.course.readyCount, 0);
      assert.equal(statusBeforeBody.course.missingCount, 2);

      // 4. Author requests estimateOnly via POST -> 200 with character estimate, 0 provider calls
      const estRes = await handleV1CourseAudioPost(
        new Request(baseCourseUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authorToken.rawToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ language: "en", estimateOnly: true }),
        }),
        uni.id,
        course.id,
      );
      assert.equal(estRes.status, 200);
      const estBody = await estRes.json();
      assert.equal(estBody.estimateOnly, true);
      assert.ok(estBody.course.estimatedCharsToGenerate > 0);
      assert.equal(mockCalls, 0);

      // 5. Author generates lesson 1 via item audio POST -> 201, cached: false
      const genItemRes = await handleV1LessonAudioPost(
        new Request(baseItemUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authorToken.rawToken}`,
            "Content-Type": "application/json",
            "Idempotency-Key": "test-item-audio-1",
          },
          body: JSON.stringify({ language: "en" }),
        }),
        uni.id,
        course.id,
        item1.id,
      );
      assert.equal(genItemRes.status, 201);
      const genItemBody = await genItemRes.json();
      assert.equal(genItemBody.cached, false);
      assert.equal(genItemBody.lesson.status, "ready");
      assert.equal(mockCalls, 1);

      // 6. Calling item GET confirms status is ready and returns audioUrl
      const itemStatusRes = await handleV1LessonAudioGet(
        new Request(`${baseItemUrl}?language=en`, {
          headers: { Authorization: `Bearer ${authorToken.rawToken}` },
        }),
        uni.id,
        course.id,
        item1.id,
      );
      assert.equal(itemStatusRes.status, 200);
      const itemStatusBody = await itemStatusRes.json();
      assert.equal(itemStatusBody.lesson.status, "ready");
      assert.ok(itemStatusBody.lesson.audioUrl.startsWith("/api/uploads/"));

      // 7. Course POST generates only remaining lesson 2 and reuses cached lesson 1!
      const genCourseRes = await handleV1CourseAudioPost(
        new Request(baseCourseUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authorToken.rawToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ language: "en" }),
        }),
        uni.id,
        course.id,
      );
      assert.equal(genCourseRes.status, 201);
      const genCourseBody = await genCourseRes.json();
      assert.equal(genCourseBody.generatedCount, 1);
      assert.equal(genCourseBody.cachedCount, 1);
      assert.equal(mockCalls, 2);

      // Ensure API key never appears in any response
      assert.equal(
        JSON.stringify(genCourseBody).includes(process.env.ELEVENLABS_API_KEY),
        false,
      );
      const finalDb = readDb();
      const uploadDirToClean = path.join(tmpDataDir, "uploads");
      const defaultUploadDir = path.join(process.cwd(), "data", "uploads");
      for (const rec of Object.values(finalDb.ttsAudioCache ?? {})) {
        for (const dir of [uploadDirToClean, defaultUploadDir]) {
          const f = path.join(dir, rec.uploadFilename);
          if (fs.existsSync(f)) fs.unlinkSync(f);
        }
      }
      assert.ok(
        (finalDb.apiAuditLogs ?? []).some((e) =>
          e.route.includes("/audio"),
        ),
      );
    } finally {
      writeDb(originalDb);
    }
  } finally {
    unregisterTtsAdapter("mock-v1-elevenlabs");
    if (prevDataDir === undefined) delete process.env.YTY_DATA_DIR;
    else process.env.YTY_DATA_DIR = prevDataDir;
    if (prevProvider === undefined) delete process.env.YTY_TTS_PROVIDER;
    else process.env.YTY_TTS_PROVIDER = prevProvider;
    if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
    else process.env.ELEVENLABS_API_KEY = prevKey;
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
