import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getOfflineDiscussionSnapshot } from "@/lib/discussions";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const MAX_INLINE_FILE_BYTES = 2 * 1024 * 1024; // Keep phone-to-phone package compact

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const course = view?.courses.find((c) => c.id === courseId);
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!view || !course || !rawCourse || !course.study) {
    return NextResponse.json(
      { error: "Enrol or sign in to download this course." },
      { status: 403 },
    );
  }

  const omittedFiles: Array<{ fileName: string; reason: string }> = [];

  // Export only unlocked, active items so upcoming preview stubs are never packaged offline.
  const items = course.items
    .filter((item) => !item.locked)
    .map((item) => {
    let embeddedDataUrl: string | undefined;
    if (item.fileUrl?.startsWith("/api/uploads/")) {
      const fname = path.basename(decodeURIComponent(item.fileUrl));
      const fullPath = path.join(UPLOAD_DIR, fname);
      if (fs.existsSync(fullPath)) {
        const stat = fs.statSync(fullPath);
        if (stat.size <= MAX_INLINE_FILE_BYTES) {
          const b64 = fs.readFileSync(fullPath).toString("base64");
          embeddedDataUrl = `data:${item.mimeType || "application/octet-stream"};base64,${b64}`;
        } else {
          omittedFiles.push({
            fileName: item.fileName || fname,
            reason: `File is ${Math.round(stat.size / (1024 * 1024))} MB (over 2 MB inline limit)`,
          });
        }
      } else {
        omittedFiles.push({
          fileName: item.fileName || fname,
          reason: "File missing on server",
        });
      }
    }
    return {
      id: item.id,
      type: item.type,
      title: item.title,
      notes: item.notes,
      url: item.url,
      fileName: item.fileName,
      fileSize: item.fileSize,
      mimeType: item.mimeType,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      embeddedDataUrl,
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
      cert.learnerEmail.toLowerCase() === user.email.toLowerCase(),
  );

  const discussions = getOfflineDiscussionSnapshot(db, {
    universityId: uni.id,
    courseId: rawCourse.id,
    activeItemIds,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
  });

  const pkg = {
    format: "youteachyou-course-v1",
    exportedAt: new Date().toISOString(),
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
    preferredLanguage: user.preferredLanguage,
    translations: rawCourse.translations ?? {},
    quizzes,
    certificates,
    discussions,
    omittedFiles,
    items,
  };

  return NextResponse.json(pkg, {
    headers: {
      "Content-Disposition": `attachment; filename="${rawCourse.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.yty-course.json"`,
    },
  });
}
