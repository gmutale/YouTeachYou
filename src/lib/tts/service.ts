import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseMarkdown } from "../markdown.ts";
import { getUploadDir } from "../mediaProcessing.ts";
import { checkRateLimit } from "../rateLimit.ts";
import {
  formatLanguageName,
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "../readAloud.ts";
import { effectiveScheduleWindow, isScheduleActive } from "../schedule.ts";
import type {
  CourseModule,
  CuratedItem,
  Database,
  TtsAudioRecord,
  TtsSentenceTiming,
  TtsUsageEntry,
  University,
} from "../types.ts";
import { universityView } from "../universities.ts";
import {
  canPublishUniversity,
  getPassStatus,
  isAdminEmail,
  type PassStatus,
} from "../vetting.ts";
import {
  getTtsLimitsConfig,
  getTtsProviderConfig,
  isEnhancedTtsConfigured,
  sanitizeTtsLogMessage,
} from "./config.ts";
import { getTtsAdapter } from "./registry.ts";
import {
  type TtsErrorCode,
  type TtsProviderAdapter,
  TtsProviderError,
  type TtsVoice,
} from "./types.ts";

export type LessonTtsStatusKind =
  | "ready"
  | "out-of-date"
  | "none"
  | "unsupported-language"
  | "no-text";

export interface LessonTtsStatus {
  universityId: string;
  courseId: string;
  itemId: string;
  itemTitle: string;
  languageKey: string;
  languageTag: string;
  languageLabel: string;
  provider: string;
  supported: boolean;
  status: LessonTtsStatusKind;
  voiceId: string | null;
  voiceName?: string;
  charCount: number;
  textHash: string;
  audioUrl?: string;
  uploadFilename?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  sentenceTimings?: TtsSentenceTiming[];
  updatedAt?: string;
  staleAt?: string;
}

export interface CourseTtsStatusSummary {
  universityId: string;
  courseId: string;
  courseTitle: string;
  languageKey: string;
  languageTag: string;
  languageLabel: string;
  provider: string;
  configured: boolean;
  supported: boolean;
  voiceId: string | null;
  totalItems: number;
  readyCount: number;
  outOfDateCount: number;
  missingCount: number;
  unsupportedCount: number;
  estimatedCharsToGenerate: number;
  lessonsToGenerateCount: number;
  totalCachedBytes: number;
  items: LessonTtsStatus[];
}

export interface MonthlyTtsUsageSummary {
  monthKey: string;
  userCharsUsed: number;
  userLimit: number;
  userRemaining: number;
  userLimitReached: boolean;
  platformCharsUsed: number;
  platformLimit: number;
  platformRemaining: number;
  platformLimitReached: boolean;
}

export interface ResolveLessonAudioResult {
  ok: true;
  cached: boolean;
  status: LessonTtsStatus;
  usage: MonthlyTtsUsageSummary;
}

export interface ResolveLessonAudioFailure {
  ok: false;
  httpStatus: number;
  code: TtsErrorCode;
  message: string;
  fallbackToDevice: true;
  passStatus?: PassStatus;
  lessonStatus?: LessonTtsStatus;
  usage?: MonthlyTtsUsageSummary;
}

export function getMonthKey(now: Date | number = Date.now()): string {
  const d = typeof now === "number" ? new Date(now) : now;
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Produces the exact canonical plain text used by both ReadAloud highlighting
 * and TTS synthesis, ensuring hashes and character timestamps stay in sync.
 */
export function canonicalizeSpeechText(rawText: string | undefined): string {
  if (!rawText || !rawText.trim()) return "";
  return parseMarkdown(rawText).plainText.trim();
}

export function computeTtsTextHash(canonicalText: string): string {
  return crypto.createHash("sha256").update(canonicalText, "utf8").digest("hex");
}

export function computeTtsCacheKey(params: {
  provider: string;
  languageTag: string;
  voiceId: string;
  textHash: string;
}): string {
  const raw = `${params.provider.trim().toLowerCase()}|${normalizeLanguageTag(params.languageTag).toLowerCase()}|${params.voiceId.trim()}|${params.textHash}`;
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

export function ttsSlotKey(
  universityId: string,
  courseId: string,
  itemId: string,
  languageKey: string,
): string {
  const normKey = normalizeLanguageKey(languageKey);
  return `${universityId}::${courseId}::${itemId}::${normKey}`;
}

export function normalizeLanguageKey(raw?: string | null): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned.toLowerCase() === "default") return "default";
  return cleaned;
}

/**
 * Single server-side pass check for enhanced audio.
 * Reuses the canonical `getPassStatus(db, email, "voice", now)` — no second pass system.
 */
export function checkEnhancedAudioPass(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): PassStatus {
  return getPassStatus(db, email, "voice", now);
}

export function resolveCourseVoiceForLanguage(
  course: CourseModule,
  languageTag: string,
  adapter: TtsProviderAdapter,
  explicitVoiceId?: string,
): string | null {
  if (!adapter.supportsLanguage(languageTag)) return null;
  if (explicitVoiceId?.trim()) return explicitVoiceId.trim();
  const normTag = normalizeLanguageTag(languageTag).toLowerCase();
  const primary = getPrimaryLanguageSubtag(normTag);
  const map = course.enhancedAudioVoices ?? {};
  const chosen = map[normTag] || map[primary];
  if (chosen?.trim()) return chosen.trim();
  return adapter.getDefaultVoiceId(normTag);
}

export function resolveEffectiveLanguageKey(
  course: CourseModule,
  rawLanguageKey?: string | null,
): string {
  const languageKey = normalizeLanguageKey(rawLanguageKey);
  if (languageKey === "default") return "default";
  const translations = course.translations ?? {};
  if (languageKey in translations) return languageKey;
  const normReq = normalizeLanguageTag(languageKey).toLowerCase();
  const matchedTrKey = Object.keys(translations).find(
    (k) =>
      k.toLowerCase() === languageKey.toLowerCase() ||
      normalizeLanguageTag(k).toLowerCase() === normReq,
  );
  if (matchedTrKey) return matchedTrKey;

  const baseNorm = normalizeLanguageTag(course.language || "en").toLowerCase();
  if (
    normReq === baseNorm ||
    getPrimaryLanguageSubtag(normReq) === getPrimaryLanguageSubtag(baseNorm)
  ) {
    return "default";
  }
  return languageKey;
}

export function resolveLessonTextAndLanguage(
  course: CourseModule,
  item: CuratedItem,
  rawLanguageKey?: string | null,
): {
  languageKey: string;
  languageTag: string;
  languageLabel: string;
  rawText: string;
  canonicalText: string;
  textHash: string;
  itemTitle: string;
} {
  const effectiveKey = resolveEffectiveLanguageKey(course, rawLanguageKey);
  const courseDefaultTag = normalizeLanguageTag(course.language || "en");

  if (effectiveKey === "default") {
    const rawText = item.notes?.trim() || item.title.trim();
    const canonicalText = canonicalizeSpeechText(rawText);
    return {
      languageKey: "default",
      languageTag: courseDefaultTag,
      languageLabel: formatLanguageName(courseDefaultTag),
      rawText,
      canonicalText,
      textHash: computeTtsTextHash(canonicalText),
      itemTitle: item.title,
    };
  }

  const translations = course.translations ?? {};
  const trItem = translations[effectiveKey]?.items?.[item.id];
  const languageTag = normalizeLanguageTag(effectiveKey);
  const itemTitle = trItem?.title?.trim() || item.title;
  const rawText = trItem?.notes?.trim() || item.notes?.trim() || itemTitle;
  const canonicalText = canonicalizeSpeechText(rawText);

  return {
    languageKey: effectiveKey,
    languageTag,
    languageLabel: formatLanguageName(languageTag),
    rawText,
    canonicalText,
    textHash: computeTtsTextHash(canonicalText),
    itemTitle,
  };
}

/**
 * Checks every cached TTS audio record for a course against the live lesson
 * text and translations. Any entry whose lesson/translation changed is marked
 * `stale = true` so out-of-date audio is never played.
 */
export function syncCourseTtsAudioStaleness(
  db: Database,
  universityId: string,
  courseId: string,
  now: Date | number = Date.now(),
): number {
  const cache = db.ttsAudioCache;
  if (!cache) return 0;
  const uni = db.universities.find((u) => u.id === universityId);
  const course = uni?.courses.find((c) => c.id === courseId);
  const nowIso = new Date(now).toISOString();
  let markedCount = 0;

  for (const record of Object.values(cache)) {
    if (record.universityId !== universityId || record.courseId !== courseId) {
      continue;
    }
    if (record.stale) continue;
    if (!course) {
      record.stale = true;
      record.staleAt = nowIso;
      markedCount += 1;
      continue;
    }
    const item = course.items.find((i) => i.id === record.itemId);
    if (!item) {
      record.stale = true;
      record.staleAt = nowIso;
      markedCount += 1;
      continue;
    }
    if (
      record.languageKey !== "default" &&
      !course.translations?.[record.languageKey]
    ) {
      record.stale = true;
      record.staleAt = nowIso;
      markedCount += 1;
      continue;
    }
    const live = resolveLessonTextAndLanguage(course, item, record.languageKey);
    if (live.textHash !== record.textHash) {
      record.stale = true;
      record.staleAt = nowIso;
      markedCount += 1;
    }
  }

  return markedCount;
}

export function getMonthlyTtsUsage(
  db: Database,
  params: {
    userEmail: string;
    now?: Date | number;
    env?: Record<string, string | undefined>;
  },
): MonthlyTtsUsageSummary {
  const now = params.now ?? Date.now();
  const monthKey = getMonthKey(now);
  const limits = getTtsLimitsConfig(params.env);
  const normEmail = params.userEmail.trim().toLowerCase();

  let userCharsUsed = 0;
  let platformCharsUsed = 0;

  for (const entry of db.ttsUsageLogs ?? []) {
    if (entry.monthKey !== monthKey) continue;
    if (entry.status !== "ok" || entry.cached) continue;
    platformCharsUsed += entry.charCount;
    if (normEmail && entry.userEmail.toLowerCase() === normEmail) {
      userCharsUsed += entry.charCount;
    }
  }

  return {
    monthKey,
    userCharsUsed,
    userLimit: limits.monthlyCharLimitPerPass,
    userRemaining: Math.max(0, limits.monthlyCharLimitPerPass - userCharsUsed),
    userLimitReached: userCharsUsed >= limits.monthlyCharLimitPerPass,
    platformCharsUsed,
    platformLimit: limits.platformMonthlyCharLimit,
    platformRemaining: Math.max(
      0,
      limits.platformMonthlyCharLimit - platformCharsUsed,
    ),
    platformLimitReached: platformCharsUsed >= limits.platformMonthlyCharLimit,
  };
}

function recordTtsUsageLog(
  db: Database,
  entry: Omit<TtsUsageEntry, "id" | "timestamp" | "monthKey">,
  now: Date | number = Date.now(),
): TtsUsageEntry {
  db.ttsUsageLogs ??= [];
  const full: TtsUsageEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date(now).toISOString(),
    monthKey: getMonthKey(now),
    ...entry,
  };
  db.ttsUsageLogs.unshift(full);
  if (db.ttsUsageLogs.length > 2000) {
    db.ttsUsageLogs.length = 2000;
  }
  return full;
}

function uploadFileExistsOnDisk(
  uploadFilename: string,
  uploadDir: string,
): boolean {
  try {
    return fs.existsSync(path.join(uploadDir, uploadFilename));
  } catch {
    return false;
  }
}

export function getLessonTtsStatus(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    languageKey?: string | null;
    voiceId?: string;
    adapter?: TtsProviderAdapter;
    uploadDir?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
  },
): LessonTtsStatus | null {
  const uni = db.universities.find((u) => u.id === params.universityId);
  const course = uni?.courses.find((c) => c.id === params.courseId);
  const item = course?.items.find((i) => i.id === params.itemId);
  if (!uni || !course || !item) return null;

  const env = params.env ?? process.env;
  const uploadDir = params.uploadDir ?? getUploadDir(env);
  const adapter = params.adapter ?? getTtsAdapter(undefined, env);
  const target = resolveLessonTextAndLanguage(course, item, params.languageKey);

  if (!target.canonicalText) {
    return {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      itemTitle: target.itemTitle,
      languageKey: target.languageKey,
      languageTag: target.languageTag,
      languageLabel: target.languageLabel,
      provider: adapter.id,
      supported: adapter.supportsLanguage(target.languageTag),
      status: "no-text",
      voiceId: null,
      charCount: 0,
      textHash: target.textHash,
    };
  }

  const supported = adapter.supportsLanguage(target.languageTag);
  if (!supported) {
    return {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      itemTitle: target.itemTitle,
      languageKey: target.languageKey,
      languageTag: target.languageTag,
      languageLabel: target.languageLabel,
      provider: adapter.id,
      supported: false,
      status: "unsupported-language",
      voiceId: null,
      charCount: target.canonicalText.length,
      textHash: target.textHash,
    };
  }

  const voiceId = resolveCourseVoiceForLanguage(
    course,
    target.languageTag,
    adapter,
    params.voiceId,
  );
  const slot = ttsSlotKey(uni.id, course.id, item.id, target.languageKey);
  const existing = db.ttsAudioCache?.[slot];

  if (existing) {
    const textChanged = existing.textHash !== target.textHash;
    const isStale = Boolean(existing.stale) || textChanged;
    if (isStale) {
      return {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        itemTitle: target.itemTitle,
        languageKey: target.languageKey,
        languageTag: target.languageTag,
        languageLabel: target.languageLabel,
        provider: adapter.id,
        supported: true,
        status: "out-of-date",
        voiceId,
        voiceName: existing.voiceName,
        charCount: target.canonicalText.length,
        textHash: target.textHash,
        updatedAt: existing.updatedAt,
        staleAt: existing.staleAt ?? new Date(params.now ?? Date.now()).toISOString(),
      };
    }

    const expectedCacheKey = voiceId
      ? computeTtsCacheKey({
          provider: adapter.id,
          languageTag: target.languageTag,
          voiceId,
          textHash: target.textHash,
        })
      : "";

    if (
      voiceId &&
      existing.cacheKey === expectedCacheKey &&
      db.uploads?.[existing.uploadFilename] &&
      uploadFileExistsOnDisk(existing.uploadFilename, uploadDir)
    ) {
      return {
        universityId: uni.id,
        courseId: course.id,
        itemId: item.id,
        itemTitle: target.itemTitle,
        languageKey: target.languageKey,
        languageTag: target.languageTag,
        languageLabel: target.languageLabel,
        provider: existing.provider,
        supported: true,
        status: "ready",
        voiceId: existing.voiceId,
        voiceName: existing.voiceName,
        charCount: existing.charCount,
        textHash: existing.textHash,
        audioUrl: existing.audioUrl,
        uploadFilename: existing.uploadFilename,
        mimeType: existing.mimeType,
        sizeBytes: existing.sizeBytes,
        durationSeconds: existing.durationSeconds,
        sentenceTimings: existing.sentenceTimings,
        updatedAt: existing.updatedAt,
      };
    }
  }

  return {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    itemTitle: target.itemTitle,
    languageKey: target.languageKey,
    languageTag: target.languageTag,
    languageLabel: target.languageLabel,
    provider: adapter.id,
    supported: true,
    status: "none",
    voiceId,
    charCount: target.canonicalText.length,
    textHash: target.textHash,
  };
}

export function getCourseTtsStatus(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    languageKey?: string | null;
    voiceId?: string;
    adapter?: TtsProviderAdapter;
    uploadDir?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
  },
): CourseTtsStatusSummary | null {
  const uni = db.universities.find((u) => u.id === params.universityId);
  const course = uni?.courses.find((c) => c.id === params.courseId);
  if (!uni || !course) return null;

  const env = params.env ?? process.env;
  const adapter = params.adapter ?? getTtsAdapter(undefined, env);
  const languageKey = resolveEffectiveLanguageKey(course, params.languageKey);
  const languageTag =
    languageKey === "default"
      ? normalizeLanguageTag(course.language || "en")
      : normalizeLanguageTag(languageKey);
  const supported = adapter.supportsLanguage(languageTag);
  const voiceId = resolveCourseVoiceForLanguage(
    course,
    languageTag,
    adapter,
    params.voiceId,
  );

  const items: LessonTtsStatus[] = [];
  let readyCount = 0;
  let outOfDateCount = 0;
  let missingCount = 0;
  let unsupportedCount = 0;
  let estimatedCharsToGenerate = 0;
  let lessonsToGenerateCount = 0;
  let totalCachedBytes = 0;

  for (const item of course.items) {
    const st = getLessonTtsStatus(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      languageKey,
      voiceId: params.voiceId,
      adapter,
      uploadDir: params.uploadDir,
      env,
      now: params.now,
    });
    if (!st) continue;
    items.push(st);
    if (st.status === "ready") {
      readyCount += 1;
      totalCachedBytes += st.sizeBytes ?? 0;
    } else if (st.status === "out-of-date") {
      outOfDateCount += 1;
      estimatedCharsToGenerate += st.charCount;
      lessonsToGenerateCount += 1;
    } else if (st.status === "none") {
      missingCount += 1;
      estimatedCharsToGenerate += st.charCount;
      lessonsToGenerateCount += 1;
    } else if (st.status === "unsupported-language") {
      unsupportedCount += 1;
    }
  }

  return {
    universityId: uni.id,
    courseId: course.id,
    courseTitle: course.title,
    languageKey,
    languageTag,
    languageLabel: formatLanguageName(languageTag),
    provider: adapter.id,
    configured: adapter.isConfigured(),
    supported,
    voiceId,
    totalItems: items.length,
    readyCount,
    outOfDateCount,
    missingCount,
    unsupportedCount,
    estimatedCharsToGenerate,
    lessonsToGenerateCount,
    totalCachedBytes,
    items,
  };
}

/**
 * Checks whether a viewer can access a lesson (enrolled learner or editor,
 * respecting visibility and schedule windows).
 */
export function verifyLessonReadAccess(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    requireEditor?: boolean;
    now?: Date | number;
  },
):
  | { ok: true; uni: University; course: CourseModule; item: CuratedItem; isEditor: boolean }
  | { ok: false; status: number; error: string } {
  const now = params.now ?? Date.now();
  const email = params.viewerEmail.trim().toLowerCase();
  if (!email) {
    return { ok: false, status: 401, error: "Sign in first." };
  }
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    return { ok: false, status: 404, error: "University not found." };
  }
  const rawCourse = uni.courses.find((c) => c.id === params.courseId);
  if (!rawCourse) {
    return { ok: false, status: 404, error: "Course not found." };
  }
  const item = rawCourse.items.find((i) => i.id === params.itemId);
  if (!item) {
    return { ok: false, status: 404, error: "Lesson not found." };
  }

  const isAdmin = Boolean(params.viewerIsAdmin) || isAdminEmail(email);
  const view = universityView(
    uni,
    email,
    canPublishUniversity(db, uni.ownerEmail, now),
    now,
  );
  const isEditor = Boolean(view?.editor || isAdmin);

  if (params.requireEditor) {
    if (!isEditor) {
      return {
        ok: false,
        status: 403,
        error: "Only course editors can make or regenerate enhanced audio ahead of time.",
      };
    }
    return { ok: true, uni, course: rawCourse, item, isEditor: true };
  }

  if (isEditor) {
    return { ok: true, uni, course: rawCourse, item, isEditor: true };
  }

  const viewCourse = view?.courses.find((c) => c.id === rawCourse.id);
  if (!view || !viewCourse || !viewCourse.study) {
    return {
      ok: false,
      status: 403,
      error: "Enrol in this course before listening to its lessons.",
    };
  }
  if (!isScheduleActive(effectiveScheduleWindow(uni, rawCourse, item), now)) {
    return {
      ok: false,
      status: 403,
      error: "This lesson is outside its scheduled availability window.",
    };
  }

  return { ok: true, uni, course: rawCourse, item, isEditor: false };
}

/**
 * Resolves cached enhanced audio for a lesson OR generates it once via the
 * configured TTS provider and stores it in the private upload store.
 *
 * Guarantees:
 * - Server-side pass check on every call (active paid pass, NGO pass, or admin).
 * - Never plays out-of-date audio after text/translation edits.
 * - Never generates or speaks unsupported languages (e.g. Bemba, Nyanja).
 * - Reuses saved audio for subsequent pass holders (even if monthly limit is reached).
 * - Enforces per-pass and platform monthly character caps and rate limits.
 * - Never leaks API keys into logs or responses.
 */
export async function resolveOrGenerateLessonAudio(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId: string;
    languageKey?: string | null;
    voiceId?: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    regenerate?: boolean;
    adapter?: TtsProviderAdapter;
    uploadDir?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
    skipRateLimit?: boolean;
  },
): Promise<ResolveLessonAudioResult | ResolveLessonAudioFailure> {
  const now = params.now ?? Date.now();
  const nowMs = typeof now === "number" ? now : now.getTime();
  const env = params.env ?? process.env;
  const uploadDir = params.uploadDir ?? getUploadDir(env);
  const email = (params.viewerEmail ?? "").trim().toLowerCase();

  // 1. Pass check on the server (every play and every generation)
  const passStatus = checkEnhancedAudioPass(db, email, now);
  if (!passStatus.active) {
    if (passStatus.reason === "guest") {
      return {
        ok: false,
        httpStatus: 401,
        code: "TTS_PASS_REQUIRED",
        message: "Sign in with an active Enhanced Voice Pass to use the enhanced voice.",
        fallbackToDevice: true,
        passStatus,
      };
    }
    if (passStatus.reason === "expired") {
      return {
        ok: false,
        httpStatus: 403,
        code: "TTS_PASS_EXPIRED",
        message:
          "Your Enhanced Voice Pass has ended. Read-aloud has switched back to your device voice.",
        fallbackToDevice: true,
        passStatus,
      };
    }
    return {
      ok: false,
      httpStatus: 403,
      code: "TTS_PASS_REQUIRED",
      message:
        "Enhanced voice (ElevenLabs) requires an active Enhanced Voice Pass. Your device voice and teacher recordings remain free.",
      fallbackToDevice: true,
      passStatus,
    };
  }

  // 2. Course / lesson visibility & editor checks
  const accessCheck = verifyLessonReadAccess(db, {
    universityId: params.universityId,
    courseId: params.courseId,
    itemId: params.itemId,
    viewerEmail: email,
    viewerIsAdmin: params.viewerIsAdmin,
    requireEditor: Boolean(params.regenerate),
    now,
  });
  if (!accessCheck.ok) {
    return {
      ok: false,
      httpStatus: accessCheck.status,
      code: "TTS_INVALID_REQUEST",
      message: accessCheck.error,
      fallbackToDevice: true,
    };
  }

  // 3. Provider configuration check
  let adapter: TtsProviderAdapter;
  try {
    adapter = params.adapter ?? getTtsAdapter(undefined, env);
  } catch (err) {
    return {
      ok: false,
      httpStatus: 503,
      code: "TTS_NOT_CONFIGURED",
      message:
        err instanceof Error
          ? err.message
          : "Enhanced voice is not configured on this server.",
      fallbackToDevice: true,
    };
  }

  if (!adapter.isConfigured()) {
    return {
      ok: false,
      httpStatus: 503,
      code: "TTS_NOT_CONFIGURED",
      message: "Enhanced voice is not configured on this server.",
      fallbackToDevice: true,
    };
  }

  // Keep staleness synced before inspecting cache
  syncCourseTtsAudioStaleness(
    db,
    accessCheck.uni.id,
    accessCheck.course.id,
    now,
  );

  const target = resolveLessonTextAndLanguage(
    accessCheck.course,
    accessCheck.item,
    params.languageKey,
  );
  if (!target.canonicalText) {
    return {
      ok: false,
      httpStatus: 400,
      code: "TTS_INVALID_REQUEST",
      message: "This lesson has no text to read aloud.",
      fallbackToDevice: true,
    };
  }

  // 4. Language support check — never speak text in the wrong language
  if (!adapter.supportsLanguage(target.languageTag)) {
    const lessonStatus = getLessonTtsStatus(db, {
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      voiceId: params.voiceId,
      adapter,
      uploadDir,
      env,
      now,
    });
    return {
      ok: false,
      httpStatus: 422,
      code: "TTS_UNSUPPORTED_LANGUAGE",
      message: `${adapter.displayName} does not support ${target.languageLabel}. Using your device voice or teacher audio instead.`,
      fallbackToDevice: true,
      lessonStatus: lessonStatus ?? undefined,
    };
  }

  const voiceId = resolveCourseVoiceForLanguage(
    accessCheck.course,
    target.languageTag,
    adapter,
    params.voiceId,
  );
  if (!voiceId) {
    return {
      ok: false,
      httpStatus: 422,
      code: "TTS_UNSUPPORTED_LANGUAGE",
      message: `No enhanced voice is available for ${target.languageLabel}.`,
      fallbackToDevice: true,
    };
  }

  const slot = ttsSlotKey(
    accessCheck.uni.id,
    accessCheck.course.id,
    accessCheck.item.id,
    target.languageKey,
  );
  const cacheKey = computeTtsCacheKey({
    provider: adapter.id,
    languageTag: target.languageTag,
    voiceId,
    textHash: target.textHash,
  });

  const existing = db.ttsAudioCache?.[slot];
  const usage = getMonthlyTtsUsage(db, { userEmail: email, now, env });

  // 5. Cache hit: reuse saved audio (even if monthly limit is reached!)
  if (
    existing &&
    !existing.stale &&
    existing.textHash === target.textHash &&
    existing.cacheKey === cacheKey &&
    db.uploads?.[existing.uploadFilename] &&
    uploadFileExistsOnDisk(existing.uploadFilename, uploadDir)
  ) {
    const freshStatus = getLessonTtsStatus(db, {
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      voiceId,
      adapter,
      uploadDir,
      env,
      now,
    });
    return {
      ok: true,
      cached: true,
      status: freshStatus!,
      usage,
    };
  }

  // 6. Out-of-date detection: never play stale audio; wait for author regenerate
  if (
    existing &&
    (existing.stale || existing.textHash !== target.textHash) &&
    !params.regenerate
  ) {
    const staleStatus = getLessonTtsStatus(db, {
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      voiceId,
      adapter,
      uploadDir,
      env,
      now,
    });
    return {
      ok: false,
      httpStatus: 409,
      code: "TTS_OUT_OF_DATE",
      message:
        "Enhanced audio is out of date after a lesson edit. Playing your device voice until the author regenerates it.",
      fallbackToDevice: true,
      lessonStatus: staleStatus ?? undefined,
      usage,
    };
  }

  // Also check if another non-stale record in the same course already generated
  // the exact same (provider, language, voice, textHash) so identical text is never paid twice
  const reusableInCourse = Object.values(db.ttsAudioCache ?? {}).find(
    (rec) =>
      rec.universityId === accessCheck.uni.id &&
      rec.courseId === accessCheck.course.id &&
      !rec.stale &&
      rec.cacheKey === cacheKey &&
      db.uploads?.[rec.uploadFilename] &&
      uploadFileExistsOnDisk(rec.uploadFilename, uploadDir),
  );
  if (reusableInCourse) {
    const nowIso = new Date(nowMs).toISOString();
    db.ttsAudioCache ??= {};
    db.ttsAudioCache[slot] = {
      ...reusableInCourse,
      id: crypto.randomUUID(),
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      stale: false,
      staleAt: undefined,
      updatedAt: nowIso,
    };
    const reusedStatus = getLessonTtsStatus(db, {
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      voiceId,
      adapter,
      uploadDir,
      env,
      now,
    });
    return {
      ok: true,
      cached: true,
      status: reusedStatus!,
      usage,
    };
  }

  // 7. Rate limit generation requests with existing rateLimit helper
  const limits = getTtsLimitsConfig(env);
  if (!params.skipRateLimit) {
    const rate = checkRateLimit(
      `tts-gen:${email}`,
      limits.rateLimitMax,
      limits.rateLimitWindowMs,
      nowMs,
    );
    if (!rate.allowed) {
      return {
        ok: false,
        httpStatus: 429,
        code: "TTS_RATE_LIMITED",
        message:
          "Too many enhanced audio generation requests right now. Please wait a few minutes — using your device voice in the meantime.",
        fallbackToDevice: true,
        usage,
      };
    }
  }

  // 8. Monthly character limits (per-pass and platform-wide)
  const charCount = target.canonicalText.length;
  if (usage.platformCharsUsed + charCount > usage.platformLimit) {
    return {
      ok: false,
      httpStatus: 429,
      code: "TTS_LIMIT_REACHED",
      message:
        "The platform's monthly enhanced audio limit has been reached. Saved audio still plays; falling back to your device voice for new lessons.",
      fallbackToDevice: true,
      usage,
    };
  }
  if (usage.userCharsUsed + charCount > usage.userLimit) {
    return {
      ok: false,
      httpStatus: 429,
      code: "TTS_LIMIT_REACHED",
      message:
        "You have reached your monthly enhanced audio character limit for this pass. Saved audio still plays; falling back to your device voice for new lessons.",
      fallbackToDevice: true,
      usage,
    };
  }

  // 9. Call TTS provider adapter
  try {
    const synth = await adapter.synthesize({
      text: target.canonicalText,
      languageTag: target.languageTag,
      voiceId,
    });

    fs.mkdirSync(uploadDir, { recursive: true });
    const shortHash = cacheKey.slice(0, 16);
    const filename = `tts-${adapter.id}-${shortHash}-${Date.now()}.mp3`;
    const fullPath = path.join(uploadDir, filename);
    fs.writeFileSync(fullPath, synth.audioBuffer);

    const nowIso = new Date(nowMs).toISOString();
    db.uploads ??= {};
    db.uploads[filename] = {
      filename,
      ownerEmail: email,
      scope: "tts",
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      mimeType: synth.mimeType || "audio/mpeg",
      size: synth.audioBuffer.length,
      createdAt: nowIso,
    };

    const audioRecord: TtsAudioRecord = {
      id: crypto.randomUUID(),
      cacheKey,
      provider: adapter.id,
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      languageTag: target.languageTag,
      voiceId: synth.voiceId,
      voiceName: synth.voiceName,
      textHash: target.textHash,
      charCount: synth.charCount,
      uploadFilename: filename,
      audioUrl: `/api/uploads/${encodeURIComponent(filename)}`,
      mimeType: synth.mimeType || "audio/mpeg",
      sizeBytes: synth.audioBuffer.length,
      durationSeconds: synth.durationSeconds,
      sentenceTimings: synth.sentenceTimings,
      stale: false,
      createdBy: email,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.ttsAudioCache ??= {};
    db.ttsAudioCache[slot] = audioRecord;

    recordTtsUsageLog(
      db,
      {
        userEmail: email,
        provider: adapter.id,
        voiceId: synth.voiceId,
        languageTag: target.languageTag,
        universityId: accessCheck.uni.id,
        courseId: accessCheck.course.id,
        itemId: accessCheck.item.id,
        charCount: synth.charCount,
        cached: false,
        status: "ok",
      },
      now,
    );

    const updatedUsage = getMonthlyTtsUsage(db, { userEmail: email, now, env });
    const freshStatus = getLessonTtsStatus(db, {
      universityId: accessCheck.uni.id,
      courseId: accessCheck.course.id,
      itemId: accessCheck.item.id,
      languageKey: target.languageKey,
      voiceId: synth.voiceId,
      adapter,
      uploadDir,
      env,
      now,
    });

    return {
      ok: true,
      cached: false,
      status: freshStatus!,
      usage: updatedUsage,
    };
  } catch (err) {
    const providerErr =
      err instanceof TtsProviderError
        ? err
        : new TtsProviderError(
            "Enhanced voice failed to generate audio. Falling back to your device voice.",
            502,
            "TTS_PROVIDER_ERROR",
            true,
          );
    const safeLog = sanitizeTtsLogMessage(providerErr.message, env);
    console.error(`[tts:${adapter.id}] Generation failed (${providerErr.code}):`, safeLog);

    recordTtsUsageLog(
      db,
      {
        userEmail: email,
        provider: adapter.id,
        voiceId,
        languageTag: target.languageTag,
        universityId: accessCheck.uni.id,
        courseId: accessCheck.course.id,
        itemId: accessCheck.item.id,
        charCount: 0,
        cached: false,
        status: "error",
        errorCode: providerErr.code,
      },
      now,
    );

    return {
      ok: false,
      httpStatus: providerErr.status,
      code: providerErr.code,
      message: safeLog,
      fallbackToDevice: true,
      usage,
    };
  }
}

export interface GenerateCourseAudioResult {
  ok: true;
  estimateOnly: boolean;
  summary: CourseTtsStatusSummary;
  generatedCount: number;
  cachedCount: number;
  skippedCount: number;
  failedCount: number;
  failures: Array<{ itemId: string; code: TtsErrorCode; message: string }>;
  usage: MonthlyTtsUsageSummary;
}

export async function generateCourseEnhancedAudio(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    languageKey?: string | null;
    voiceId?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    estimateOnly?: boolean;
    regenerate?: boolean;
    adapter?: TtsProviderAdapter;
    uploadDir?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
    skipRateLimit?: boolean;
  },
): Promise<GenerateCourseAudioResult | ResolveLessonAudioFailure> {
  const now = params.now ?? Date.now();
  const env = params.env ?? process.env;
  const email = (params.actorEmail ?? "").trim().toLowerCase();

  const passStatus = checkEnhancedAudioPass(db, email, now);
  if (!passStatus.active) {
    return {
      ok: false,
      httpStatus: passStatus.reason === "guest" ? 401 : 403,
      code:
        passStatus.reason === "expired"
          ? "TTS_PASS_EXPIRED"
          : "TTS_PASS_REQUIRED",
      message:
        passStatus.reason === "expired"
          ? "Your Enhanced Voice Pass has ended. Renew your Enhanced Voice Pass to make enhanced audio."
          : "An active Enhanced Voice Pass is required to make enhanced audio.",
      fallbackToDevice: true,
      passStatus,
    };
  }

  const uni = db.universities.find((u) => u.id === params.universityId);
  const course = uni?.courses.find((c) => c.id === params.courseId);
  if (!uni || !course) {
    return {
      ok: false,
      httpStatus: 404,
      code: "TTS_INVALID_REQUEST",
      message: "Course not found.",
      fallbackToDevice: true,
    };
  }

  const isAdmin = Boolean(params.actorIsAdmin) || isAdminEmail(email);
  const view = universityView(
    uni,
    email,
    canPublishUniversity(db, uni.ownerEmail, now),
    now,
  );
  if (!view?.editor && !isAdmin) {
    return {
      ok: false,
      httpStatus: 403,
      code: "TTS_INVALID_REQUEST",
      message: "Only course editors can make enhanced audio for a whole course.",
      fallbackToDevice: true,
    };
  }

  const adapter = params.adapter ?? getTtsAdapter(undefined, env);
  if (!adapter.isConfigured()) {
    return {
      ok: false,
      httpStatus: 503,
      code: "TTS_NOT_CONFIGURED",
      message: "Enhanced voice is not configured on this server.",
      fallbackToDevice: true,
    };
  }

  syncCourseTtsAudioStaleness(db, uni.id, course.id, now);
  const initialSummary = getCourseTtsStatus(db, {
    universityId: uni.id,
    courseId: course.id,
    languageKey: params.languageKey,
    voiceId: params.voiceId,
    adapter,
    uploadDir: params.uploadDir,
    env,
    now,
  })!;

  if (!initialSummary.supported) {
    return {
      ok: false,
      httpStatus: 422,
      code: "TTS_UNSUPPORTED_LANGUAGE",
      message: `${adapter.displayName} does not support ${initialSummary.languageLabel}. Use device voice or teacher recordings for this language.`,
      fallbackToDevice: true,
    };
  }

  const usage = getMonthlyTtsUsage(db, { userEmail: email, now, env });
  if (params.estimateOnly) {
    return {
      ok: true,
      estimateOnly: true,
      summary: initialSummary,
      generatedCount: 0,
      cachedCount: initialSummary.readyCount,
      skippedCount: 0,
      failedCount: 0,
      failures: [],
      usage,
    };
  }

  let generatedCount = 0;
  let cachedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const failures: Array<{ itemId: string; code: TtsErrorCode; message: string }> =
    [];

  for (const item of course.items) {
    const res = await resolveOrGenerateLessonAudio(db, {
      universityId: uni.id,
      courseId: course.id,
      itemId: item.id,
      languageKey: params.languageKey,
      voiceId: params.voiceId,
      viewerEmail: email,
      viewerIsAdmin: isAdmin,
      regenerate: true, // Course author explicitly requested generating/updating
      adapter,
      uploadDir: params.uploadDir,
      env,
      now,
      skipRateLimit: params.skipRateLimit,
    });
    if (res.ok) {
      if (res.cached) cachedCount += 1;
      else generatedCount += 1;
    } else if (res.code === "TTS_INVALID_REQUEST") {
      skippedCount += 1;
    } else {
      failedCount += 1;
      failures.push({ itemId: item.id, code: res.code, message: res.message });
      if (
        res.code === "TTS_LIMIT_REACHED" ||
        res.code === "TTS_RATE_LIMITED" ||
        res.code === "TTS_AUTH_ERROR" ||
        res.code === "TTS_PROVIDER_UNAVAILABLE"
      ) {
        break;
      }
    }
  }

  const finalSummary = getCourseTtsStatus(db, {
    universityId: uni.id,
    courseId: course.id,
    languageKey: params.languageKey,
    voiceId: params.voiceId,
    adapter,
    uploadDir: params.uploadDir,
    env,
    now,
  })!;
  const finalUsage = getMonthlyTtsUsage(db, { userEmail: email, now, env });

  return {
    ok: true,
    estimateOnly: false,
    summary: finalSummary,
    generatedCount,
    cachedCount,
    skippedCount,
    failedCount,
    failures,
    usage: finalUsage,
  };
}

export async function listProviderVoices(params: {
  languageTag?: string;
  adapter?: TtsProviderAdapter;
  env?: Record<string, string | undefined>;
}): Promise<{
  provider: string;
  supported: boolean;
  languageTag?: string;
  languageLabel?: string;
  voices: TtsVoice[];
}> {
  const env = params.env ?? process.env;
  const adapter = params.adapter ?? getTtsAdapter(undefined, env);
  const languageTag = params.languageTag
    ? normalizeLanguageTag(params.languageTag)
    : undefined;
  const supported = languageTag ? adapter.supportsLanguage(languageTag) : true;
  if (!supported) {
    return {
      provider: adapter.id,
      supported: false,
      languageTag,
      languageLabel: languageTag ? formatLanguageName(languageTag) : undefined,
      voices: [],
    };
  }
  const voices = await adapter.listVoices(languageTag);
  return {
    provider: adapter.id,
    supported: true,
    languageTag,
    languageLabel: languageTag ? formatLanguageName(languageTag) : undefined,
    voices,
  };
}

export interface AdminTtsUsageReport {
  monthKey: string;
  configured: boolean;
  provider: string;
  platformCharsUsed: number;
  platformLimit: number;
  perPassLimit: number;
  generationsThisMonth: number;
  errorsThisMonth: number;
  byUser: Array<{
    userEmail: string;
    charsUsed: number;
    generations: number;
  }>;
  recentEntries: TtsUsageEntry[];
}

export function getAdminTtsUsageReport(
  db: Database,
  params: {
    now?: Date | number;
    env?: Record<string, string | undefined>;
    limit?: number;
  } = {},
): AdminTtsUsageReport {
  const now = params.now ?? Date.now();
  const env = params.env ?? process.env;
  const monthKey = getMonthKey(now);
  const cfg = getTtsProviderConfig(env);
  const limits = getTtsLimitsConfig(env);
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));

  let platformCharsUsed = 0;
  let generationsThisMonth = 0;
  let errorsThisMonth = 0;
  const userTotals = new Map<
    string,
    { userEmail: string; charsUsed: number; generations: number }
  >();

  for (const entry of db.ttsUsageLogs ?? []) {
    if (entry.monthKey !== monthKey) continue;
    if (entry.status === "error") {
      errorsThisMonth += 1;
      continue;
    }
    if (entry.cached) continue;
    platformCharsUsed += entry.charCount;
    generationsThisMonth += 1;
    const key = entry.userEmail.toLowerCase();
    const prev = userTotals.get(key) ?? {
      userEmail: entry.userEmail,
      charsUsed: 0,
      generations: 0,
    };
    prev.charsUsed += entry.charCount;
    prev.generations += 1;
    userTotals.set(key, prev);
  }

  return {
    monthKey,
    configured: isEnhancedTtsConfigured(env),
    provider: cfg.provider,
    platformCharsUsed,
    platformLimit: limits.platformMonthlyCharLimit,
    perPassLimit: limits.monthlyCharLimitPerPass,
    generationsThisMonth,
    errorsThisMonth,
    byUser: [...userTotals.values()].sort((a, b) => b.charsUsed - a.charsUsed),
    recentEntries: (db.ttsUsageLogs ?? []).slice(0, limit),
  };
}

/**
 * Returns fresh (non-stale) cached enhanced audio records for a course's
 * unlocked items, used by offline course packaging & size estimation.
 */
export function listFreshCourseEnhancedAudio(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    activeItemIds: ReadonlySet<string>;
    uploadDir?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
  },
): TtsAudioRecord[] {
  const env = params.env ?? process.env;
  const uploadDir = params.uploadDir ?? getUploadDir(env);
  syncCourseTtsAudioStaleness(db, params.universityId, params.courseId, params.now);

  const uni = db.universities.find((u) => u.id === params.universityId);
  const course = uni?.courses.find((c) => c.id === params.courseId);
  if (!uni || !course) return [];

  const results: TtsAudioRecord[] = [];
  for (const record of Object.values(db.ttsAudioCache ?? {})) {
    if (
      record.universityId !== params.universityId ||
      record.courseId !== params.courseId
    ) {
      continue;
    }
    if (record.stale) continue;
    if (!params.activeItemIds.has(record.itemId)) continue;
    const item = course.items.find((i) => i.id === record.itemId);
    if (!item) continue;
    const live = resolveLessonTextAndLanguage(course, item, record.languageKey);
    if (live.textHash !== record.textHash) continue;
    if (
      !db.uploads?.[record.uploadFilename] ||
      !uploadFileExistsOnDisk(record.uploadFilename, uploadDir)
    ) {
      continue;
    }
    results.push(record);
  }
  return results;
}
