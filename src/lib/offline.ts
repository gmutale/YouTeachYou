import { idbDelete, idbGetAll, idbPut } from "./idb.ts";
import type { CourseTranslation } from "./types";

export interface OfflineCourseItem {
  id: string;
  type: "lecture" | "reading" | "note" | "project";
  title: string;
  notes?: string;
  url?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  embeddedDataUrl?: string;
}

export interface OfflineCoursePackage {
  format: "youteachyou-course-v1";
  storageKey?: string;
  ownerEmail?: string;
  exportedAt: string;
  universityId: string;
  universityName: string;
  ownerName: string;
  courseId: string;
  title: string;
  department: string;
  description?: string;
  preferredLanguage?: string;
  translations?: Record<string, CourseTranslation>;
  omittedFiles?: Array<{ fileName: string; reason: string }>;
  items: OfflineCourseItem[];
}

export function courseStorageKey(
  ownerEmail: string,
  universityId: string,
  courseId: string,
) {
  return `${ownerEmail.toLowerCase()}::${universityId}::${courseId}`;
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

export async function loadOfflineCourses(
  ownerEmail: string,
): Promise<OfflineCoursePackage[]> {
  if (!ownerEmail) return [];
  const norm = ownerEmail.toLowerCase();
  const all = await idbGetAll<OfflineCoursePackage>("courses");
  return all
    .filter((c) => c.ownerEmail?.toLowerCase() === norm)
    .sort((a, b) => b.exportedAt.localeCompare(a.exportedAt));
}

export async function saveOfflineCourse(
  pkg: OfflineCoursePackage,
  ownerEmail: string,
): Promise<OfflineCoursePackage[]> {
  const norm = ownerEmail.toLowerCase();
  const entry: OfflineCoursePackage = {
    ...pkg,
    ownerEmail: norm,
    storageKey: courseStorageKey(norm, pkg.universityId, pkg.courseId),
  };
  await idbPut("courses", entry);
  return loadOfflineCourses(norm);
}

export async function removeOfflineCourse(
  ownerEmail: string,
  universityId: string,
  courseId: string,
): Promise<OfflineCoursePackage[]> {
  const norm = ownerEmail.toLowerCase();
  await idbDelete("courses", courseStorageKey(norm, universityId, courseId));
  return loadOfflineCourses(norm);
}

export async function shareOrDownloadCoursePackage(pkg: OfflineCoursePackage) {
  const cleanPkg: OfflineCoursePackage = {
    ...pkg,
    storageKey: undefined,
    ownerEmail: undefined,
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
