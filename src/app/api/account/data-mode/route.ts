import { NextResponse } from "next/server";
import { normalizeDataMode } from "@/lib/mediaVariants";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import { studentIdentifier } from "@/lib/students";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json(
    { dataMode: user.dataMode },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    dataMode?: unknown;
  } | null;
  if (
    body?.dataMode !== "auto" &&
    body?.dataMode !== "light" &&
    body?.dataMode !== "full"
  ) {
    return NextResponse.json(
      { error: "Choose auto, light, or full data mode." },
      { status: 400 },
    );
  }

  const dataMode = normalizeDataMode(body.dataMode);
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);
  prefs.dataMode = dataMode === "auto" ? undefined : dataMode;

  if (db.accounts?.[user.email]) {
    db.accounts[user.email].dataMode = prefs.dataMode;
  }
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === user.email,
  );
  if (student) {
    student.dataMode = prefs.dataMode;
  }

  writeDb(db);
  return NextResponse.json({ dataMode });
}
