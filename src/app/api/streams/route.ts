import { NextResponse } from "next/server";
import {
  parseAllowPreview,
  parseScheduleWindow,
  ScheduleError,
} from "@/lib/schedule";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { LectureStream, StreamMode } from "@/lib/types";
import { isApprovedCreator, viewStream } from "@/lib/vetting";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode");
  const discipline = searchParams.get("discipline");
  const q = searchParams.get("q")?.trim().toLowerCase();

  const user = await getSessionUser();
  const db = readDb();
  let streams = db.streams
    .map((s) => viewStream(db, s, user.email))
    .filter((s) => s !== null);

  if (mode && mode !== "all") {
    streams = streams.filter((s) => s.mode === mode);
  }
  if (discipline && discipline !== "all") {
    streams = streams.filter((s) => s.discipline === discipline);
  }
  if (q) {
    streams = streams.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.authorName.toLowerCase().includes(q) ||
        s.topic.toLowerCase().includes(q) ||
        s.discipline.toLowerCase().includes(q),
    );
  }

  return NextResponse.json({
    streams,
    totalCatalogCount: db.streams.length,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json()) as {
    title?: string;
    topic?: string;
    discipline?: string;
    mode?: StreamMode;
    visibility?: "private" | "public";
    scheduledFor?: string;
    startsAt?: string;
    endsAt?: string;
    allowPreview?: boolean;
    durationMinutes?: number;
    description?: string;
    syllabusPoints?: string[];
  };

  if (!body.title?.trim() || !body.discipline?.trim()) {
    return NextResponse.json(
      { error: "Title and discipline are required" },
      { status: 400 },
    );
  }

  let schedule;
  try {
    schedule = parseScheduleWindow(body.startsAt, body.endsAt);
  } catch (err) {
    if (err instanceof ScheduleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const db = readDb();
  const approved = isApprovedCreator(db, user.email);
  if (!approved && body.visibility === "public") {
    return NextResponse.json(
      {
        error:
          "Your account is pending administrator vetting. You can create private lecture drafts, but you must be approved before publishing for others.",
      },
      { status: 403 },
    );
  }

  const stream: LectureStream = {
    id: `str-${Math.random().toString(36).slice(2, 9)}`,
    title: body.title.trim(),
    ownerEmail: user.email,
    visibility: approved ? (body.visibility ?? "public") : "private",
    authorId: `auth-${user.email.replace(/[^a-z0-9]/g, "").slice(0, 10)}`,
    authorName: user.name,
    authorHandle: `@${user.email.split("@")[0]}`,
    topic: body.topic?.trim() || body.discipline.trim(),
    discipline: body.discipline.trim(),
    mode: body.mode ?? "live-impromptu",
    scheduledFor:
      body.mode === "scheduled" ? body.scheduledFor || "Soon" : undefined,
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    ...(parseAllowPreview(body.allowPreview) ? { allowPreview: true } : {}),
    durationMinutes: body.durationMinutes ?? 45,
    viewersCount: body.mode === "live-impromptu" ? 1 : 0,
    description:
      body.description?.trim() ||
      "Community-led lecture stream on You Teach You.",
    syllabusPoints: body.syllabusPoints?.length
      ? body.syllabusPoints
      : ["Open inquiry & live Q&A"],
    streamNotes: [],
    createdAt: new Date().toISOString(),
  };

  db.streams.unshift(stream);
  writeDb(db);

  return NextResponse.json({ stream }, { status: 201 });
}
