import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { isEnhancedTtsConfigured } from "@/lib/tts/config";
import {
  checkEnhancedAudioPass,
  generateCourseEnhancedAudio,
  getCourseTtsStatus,
  syncCourseTtsAudioStaleness,
} from "@/lib/tts/service";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const url = new URL(req.url);
  const universityId = url.searchParams.get("universityId")?.trim() || "";
  const courseId = url.searchParams.get("courseId")?.trim() || "";
  const languageKey = url.searchParams.get("language")?.trim() || "default";

  if (!universityId || !courseId) {
    return NextResponse.json(
      { error: "universityId and courseId are required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const passStatus = checkEnhancedAudioPass(db, user.email);
  if (!passStatus.active) {
    return NextResponse.json(
      {
        error:
          passStatus.reason === "expired"
            ? "Your Enhanced Voice Pass has ended."
            : "An active Enhanced Voice Pass is required to view or manage enhanced audio.",
        code:
          passStatus.reason === "expired"
            ? "TTS_PASS_EXPIRED"
            : "TTS_PASS_REQUIRED",
        fallbackToDevice: true,
      },
      { status: 403 },
    );
  }

  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const course = view?.courses.find((c) => c.id === courseId);
  if (!view || !course || (!view.editor && !course.study && !user.isAdmin)) {
    return NextResponse.json(
      { error: "You do not have access to this course." },
      { status: 403 },
    );
  }

  if (!isEnhancedTtsConfigured()) {
    return NextResponse.json(
      {
        error: "Enhanced voice is not configured on this server.",
        code: "TTS_NOT_CONFIGURED",
        fallbackToDevice: true,
      },
      { status: 503 },
    );
  }

  const marked = syncCourseTtsAudioStaleness(db, universityId, courseId);
  if (marked > 0) writeDb(db);

  const summary = getCourseTtsStatus(db, {
    universityId,
    courseId,
    languageKey,
  });

  return NextResponse.json(
    { course: summary },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      {
        error: "Sign in with an active Enhanced Voice Pass to make enhanced audio.",
        code: "TTS_PASS_REQUIRED",
        fallbackToDevice: true,
      },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    languageKey?: string;
    language?: string;
    voiceId?: string;
    estimateOnly?: boolean;
  } | null;

  const universityId = body?.universityId?.trim() || "";
  const courseId = body?.courseId?.trim() || "";
  if (!universityId || !courseId) {
    return NextResponse.json(
      { error: "universityId and courseId are required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const result = await generateCourseEnhancedAudio(db, {
    universityId,
    courseId,
    languageKey: body?.languageKey ?? body?.language ?? "default",
    voiceId: typeof body?.voiceId === "string" ? body.voiceId : undefined,
    actorEmail: user.email,
    actorIsAdmin: user.isAdmin,
    estimateOnly: Boolean(body?.estimateOnly),
  });

  writeDb(db);

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
        fallbackToDevice: true,
        ...(result.usage ? { usage: result.usage } : {}),
      },
      { status: result.httpStatus },
    );
  }

  return NextResponse.json(
    {
      estimateOnly: result.estimateOnly,
      course: result.summary,
      generatedCount: result.generatedCount,
      cachedCount: result.cachedCount,
      skippedCount: result.skippedCount,
      failedCount: result.failedCount,
      failures: result.failures,
      usage: result.usage,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
