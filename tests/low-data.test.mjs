import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import {
  calculateCoursePackageSizes,
  calculateCustomPackageBytes,
} from "../src/lib/coursePackageSizes.ts";
import { useMemoryIdbForTest } from "../src/lib/idb.ts";
import {
  attachMediaVariantsToUniversityView,
  processUploadVariants,
  saveTranscriptVariant,
} from "../src/lib/mediaProcessing.ts";
import {
  collectMediaVariantsFromRecords,
  formatVersionSummary,
  isSlowOrMeteredConnection,
  resolveMediaVersion,
} from "../src/lib/mediaVariants.ts";
import { loadOfflineCourses, saveOfflineCourse } from "../src/lib/offline.ts";
import {
  lockAllOfflineKeys,
  registerOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  changeUniversity,
  CourseError,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import {
  canAccessUpload,
  isAllowedUploadType,
  maxUploadBytesForMime,
  validateUploadRequest,
} from "../src/lib/uploads.ts";

function setupLowDataDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  const teacher = "teacher@example.org";
  const learner = "learner@example.org";
  const stranger = "stranger@example.org";

  db.accounts[teacher] = {
    email: teacher,
    name: "Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
  db.accounts[learner] = {
    email: learner,
    name: "Learner",
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00Z",
  };
  db.accounts[stranger] = {
    email: stranger,
    name: "Stranger",
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00Z",
  };

  const uni = createUniversity(teacher, "Teacher", {
    name: "Open Field University",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Field Acoustics",
    visibilityOverride: "university",
  });
  uni.learners = [learner];
  db.universities.push(uni);

  return { db, uni, course: uni.courses[0], teacher, learner, stranger };
}

test("video uploads are allowed within sensible size limits and checked by existing upload rules", () => {
  assert.equal(isAllowedUploadType("video/mp4"), true);
  assert.equal(isAllowedUploadType("video/webm"), true);
  assert.equal(isAllowedUploadType("video/quicktime"), true);
  assert.equal(isAllowedUploadType("video/ogg"), true);
  assert.equal(isAllowedUploadType("application/x-msdownload"), false);

  assert.equal(maxUploadBytesForMime("video/mp4"), 100 * 1024 * 1024);
  assert.equal(
    maxUploadBytesForMime("video/webm", { YTY_MAX_VIDEO_UPLOAD_MB: "50" }),
    50 * 1024 * 1024,
  );
  assert.equal(maxUploadBytesForMime("image/png"), 10 * 1024 * 1024);

  const { db, uni, course, teacher, learner, stranger } = setupLowDataDb();
  assert.equal(
    validateUploadRequest(db, {
      uploaderEmail: teacher,
      rawScope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "video/mp4",
    }).ok,
    true,
  );
  assert.equal(
    validateUploadRequest(db, {
      uploaderEmail: learner,
      rawScope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "video/mp4",
    }).ok,
    false,
  );
  assert.equal(
    validateUploadRequest(db, {
      uploaderEmail: stranger,
      rawScope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "video/webm",
    }).ok,
    false,
  );
});

test("server-side FFmpeg processing creates linked upload records with sizes for video, image, audio, and optional STT transcript", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-media-"));
  try {
    // Generate synthetic test video (1280x720 + sine audio), high-res PNG, and uncompressed WAV
    const videoFile = "abc12345-lecture.mp4";
    const imageFile = "img12345-diagram.png";
    const audioFile = "aud12345-interview.wav";

    execFileSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=2:size=1280x720:rate=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      path.join(tmpDir, videoFile),
    ], { stdio: "ignore" });

    execFileSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=duration=1:size=1600x1200:rate=1",
      "-frames:v",
      "1",
      path.join(tmpDir, imageFile),
    ], { stdio: "ignore" });

    execFileSync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=520:duration=2",
      "-ac",
      "2",
      "-ar",
      "44100",
      path.join(tmpDir, audioFile),
    ], { stdio: "ignore" });

    const { db, uni, course, teacher } = setupLowDataDb();
    const videoSize = fs.statSync(path.join(tmpDir, videoFile)).size;
    const imageSize = fs.statSync(path.join(tmpDir, imageFile)).size;
    const audioSize = fs.statSync(path.join(tmpDir, audioFile)).size;

    db.uploads[videoFile] = {
      filename: videoFile,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "video/mp4",
      size: videoSize,
      createdAt: "2026-12-28T00:00:00Z",
      variant: "original",
      processingStatus: "pending",
    };
    db.uploads[imageFile] = {
      filename: imageFile,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "image/png",
      size: imageSize,
      createdAt: "2026-12-28T00:00:00Z",
      variant: "original",
      processingStatus: "pending",
    };
    db.uploads[audioFile] = {
      filename: audioFile,
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "audio/wav",
      size: audioSize,
      createdAt: "2026-12-28T00:00:00Z",
      variant: "original",
      processingStatus: "pending",
    };

    // Mock configurable speech-to-text endpoint
    const mockSttFetch = async () =>
      new Response(
        JSON.stringify({
          text: "Welcome to Field Acoustics. Today we measure room echo.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const videoOutcome = await processUploadVariants({
      db,
      uploadDir: tmpDir,
      originalFilename: videoFile,
      env: { YTY_STT_ENDPOINT: "https://stt.example/v1/audio/transcriptions" },
      fetchImpl: mockSttFetch,
    });
    assert.equal(videoOutcome.status, "ready");
    assert.equal(db.uploads[videoFile].processingStatus, "ready");

    const lightVideoName = db.uploads[videoFile].variants?.["light-video"];
    const audioOnlyName = db.uploads[videoFile].variants?.["audio-only"];
    const transcriptName = db.uploads[videoFile].variants?.transcript;
    assert.ok(lightVideoName, "light-video variant must be created");
    assert.ok(audioOnlyName, "audio-only variant must be created");
    assert.ok(transcriptName, "transcript variant must be created when STT is configured");

    const lightVideoRec = db.uploads[lightVideoName];
    const audioOnlyRec = db.uploads[audioOnlyName];
    const transcriptRec = db.uploads[transcriptName];
    assert.equal(lightVideoRec.originalFilename, videoFile);
    assert.equal(lightVideoRec.variant, "light-video");
    assert.equal(lightVideoRec.size, fs.statSync(path.join(tmpDir, lightVideoName)).size);
    assert.ok(lightVideoRec.size > 0 && lightVideoRec.size < videoSize);

    assert.equal(audioOnlyRec.originalFilename, videoFile);
    assert.equal(audioOnlyRec.variant, "audio-only");
    assert.equal(audioOnlyRec.size, fs.statSync(path.join(tmpDir, audioOnlyName)).size);
    assert.ok(audioOnlyRec.size > 0 && audioOnlyRec.size < videoSize);

    assert.equal(transcriptRec.originalFilename, videoFile);
    assert.equal(transcriptRec.variant, "transcript");
    assert.equal(transcriptRec.size, fs.statSync(path.join(tmpDir, transcriptName)).size);
    assert.ok(transcriptRec.size > 0);

    // Image -> resized compressed copy
    const imageOutcome = await processUploadVariants({
      db,
      uploadDir: tmpDir,
      originalFilename: imageFile,
    });
    assert.equal(imageOutcome.status, "ready");
    const lightImgName = db.uploads[imageFile].variants?.["light-image"];
    assert.ok(lightImgName, "light-image variant must be created");
    const lightImgRec = db.uploads[lightImgName];
    assert.equal(lightImgRec.originalFilename, imageFile);
    assert.equal(lightImgRec.variant, "light-image");
    assert.ok(lightImgRec.size > 0 && lightImgRec.size < imageSize);

    // Audio -> lower-bitrate copy (without STT configured)
    const audioOutcome = await processUploadVariants({
      db,
      uploadDir: tmpDir,
      originalFilename: audioFile,
      env: {},
    });
    assert.equal(audioOutcome.status, "ready");
    const lightAudName = db.uploads[audioFile].variants?.["light-audio"];
    assert.ok(lightAudName, "light-audio variant must be created");
    const lightAudRec = db.uploads[lightAudName];
    assert.equal(lightAudRec.originalFilename, audioFile);
    assert.equal(lightAudRec.variant, "light-audio");
    assert.ok(lightAudRec.size > 0 && lightAudRec.size < audioSize);
    assert.equal(db.uploads[audioFile].variants?.transcript, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("default selection rules honour connection, learner setting, university setting, and per-item override", () => {
  assert.equal(isSlowOrMeteredConnection({ saveData: true }), true);
  assert.equal(isSlowOrMeteredConnection({ effectiveType: "2g" }), true);
  assert.equal(isSlowOrMeteredConnection({ effectiveType: "3g" }), true);
  assert.equal(isSlowOrMeteredConnection({ effectiveType: "4g", downlink: 1.0 }), true);
  assert.equal(isSlowOrMeteredConnection({ effectiveType: "4g", downlink: 10, saveData: false }), false);

  const uploads = {
    "vid.mp4": {
      filename: "vid.mp4",
      ownerEmail: "t@example.org",
      scope: "course",
      mimeType: "video/mp4",
      size: 20 * 1024 * 1024,
      createdAt: "2026-12-28T00:00:00Z",
      variant: "original",
      processingStatus: "ready",
      variants: {
        "light-video": "vid__light-video.mp4",
        "audio-only": "vid__audio-only.mp3",
        transcript: "vid__transcript.txt",
      },
    },
    "vid__light-video.mp4": {
      filename: "vid__light-video.mp4",
      ownerEmail: "t@example.org",
      scope: "course",
      mimeType: "video/mp4",
      size: 3 * 1024 * 1024,
      createdAt: "2026-12-28T00:00:00Z",
      originalFilename: "vid.mp4",
      variant: "light-video",
    },
    "vid__audio-only.mp3": {
      filename: "vid__audio-only.mp3",
      ownerEmail: "t@example.org",
      scope: "course",
      mimeType: "audio/mpeg",
      size: 1 * 1024 * 1024,
      createdAt: "2026-12-28T00:00:00Z",
      originalFilename: "vid.mp4",
      variant: "audio-only",
    },
    "vid__transcript.txt": {
      filename: "vid__transcript.txt",
      ownerEmail: "t@example.org",
      scope: "course",
      mimeType: "text/plain; charset=utf-8",
      size: 4096,
      createdAt: "2026-12-28T00:00:00Z",
      originalFilename: "vid.mp4",
      variant: "transcript",
    },
  };

  const media = collectMediaVariantsFromRecords(uploads, "vid.mp4");
  assert.ok(media);
  assert.equal(media.versions.length, 4);
  assert.equal(formatVersionSummary("audio-only", "video", 4 * 1024 * 1024), "Audio only, 4.0 MB");

  // 1. Slow or metered connection picks light-video by default
  const slow = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "auto",
    universityLowDataDefault: false,
    connection: { saveData: true },
  });
  assert.equal(slow?.selected.variant, "light-video");
  assert.equal(slow?.reason, "slow-connection");

  // 2. Fast connection with no defaults picks full original
  const fast = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "auto",
    universityLowDataDefault: false,
    connection: { effectiveType: "4g", downlink: 12, saveData: false },
  });
  assert.equal(fast?.selected.variant, "original");
  assert.equal(fast?.reason, "default");

  // 3. University default low-data mode picks light even on fast connection
  const uniDefault = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "auto",
    universityLowDataDefault: true,
    connection: { effectiveType: "4g", downlink: 12, saveData: false },
  });
  assert.equal(uniDefault?.selected.variant, "light-video");
  assert.equal(uniDefault?.reason, "university-default");

  // 4. Learner setting "light" picks light regardless of connection or university
  const learnerLight = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "light",
    universityLowDataDefault: false,
    connection: { effectiveType: "4g", downlink: 25 },
  });
  assert.equal(learnerLight?.selected.variant, "light-video");
  assert.equal(learnerLight?.reason, "learner-setting-light");

  // 5. Learner setting "full" overrides slow connection and university default
  const learnerFull = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "full",
    universityLowDataDefault: true,
    connection: { saveData: true, effectiveType: "2g" },
  });
  assert.equal(learnerFull?.selected.variant, "original");
  assert.equal(learnerFull?.reason, "learner-setting-full");

  // 6. Per-item override switches to full (or audio-only or transcript) in one tap
  const overrideFull = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "light",
    universityLowDataDefault: true,
    connection: { saveData: true },
    overrideVariant: "original",
  });
  assert.equal(overrideFull?.selected.variant, "original");
  assert.equal(overrideFull?.reason, "override");

  const overrideAudio = resolveMediaVersion({
    versions: media.versions,
    mediaCategory: "video",
    learnerSetting: "full",
    overrideVariant: "audio-only",
  });
  assert.equal(overrideAudio?.selected.variant, "audio-only");
  assert.equal(overrideAudio?.reason, "override");

  // 7. While variants are still being made, shows original cleanly
  const pendingOnly = collectMediaVariantsFromRecords(
    {
      "new.mp4": {
        filename: "new.mp4",
        ownerEmail: "t@example.org",
        scope: "course",
        mimeType: "video/mp4",
        size: 15 * 1024 * 1024,
        createdAt: "2026-12-28T00:00:00Z",
        processingStatus: "pending",
      },
    },
    "new.mp4",
  );
  const whilePending = resolveMediaVersion({
    versions: pendingOnly.versions,
    mediaCategory: "video",
    learnerSetting: "light",
  });
  assert.equal(whilePending?.selected.variant, "original");
  assert.equal(whilePending?.fallbackToOriginal, true);
});

test("access checks enforce permissions and schedules on every derived version", () => {
  const { db, uni, course, teacher, learner, stranger } = setupLowDataDb();
  const futureStart = "2099-01-01T00:00:00Z";
  const futureEnd = "2099-02-01T00:00:00Z";

  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: {
      type: "lecture",
      title: "Lesson 1 Video",
      fileUrl: "/api/uploads/lesson1.mp4",
      fileName: "lesson1.mp4",
      fileSize: 5_000_000,
      mimeType: "video/mp4",
    },
  });
  const item = course.items[0];

  const base = {
    ownerEmail: teacher,
    scope: "course",
    universityId: uni.id,
    courseId: course.id,
    createdAt: "2026-12-28T00:00:00Z",
  };
  db.uploads["lesson1.mp4"] = {
    ...base,
    filename: "lesson1.mp4",
    mimeType: "video/mp4",
    size: 5_000_000,
    variant: "original",
    variants: {
      "light-video": "lesson1__light-video.mp4",
      "audio-only": "lesson1__audio-only.mp3",
      transcript: "lesson1__transcript.txt",
    },
  };
  db.uploads["lesson1__light-video.mp4"] = {
    ...base,
    filename: "lesson1__light-video.mp4",
    originalFilename: "lesson1.mp4",
    variant: "light-video",
    mimeType: "video/mp4",
    size: 1_200_000,
  };
  db.uploads["lesson1__audio-only.mp3"] = {
    ...base,
    filename: "lesson1__audio-only.mp3",
    originalFilename: "lesson1.mp4",
    variant: "audio-only",
    mimeType: "audio/mpeg",
    size: 400_000,
  };
  db.uploads["lesson1__transcript.txt"] = {
    ...base,
    filename: "lesson1__transcript.txt",
    originalFilename: "lesson1.mp4",
    variant: "transcript",
    mimeType: "text/plain; charset=utf-8",
    size: 1200,
  };

  const allFiles = [
    "lesson1.mp4",
    "lesson1__light-video.mp4",
    "lesson1__audio-only.mp3",
    "lesson1__transcript.txt",
  ];

  // Active item: teacher & enrolled learner allowed on every variant; guest & stranger denied
  for (const name of allFiles) {
    const rec = db.uploads[name];
    assert.equal(canAccessUpload(db, rec, teacher, false), true, `teacher access ${name}`);
    assert.equal(canAccessUpload(db, rec, learner, false), true, `learner access ${name}`);
    assert.equal(canAccessUpload(db, rec, stranger, false), false, `stranger blocked ${name}`);
    assert.equal(canAccessUpload(db, rec, "", false), false, `guest blocked ${name}`);
  }

  // Upcoming scheduled item: enrolled learner is blocked from original AND every derived version
  item.startsAt = futureStart;
  item.endsAt = futureEnd;
  item.allowPreview = true;
  const now = Date.parse("2026-12-28T12:00:00Z");
  for (const name of allFiles) {
    const rec = db.uploads[name];
    assert.equal(canAccessUpload(db, rec, learner, false, now), false, `scheduled learner blocked ${name}`);
    assert.equal(canAccessUpload(db, rec, teacher, false, now), true, `scheduled teacher allowed ${name}`);
  }
});

test("package size calculation and light/full/custom offline packages work and open offline", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-pkg-"));
  try {
    const { db, uni, course, teacher, learner } = setupLowDataDb();

    // Create files on disk with distinct sizes
    const fullVideoBytes = Buffer.alloc(600_000, 1);
    const lightVideoBytes = Buffer.alloc(120_000, 2);
    const audioOnlyBytes = Buffer.alloc(40_000, 3);
    const fullImageBytes = Buffer.alloc(200_000, 4);
    const lightImageBytes = Buffer.alloc(25_000, 5);
    const transcriptBytes = Buffer.from("Hello learners, this is the lesson transcript.", "utf8");

    fs.writeFileSync(path.join(tmpDir, "lec.mp4"), fullVideoBytes);
    fs.writeFileSync(path.join(tmpDir, "lec__light-video.mp4"), lightVideoBytes);
    fs.writeFileSync(path.join(tmpDir, "lec__audio-only.mp3"), audioOnlyBytes);
    fs.writeFileSync(path.join(tmpDir, "lec__transcript.txt"), transcriptBytes);
    fs.writeFileSync(path.join(tmpDir, "chart.png"), fullImageBytes);
    fs.writeFileSync(path.join(tmpDir, "chart__light-image.webp"), lightImageBytes);

    const common = {
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      createdAt: "2026-12-28T00:00:00Z",
    };
    db.uploads["lec.mp4"] = {
      ...common,
      filename: "lec.mp4",
      mimeType: "video/mp4",
      size: fullVideoBytes.length,
      variant: "original",
      processingStatus: "ready",
      variants: {
        "light-video": "lec__light-video.mp4",
        "audio-only": "lec__audio-only.mp3",
        transcript: "lec__transcript.txt",
      },
    };
    db.uploads["lec__light-video.mp4"] = {
      ...common,
      filename: "lec__light-video.mp4",
      originalFilename: "lec.mp4",
      variant: "light-video",
      mimeType: "video/mp4",
      size: lightVideoBytes.length,
    };
    db.uploads["lec__audio-only.mp3"] = {
      ...common,
      filename: "lec__audio-only.mp3",
      originalFilename: "lec.mp4",
      variant: "audio-only",
      mimeType: "audio/mpeg",
      size: audioOnlyBytes.length,
    };
    db.uploads["lec__transcript.txt"] = {
      ...common,
      filename: "lec__transcript.txt",
      originalFilename: "lec.mp4",
      variant: "transcript",
      mimeType: "text/plain; charset=utf-8",
      size: transcriptBytes.length,
    };
    db.uploads["chart.png"] = {
      ...common,
      filename: "chart.png",
      mimeType: "image/png",
      size: fullImageBytes.length,
      variant: "original",
      processingStatus: "ready",
      variants: { "light-image": "chart__light-image.webp" },
    };
    db.uploads["chart__light-image.webp"] = {
      ...common,
      filename: "chart__light-image.webp",
      originalFilename: "chart.png",
      variant: "light-image",
      mimeType: "image/webp",
      size: lightImageBytes.length,
    };

    changeUniversity(uni, teacher, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "lecture",
        title: "Recorded Lecture",
        fileUrl: "/api/uploads/lec.mp4",
        fileName: "lec.mp4",
        fileSize: fullVideoBytes.length,
        mimeType: "video/mp4",
        transcript: "Hello learners, this is the lesson transcript.",
      },
    });
    changeUniversity(uni, teacher, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "reading",
        title: "Wave Diagram",
        fileUrl: "/api/uploads/chart.png",
        fileName: "chart.png",
        fileSize: fullImageBytes.length,
        mimeType: "image/png",
      },
    });

    const view = attachMediaVariantsToUniversityView(
      universityView(uni, learner, true),
      db,
      tmpDir,
    );
    const viewCourse = view.courses[0];
    const [lecItem, imgItem] = viewCourse.items;

    // Size calculations up front
    const sizes = calculateCoursePackageSizes(viewCourse.items, db.uploads);
    assert.equal(sizes.fullMediaBytes, fullVideoBytes.length + fullImageBytes.length);
    assert.equal(sizes.lightMediaBytes, lightVideoBytes.length + lightImageBytes.length);
    assert.equal(sizes.hasLightSavings, true);
    assert.ok(sizes.lightTotalBytes < sizes.fullTotalBytes);

    // Custom per-item size calculation (audio-only for video, skip image)
    const customSize = calculateCustomPackageBytes(sizes, {
      [lecItem.id]: "audio-only",
      [imgItem.id]: "none",
    });
    assert.equal(customSize.mediaBytes, audioOnlyBytes.length);

    // Build light package & full package & custom package
    const lightPkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse,
      viewerEmail: learner,
      mode: "light",
      uploadDir: tmpDir,
    });
    const fullPkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse,
      viewerEmail: learner,
      mode: "full",
      uploadDir: tmpDir,
    });
    const customPkg = buildOfflineCoursePackage({
      db,
      uni,
      rawCourse: course,
      viewCourse,
      viewerEmail: learner,
      mode: "custom",
      customVariants: { [lecItem.id]: "audio-only", [imgItem.id]: "none" },
      uploadDir: tmpDir,
    });

    assert.equal(lightPkg.packageMode, "light");
    assert.equal(lightPkg.includedVariants?.[lecItem.id], "light-video");
    assert.equal(lightPkg.includedVariants?.[imgItem.id], "light-image");
    assert.equal(lightPkg.totalMediaBytes, lightVideoBytes.length + lightImageBytes.length);
    assert.equal(lightPkg.items[0].selectedVariant, "light-video");
    assert.match(lightPkg.items[0].variantLabel || "", /Light video/);
    assert.ok(lightPkg.items[0].embeddedDataUrl?.startsWith("data:video/mp4;base64,"));
    assert.equal(lightPkg.items[0].transcript, "Hello learners, this is the lesson transcript.");
    assert.ok(lightPkg.items[1].embeddedDataUrl?.startsWith("data:image/webp;base64,"));

    assert.equal(fullPkg.packageMode, "full");
    assert.equal(fullPkg.includedVariants?.[lecItem.id], "original");
    assert.equal(fullPkg.includedVariants?.[imgItem.id], "original");
    assert.equal(fullPkg.totalMediaBytes, fullVideoBytes.length + fullImageBytes.length);
    assert.ok(lightPkg.totalMediaBytes < fullPkg.totalMediaBytes);

    assert.equal(customPkg.packageMode, "custom");
    assert.equal(customPkg.includedVariants?.[lecItem.id], "audio-only");
    assert.equal(customPkg.includedVariants?.[imgItem.id], "none");
    assert.equal(customPkg.totalMediaBytes, audioOnlyBytes.length);
    assert.ok(customPkg.items[0].embeddedDataUrl?.startsWith("data:audio/mpeg;base64,"));
    assert.equal(customPkg.items[1].embeddedDataUrl, undefined);

    // Save light package encrypted to IndexedDB and verify it opens offline cleanly
    const { key } = await registerOfflineAccount({
      email: learner,
      displayName: "Learner",
      offlinePin: "river-stone-2026",
    });
    await saveOfflineCourse(lightPkg, learner, key);
    const loaded = await loadOfflineCourses(learner, key);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].packageMode, "light");
    assert.equal(loaded[0].items[0].selectedVariant, "light-video");
    assert.equal(loaded[0].items[0].transcript, "Hello learners, this is the lesson transcript.");
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("transcript editing, linked transcript upload records, university default setting, and transcript translations", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-tr-"));
  try {
    const { db, uni, course, teacher, learner } = setupLowDataDb();

    // University owner can enable default low-data mode
    changeUniversity(uni, teacher, {
      action: "updateSettings",
      defaultLowDataMode: "true",
    });
    assert.equal(uni.defaultLowDataMode, true);
    assert.equal(universityView(uni, learner, true)?.defaultLowDataMode, true);

    db.uploads["talk.mp4"] = {
      filename: "talk.mp4",
      ownerEmail: teacher,
      scope: "course",
      universityId: uni.id,
      courseId: course.id,
      mimeType: "video/mp4",
      size: 2_000_000,
      createdAt: "2026-12-28T00:00:00Z",
      variant: "original",
    };

    changeUniversity(uni, teacher, {
      action: "addItem",
      courseId: course.id,
      item: {
        type: "lecture",
        title: "Acoustics Talk",
        fileUrl: "/api/uploads/talk.mp4",
        fileName: "talk.mp4",
        fileSize: 2_000_000,
        mimeType: "video/mp4",
      },
    });
    const item = course.items[0];

    // Learner cannot edit transcript
    assert.throws(
      () =>
        changeUniversity(uni, learner, {
          action: "setItemTranscript",
          courseId: course.id,
          itemId: item.id,
          transcript: "Unauthorized edit",
        }),
      (err) => err instanceof CourseError && err.status === 403,
    );

    // Teacher edits transcript and syncs linked upload record
    const editedText = "Sound waves travel through air at about 343 metres per second.";
    changeUniversity(uni, teacher, {
      action: "setItemTranscript",
      courseId: course.id,
      itemId: item.id,
      transcript: editedText,
    });
    const trRec = saveTranscriptVariant(db, tmpDir, "talk.mp4", item.transcript || "");
    assert.ok(trRec);
    assert.equal(trRec.variant, "transcript");
    assert.equal(trRec.originalFilename, "talk.mp4");
    assert.equal(trRec.size, Buffer.byteLength(editedText, "utf8"));
    assert.equal(db.uploads["talk.mp4"].variants?.transcript, trRec.filename);

    // Teacher translates transcript using the existing translation system
    changeUniversity(uni, teacher, {
      action: "setTranslation",
      courseId: course.id,
      language: "es",
      courseTitle: "Acústica de Campo",
      items: {
        [item.id]: {
          title: "Charla de Acústica",
          transcript: "Las ondas sonoras viajan por el aire a unos 343 metros por segundo.",
        },
      },
    });

    const learnerView = attachMediaVariantsToUniversityView(
      universityView(uni, learner, true),
      db,
      tmpDir,
    );
    assert.equal(learnerView.courses[0].items[0].transcript, editedText);
    assert.equal(
      learnerView.courses[0].translations.es.items[item.id].transcript,
      "Las ondas sonoras viajan por el aire a unos 343 metros por segundo.",
    );

    // Locked preview item strips translated transcript so upcoming content never leaks
    item.startsAt = "2099-01-01T00:00:00Z";
    item.endsAt = "2099-02-01T00:00:00Z";
    item.allowPreview = true;
    const lockedView = attachMediaVariantsToUniversityView(
      universityView(uni, learner, true, Date.parse("2026-12-28T12:00:00Z")),
      db,
      tmpDir,
    );
    assert.equal(lockedView.courses[0].items[0].locked, true);
    assert.equal(lockedView.courses[0].items[0].media, undefined);
    assert.equal(lockedView.courses[0].items[0].transcript, undefined);
    assert.equal(
      lockedView.courses[0].translations.es.items[item.id].transcript,
      undefined,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
