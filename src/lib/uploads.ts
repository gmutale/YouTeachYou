import type { Database, UploadRecord } from "./types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export function isAllowedUploadType(mimeType: string): boolean {
  return ALLOWED_UPLOAD_MIME_TYPES.has(mimeType.toLowerCase());
}

export function isInlineSafeMime(mimeType: string): boolean {
  const m = mimeType.toLowerCase();
  return (
    m === "application/pdf" ||
    m === "image/png" ||
    m === "image/jpeg" ||
    m === "image/webp" ||
    m === "image/gif"
  );
}

export function canAccessUpload(
  db: Database,
  record: UploadRecord | undefined,
  viewerEmail: string,
  viewerIsAdmin = false,
): boolean {
  if (!record || !viewerEmail) return false;
  const email = viewerEmail.toLowerCase();
  if (viewerIsAdmin) return true;
  if (record.ownerEmail.toLowerCase() === email) return true;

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
    const isEnrolledUni = Boolean(uni.learners?.includes(email));
    if (!record.courseId) return isEnrolledUni;
    const course = uni.courses.find((c) => c.id === record.courseId);
    if (!course) return false;
    const offer = course.visibilityOverride;
    const included =
      offer === "public" || offer === "inherit" || offer === "university";
    const separate =
      offer === "public" || offer === "inherit" || offer === "standalone";
    const direct = Boolean(course.learners?.includes(email));
    return (included && isEnrolledUni) || (separate && direct);
  }

  return false;
}
