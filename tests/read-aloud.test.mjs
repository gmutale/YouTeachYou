import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import { useMemoryIdbForTest } from "../src/lib/idb.ts";
import { loadOfflineCourses, saveOfflineCourse } from "../src/lib/offline.ts";
import {
  lockAllOfflineKeys,
  registerOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  buildMissingVoiceFallback,
  DEFAULT_READ_ALOUD_SPEED,
  findWordBoundsInSentence,
  formatLanguageName,
  formatQuizQuestionForSpeech,
  getSavedVoiceForLanguage,
  isSpeechSynthesisSupported,
  listVoicesForLanguage,
  normalizeLanguageTag,
  normalizeReadAloudSpeed,
  pickVoiceForLanguage,
  READ_ALOUD_SPEEDS,
  readSavedReadAloudSpeed,
  readSavedVoicesByLanguage,
  saveReadAloudSpeed,
  saveVoiceForLanguage,
  shouldShowListenButton,
  splitIntoSentences,
} from "../src/lib/readAloud.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  changeUniversity,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import {
  canAccessUpload,
  validateCourseAudioUrl,
} from "../src/lib/uploads.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("splitIntoSentences splits punctuation, paragraphs, and multilingual text while preserving abbreviations and offsets", () => {
  const text =
    'Dr. Elena Vance measured 3.14 meters, e.g. in Fig. 2. Does it echo? "Yes!" she said.\n\n1. Measure again.\n2. Record your notes.';
  const segments = splitIntoSentences(text);

  assert.deepEqual(
    segments.map((s) => s.text),
    [
      "Dr. Elena Vance measured 3.14 meters, e.g. in Fig. 2.",
      "Does it echo?",
      '"Yes!"',
      "she said.",
      "1. Measure again.",
      "2. Record your notes.",
    ],
  );

  // Every segment's start/end offsets map back to the exact original substring
  for (const seg of segments) {
    assert.equal(text.slice(seg.start, seg.end), seg.text);
  }

  // Multilingual sentence terminators (CJK, Devanagari, Arabic)
  const multi = "第一句。第二句！第三句？";
  assert.deepEqual(
    splitIntoSentences(multi).map((s) => s.text),
    ["第一句。", "第二句！", "第三句？"],
  );

  // Empty / whitespace-only input produces no segments
  assert.deepEqual(splitIntoSentences("   \n\t  "), []);

  // Word boundary helper resolves word ranges with or without charLength
  assert.deepEqual(findWordBoundsInSentence("Sound travels fast.", 6, 7), {
    start: 6,
    end: 13,
  });
  assert.deepEqual(findWordBoundsInSentence("Sound travels fast.", 6), {
    start: 6,
    end: 13,
  });

  // Quiz question formatter produces clean sentences for question and answer options
  const quizSpeech = formatQuizQuestionForSpeech({
    index: 0,
    prompt: "Why does sound slow down in cool air?",
    options: ["Molecules move slower", "Gravity pulls it down"],
  });
  assert.deepEqual(
    splitIntoSentences(quizSpeech).map((s) => s.text),
    [
      "Question 1.",
      "Why does sound slow down in cool air?",
      "Option 1: Molecules move slower.",
      "Option 2: Gravity pulls it down.",
    ],
  );
});

test("pickVoiceForLanguage matches exact tags, primary subtags, names, and saved preferences while excluding non-local voices", () => {
  const voices = [
    {
      voiceURI: "local-en-us",
      name: "English US",
      lang: "en-US",
      localService: true,
      default: true,
    },
    {
      voiceURI: "local-en-gb",
      name: "English UK",
      lang: "en-GB",
      localService: true,
    },
    {
      voiceURI: "local-fr-fr",
      name: "French France",
      lang: "fr-FR",
      localService: true,
    },
    {
      voiceURI: "local-fr-ca",
      name: "French Canada",
      lang: "fr-CA",
      localService: true,
    },
    {
      voiceURI: "cloud-sw",
      name: "Cloud Swahili",
      lang: "sw-KE",
      localService: false,
    },
    {
      voiceURI: "local-es-mx",
      name: "Spanish Mexico",
      lang: "es-MX",
      localService: true,
    },
  ];

  // Language normalization & human names
  assert.equal(normalizeLanguageTag("Bemba"), "bem");
  assert.equal(normalizeLanguageTag("Chichewa"), "ny");
  assert.equal(normalizeLanguageTag("fr_ca"), "fr-CA");
  assert.equal(formatLanguageName("bem"), "Bemba");
  assert.equal(formatLanguageName("ny"), "Chichewa");

  // Exact BCP-47 match preferred over same-language sibling
  const frCa = pickVoiceForLanguage(voices, "fr-CA");
  assert.equal(frCa.matched, true);
  assert.equal(frCa.matchKind, "exact");
  assert.equal(frCa.voice?.voiceURI, "local-fr-ca");

  // Primary subtag match (es -> es-MX; "Spanish" -> es-MX)
  const esPick = pickVoiceForLanguage(voices, "Spanish");
  assert.equal(esPick.matched, true);
  assert.equal(esPick.matchKind, "language");
  assert.equal(esPick.voice?.voiceURI, "local-es-mx");

  // Learner saved voice preference honoured when matching that language
  const enSaved = pickVoiceForLanguage(voices, "en", "local-en-gb");
  assert.equal(enSaved.matched, true);
  assert.equal(enSaved.matchKind, "saved");
  assert.equal(enSaved.voice?.voiceURI, "local-en-gb");

  // Saved voice from a different language is NEVER used for another language
  const frWithWrongSaved = pickVoiceForLanguage(voices, "fr", "local-en-gb");
  assert.equal(frWithWrongSaved.matched, true);
  assert.notEqual(frWithWrongSaved.voice?.voiceURI, "local-en-gb");
  assert.equal(frWithWrongSaved.voice?.lang.startsWith("fr"), true);

  // Cloud-only (localService: false) voices are strictly excluded so no text leaves device
  assert.deepEqual(listVoicesForLanguage(voices, "sw"), []);
  const swPick = pickVoiceForLanguage(voices, "sw");
  assert.equal(swPick.matched, false);
  assert.equal(swPick.voice, null);

  // Missing language returns matched: false and NEVER falls back to English
  const bemPick = pickVoiceForLanguage(voices, "bem");
  assert.equal(bemPick.matched, false);
  assert.equal(bemPick.voice, null);
  assert.equal(bemPick.requestedName, "Bemba");
});

test("buildMissingVoiceFallback explains the missing voice plainly and offers teacher audio and available languages", () => {
  const voices = [
    {
      voiceURI: "local-en-us",
      name: "English US",
      lang: "en-US",
      localService: true,
    },
    {
      voiceURI: "cloud-ny",
      name: "Cloud Chichewa",
      lang: "ny",
      localService: false,
    },
  ];

  const bembaTeacherAudio = {
    url: "/api/uploads/abc-bemba.mp3",
    fileName: "lesson1-bemba.mp3",
    mimeType: "audio/mpeg",
    languageTag: "bem",
    languageLabel: "Bemba",
  };
  const chichewaTeacherAudio = {
    url: "/api/uploads/def-ny.mp3",
    fileName: "lesson1-ny.mp3",
    mimeType: "audio/mpeg",
    languageTag: "ny",
    languageLabel: "Chichewa",
  };

  const fallback = buildMissingVoiceFallback({
    languageTag: "Bemba",
    voices,
    currentTeacherAudio: bembaTeacherAudio,
    availableLanguages: [
      { key: "default", tag: "en", label: "English" },
      { key: "Bemba", tag: "bem", label: "Bemba", teacherAudio: bembaTeacherAudio },
      { key: "ny", tag: "ny", label: "Chichewa", teacherAudio: chichewaTeacherAudio },
      { key: "loz", tag: "loz", label: "Lozi" }, // neither voice nor teacher audio -> omitted
    ],
  });

  assert.equal(fallback.languageTag, "bem");
  assert.equal(fallback.languageLabel, "Bemba");
  assert.equal(fallback.message, "This device has no voice for Bemba.");
  assert.equal(
    fallback.teacherAudioForCurrentLanguage?.url,
    bembaTeacherAudio.url,
  );
  assert.deepEqual(
    fallback.alternatives.map((a) => ({
      key: a.languageKey,
      hasDeviceVoice: a.hasDeviceVoice,
      hasTeacherAudio: a.hasTeacherAudio,
    })),
    [
      { key: "default", hasDeviceVoice: true, hasTeacherAudio: false },
      { key: "ny", hasDeviceVoice: false, hasTeacherAudio: true },
    ],
  );
});

test("saved speed setting and per-language voice choices persist and normalize safely", () => {
  const storage = createMemoryStorage();

  // Default speed when nothing is saved
  assert.equal(readSavedReadAloudSpeed(storage), DEFAULT_READ_ALOUD_SPEED);
  assert.deepEqual([...READ_ALOUD_SPEEDS], [0.75, 1, 1.25, 1.5]);

  // Save and read back speed
  assert.equal(saveReadAloudSpeed(1.25, storage), 1.25);
  assert.equal(readSavedReadAloudSpeed(storage), 1.25);

  assert.equal(saveReadAloudSpeed(0.75, storage), 0.75);
  assert.equal(readSavedReadAloudSpeed(storage), 0.75);

  // Clamping and invalid inputs
  assert.equal(normalizeReadAloudSpeed(9), 2);
  assert.equal(normalizeReadAloudSpeed(0.1), 0.5);
  assert.equal(normalizeReadAloudSpeed("invalid"), 1);

  storage.setItem("yty-read-aloud-speed", "not-a-number");
  assert.equal(readSavedReadAloudSpeed(storage), 1);

  // Per-language voice preference
  const afterFr = saveVoiceForLanguage("fr-FR", "local-fr-ca", storage);
  assert.equal(afterFr["fr-fr"], "local-fr-ca");
  const loaded = readSavedVoicesByLanguage(storage);
  assert.equal(getSavedVoiceForLanguage(loaded, "fr-FR"), "local-fr-ca");

  saveVoiceForLanguage("en", "local-en-gb", storage);
  const loaded2 = readSavedVoicesByLanguage(storage);
  assert.equal(getSavedVoiceForLanguage(loaded2, "en-US"), "local-en-gb");

  // Clearing a saved voice reverts to undefined
  saveVoiceForLanguage("en", "", storage);
  assert.equal(
    getSavedVoiceForLanguage(readSavedVoicesByLanguage(storage), "en"),
    undefined,
  );
});

test("shouldShowListenButton covers all eligible content types and respects feature detection, locking, and teacher audio", () => {
  const eligibleTypes = [
    "lesson",
    "quiz-question",
    "assignment-instructions",
    "discussion-post",
    "circle-post",
    "transcript",
  ];

  for (const contentType of eligibleTypes) {
    assert.equal(
      shouldShowListenButton({
        contentType,
        text: "Read this aloud.",
        speechSupported: true,
      }),
      true,
      `Expected Listen button for ${contentType}`,
    );

    // Hidden when speechSynthesis is unsupported and no teacher audio is attached
    assert.equal(
      shouldShowListenButton({
        contentType,
        text: "Read this aloud.",
        speechSupported: false,
      }),
      false,
      `Expected hidden Listen button when unsupported for ${contentType}`,
    );

    // Hidden for empty/whitespace-only text
    assert.equal(
      shouldShowListenButton({
        contentType,
        text: "   ",
        speechSupported: true,
      }),
      false,
    );

    // Hidden for locked upcoming items
    assert.equal(
      shouldShowListenButton({
        contentType,
        text: "Locked lesson text",
        speechSupported: true,
        hasTeacherAudio: true,
        locked: true,
      }),
      false,
    );
  }

  // Shown when teacher audio is attached even if device lacks speechSynthesis
  assert.equal(
    shouldShowListenButton({
      contentType: "lesson",
      text: "Lesson text",
      speechSupported: false,
      hasTeacherAudio: true,
    }),
    true,
  );

  // Ineligible content type never shows button
  assert.equal(
    shouldShowListenButton({
      contentType: "chrome-footer",
      text: "Copyright",
      speechSupported: true,
    }),
    false,
  );

  // Feature-detection helper
  assert.equal(isSpeechSynthesisSupported(null), false);
  assert.equal(isSpeechSynthesisSupported({}), false);
  assert.equal(
    isSpeechSynthesisSupported({
      speechSynthesis: {
        speak() {},
        cancel() {},
        getVoices() {
          return [];
        },
      },
      SpeechSynthesisUtterance: function FakeUtterance() {},
    }),
    true,
  );
});

test("teacher audio recordings reuse private upload checks, enforce schedules, and package offline with course language", async () => {
  useMemoryIdbForTest();
  lockAllOfflineKeys();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-readaloud-"));
  try {
    const db = JSON.parse(JSON.stringify(INITIAL_DB));
    const teacher = "teacher@example.org";
    const learner = "learner@example.org";
    const stranger = "stranger@example.org";

    for (const [email, name, paid] of [
      [teacher, "Teacher", true],
      [learner, "Learner", false],
      [stranger, "Stranger", false],
    ]) {
      db.accounts[email] = {
        email,
        name,
        status: "approved",
        role: "member",
        publishingPaid: paid,
        requestedAt: "2026-12-01T00:00:00Z",
      };
    }

    const uni = createUniversity(teacher, "Teacher", {
      name: "Open Voices School",
      visibility: "public",
      collabMode: "solo",
    });
    changeUniversity(uni, teacher, {
      action: "addCourse",
      courseTitle: "Acoustic Ecology",
      language: "en",
      visibilityOverride: "university",
    });
    uni.learners = [learner];
    db.universities.push(uni);
    const course = uni.courses[0];

    // Write fake audio files and register UploadRecords
    const origAudio = "11111111-lesson-en.mp3";
    const lightAudio = "11111111-lesson-en.light.mp3";
    const bemAudio = "22222222-lesson-bem.mp3";
    const lockedAudio = "33333333-future-en.mp3";
    const imageFile = "44444444-photo.png";

    fs.writeFileSync(path.join(tmpDir, origAudio), Buffer.from("ORIGINAL_EN_AUDIO_BYTES"));
    fs.writeFileSync(path.join(tmpDir, lightAudio), Buffer.from("LIGHT_EN"));
    fs.writeFileSync(path.join(tmpDir, bemAudio), Buffer.from("BEMBA_TEACHER_AUDIO"));
    fs.writeFileSync(path.join(tmpDir, lockedAudio), Buffer.from("FUTURE_AUDIO"));

    db.uploads[origAudio] = {
      filename: origAudio,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "audio/mpeg",
      size: 23,
      createdAt: "2026-12-01T00:00:00Z",
      variant: "original",
      variants: { "light-audio": lightAudio },
    };
    db.uploads[lightAudio] = {
      filename: lightAudio,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "audio/mpeg",
      size: 8,
      createdAt: "2026-12-01T00:00:00Z",
      originalFilename: origAudio,
      variant: "light-audio",
    };
    db.uploads[bemAudio] = {
      filename: bemAudio,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "audio/mpeg",
      size: 19,
      createdAt: "2026-12-01T00:00:00Z",
      variant: "original",
    };
    db.uploads[lockedAudio] = {
      filename: lockedAudio,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "audio/mpeg",
      size: 12,
      createdAt: "2026-12-01T00:00:00Z",
      variant: "original",
    };
    db.uploads[imageFile] = {
      filename: imageFile,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "image/png",
      size: 10,
      createdAt: "2026-12-01T00:00:00Z",
    };

    // Validation rejects outside links, non-audio files, and other courses
    assert.equal(
      validateCourseAudioUrl(db, uni.id, course.id, "https://example.com/a.mp3").ok,
      false,
    );
    assert.equal(
      validateCourseAudioUrl(db, uni.id, course.id, `/api/uploads/${imageFile}`).ok,
      false,
    );
    assert.equal(
      validateCourseAudioUrl(db, uni.id, "wrong-course", `/api/uploads/${origAudio}`).ok,
      false,
    );
    assert.equal(
      validateCourseAudioUrl(db, uni.id, course.id, `/api/uploads/${origAudio}`).ok,
      true,
    );

    // Attach lesson with teacher audio and a locked upcoming lesson with teacher audio
    changeUniversity(uni, teacher, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "reading",
        title: "Listening to Water",
        notes: "Water carries sound far. Listen closely.",
        teacherAudio: {
          fileUrl: `/api/uploads/${origAudio}`,
          fileName: "lesson-en.mp3",
          mimeType: "audio/mpeg",
          fileSize: 23,
        },
      },
    });
    const activeItem = course.items[0];

    changeUniversity(uni, teacher, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "reading",
        title: "Future Lesson",
        notes: "Not open yet.",
        startsAt: "2030-01-01T00:00:00Z",
        allowPreview: true,
        teacherAudio: {
          fileUrl: `/api/uploads/${lockedAudio}`,
          fileName: "future-en.mp3",
          mimeType: "audio/mpeg",
          fileSize: 12,
        },
      },
    });

    // Attach Bemba translation with its own teacher recording
    changeUniversity(uni, teacher, {
      action: "setTranslation",
      courseId: course.id,
      language: "bem",
      courseTitle: "Ifya kumfwa",
      items: {
        [activeItem.id]: {
          title: "Ukukutika ku menshi",
          notes: "Amenshi yalasenda ishiwi ukutali.",
          teacherAudio: {
            fileUrl: `/api/uploads/${bemAudio}`,
            fileName: "lesson-bem.mp3",
            mimeType: "audio/mpeg",
            fileSize: 19,
          },
        },
      },
    });

    const now = new Date("2026-12-28T12:00:00Z");

    // Access checks: enrolled learner allowed for active audio, denied for stranger and locked future audio
    assert.equal(canAccessUpload(db, db.uploads[origAudio], learner, false, now), true);
    assert.equal(canAccessUpload(db, db.uploads[bemAudio], learner, false, now), true);
    assert.equal(canAccessUpload(db, db.uploads[origAudio], stranger, false, now), false);
    assert.equal(canAccessUpload(db, db.uploads[bemAudio], stranger, false, now), false);
    assert.equal(canAccessUpload(db, db.uploads[lockedAudio], learner, false, now), false);
    assert.equal(canAccessUpload(db, db.uploads[lockedAudio], teacher, false, now), true);

    // Learner view exposes course language & active audio, strips locked preview teacherAudio
    const learnerView = universityView(uni, learner, true, now);
    const viewCourse = learnerView?.courses[0];
    assert.equal(viewCourse?.language, "en");
    assert.equal(viewCourse?.items[0].teacherAudio?.fileUrl, `/api/uploads/${origAudio}`);
    assert.equal(viewCourse?.items[1].locked, true);
    assert.equal(viewCourse?.items[1].teacherAudio, undefined);

    // Offline package embeds language + teacher audio (light variant in light mode!) and encrypts cleanly
    const lightPkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse: viewCourse,
      viewerEmail: learner,
      mode: "light",
      uploadDir: tmpDir,
      now,
    });

    assert.equal(lightPkg.language, "en");
    assert.equal(lightPkg.items.length, 1); // locked item excluded
    assert.equal(
      lightPkg.items[0].teacherAudio?.dataUrl,
      `data:audio/mpeg;base64,${Buffer.from("LIGHT_EN").toString("base64")}`,
    );
    assert.equal(
      lightPkg.items[0].teacherAudioByLang?.bem?.dataUrl,
      `data:audio/mpeg;base64,${Buffer.from("BEMBA_TEACHER_AUDIO").toString("base64")}`,
    );

    // Round-trip through encrypted IndexedDB offline store
    const { key } = await registerOfflineAccount({
      email: learner,
      displayName: "Learner",
      offlinePin: "read-aloud-offline-pin",
    });
    await saveOfflineCourse(lightPkg, learner, key);
    const saved = await loadOfflineCourses(learner, key);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].language, "en");
    assert.ok(saved[0].items[0].teacherAudio?.dataUrl.startsWith("data:audio/mpeg;base64,"));
    assert.ok(
      saved[0].items[0].teacherAudioByLang?.bem?.dataUrl.startsWith("data:audio/mpeg;base64,"),
    );
  } finally {
    lockAllOfflineKeys();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
