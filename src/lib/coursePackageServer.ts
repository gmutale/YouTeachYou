import fs from "node:fs";
import path from "node:path";
import {
  type ItemVariantChoice,
  type PackageMode,
  pickPackageVariantForItem,
} from "./coursePackageSizes.ts";
import { getOfflineDiscussionSnapshot } from "./discussions.ts";
import { getOfflineStudyCirclesSnapshot } from "./studyCircles.ts";
import { getOfflineTeachBackSnapshot } from "./teachBacks.ts";
import { hydrateCertificateTeachBacks } from "./certificates.ts";
import {
  buildMediaInfoForFile,
  getUploadDir,
  readTranscriptVariantText,
} from "./mediaProcessing.ts";
import { formatVersionSummary } from "./mediaVariants.ts";
import type {
  OfflineCourseItem,
  OfflineCoursePackage,
  OfflineEnhancedAudio,
  OfflineTeacherAudio,
} from "./offline.ts";
import { listFreshCourseEnhancedAudio } from "./tts/service.ts";
import type {
  CourseModule,
  Database,
  TeacherAudioRecording,
  TtsAudioRecord,
  University,
} from "./types.ts";
import type { CourseView } from "./universities.ts";
import { canAccessUpload, extractUploadFilename } from "./uploads.ts";
import { hasPass, hasUniversityPass } from "./vetting.ts";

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
  includeEnhancedAudio?: boolean;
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
  const viewerHasPass =
    Boolean(params.viewerIsAdmin) ||
    hasPass(db, viewerEmail, "voice", now);
  const includeEnhancedAudio = Boolean(
    params.includeEnhancedAudio && viewerHasPass,
  );

  const omittedFiles: Array<{ fileName: string; reason: string }> = [];
  const includedVariants: Record<string, ItemVariantChoice> = {};
  let totalMediaBytes = 0;

  const unlockedItemIds = new Set(
    viewCourse.items.filter((i) => !i.locked).map((i) => i.id),
  );
  const freshEnhancedByItem = new Map<string, TtsAudioRecord[]>();
  if (includeEnhancedAudio) {
    const freshRecords = listFreshCourseEnhancedAudio(db, {
      universityId: uni.id,
      courseId: rawCourse.id,
      activeItemIds: unlockedItemIds,
      uploadDir,
      env: params.env,
      now,
    });
    for (const rec of freshRecords) {
      const list = freshEnhancedByItem.get(rec.itemId) ?? [];
      list.push(rec);
      freshEnhancedByItem.set(rec.itemId, list);
    }
  }

  const embedEnhancedAudio = (
    rec: TtsAudioRecord,
  ): OfflineEnhancedAudio | undefined => {
    const uploadRecord = db.uploads?.[rec.uploadFilename];
    if (
      !uploadRecord ||
      !canAccessUpload(
        db,
        uploadRecord,
        viewerEmail,
        Boolean(params.viewerIsAdmin),
        now,
      )
    ) {
      return undefined;
    }
    const fullPath = path.join(uploadDir, rec.uploadFilename);
    if (!fs.existsSync(fullPath)) return undefined;
    const stat = fs.statSync(fullPath);
    if (stat.size > maxInlineBytes) {
      const maxMb = Math.round(maxInlineBytes / (1024 * 1024));
      omittedFiles.push({
        fileName: rec.uploadFilename,
        reason: `Enhanced audio is ${(stat.size / (1024 * 1024)).toFixed(1)} MB (over ${maxMb} MB inline limit)`,
      });
      return undefined;
    }
    const mime = rec.mimeType || "audio/mpeg";
    const b64 = fs.readFileSync(fullPath).toString("base64");
    totalMediaBytes += stat.size;
    return {
      dataUrl: `data:${mime};base64,${b64}`,
      mimeType: mime,
      size: stat.size,
      provider: rec.provider,
      voiceId: rec.voiceId,
      voiceName: rec.voiceName,
      languageTag: rec.languageTag,
      textHash: rec.textHash,
      durationSeconds: rec.durationSeconds,
      sentenceTimings: rec.sentenceTimings,
    };
  };

  const embedTeacherAudio = (
    recording: TeacherAudioRecording | undefined,
  ): OfflineTeacherAudio | undefined => {
    if (!recording?.fileUrl) return undefined;
    const origName = extractUploadFilename(recording.fileUrl);
    if (!origName) return undefined;
    const origRecord = db.uploads?.[origName];
    // Pick light-audio variant in light mode when available
    let targetName = origName;
    let targetRecord = origRecord;
    if (mode === "light" && origRecord?.variants?.["light-audio"]) {
      const lightName = origRecord.variants["light-audio"];
      const lightRec = db.uploads?.[lightName];
      if (lightRec && fs.existsSync(path.join(uploadDir, lightName))) {
        targetName = lightName;
        targetRecord = lightRec;
      }
    }
    const allowed =
      !targetRecord ||
      canAccessUpload(
        db,
        targetRecord,
        viewerEmail,
        Boolean(params.viewerIsAdmin),
        now,
      );
    if (!allowed) {
      omittedFiles.push({
        fileName: recording.fileName || targetName,
        reason: "Not authorised to access teacher recording",
      });
      return undefined;
    }
    const fullPath = path.join(uploadDir, targetName);
    if (!fs.existsSync(fullPath)) {
      omittedFiles.push({
        fileName: recording.fileName || targetName,
        reason: "Teacher recording missing on server",
      });
      return undefined;
    }
    const stat = fs.statSync(fullPath);
    if (stat.size > maxInlineBytes) {
      const maxMb = Math.round(maxInlineBytes / (1024 * 1024));
      omittedFiles.push({
        fileName: recording.fileName || targetName,
        reason: `Teacher recording is ${(stat.size / (1024 * 1024)).toFixed(1)} MB (over ${maxMb} MB inline limit)`,
      });
      return undefined;
    }
    const mime = targetRecord?.mimeType || recording.mimeType || "audio/mpeg";
    const b64 = fs.readFileSync(fullPath).toString("base64");
    totalMediaBytes += stat.size;
    return {
      dataUrl: `data:${mime};base64,${b64}`,
      fileName: recording.fileName || targetName,
      mimeType: mime,
      size: stat.size,
    };
  };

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

      const embeddedTeacherAudio = embedTeacherAudio(item.teacherAudio);
      const teacherAudioByLang: Record<string, OfflineTeacherAudio> = {};
      if (rawCourse.translations) {
        for (const [langKey, tr] of Object.entries(rawCourse.translations)) {
          const trAudio = tr.items?.[item.id]?.teacherAudio;
          const embedded = embedTeacherAudio(trAudio);
          if (embedded) {
            teacherAudioByLang[langKey] = embedded;
          }
        }
      }

      let embeddedEnhancedAudio: OfflineEnhancedAudio | undefined;
      const enhancedAudioByLang: Record<string, OfflineEnhancedAudio> = {};
      if (includeEnhancedAudio) {
        for (const rec of freshEnhancedByItem.get(item.id) ?? []) {
          const embedded = embedEnhancedAudio(rec);
          if (!embedded) continue;
          if (rec.languageKey === "default") {
            embeddedEnhancedAudio = embedded;
          } else {
            enhancedAudioByLang[rec.languageKey] = embedded;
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
        ...(embeddedTeacherAudio ? { teacherAudio: embeddedTeacherAudio } : {}),
        ...(Object.keys(teacherAudioByLang).length > 0
          ? { teacherAudioByLang }
          : {}),
        ...(embeddedEnhancedAudio
          ? { enhancedAudio: embeddedEnhancedAudio }
          : {}),
        ...(Object.keys(enhancedAudioByLang).length > 0
          ? { enhancedAudioByLang }
          : {}),
        ...(item.teachBackTask?.enabled
          ? { teachBackTask: { ...item.teachBackTask } }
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

  const certificates = (db.certificates ?? [])
    .filter(
      (cert) =>
        cert.universityId === uni.id &&
        cert.courseId === rawCourse.id &&
        cert.learnerEmail.toLowerCase() === viewerEmail.toLowerCase(),
    )
    .map((cert) => hydrateCertificateTeachBacks(db, cert));

  const discussions = getOfflineDiscussionSnapshot(db, {
    universityId: uni.id,
    courseId: rawCourse.id,
    activeItemIds,
    viewerEmail,
    viewerIsAdmin: Boolean(params.viewerIsAdmin),
  });

  const teachBacks = getOfflineTeachBackSnapshot(db, {
    universityId: uni.id,
    courseId: rawCourse.id,
    activeItemIds,
    viewerEmail,
    viewerIsAdmin: Boolean(params.viewerIsAdmin),
    uploadDir,
    maxInlineBytes,
    now,
  });

  const studyCircles = getOfflineStudyCirclesSnapshot(db, {
    universityId: uni.id,
    courseId: rawCourse.id,
    viewerEmail,
    viewerIsAdmin: Boolean(params.viewerIsAdmin),
    now,
  });

  const brandingActive = hasUniversityPass(db, uni.id, "branding", now);
  const inlineSmallBrandImage = (url: string | undefined): string | undefined => {
    if (!url) return undefined;
    const filename = extractUploadFilename(url);
    if (!filename) return undefined;
    const rec = db.uploads?.[filename];
    const fullPath = path.join(uploadDir, filename);
    if (!fs.existsSync(fullPath)) return undefined;
    const stat = fs.statSync(fullPath);
    if (stat.size > 512 * 1024) return undefined;
    const mime = rec?.mimeType || "image/png";
    const b64 = fs.readFileSync(fullPath).toString("base64");
    return `data:${mime};base64,${b64}`;
  };
  const universityLogoDataUrl = brandingActive
    ? inlineSmallBrandImage(uni.logoUrl)
    : undefined;
  const universityIconDataUrl = brandingActive
    ? inlineSmallBrandImage(uni.iconUrl)
    : undefined;

  return {
    format: "youteachyou-course-v1",
    exportedAt: new Date(now).toISOString(),
    packageMode: mode,
    ...(includeEnhancedAudio ? { includesEnhancedAudio: true } : {}),
    includedVariants,
    totalMediaBytes,
    universityId: uni.id,
    universityName: uni.name,
    ...(brandingActive
      ? {
          universityLogoUrl: uni.logoUrl,
          ...(universityLogoDataUrl ? { universityLogoDataUrl } : {}),
          universityIconUrl: uni.iconUrl,
          ...(universityIconDataUrl ? { universityIconDataUrl } : {}),
          universityBrandPrimary: uni.brandPrimary,
          universityBrandAccent: uni.brandAccent,
          ...(uni.brandFont ? { universityBrandFont: uni.brandFont } : {}),
          ...(uni.footerText ? { universityFooterText: uni.footerText } : {}),
          ...(uni.footerLinks && uni.footerLinks.length > 0
            ? { universityFooterLinks: uni.footerLinks }
            : {}),
        }
      : {}),
    universityStartsAt: uni.startsAt,
    universityEndsAt: uni.endsAt,
    ownerName: uni.ownerName,
    courseId: rawCourse.id,
    title: rawCourse.title,
    department: rawCourse.department,
    ...(rawCourse.language ? { language: rawCourse.language } : {}),
    description: rawCourse.description,
    startsAt: rawCourse.startsAt,
    endsAt: rawCourse.endsAt,
    preferredLanguage: params.preferredLanguage,
    translations: rawCourse.translations ?? {},
    quizzes,
    certificates,
    discussions,
    ...(Object.keys(teachBacks).length > 0 ? { teachBacks } : {}),
    ...(studyCircles.length > 0 ? { studyCircles } : {}),
    omittedFiles,
    items,
  };
}
