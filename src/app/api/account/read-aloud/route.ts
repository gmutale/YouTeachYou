import { NextResponse } from "next/server";
import { normalizeLanguageTag, normalizeReadAloudSpeed } from "@/lib/readAloud";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import { studentIdentifier } from "@/lib/students";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json(
    {
      readAloudSpeed: user.readAloudSpeed ?? 1,
      readAloudVoices: user.readAloudVoices ?? {},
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
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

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

  if (db.accounts?.[user.email]) {
    db.accounts[user.email].readAloudSpeed = prefs.readAloudSpeed;
    db.accounts[user.email].readAloudVoices = prefs.readAloudVoices;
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
  });
}
