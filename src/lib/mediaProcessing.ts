import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  collectMediaVariantsFromRecords,
  type MediaItemVariantsInfo,
} from "./mediaVariants.ts";
import { readDb, writeDb } from "./store.ts";
import type {
  Database,
  DerivedMediaVariantKind,
  UploadRecord,
  VariantProcessingStatus,
} from "./types.ts";
import type { UniversityView } from "./universities.ts";
import {
  extractUploadFilename,
  getMediaCategory,
} from "./uploads.ts";

const execFileAsync = promisify(execFile);

export function getUploadDir(
  env: Record<string, string | undefined> = process.env,
): string {
  const dataDir = env.YTY_DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dataDir, "uploads");
}

function getFfmpegBinary(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.YTY_FFMPEG_PATH?.trim() || "ffmpeg";
}

function derivedFilename(
  originalFilename: string,
  variant: DerivedMediaVariantKind,
  ext: string,
): string {
  const parsed = path.parse(originalFilename);
  const safeBase = parsed.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 72);
  return `${safeBase}__${variant}${ext}`;
}

export function linkDerivedUploadRecord(
  db: Database,
  original: UploadRecord,
  derived: {
    filename: string;
    variant: DerivedMediaVariantKind;
    mimeType: string;
    size: number;
  },
): UploadRecord {
  db.uploads ??= {};
  const record: UploadRecord = {
    filename: derived.filename,
    ownerEmail: original.ownerEmail,
    scope: original.scope,
    universityId: original.universityId,
    courseId: original.courseId,
    mimeType: derived.mimeType,
    size: derived.size,
    createdAt: new Date().toISOString(),
    originalFilename: original.filename,
    variant: derived.variant,
  };
  db.uploads[derived.filename] = record;
  original.variants ??= {};
  original.variants[derived.variant] = derived.filename;
  return record;
}

/**
 * Writes a transcript as a linked text/plain UploadRecord on disk and in db.uploads.
 * If transcriptText is empty, removes the transcript variant link and record.
 */
export function saveTranscriptVariant(
  db: Database,
  uploadDir: string,
  originalFilename: string,
  transcriptText: string,
): UploadRecord | null {
  db.uploads ??= {};
  const original = db.uploads[originalFilename];
  if (!original) return null;

  const trimmed = transcriptText.trim();
  const existingFilename = original.variants?.transcript;

  if (!trimmed) {
    if (existingFilename) {
      delete db.uploads[existingFilename];
      const existingPath = path.join(uploadDir, existingFilename);
      if (fs.existsSync(existingPath)) {
        try {
          fs.unlinkSync(existingPath);
        } catch {
          // Ignore file removal error
        }
      }
      if (original.variants) {
        delete original.variants.transcript;
      }
    }
    return null;
  }

  fs.mkdirSync(uploadDir, { recursive: true });
  const filename =
    existingFilename || derivedFilename(originalFilename, "transcript", ".txt");
  const bytes = Buffer.from(trimmed, "utf8");
  fs.writeFileSync(path.join(uploadDir, filename), bytes);
  return linkDerivedUploadRecord(db, original, {
    filename,
    variant: "transcript",
    mimeType: "text/plain; charset=utf-8",
    size: bytes.length,
  });
}

export function readTranscriptVariantText(
  db: Database,
  uploadDir: string,
  originalFilename: string,
): string | undefined {
  const original = db.uploads?.[originalFilename];
  const transcriptName =
    original?.variants?.transcript ||
    Object.values(db.uploads ?? {}).find(
      (r) =>
        r.originalFilename === originalFilename && r.variant === "transcript",
    )?.filename;
  if (!transcriptName) return undefined;
  const fullPath = path.join(uploadDir, transcriptName);
  if (!fs.existsSync(fullPath)) return undefined;
  try {
    return fs.readFileSync(fullPath, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

export interface SttConfig {
  endpoint: string;
  apiKey?: string;
  model?: string;
}

export function getSttConfig(
  env: Record<string, string | undefined> = process.env,
): SttConfig | null {
  const endpoint = env.YTY_STT_ENDPOINT?.trim();
  if (!endpoint) return null;
  return {
    endpoint,
    apiKey: env.YTY_STT_API_KEY?.trim() || undefined,
    model: env.YTY_STT_MODEL?.trim() || "whisper-1",
  };
}

/**
 * Optional configurable speech-to-text HTTP service (compatible with OpenAI
 * /v1/audio/transcriptions or local Whisper HTTP endpoints).
 * Returns plain transcript text, or null if not configured or on failure.
 */
export async function transcribeAudioWithStt(
  audioPath: string,
  mimeType: string,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<string | null> {
  const cfg = getSttConfig(options.env ?? process.env);
  if (!cfg) return null;
  if (!fs.existsSync(audioPath)) return null;

  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const bytes = fs.readFileSync(audioPath);
    const form = new FormData();
    form.append(
      "file",
      new Blob([bytes], { type: mimeType || "audio/mpeg" }),
      path.basename(audioPath),
    );
    if (cfg.model) {
      form.append("model", cfg.model);
    }
    const headers: Record<string, string> = {};
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }
    const res = await fetchFn(cfg.endpoint, {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const json = (await res.json()) as { text?: string; transcript?: string };
      const text = (json.text ?? json.transcript ?? "").trim();
      return text || null;
    }
    const text = (await res.text()).trim();
    return text || null;
  } catch {
    return null;
  }
}

async function runFfmpeg(
  ffmpegBin: string,
  args: string[],
  timeoutMs = 180_000,
): Promise<void> {
  await execFileAsync(ffmpegBin, args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
}

export interface GeneratedVariantArtifact {
  variant: DerivedMediaVariantKind;
  filename: string;
  mimeType: string;
  size: number;
}

export interface MediaProcessingOutcome {
  status: VariantProcessingStatus;
  note?: string;
  generated: GeneratedVariantArtifact[];
  transcriptText?: string;
}

/**
 * Generates server-side lighter versions for an uploaded file on disk.
 * Never mutates the DB directly — returns generated artifacts so callers can
 * atomically merge them into the latest DB snapshot (or into a test DB).
 */
export async function generateMediaVariantsOnDisk(params: {
  uploadDir: string;
  originalFilename: string;
  mimeType: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<MediaProcessingOutcome> {
  const { uploadDir, originalFilename, mimeType } = params;
  const env = params.env ?? process.env;
  const ffmpegBin = getFfmpegBinary(env);
  const inputPath = path.join(uploadDir, originalFilename);
  const category = getMediaCategory(mimeType);

  if (category === "document") {
    return { status: "none", generated: [] };
  }
  if (!fs.existsSync(inputPath)) {
    return {
      status: "failed",
      note: "Original upload was not found on the server.",
      generated: [],
    };
  }

  const generated: GeneratedVariantArtifact[] = [];
  const notes: string[] = [];
  let transcriptText: string | undefined;

  if (category === "video") {
    // 1. Low-resolution, low-bitrate MP4 (max 640px wide, even dims, +faststart)
    const lightVideoName = derivedFilename(
      originalFilename,
      "light-video",
      ".mp4",
    );
    const lightVideoPath = path.join(uploadDir, lightVideoName);
    try {
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        inputPath,
        "-vf",
        "scale='trunc(min(640,iw)/2)*2':-2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "30",
        "-maxrate",
        "400k",
        "-bufsize",
        "800k",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        "-ac",
        "1",
        "-b:a",
        "48k",
        lightVideoPath,
      ]);
      const stat = fs.statSync(lightVideoPath);
      if (stat.size > 0) {
        generated.push({
          variant: "light-video",
          filename: lightVideoName,
          mimeType: "video/mp4",
          size: stat.size,
        });
      }
    } catch {
      if (fs.existsSync(lightVideoPath)) fs.unlinkSync(lightVideoPath);
      notes.push("Could not build a light video version.");
    }

    // 2. Audio-only low-bitrate MP3 (48 kbps mono)
    const audioName = derivedFilename(originalFilename, "audio-only", ".mp3");
    const audioPath = path.join(uploadDir, audioName);
    try {
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        inputPath,
        "-vn",
        "-ac",
        "1",
        "-b:a",
        "48k",
        "-c:a",
        "libmp3lame",
        audioPath,
      ]);
      const stat = fs.statSync(audioPath);
      if (stat.size > 0) {
        generated.push({
          variant: "audio-only",
          filename: audioName,
          mimeType: "audio/mpeg",
          size: stat.size,
        });
      }
    } catch {
      if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
      // Silent videos have no audio track — note gently without failing light-video
      notes.push("No audio track was extracted for an audio-only version.");
    }

    // 3. Optional automatic speech-to-text transcript
    const sttInputPath = fs.existsSync(audioPath) ? audioPath : inputPath;
    if (getSttConfig(env) && fs.existsSync(sttInputPath)) {
      const text = await transcribeAudioWithStt(
        sttInputPath,
        fs.existsSync(audioPath) ? "audio/mpeg" : mimeType,
        { env, fetchImpl: params.fetchImpl },
      );
      if (text) {
        transcriptText = text;
        const transcriptName = derivedFilename(
          originalFilename,
          "transcript",
          ".txt",
        );
        const bytes = Buffer.from(text, "utf8");
        fs.writeFileSync(path.join(uploadDir, transcriptName), bytes);
        generated.push({
          variant: "transcript",
          filename: transcriptName,
          mimeType: "text/plain; charset=utf-8",
          size: bytes.length,
        });
      }
    }

    const hasLightVideo = generated.some((g) => g.variant === "light-video");
    const hasAudioOnly = generated.some((g) => g.variant === "audio-only");
    if (hasLightVideo && hasAudioOnly) {
      return { status: "ready", generated, transcriptText };
    }
    if (generated.length > 0) {
      return {
        status: "partial",
        note: notes.join(" ") || undefined,
        generated,
        transcriptText,
      };
    }
    return {
      status: "failed",
      note:
        notes.join(" ") ||
        "Media processing failed on the server. Ensure FFmpeg is installed.",
      generated: [],
    };
  }

  if (category === "image") {
    const lightImgName = derivedFilename(
      originalFilename,
      "light-image",
      ".webp",
    );
    const lightImgPath = path.join(uploadDir, lightImgName);
    try {
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        inputPath,
        "-vf",
        "scale='min(800,iw)':-1",
        "-frames:v",
        "1",
        "-c:v",
        "libwebp",
        "-quality",
        "65",
        lightImgPath,
      ]);
      const stat = fs.statSync(lightImgPath);
      if (stat.size > 0) {
        generated.push({
          variant: "light-image",
          filename: lightImgName,
          mimeType: "image/webp",
          size: stat.size,
        });
        return { status: "ready", generated };
      }
    } catch {
      if (fs.existsSync(lightImgPath)) fs.unlinkSync(lightImgPath);
      // Fallback to compressed JPEG if libwebp is unavailable
      const jpgName = derivedFilename(originalFilename, "light-image", ".jpg");
      const jpgPath = path.join(uploadDir, jpgName);
      try {
        await runFfmpeg(ffmpegBin, [
          "-y",
          "-i",
          inputPath,
          "-vf",
          "scale='min(800,iw)':-1",
          "-frames:v",
          "1",
          "-q:v",
          "7",
          jpgPath,
        ]);
        const stat = fs.statSync(jpgPath);
        if (stat.size > 0) {
          generated.push({
            variant: "light-image",
            filename: jpgName,
            mimeType: "image/jpeg",
            size: stat.size,
          });
          return { status: "ready", generated };
        }
      } catch {
        if (fs.existsSync(jpgPath)) fs.unlinkSync(jpgPath);
      }
    }
    return {
      status: "failed",
      note: "Could not build a compressed image version. Ensure FFmpeg is installed.",
      generated: [],
    };
  }

  if (category === "audio") {
    const lightAudioName = derivedFilename(
      originalFilename,
      "light-audio",
      ".mp3",
    );
    const lightAudioPath = path.join(uploadDir, lightAudioName);
    try {
      await runFfmpeg(ffmpegBin, [
        "-y",
        "-i",
        inputPath,
        "-vn",
        "-ac",
        "1",
        "-b:a",
        "48k",
        "-c:a",
        "libmp3lame",
        lightAudioPath,
      ]);
      const stat = fs.statSync(lightAudioPath);
      if (stat.size > 0) {
        generated.push({
          variant: "light-audio",
          filename: lightAudioName,
          mimeType: "audio/mpeg",
          size: stat.size,
        });
      }
    } catch {
      if (fs.existsSync(lightAudioPath)) fs.unlinkSync(lightAudioPath);
      notes.push("Could not build a lower-bitrate audio version.");
    }

    if (getSttConfig(env)) {
      const sttInput = fs.existsSync(lightAudioPath)
        ? lightAudioPath
        : inputPath;
      const text = await transcribeAudioWithStt(
        sttInput,
        fs.existsSync(lightAudioPath) ? "audio/mpeg" : mimeType,
        { env, fetchImpl: params.fetchImpl },
      );
      if (text) {
        transcriptText = text;
        const transcriptName = derivedFilename(
          originalFilename,
          "transcript",
          ".txt",
        );
        const bytes = Buffer.from(text, "utf8");
        fs.writeFileSync(path.join(uploadDir, transcriptName), bytes);
        generated.push({
          variant: "transcript",
          filename: transcriptName,
          mimeType: "text/plain; charset=utf-8",
          size: bytes.length,
        });
      }
    }

    if (generated.length > 0) {
      return {
        status: notes.length ? "partial" : "ready",
        note: notes.join(" ") || undefined,
        generated,
        transcriptText,
      };
    }
    return {
      status: "failed",
      note:
        notes.join(" ") ||
        "Could not build a light audio version. Ensure FFmpeg is installed.",
      generated: [],
    };
  }

  return { status: "none", generated: [] };
}

/**
 * Applies a MediaProcessingOutcome to a Database instance in memory.
 */
export function applyProcessingOutcomeToDb(
  db: Database,
  originalFilename: string,
  outcome: MediaProcessingOutcome,
): UploadRecord | null {
  db.uploads ??= {};
  const original = db.uploads[originalFilename];
  if (!original) return null;

  for (const artifact of outcome.generated) {
    // Do not clobber a teacher-edited transcript that was saved while processing ran
    if (
      artifact.variant === "transcript" &&
      original.variants?.transcript &&
      db.uploads[original.variants.transcript]
    ) {
      continue;
    }
    linkDerivedUploadRecord(db, original, artifact);
  }

  original.processingStatus = outcome.status;
  original.processingNote = outcome.note;
  original.processingUpdatedAt = new Date().toISOString();

  // If automatic STT produced a transcript and any course item references this
  // upload without a transcript yet, populate it so teachers can edit/translate it.
  if (outcome.transcriptText) {
    for (const uni of db.universities ?? []) {
      for (const course of uni.courses ?? []) {
        for (const item of course.items ?? []) {
          if (
            extractUploadFilename(item.fileUrl) === originalFilename &&
            !item.transcript
          ) {
            item.transcript = outcome.transcriptText;
          }
        }
      }
    }
  }

  return original;
}

/**
 * Full synchronous/testable entry point: runs FFmpeg/STT on disk and updates the passed DB.
 */
export async function processUploadVariants(params: {
  db: Database;
  uploadDir: string;
  originalFilename: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<MediaProcessingOutcome> {
  const original = params.db.uploads?.[params.originalFilename];
  if (!original) {
    return {
      status: "failed",
      note: "Upload record not found.",
      generated: [],
    };
  }
  original.processingStatus = "processing";
  original.processingUpdatedAt = new Date().toISOString();

  const outcome = await generateMediaVariantsOnDisk({
    uploadDir: params.uploadDir,
    originalFilename: original.filename,
    mimeType: original.mimeType,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  applyProcessingOutcomeToDb(params.db, original.filename, outcome);
  return outcome;
}

// Serialized in-process background queue so concurrent uploads do not contend
// on CPU or overwrite db.json with stale snapshots.
let jobChain: Promise<void> = Promise.resolve();

export function enqueueMediaProcessing(originalFilename: string): Promise<void> {
  jobChain = jobChain
    .catch(() => {})
    .then(async () => {
      const uploadDir = getUploadDir();
      const dbBefore = readDb();
      const original = dbBefore.uploads?.[originalFilename];
      if (!original) return;
      if (getMediaCategory(original.mimeType) === "document") return;

      original.processingStatus = "processing";
      original.processingUpdatedAt = new Date().toISOString();
      writeDb(dbBefore);

      const outcome = await generateMediaVariantsOnDisk({
        uploadDir,
        originalFilename: original.filename,
        mimeType: original.mimeType,
      });

      // Re-read fresh DB right before persisting so concurrent edits are never lost.
      const freshDb = readDb();
      if (applyProcessingOutcomeToDb(freshDb, originalFilename, outcome)) {
        writeDb(freshDb);
      }
    });
  return jobChain;
}

/**
 * Builds complete MediaItemVariantsInfo for a course item's fileUrl, reading
 * transcript text from either the item or its linked transcript upload record.
 */
export function buildMediaInfoForFile(
  db: Database,
  fileUrl: string | undefined,
  options: {
    uploadDir?: string;
    itemTranscript?: string;
    fallbackMimeType?: string;
    fallbackSize?: number;
  } = {},
): MediaItemVariantsInfo | undefined {
  const filename = extractUploadFilename(fileUrl);
  if (!filename) return undefined;
  const uploadDir = options.uploadDir ?? getUploadDir();
  const transcriptText =
    options.itemTranscript?.trim() ||
    readTranscriptVariantText(db, uploadDir, filename);
  return collectMediaVariantsFromRecords(db.uploads, filename, {
    transcriptText,
    fallbackMimeType: options.fallbackMimeType,
    fallbackSize: options.fallbackSize,
  });
}

/**
 * Attaches server-resolved media variants info onto every unlocked item in a
 * UniversityView (never exposing variants or transcripts on locked preview items).
 */
export function attachMediaVariantsToUniversityView(
  view: UniversityView | null,
  db: Database,
  uploadDir?: string,
): UniversityView | null {
  if (!view) return null;
  const dir = uploadDir ?? getUploadDir();
  return {
    ...view,
    courses: view.courses.map((course) => ({
      ...course,
      items: course.items.map((item) => {
        if (item.locked || !item.fileUrl) return item;
        const media = buildMediaInfoForFile(db, item.fileUrl, {
          uploadDir: dir,
          itemTranscript: item.transcript,
          fallbackMimeType: item.mimeType,
          fallbackSize: item.fileSize,
        });
        const transcript = item.transcript || media?.transcriptText;
        return {
          ...item,
          ...(transcript ? { transcript } : {}),
          ...(media ? { media } : {}),
        };
      }),
    })),
  };
}
