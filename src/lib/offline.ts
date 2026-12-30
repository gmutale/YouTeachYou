import { idbDelete, idbGetAll, idbPut } from "./idb.ts";
import {
  decryptJsonPayload,
  type EncryptedEnvelope,
  encryptJsonPayload,
  getUnlockedOfflineKey,
  isEncryptedEnvelope,
} from "./offlineAuth.ts";
import type {
  BrandFontId,
  Certificate,
  CourseTranslation,
  MediaVariantKind,
  OfflineDiscussionPost,
  OfflineStudyCircle,
  OfflineTeachBack,
  Quiz,
  TtsSentenceTiming,
  UniversityFooterLink,
} from "./types";

export type OfflinePackageMode = "light" | "full" | "custom";
export type OfflineItemVariantChoice = MediaVariantKind | "none";

export interface OfflineTeacherAudio {
  dataUrl: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
}

export interface OfflineEnhancedAudio {
  dataUrl: string;
  mimeType: string;
  size: number;
  provider: string;
  voiceId: string;
  voiceName?: string;
  languageTag: string;
  textHash: string;
  durationSeconds?: number;
  sentenceTimings?: TtsSentenceTiming[];
}

export interface OfflineCourseItem {
  id: string;
  type: "lecture" | "reading" | "note" | "project";
  title: string;
  notes?: string;
  transcript?: string;
  url?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  startsAt?: string;
  endsAt?: string;
  embeddedDataUrl?: string;
  selectedVariant?: OfflineItemVariantChoice;
  variantLabel?: string;
  availableVariantsSummary?: Array<{
    variant: MediaVariantKind;
    label: string;
    size: number;
  }>;
  teacherAudio?: OfflineTeacherAudio;
  teacherAudioByLang?: Record<string, OfflineTeacherAudio>;
  enhancedAudio?: OfflineEnhancedAudio;
  enhancedAudioByLang?: Record<string, OfflineEnhancedAudio>;
  teachBackTask?: { enabled: boolean; prompt?: string };
}

export interface OfflineCoursePackage {
  format: "youteachyou-course-v1";
  storageKey?: string;
  ownerEmail?: string;
  exportedAt: string;
  packageMode?: OfflinePackageMode;
  includesEnhancedAudio?: boolean;
  includedVariants?: Record<string, OfflineItemVariantChoice>;
  totalMediaBytes?: number;
  universityId: string;
  universityName: string;
  universityLogoUrl?: string;
  universityLogoDataUrl?: string;
  universityIconUrl?: string;
  universityIconDataUrl?: string;
  universityBrandPrimary?: string;
  universityBrandAccent?: string;
  universityBrandFont?: BrandFontId;
  universityFooterText?: string;
  universityFooterLinks?: UniversityFooterLink[];
  universityStartsAt?: string;
  universityEndsAt?: string;
  ownerName: string;
  courseId: string;
  title: string;
  department: string;
  language?: string;
  description?: string;
  startsAt?: string;
  endsAt?: string;
  preferredLanguage?: string;
  translations?: Record<string, CourseTranslation>;
  quizzes?: Quiz[];
  certificates?: Certificate[];
  discussions?: Record<string, OfflineDiscussionPost[]>;
  teachBacks?: Record<string, OfflineTeachBack[]>;
  studyCircles?: OfflineStudyCircle[];
  omittedFiles?: Array<{ fileName: string; reason: string }>;
  items: OfflineCourseItem[];
}

export interface EncryptedCourseRecord extends EncryptedEnvelope {
  storageKey: string;
  ownerEmail: string;
}

export interface OfflineCoursesLoadResult {
  courses: OfflineCoursePackage[];
  unreadableCount: number;
  unreadableKeys: string[];
}

export function courseStorageKey(
  ownerEmail: string,
  universityId: string,
  courseId: string,
) {
  return `${ownerEmail.toLowerCase()}::${universityId}::${courseId}`;
}

export function parseCourseStorageKey(storageKey: string): {
  ownerEmail?: string;
  universityId?: string;
  courseId?: string;
} {
  const parts = storageKey.split("::");
  if (parts.length < 3) return {};
  return {
    ownerEmail: parts[0] || undefined,
    universityId: parts[1] || undefined,
    courseId: parts.slice(2).join("::") || undefined,
  };
}

export function estimatePackageBytes(pkg: OfflineCoursePackage): number {
  try {
    return new Blob([JSON.stringify(pkg)]).size;
  } catch {
    return JSON.stringify(pkg).length;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function loadOfflineCoursesWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineCoursesLoadResult> {
  if (!ownerEmail) {
    return { courses: [], unreadableCount: 0, unreadableKeys: [] };
  }
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    return { courses: [], unreadableCount: 0, unreadableKeys: [] };
  }

  const all = await idbGetAll<EncryptedCourseRecord>("courses");
  const mine = all.filter((c) => c.ownerEmail?.toLowerCase() === norm);
  const decrypted: OfflineCoursePackage[] = [];
  const unreadableKeys: string[] = [];

  for (const record of mine) {
    const storageKey = record.storageKey;
    if (!isEncryptedEnvelope(record)) {
      unreadableKeys.push(storageKey);
      continue;
    }
    try {
      const pkg = await decryptJsonPayload<OfflineCoursePackage>(
        activeKey,
        record,
      );
      decrypted.push({
        ...pkg,
        ownerEmail: norm,
        storageKey,
      });
    } catch {
      // Wrong key or tampered ciphertext — count and report instead of skipping silently
      unreadableKeys.push(storageKey);
    }
  }

  return {
    courses: decrypted.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt)),
    unreadableCount: unreadableKeys.length,
    unreadableKeys,
  };
}

export async function loadOfflineCourses(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineCoursePackage[]> {
  const result = await loadOfflineCoursesWithReport(ownerEmail, key);
  return result.courses;
}

export async function saveOfflineCourse(
  pkg: OfflineCoursePackage,
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineCoursePackage[]> {
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving courses offline.",
    );
  }
  const storageKey = courseStorageKey(norm, pkg.universityId, pkg.courseId);
  const cleanPayload: OfflineCoursePackage = {
    ...pkg,
    ownerEmail: norm,
    storageKey,
  };
  const envelope = await encryptJsonPayload(activeKey, cleanPayload);
  const stored: EncryptedCourseRecord = {
    storageKey,
    ownerEmail: norm,
    ...envelope,
  };
  await idbPut("courses", stored);
  return loadOfflineCourses(norm, activeKey);
}

export async function removeOfflineCourse(
  ownerEmail: string,
  universityId: string,
  courseId: string,
  key?: CryptoKey,
): Promise<OfflineCoursePackage[]> {
  const norm = ownerEmail.toLowerCase();
  await idbDelete("courses", courseStorageKey(norm, universityId, courseId));
  return loadOfflineCourses(norm, key);
}

export async function shareOrDownloadCoursePackage(pkg: OfflineCoursePackage) {
  const cleanPkg: OfflineCoursePackage = {
    ...pkg,
    storageKey: undefined,
    ownerEmail: undefined,
    certificates: undefined,
    studyCircles: undefined,
    teachBacks: undefined,
  };
  const filename = `${pkg.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "course"}.yty-course.json`;
  const json = JSON.stringify(cleanPkg);
  const blob = new Blob([json], { type: "application/json" });
  const file = new File([blob], filename, { type: "application/json" });

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: pkg.title,
        text: `Offline course package: ${pkg.title}`,
        files: [file],
      });
      return "shared";
    } catch {
      // Fall through to file download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
