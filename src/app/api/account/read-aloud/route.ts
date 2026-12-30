import { NextResponse } from "next/server";
import { normalizeLanguageTag, normalizeReadAloudSpeed } from "@/lib/readAloud";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import { studentIdentifier } from "@/lib/students";
import { isEnhancedTtsConfigured } from "@/lib/tts/config";
import { checkEnhancedAudioPass } from "@/lib/tts/service";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json(
    {
      readAloudSpeed: user.readAloudSpeed ?? 1,
      readAloudVoices: user.readAloudVoices ?? {},
      readAloudEnhanced: user.readAloudEnhanced,
      readAloudEnhancedVoices: user.readAloudEnhancedVoices ?? {},
      enhancedAudioAvailable: user.enhancedAudioAvailable,
      hasPass: user.voicePassActive,
      passReason: user.voicePassReason,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    speed?: unknown;
    language?: unknown;
    voiceURI?: unknown;
    enhancedVoiceEnabled?: unknown;
    enhancedLanguage?: unknown;
    enhancedVoiceId?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);
  const passStatus = checkEnhancedAudioPass(db, user.email);
  const enhancedAvailable = isEnhancedTtsConfigured();

  if (body.speed !== undefined) {
    const speed = normalizeReadAloudSpeed(body.speed);
    prefs.readAloudSpeed = speed === 1 ? undefined : speed;
  }

  if (typeof body.language === "string" && body.language.trim()) {
    const langKey = normalizeLanguageTag(body.language).toLowerCase();
    const voiceURI =
      typeof body.voiceURI === "string" ? body.voiceURI.trim().slice(0, 200) : "";
    prefs.readAloudVoices ??= {};
    if (voiceURI) {
      prefs.readAloudVoices[langKey] = voiceURI;
    } else {
      delete prefs.readAloudVoices[langKey];
    }
  }

  if (body.enhancedVoiceEnabled !== undefined) {
    const wantsOn = body.enhancedVoiceEnabled === true;
    if (wantsOn) {
      if (!enhancedAvailable) {
        return NextResponse.json(
          {
            error: "Enhanced voice is not configured on this server.",
            code: "TTS_NOT_CONFIGURED",
            readAloudEnhanced: false,
          },
          { status: 503 },
        );
      }
      if (!passStatus.active) {
        prefs.readAloudEnhanced = false;
        if (db.accounts?.[user.email]) {
          db.accounts[user.email].readAloudEnhanced = false;
        }
        writeDb(db);
        return NextResponse.json(
          {
            error:
              passStatus.reason === "expired"
                ? "Your Enhanced Voice Pass has ended. Read-aloud has switched back to your device voice."
                : "Enhanced voice (ElevenLabs) requires an active Enhanced Voice Pass.",
            code:
              passStatus.reason === "expired"
                ? "TTS_PASS_EXPIRED"
                : "TTS_PASS_REQUIRED",
            readAloudEnhanced: false,
          },
          { status: 403 },
        );
      }
      prefs.readAloudEnhanced = true;
    } else {
      prefs.readAloudEnhanced = false;
    }
  } else if (!passStatus.active && prefs.readAloudEnhanced) {
    prefs.readAloudEnhanced = false;
  }

  if (typeof body.enhancedLanguage === "string" && body.enhancedLanguage.trim()) {
    if (!passStatus.active) {
      return NextResponse.json(
        {
          error:
            passStatus.reason === "expired"
              ? "Your Enhanced Voice Pass has ended."
              : "An active Enhanced Voice Pass is required to choose an enhanced voice.",
          code:
            passStatus.reason === "expired"
              ? "TTS_PASS_EXPIRED"
              : "TTS_PASS_REQUIRED",
        },
        { status: 403 },
      );
    }
    const langKey = normalizeLanguageTag(body.enhancedLanguage).toLowerCase();
    const voiceId =
      typeof body.enhancedVoiceId === "string"
        ? body.enhancedVoiceId.trim().slice(0, 200)
        : "";
    prefs.readAloudEnhancedVoices ??= {};
    if (voiceId) {
      prefs.readAloudEnhancedVoices[langKey] = voiceId;
    } else {
      delete prefs.readAloudEnhancedVoices[langKey];
    }
  }

  if (db.accounts?.[user.email]) {
    db.accounts[user.email].readAloudSpeed = prefs.readAloudSpeed;
    db.accounts[user.email].readAloudVoices = prefs.readAloudVoices;
    db.accounts[user.email].readAloudEnhanced = prefs.readAloudEnhanced;
    db.accounts[user.email].readAloudEnhancedVoices =
      prefs.readAloudEnhancedVoices;
  }
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === user.email,
  );
  if (student) {
    student.readAloudSpeed = prefs.readAloudSpeed;
    student.readAloudVoices = prefs.readAloudVoices;
  }

  writeDb(db);
  return NextResponse.json({
    readAloudSpeed: prefs.readAloudSpeed ?? 1,
    readAloudVoices: prefs.readAloudVoices ?? {},
    readAloudEnhanced: Boolean(
      enhancedAvailable && passStatus.active && prefs.readAloudEnhanced,
    ),
    readAloudEnhancedVoices: prefs.readAloudEnhancedVoices ?? {},
    enhancedAudioAvailable: enhancedAvailable,
    hasPass: passStatus.active,
    passReason: passStatus.reason,
  });
}
