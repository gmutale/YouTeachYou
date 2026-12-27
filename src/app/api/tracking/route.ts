import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import { canViewStream } from "@/lib/vetting";

export async function GET() {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const allTopics = Array.from(
    new Set([
      ...db.streams.map((s) => s.discipline),
      ...db.authors.flatMap((a) => a.disciplines),
      ...prefs.trackedTopics,
    ]),
  ).sort();

  const trackedFeed = db.streams.filter(
    (s) =>
      canViewStream(db, s, user.email) &&
      (prefs.trackedTopics.includes(s.discipline) ||
        prefs.trackedAuthorIds.includes(s.authorId)),
  );

  return NextResponse.json({
    preferences: prefs,
    authors: db.authors,
    allTopics,
    trackedFeed,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json()) as {
    kind: "topic" | "author";
    value: string;
  };

  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  if (body.kind === "topic") {
    if (prefs.trackedTopics.includes(body.value)) {
      prefs.trackedTopics = prefs.trackedTopics.filter((t) => t !== body.value);
    } else {
      prefs.trackedTopics.push(body.value);
    }
  } else if (body.kind === "author") {
    if (prefs.trackedAuthorIds.includes(body.value)) {
      prefs.trackedAuthorIds = prefs.trackedAuthorIds.filter(
        (id) => id !== body.value,
      );
    } else {
      prefs.trackedAuthorIds.push(body.value);
    }
  }

  writeDb(db);
  return NextResponse.json({ preferences: prefs });
}
