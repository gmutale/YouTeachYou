import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import { studentIdentifier } from "@/lib/students";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    language?: string;
  } | null;
  const language = body?.language?.trim() || "default";

  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);
  prefs.preferredLanguage = language === "default" ? undefined : language;

  if (db.accounts?.[user.email]) {
    db.accounts[user.email].preferredLanguage = prefs.preferredLanguage;
  }
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === user.email,
  );
  if (student) {
    student.preferredLanguage = prefs.preferredLanguage;
  }

  writeDb(db);
  return NextResponse.json({ preferredLanguage: prefs.preferredLanguage ?? "default" });
}
