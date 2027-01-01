import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canAccessUploadViaPortfolio } from "./portfolioAccess.ts";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  isScheduleActive,
} from "./schedule.ts";
import { canViewTeachBack } from "./teachBackAccess.ts";
import type { Database, University, UploadRecord, UploadScope } from "./types.ts";
import { universityView } from "./universities.ts";
import {
  canPublishUniversity,
  hasPass,
  hasUniversityPass,
  isApprovedCreator,
} from "./vetting.ts";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_VIDEO_UPLOAD_MB = 100;

export const VIDEO_UPLOAD_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
]);

export const AUDIO_UPLOAD_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
]);

export const IMAGE_UPLOAD_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  ...IMAGE_UPLOAD_MIME_TYPES,
  ...AUDIO_UPLOAD_MIME_TYPES,
  ...VIDEO_UPLOAD_MIME_TYPES,
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const ALLOWED_LOGO_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export function getMaxVideoUploadBytes(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.YTY_MAX_VIDEO_UPLOAD_MB;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 500) {
      return Math.round(parsed * 1024 * 1024);
    }
  }
  return DEFAULT_MAX_VIDEO_UPLOAD_MB * 1024 * 1024;
}

export const MAX_VIDEO_UPLOAD_BYTES = getMaxVideoUploadBytes();

export function normalizeMimeType(mimeType: string | undefined): string {
  if (!mimeType) return "";
  return mimeType.split(";")[0].trim().toLowerCase();
}

export function isVideoMime(mimeType: string | undefined): boolean {
  const m = normalizeMimeType(mimeType);
  return Boolean(m && VIDEO_UPLOAD_MIME_TYPES.has(m));
}

export function isAudioMime(mimeType: string | undefined): boolean {
  const m = normalizeMimeType(mimeType);
  return Boolean(m && AUDIO_UPLOAD_MIME_TYPES.has(m));
}

export function isImageMime(mimeType: string | undefined): boolean {
  const m = normalizeMimeType(mimeType);
  return Boolean(m && IMAGE_UPLOAD_MIME_TYPES.has(m));
}

export function getMediaCategory(
  mimeType: string | undefined,
): "video" | "audio" | "image" | "document" {
  if (isVideoMime(mimeType)) return "video";
  if (isAudioMime(mimeType)) return "audio";
  if (isImageMime(mimeType)) return "image";
  return "document";
}

export function maxUploadBytesForMime(
  mimeType: string,
  env: Record<string, string | undefined> = process.env,
): number {
  return isVideoMime(mimeType)
    ? getMaxVideoUploadBytes(env)
    : MAX_UPLOAD_BYTES;
}

export function isAllowedUploadType(mimeType: string): boolean {
  return ALLOWED_UPLOAD_MIME_TYPES.has(normalizeMimeType(mimeType));
}

export function isAllowedLogoType(mimeType: string): boolean {
  return ALLOWED_LOGO_MIME_TYPES.has(normalizeMimeType(mimeType));
}

export function isInlineSafeMime(mimeType: string): boolean {
  const m = normalizeMimeType(mimeType);
  return (
    m === "application/pdf" ||
    m === "text/plain" ||
    IMAGE_UPLOAD_MIME_TYPES.has(m) ||
    AUDIO_UPLOAD_MIME_TYPES.has(m) ||
    VIDEO_UPLOAD_MIME_TYPES.has(m)
  );
}

/**
 * Extracts a safe stored filename from an internal `/api/uploads/<name>` URL.
 * Returns null for external URLs, query strings, fragments, or path traversal.
 */
export function extractUploadFilename(url: string | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/api/uploads/")) return null;
  const raw = trimmed.slice("/api/uploads/".length);
  if (!raw || raw.includes("?") || raw.includes("#") || raw.includes("/")) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (
    !decoded ||
    decoded === "." ||
    decoded === ".." ||
    decoded.includes("/") ||
    decoded.includes("\\")
  ) {
    return null;
  }
  return decoded;
}

export type UploadValidationResult =
  | {
      ok: true;
      scope: UploadScope;
      universityId?: string;
      courseId?: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Validates that the signed-in uploader is authorised to upload a file with
 * the requested scope, universityId, and courseId before writing bytes to disk.
 */
export function validateUploadRequest(
  db: Database,
  params: {
    uploaderEmail: string;
    uploaderIsAdmin?: boolean;
    rawScope?: string;
    universityId?: string;
    courseId?: string;
    itemId?: string;
    mimeType: string;
    now?: Date | number;
  },
): UploadValidationResult {
  const now = params.now ?? Date.now();
  const email = params.uploaderEmail.trim().toLowerCase();
  if (!email) {
    return { ok: false, status: 401, error: "Sign in first." };
  }
  const isAdmin = Boolean(params.uploaderIsAdmin);
  const rawScope = (params.rawScope || "course").trim();

  if (rawScope === "ngo") {
    return { ok: true, scope: "ngo" };
  }

  if (rawScope === "portfolio") {
    return { ok: true, scope: "portfolio" };
  }

  if (rawScope === "content-request") {
    return { ok: true, scope: "content-request" };
  }

  if (rawScope === "logo" || rawScope === "icon" || rawScope === "banner") {
    const label =
      rawScope === "icon"
        ? "University icon"
        : rawScope === "banner"
          ? "University banner"
          : "University logo";
    if (!isAllowedLogoType(params.mimeType)) {
      return {
        ok: false,
        status: 400,
        error: `${label} must be a PNG, JPEG, WebP, or GIF image.`,
      };
    }
    const universityId = params.universityId?.trim();
    if (!universityId) {
      return {
        ok: false,
        status: 400,
        error: `universityId is required for a ${label.toLowerCase()}.`,
      };
    }
    const uni = db.universities.find((u) => u.id === universityId);
    if (!uni) {
      return { ok: false, status: 404, error: "University not found." };
    }
    if (uni.ownerEmail.toLowerCase() !== email && !isAdmin) {
      return {
        ok: false,
        status: 403,
        error: `Only the university owner can upload a ${label.toLowerCase()}.`,
      };
    }
    if (!isAdmin && !hasUniversityPass(db, uni.id, "branding", now)) {
      return {
        ok: false,
        status: 403,
        error:
          "Uploading university branding images requires an active Branding Pass for this university.",
      };
    }
    return { ok: true, scope: rawScope, universityId: uni.id };
  }

  if (rawScope === "course") {
    const universityId = params.universityId?.trim();
    const courseId = params.courseId?.trim();
    if (!universityId || !courseId) {
      return {
        ok: false,
        status: 400,
        error: "universityId and courseId are required for course files.",
      };
    }
    const uni = db.universities.find((u) => u.id === universityId);
    if (!uni) {
      return { ok: false, status: 404, error: "University not found." };
    }
    const ownerCanPublish = canPublishUniversity(db, uni.ownerEmail, now);
    if (!isAdmin && !ownerCanPublish) {
      return {
        ok: false,
        status: 403,
        error:
          "Uploading course files requires an approved creator account and an active Publishing Pass for this university.",
      };
    }
    const view = universityView(
      uni,
      email,
      ownerCanPublish,
      now,
    );
    const course = view?.courses.find((c) => c.id === courseId);
    if (!course || !course.contribute) {
      return {
        ok: false,
        status: 403,
        error: "You do not have permission to upload files to this course.",
      };
    }
    const isOwner = uni.ownerEmail === email;
    if (!isOwner && !isAdmin && !isApprovedCreator(db, email)) {
      return {
        ok: false,
        status: 403,
        error:
          "Your account must be vetted and approved before contributing files to another university's course.",
      };
    }
    return { ok: true, scope: "course", universityId: uni.id, courseId: course.id };
  }

  if (rawScope === "submission") {
    const universityId = params.universityId?.trim();
    const courseId = params.courseId?.trim();
    if (!universityId || !courseId) {
      return {
        ok: false,
        status: 400,
        error: "universityId and courseId are required for assignment uploads.",
      };
    }
    const uni = db.universities.find((u) => u.id === universityId);
    if (!uni) {
      return { ok: false, status: 404, error: "University not found." };
    }
    const view = universityView(
      uni,
      email,
      canPublishUniversity(db, uni.ownerEmail, now),
      now,
    );
    const course = view?.courses.find((c) => c.id === courseId);
    if (!view || !course || !course.study) {
      return {
        ok: false,
        status: 403,
        error: "Enrol in this course before uploading an assignment file.",
      };
    }
    const itemId = params.itemId?.trim();
    if (itemId && !view.editor && !isAdmin) {
      const rawCourse = uni.courses.find((c) => c.id === courseId);
      const targetItem = rawCourse?.items.find((i) => i.id === itemId);
      if (targetItem) {
        const status = evaluateSchedule(
          effectiveScheduleWindow(uni, rawCourse, targetItem),
          now,
        );
        if (!status.active) {
          return {
            ok: false,
            status: 403,
            error:
              status.reason ||
              "This assignment is outside its scheduled availability window.",
          };
        }
      }
    }
    return {
      ok: true,
      scope: "submission",
      universityId: uni.id,
      courseId: course.id,
    };
  }

  if (rawScope === "teachback") {
    if (!isImageMime(params.mimeType) && !isAudioMime(params.mimeType)) {
      return {
        ok: false,
        status: 400,
        error:
          "Teach-back uploads must be a photo (PNG, JPEG, WebP, GIF) or audio recording (MP3, M4A, WAV, OGG, WebM).",
      };
    }
    const universityId = params.universityId?.trim();
    const courseId = params.courseId?.trim();
    if (!universityId || !courseId) {
      return {
        ok: false,
        status: 400,
        error: "universityId and courseId are required for teach-back uploads.",
      };
    }
    const uni = db.universities.find((u) => u.id === universityId);
    if (!uni) {
      return { ok: false, status: 404, error: "University not found." };
    }
    const view = universityView(
      uni,
      email,
      canPublishUniversity(db, uni.ownerEmail, now),
      now,
    );
    const course = view?.courses.find((c) => c.id === courseId);
    const isModerator = Boolean(view?.editor || isAdmin);
    if (!isModerator && (!view || !course || !course.study)) {
      return {
        ok: false,
        status: 403,
        error: "Enrol in this course before uploading teach-back media.",
      };
    }
    if (!isModerator && uni.pausedDiscussionLearners?.[email]) {
      return {
        ok: false,
        status: 403,
        error:
          "Your posting is currently paused by a teacher in this university.",
      };
    }
    const itemId = params.itemId?.trim();
    if (itemId && !isModerator) {
      const rawCourse = uni.courses.find((c) => c.id === courseId);
      const targetItem = rawCourse?.items.find((i) => i.id === itemId);
      if (targetItem) {
        const status = evaluateSchedule(
          effectiveScheduleWindow(uni, rawCourse, targetItem),
          now,
        );
        if (!status.active) {
          return {
            ok: false,
            status: 403,
            error:
              status.reason ||
              "This lesson is outside its scheduled availability window.",
          };
        }
      }
    }
    return {
      ok: true,
      scope: "teachback",
      universityId: uni.id,
      courseId,
    };
  }

  return { ok: false, status: 400, error: "Invalid upload scope." };
}

export function validateNgoProofUrl(
  db: Database,
  applicantEmail: string,
  proofUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  const filename = extractUploadFilename(proofUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: "Upload your not-for-profit proof document directly to You Teach You.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "ngo" ||
    record.ownerEmail.toLowerCase() !== applicantEmail.toLowerCase()
  ) {
    return {
      ok: false,
      status: 403,
      error: "Proof document must be an NGO upload belonging to your account.",
    };
  }
  return { ok: true };
}

export function validateAssignmentAttachmentUrl(
  db: Database,
  learnerEmail: string,
  universityId: string,
  courseId: string,
  attachmentUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!attachmentUrl) return { ok: true };
  const filename = extractUploadFilename(attachmentUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: "Attachment must be an uploaded file from this course.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "submission" ||
    record.ownerEmail.toLowerCase() !== learnerEmail.toLowerCase() ||
    record.universityId !== universityId ||
    record.courseId !== courseId
  ) {
    return {
      ok: false,
      status: 400,
      error:
        "Attachment must be a submission file you uploaded for this course.",
    };
  }
  return { ok: true };
}

export function validateCourseAudioUrl(
  db: Database,
  universityId: string,
  courseId: string,
  audioUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!audioUrl) return { ok: true };
  const filename = extractUploadFilename(audioUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error:
        "Teacher audio must be an uploaded recording from this course rather than an outside link.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "course" ||
    record.universityId !== universityId ||
    record.courseId !== courseId
  ) {
    return {
      ok: false,
      status: 400,
      error: "Teacher audio must be an audio file uploaded for this course.",
    };
  }
  if (!isAudioMime(record.mimeType)) {
    return {
      ok: false,
      status: 400,
      error: "Teacher recording must be an audio file (MP3, M4A, WAV, OGG, or WebM).",
    };
  }
  return { ok: true };
}

export function validateTeachBackPhotoUrl(
  db: Database,
  authorEmail: string,
  universityId: string,
  courseId: string,
  photoUrl: string | undefined,
): { ok: true; record: UploadRecord } | { ok: false; status: number; error: string } {
  const filename = extractUploadFilename(photoUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: "Teach-back photos must be uploaded directly to You Teach You.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "teachback" ||
    record.ownerEmail.toLowerCase() !== authorEmail.toLowerCase() ||
    record.universityId !== universityId ||
    record.courseId !== courseId
  ) {
    return {
      ok: false,
      status: 400,
      error: "Photo must be a teach-back image you uploaded for this course.",
    };
  }
  if (!isImageMime(record.mimeType)) {
    return {
      ok: false,
      status: 400,
      error: "Teach-back photos must be PNG, JPEG, WebP, or GIF images.",
    };
  }
  return { ok: true, record };
}

export function validateTeachBackAudioUrl(
  db: Database,
  authorEmail: string,
  universityId: string,
  courseId: string,
  audioUrl: string | undefined,
): { ok: true; record: UploadRecord } | { ok: false; status: number; error: string } {
  const filename = extractUploadFilename(audioUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: "Teach-back audio must be uploaded directly to You Teach You.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "teachback" ||
    record.ownerEmail.toLowerCase() !== authorEmail.toLowerCase() ||
    record.universityId !== universityId ||
    record.courseId !== courseId
  ) {
    return {
      ok: false,
      status: 400,
      error: "Audio must be a teach-back recording you uploaded for this course.",
    };
  }
  if (!isAudioMime(record.mimeType)) {
    return {
      ok: false,
      status: 400,
      error:
        "Teach-back recording must be an audio file (MP3, M4A, WAV, OGG, or WebM).",
    };
  }
  return { ok: true, record };
}

export function validatePortfolioFileUrl(
  db: Database,
  ownerEmail: string,
  fileUrl: string | undefined,
): { ok: true; record: UploadRecord } | { ok: false; status: number; error: string } {
  const filename = extractUploadFilename(fileUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: "Portfolio files must be uploaded directly to You Teach You.",
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== "portfolio" ||
    record.ownerEmail.toLowerCase() !== ownerEmail.toLowerCase()
  ) {
    return {
      ok: false,
      status: 403,
      error: "File must be a portfolio upload belonging to your account.",
    };
  }
  return { ok: true, record };
}

export type BrandImageScope = "logo" | "icon" | "banner";

export function validateUniversityBrandImageUrl(
  db: Database,
  universityId: string,
  imageUrl: string | undefined,
  expectedScope: BrandImageScope,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!imageUrl) return { ok: true };
  const label =
    expectedScope === "icon"
      ? "icon"
      : expectedScope === "banner"
        ? "banner"
        : "logo";
  const filename = extractUploadFilename(imageUrl);
  if (!filename) {
    return {
      ok: false,
      status: 400,
      error: `Upload a ${label} image instead of using an outside link.`,
    };
  }
  const record = db.uploads?.[filename];
  if (
    !record ||
    record.scope !== expectedScope ||
    record.universityId !== universityId
  ) {
    return {
      ok: false,
      status: 400,
      error: `University ${label} must be an image uploaded for this university.`,
    };
  }
  if (!isAllowedLogoType(record.mimeType)) {
    return {
      ok: false,
      status: 400,
      error: `University ${label} must be a PNG, JPEG, WebP, or GIF image.`,
    };
  }
  return { ok: true };
}

export function validateUniversityLogoUrl(
  db: Database,
  universityId: string,
  logoUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  return validateUniversityBrandImageUrl(db, universityId, logoUrl, "logo");
}

export function validateUniversityIconUrl(
  db: Database,
  universityId: string,
  iconUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  return validateUniversityBrandImageUrl(db, universityId, iconUrl, "icon");
}

export function validateUniversityBannerUrl(
  db: Database,
  universityId: string,
  bannerUrl: string | undefined,
): { ok: true } | { ok: false; status: number; error: string } {
  return validateUniversityBrandImageUrl(db, universityId, bannerUrl, "banner");
}

/**
 * Duplicates uploaded branding images (logo, icon, banner) onto new private
 * upload records owned by `clonerEmail` for `cloned.id` so a cloned university
 * owns independent copies of its branding assets without linking back to the
 * source university's uploads.
 */
export function cloneUniversityBrandingUploads(
  db: Database,
  source: University,
  cloned: University,
  clonerEmail: string,
  uploadDir?: string,
): void {
  const dir =
    uploadDir ??
    path.join(
      process.env.YTY_DATA_DIR || path.join(process.cwd(), "data"),
      "uploads",
    );
  const fields: Array<{
    key: "logoUrl" | "iconUrl" | "bannerUrl";
    scope: BrandImageScope;
  }> = [
    { key: "logoUrl", scope: "logo" },
    { key: "iconUrl", scope: "icon" },
    { key: "bannerUrl", scope: "banner" },
  ];
  db.uploads ??= {};
  const nowIso = new Date().toISOString();

  for (const { key, scope } of fields) {
    const srcUrl = source[key];
    if (!srcUrl) continue;
    const srcFilename = extractUploadFilename(srcUrl);
    if (!srcFilename) continue;
    const srcRecord = db.uploads[srcFilename];
    if (!srcRecord) continue;

    const newFilename = `${crypto.randomUUID().slice(0, 8)}-${srcFilename.replace(/^[a-f0-9]{8}-/i, "")}`;
    const srcPath = path.join(dir, srcFilename);
    if (fs.existsSync(srcPath)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(srcPath, path.join(dir, newFilename));
    }
    db.uploads[newFilename] = {
      filename: newFilename,
      ownerEmail: clonerEmail.trim().toLowerCase(),
      scope,
      universityId: cloned.id,
      mimeType: srcRecord.mimeType,
      size: srcRecord.size,
      createdAt: nowIso,
      variant: "original",
      processingStatus: "none",
    };
    cloned[key] = `/api/uploads/${encodeURIComponent(newFilename)}`;
  }
}

export function canAccessUpload(
  db: Database,
  record: UploadRecord | undefined,
  viewerEmail: string,
  viewerIsAdmin = false,
  now: Date | number = Date.now(),
  options?: { portfolioToken?: string },
): boolean {
  if (!record) return false;
  const email = viewerEmail.trim().toLowerCase();
  if (viewerIsAdmin) return true;

  // Enhanced TTS audio requires an active Enhanced Voice Pass on EVERY play —
  // even for the uploader/author if their pass later ends — plus course access.
  if (record.scope === "tts") {
    if (!email) return false;
    if (!hasPass(db, email, "voice", now)) return false;
    if (!record.universityId) return false;
    const uni = db.universities.find((u) => u.id === record.universityId);
    if (!uni) return false;
    const isOwner = uni.ownerEmail.toLowerCase() === email;
    const isEditor =
      isOwner ||
      (uni.collabMode !== "solo" &&
        uni.collaborators.some((c) => c.toLowerCase() === email));
    if (isEditor) return true;
    const ownerApproved = canPublishUniversity(db, uni.ownerEmail, now);
    const view = universityView(uni, email, ownerApproved, now);
    if (!view) return false;
    if (!record.courseId) return view.enrolled;
    const course = view.courses.find((c) => c.id === record.courseId);
    if (!course?.study) return false;
    const rawCourse = uni.courses.find((c) => c.id === record.courseId);
    if (rawCourse) {
      const ttsEntry = Object.values(db.ttsAudioCache ?? {}).find(
        (entry) => entry.uploadFilename === record.filename,
      );
      if (ttsEntry) {
        if (ttsEntry.stale) return false;
        const targetItem = rawCourse.items.find(
          (i) => i.id === ttsEntry.itemId,
        );
        if (targetItem) {
          return isScheduleActive(
            effectiveScheduleWindow(uni, rawCourse, targetItem),
            now,
          );
        }
      }
    }
    return true;
  }

  if (email && record.ownerEmail.toLowerCase() === email) return true;

  if (record.scope === "portfolio") {
    return canAccessUploadViaPortfolio(db, record, email, options);
  }

  if (record.scope === "content-request") {
    if (!email) return false;
    const url = `/api/uploads/${encodeURIComponent(record.filename)}`;
    return (db.contentCreationRequests ?? []).some(
      (req) =>
        req.status !== "cancelled" &&
        req.attachments.some(
          (att) => att.filename === record.filename || att.url === url,
        ),
    );
  }

  if (
    record.scope === "logo" ||
    record.scope === "icon" ||
    record.scope === "banner"
  ) {
    if (!record.universityId) return false;
    const uni = db.universities.find((u) => u.id === record.universityId);
    if (!uni) return false;
    if (
      universityView(
        uni,
        email,
        canPublishUniversity(db, uni.ownerEmail, now),
        now,
      ) !== null
    ) {
      return true;
    }
    // Allow logo & icon on branded student sign-in page for universities with student accounts
    if (
      (record.scope === "logo" || record.scope === "icon") &&
      hasUniversityPass(db, uni.id, "branding", now) &&
      Object.values(db.students ?? {}).some((s) => s.universityId === uni.id)
    ) {
      return true;
    }
    // Already-issued publicly verifiable certificates keep their logo even after pass expiry
    if (record.scope === "logo") {
      const targetUrl = `/api/uploads/${encodeURIComponent(record.filename)}`;
      const rawUrl = `/api/uploads/${record.filename}`;
      if (
        (db.certificates ?? []).some(
          (c) =>
            c.publicVerificationEnabled &&
            !c.withdrawnAt &&
            c.publicFields.universityName &&
            (c.universityLogoUrl === targetUrl || c.universityLogoUrl === rawUrl),
        )
      ) {
        return true;
      }
    }
    return false;
  }

  if (record.scope === "teachback") {
    if (!record.universityId) return false;
    const uni = db.universities.find((u) => u.id === record.universityId);
    if (!uni) return false;
    if (email) {
      const isOwner = uni.ownerEmail === email;
      const isEditor =
        isOwner ||
        (uni.collabMode !== "solo" && uni.collaborators.includes(email));
      if (isEditor) return true;
    }
    const targetNames = new Set<string>([record.filename]);
    if (record.originalFilename) targetNames.add(record.originalFilename);
    const matchingTeachBacks = (db.teachBacks ?? []).filter((tb) => {
      if (tb.universityId !== record.universityId) return false;
      if (record.courseId && tb.courseId !== record.courseId) return false;
      const hasPhoto = (tb.photos ?? []).some((p) => {
        const fn = extractUploadFilename(p.fileUrl);
        return Boolean(fn && targetNames.has(fn));
      });
      if (hasPhoto) return true;
      const audioFn = extractUploadFilename(tb.audio?.fileUrl);
      return Boolean(audioFn && targetNames.has(audioFn));
    });
    if (
      matchingTeachBacks.some((tb) =>
        canViewTeachBack(db, tb, email, viewerIsAdmin, now),
      )
    ) {
      return true;
    }
    return canAccessUploadViaPortfolio(db, record, email, options);
  }

  if (record.scope === "submission") {
    if (canAccessUploadViaPortfolio(db, record, email, options)) {
      return true;
    }
  }

  if (!email) return false;

  if (record.scope === "ngo") {
    return false;
  }

  if (!record.universityId) return false;
  const uni = db.universities.find((u) => u.id === record.universityId);
  if (!uni) return false;

  const isOwner = uni.ownerEmail === email;
  const isEditor =
    isOwner ||
    (uni.collabMode !== "solo" && uni.collaborators.includes(email));

  if (record.scope === "submission") {
    return isEditor;
  }

  if (record.scope === "course") {
    if (isEditor) return true;
    const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
    const view = universityView(uni, email, ownerApproved, now);
    if (!view) return false;
    if (!record.courseId) return view.enrolled;
    const course = view.courses.find((c) => c.id === record.courseId);
    if (!course?.study) return false;
    const rawCourse = uni.courses.find((c) => c.id === record.courseId);
    if (rawCourse) {
      const targetNames = new Set<string>([record.filename]);
      if (record.originalFilename) targetNames.add(record.originalFilename);
      const referencingItems = rawCourse.items.filter((item) => {
        const itemFile = extractUploadFilename(item.fileUrl);
        if (itemFile && targetNames.has(itemFile)) return true;
        const teacherAudioFile = extractUploadFilename(
          item.teacherAudio?.fileUrl,
        );
        if (teacherAudioFile && targetNames.has(teacherAudioFile)) return true;
        if (rawCourse.translations) {
          for (const tr of Object.values(rawCourse.translations)) {
            const trAudioFile = extractUploadFilename(
              tr.items?.[item.id]?.teacherAudio?.fileUrl,
            );
            if (trAudioFile && targetNames.has(trAudioFile)) return true;
          }
        }
        return false;
      });
      if (referencingItems.length > 0) {
        return referencingItems.some((item) =>
          isScheduleActive(effectiveScheduleWindow(uni, rawCourse, item), now),
        );
      }
    }
    return true;
  }

  return false;
}
