import { NextResponse } from "next/server";
import {
  buildOfflineCoursePackage,
  parsePackageMode,
} from "@/lib/coursePackageServer";
import {
  calculateCoursePackageSizes,
  type ItemVariantChoice,
} from "@/lib/coursePackageSizes";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { listFreshCourseEnhancedAudio } from "@/lib/tts/service";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

const VALID_VARIANT_CHOICES = new Set<ItemVariantChoice>([
  "original",
  "light-video",
  "audio-only",
  "light-image",
  "light-audio",
  "transcript",
  "none",
]);

function parseCustomVariants(
  raw: string | null,
): Record<string, ItemVariantChoice> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const clean: Record<string, ItemVariantChoice> = {};
    for (const [itemId, val] of Object.entries(parsed)) {
      if (
        typeof val === "string" &&
        VALID_VARIANT_CHOICES.has(val as ItemVariantChoice)
      ) {
        clean[itemId] = val as ItemVariantChoice;
      }
    }
    return clean;
  } catch {
    return undefined;
  }
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const baseView = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const view = attachMediaVariantsToUniversityView(baseView, db);
  const course = view?.courses.find((c) => c.id === courseId);
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!view || !course || !rawCourse || !course.study) {
    return NextResponse.json(
      { error: "Enrol or sign in to download this course." },
      { status: 403 },
    );
  }

  const url = new URL(req.url);
  if (url.searchParams.get("summary") === "1") {
    const unlockedIds = new Set(
      course.items.filter((i) => !i.locked).map((i) => i.id),
    );
    const enhancedAudioRecords = user.voicePassActive
      ? listFreshCourseEnhancedAudio(db, {
          universityId: uni.id,
          courseId: rawCourse.id,
          activeItemIds: unlockedIds,
        })
      : [];
    const summary = calculateCoursePackageSizes(course.items, db.uploads, {
      enhancedAudioRecords,
    });
    return NextResponse.json(
      { summary },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const mode = parsePackageMode(url.searchParams.get("mode"));
  const customVariants = parseCustomVariants(url.searchParams.get("variants"));
  const includeEnhancedAudio =
    url.searchParams.get("includeEnhancedAudio") === "1" ||
    url.searchParams.get("includeEnhancedAudio") === "true";

  const pkg = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse,
    viewCourse: course,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
    preferredLanguage: user.preferredLanguage,
    mode,
    includeEnhancedAudio,
    customVariants,
  });

  const slug =
    rawCourse.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "course";
  const suffix = mode === "light" ? "-light" : mode === "custom" ? "-custom" : "";

  return NextResponse.json(pkg, {
    headers: {
      "Content-Disposition": `attachment; filename="${slug}${suffix}.yty-course.json"`,
    },
  });
}
