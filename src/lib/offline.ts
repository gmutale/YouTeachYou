import type { CourseTranslation } from "./types";

export interface OfflineCourseItem {
  id: string;
  type: "lecture" | "reading" | "note" | "project";
  title: string;
  notes?: string;
  url?: string;
  fileName?: string;
  mimeType?: string;
  embeddedDataUrl?: string;
}

export interface OfflineCoursePackage {
  format: "youteachyou-course-v1";
  exportedAt: string;
  universityId: string;
  universityName: string;
  ownerName: string;
  courseId: string;
  title: string;
  department: string;
  description?: string;
  translations?: Record<string, CourseTranslation>;
  items: OfflineCourseItem[];
}

const STORAGE_KEY = "yty_offline_courses_v1";

export function loadOfflineCourses(): OfflineCoursePackage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineCourse(pkg: OfflineCoursePackage): OfflineCoursePackage[] {
  const existing = loadOfflineCourses().filter(
    (c) => !(c.universityId === pkg.universityId && c.courseId === pkg.courseId),
  );
  const next = [pkg, ...existing];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeOfflineCourse(courseId: string): OfflineCoursePackage[] {
  const next = loadOfflineCourses().filter((c) => c.courseId !== courseId);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function shareOrDownloadCoursePackage(pkg: OfflineCoursePackage) {
  const filename = `${pkg.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "course"}.yty-course.json`;
  const json = JSON.stringify(pkg);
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
      // Fall through to file download if user cancels or share fails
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
