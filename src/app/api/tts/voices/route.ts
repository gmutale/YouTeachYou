import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { isEnhancedTtsConfigured } from "@/lib/tts/config";
import {
  checkEnhancedAudioPass,
  listProviderVoices,
} from "@/lib/tts/service";
import { TtsProviderError } from "@/lib/tts/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in with an active Enhanced Voice Pass to browse enhanced voices." },
      { status: 401 },
    );
  }

  const db = readDb();
  const passStatus = checkEnhancedAudioPass(db, user.email);
  if (!passStatus.active) {
    return NextResponse.json(
      {
        error:
          passStatus.reason === "expired"
            ? "Your Enhanced Voice Pass has ended. Renew your Enhanced Voice Pass to use enhanced voices."
            : "An active Enhanced Voice Pass is required to use enhanced voices.",
        code:
          passStatus.reason === "expired"
            ? "TTS_PASS_EXPIRED"
            : "TTS_PASS_REQUIRED",
        fallbackToDevice: true,
      },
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

  const language =
    new URL(req.url).searchParams.get("language")?.trim() || undefined;

  try {
    const result = await listProviderVoices({ languageTag: language });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof TtsProviderError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          fallbackToDevice: true,
        },
        { status: err.status },
      );
    }
    return NextResponse.json(
      {
        error: "Could not load enhanced voices right now.",
        code: "TTS_PROVIDER_UNAVAILABLE",
        fallbackToDevice: true,
      },
      { status: 502 },
    );
  }
}
