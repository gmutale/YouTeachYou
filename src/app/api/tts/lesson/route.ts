import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { isEnhancedTtsConfigured } from "@/lib/tts/config";
import {
  checkEnhancedAudioPass,
  getLessonTtsStatus,
  resolveOrGenerateLessonAudio,
  verifyLessonReadAccess,
} from "@/lib/tts/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const url = new URL(req.url);
  const universityId = url.searchParams.get("universityId")?.trim() || "";
  const courseId = url.searchParams.get("courseId")?.trim() || "";
  const itemId = url.searchParams.get("itemId")?.trim() || "";
  const languageKey = url.searchParams.get("language")?.trim() || "default";

  if (!universityId || !courseId || !itemId) {
    return NextResponse.json(
      { error: "universityId, courseId, and itemId are required." },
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
            ? "Your Enhanced Voice Pass has ended. Read-aloud has switched back to your device voice."
            : "An active Enhanced Voice Pass is required to use enhanced audio.",
        code:
          passStatus.reason === "expired"
            ? "TTS_PASS_EXPIRED"
            : "TTS_PASS_REQUIRED",
        fallbackToDevice: true,
      },
      { status: 403 },
    );
  }

  const access = verifyLessonReadAccess(db, {
    universityId,
    courseId,
    itemId,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
  });
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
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

  const status = getLessonTtsStatus(db, {
    universityId,
    courseId,
    itemId,
    languageKey,
  });
  return NextResponse.json(
    { lesson: status },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      {
        error: "Sign in with an active Enhanced Voice Pass to use the enhanced voice.",
        code: "TTS_PASS_REQUIRED",
        fallbackToDevice: true,
      },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    itemId?: string;
    languageKey?: string;
    language?: string;
    voiceId?: string;
    regenerate?: boolean;
  } | null;

  const universityId = body?.universityId?.trim() || "";
  const courseId = body?.courseId?.trim() || "";
  const itemId = body?.itemId?.trim() || "";
  if (!universityId || !courseId || !itemId) {
    return NextResponse.json(
      {
        error: "universityId, courseId, and itemId are required.",
        code: "TTS_INVALID_REQUEST",
        fallbackToDevice: true,
      },
      { status: 400 },
    );
  }

  const db = readDb();
  const result = await resolveOrGenerateLessonAudio(db, {
    universityId,
    courseId,
    itemId,
    languageKey: body?.languageKey ?? body?.language ?? "default",
    voiceId: typeof body?.voiceId === "string" ? body.voiceId : undefined,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
    regenerate: Boolean(body?.regenerate),
  });

  // Always persist updated cache, staleness flags, or usage/error logs
  writeDb(db);

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
        fallbackToDevice: true,
        ...(result.lessonStatus ? { lesson: result.lessonStatus } : {}),
        ...(result.usage ? { usage: result.usage } : {}),
      },
      { status: result.httpStatus },
    );
  }

  return NextResponse.json(
    {
      cached: result.cached,
      lesson: result.status,
      usage: result.usage,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
