import fs from "node:fs";
import path from "node:path";
import {
  type ItemVariantChoice,
  type PackageMode,
  pickPackageVariantForItem,
} from "./coursePackageSizes.ts";
import { getOfflineDiscussionSnapshot } from "./discussions.ts";
import {
  buildMediaInfoForFile,
  getUploadDir,
  readTranscriptVariantText,
} from "./mediaProcessing.ts";
import { formatVersionSummary } from "./mediaVariants.ts";
import type { OfflineCourseItem, OfflineCoursePackage } from "./offline.ts";
import type { CourseModule, Database, University } from "./types.ts";
import type { CourseView } from "./universities.ts";
import { canAccessUpload, extractUploadFilename } from "./uploads.ts";

export const DEFAULT_MAX_PACKAGE_INLINE_MB = 50;

export function getMaxPackageInlineBytes(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.YTY_MAX_PACKAGE_INLINE_MB;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 200) {
      return Math.round(parsed * 1024 * 1024);
    }
  }
  return DEFAULT_MAX_PACKAGE_INLINE_MB * 1024 * 1024;
}

export function parsePackageMode(raw: string | null | undefined): PackageMode {
  if (raw === "light" || raw === "full" || raw === "custom") return raw;
  return "full";
}

export function buildOfflineCoursePackage(params: {
  db: Database;
  uni: University;
  rawCourse: CourseModule;
  viewCourse: CourseView;
  viewerEmail: string;
  viewerIsAdmin?: boolean;
  preferredLanguage?: string;
  mode?: PackageMode;
  customVariants?: Record<string, ItemVariantChoice>;
  uploadDir?: string;
  env?: Record<string, string | undefined>;
  now?: Date | number;
}): OfflineCoursePackage {
  const { db, uni, rawCourse, viewCourse, viewerEmail } = params;
  const mode: PackageMode = params.mode ?? "full";
  const uploadDir = params.uploadDir ?? getUploadDir(params.env);
  const maxInlineBytes = getMaxPackageInlineBytes(params.env);
  const now = params.now ?? Date.now();

  const omittedFiles: Array<{ fileName: string; reason: string }> = [];
  const includedVariants: Record<string, ItemVariantChoice> = {};
  let totalMediaBytes = 0;

  // Export only unlocked, active items so upcoming preview stubs are never packaged offline.
  const items: OfflineCourseItem[] = viewCourse.items
    .filter((item) => !item.locked)
    .map((item) => {
      const originalName = extractUploadFilename(item.fileUrl);
      const media = item.fileUrl
        ? buildMediaInfoForFile(db, item.fileUrl, {
            uploadDir,
            itemTranscript: item.transcript,
            fallbackMimeType: item.mimeType,
            fallbackSize: item.fileSize,
          })
        : undefined;

      const transcriptText =
        item.transcript?.trim() ||
        media?.transcriptText ||
        (originalName
          ? readTranscriptVariantText(db, uploadDir, originalName)
          : undefined);

      let embeddedDataUrl: string | undefined;
      let selectedVariant: ItemVariantChoice | undefined;
      let variantLabel: string | undefined;
      let fileSize = item.fileSize;
      let mimeType = item.mimeType;

      if (media && media.versions.length > 0) {
        const customChoice = params.customVariants?.[item.id];
        const pick = pickPackageVariantForItem(
          media.versions,
          media.mediaCategory,
          mode,
          customChoice,
        );
        selectedVariant = pick.choice;
        includedVariants[item.id] = pick.choice;

        if (pick.option && pick.choice !== "none") {
          const chosenRecord = db.uploads?.[pick.option.filename];
          const allowed =
            !chosenRecord ||
            canAccessUpload(
              db,
              chosenRecord,
              viewerEmail,
              Boolean(params.viewerIsAdmin),
              now,
            );

          if (!allowed) {
            omittedFiles.push({
              fileName: item.fileName || pick.option.filename,
              reason: "Not authorised to access this file",
            });
          } else {
            const fullPath = path.join(uploadDir, pick.option.filename);
            if (fs.existsSync(fullPath)) {
              const stat = fs.statSync(fullPath);
              variantLabel = formatVersionSummary(
                pick.option.variant,
                media.mediaCategory,
                stat.size,
              );
              fileSize = stat.size;
              mimeType = pick.option.mimeType;

              if (stat.size <= maxInlineBytes) {
                const b64 = fs.readFileSync(fullPath).toString("base64");
                embeddedDataUrl = `data:${pick.option.mimeType || "application/octet-stream"};base64,${b64}`;
                totalMediaBytes += stat.size;
              } else {
                const maxMb = Math.round(maxInlineBytes / (1024 * 1024));
                omittedFiles.push({
                  fileName: item.fileName || pick.option.filename,
                  reason: `File is ${(stat.size / (1024 * 1024)).toFixed(1)} MB (over ${maxMb} MB inline limit)`,
                });
              }
            } else {
              omittedFiles.push({
                fileName: item.fileName || pick.option.filename,
                reason: "File missing on server",
              });
            }
          }
        }
      }

      return {
        id: item.id,
        type: item.type,
        title: item.title,
        notes: item.notes,
        ...(transcriptText ? { transcript: transcriptText } : {}),
        url: item.url,
        fileName: item.fileName,
        fileSize,
        mimeType,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        embeddedDataUrl,
        ...(selectedVariant ? { selectedVariant } : {}),
        ...(variantLabel ? { variantLabel } : {}),
        ...(media?.versions.length
          ? {
              availableVariantsSummary: media.versions.map((v) => ({
                variant: v.variant,
                label: v.label,
                size: v.size,
              })),
            }
          : {}),
      };
    });

  const activeItemIds = new Set(items.map((i) => i.id));
  const quizzes = (db.quizzes ?? []).filter(
    (q) =>
      q.universityId === uni.id &&
      q.courseId === rawCourse.id &&
      (!q.itemId || activeItemIds.has(q.itemId)),
  );

  const certificates = (db.certificates ?? []).filter(
    (cert) =>
      cert.universityId === uni.id &&
      cert.courseId === rawCourse.id &&
      cert.learnerEmail.toLowerCase() === viewerEmail.toLowerCase(),
  );

  const discussions = getOfflineDiscussionSnapshot(db, {
    universityId: uni.id,
    courseId: rawCourse.id,
    activeItemIds,
    viewerEmail,
    viewerIsAdmin: Boolean(params.viewerIsAdmin),
  });

  return {
    format: "youteachyou-course-v1",
    exportedAt: new Date(now).toISOString(),
    packageMode: mode,
    includedVariants,
    totalMediaBytes,
    universityId: uni.id,
    universityName: uni.name,
    universityLogoUrl: uni.logoUrl,
    universityBrandPrimary: uni.brandPrimary,
    universityBrandAccent: uni.brandAccent,
    universityStartsAt: uni.startsAt,
    universityEndsAt: uni.endsAt,
    ownerName: uni.ownerName,
    courseId: rawCourse.id,
    title: rawCourse.title,
    department: rawCourse.department,
    description: rawCourse.description,
    startsAt: rawCourse.startsAt,
    endsAt: rawCourse.endsAt,
    preferredLanguage: params.preferredLanguage,
    translations: rawCourse.translations ?? {},
    quizzes,
    certificates,
    discussions,
    omittedFiles,
    items,
  };
}
