import { NextResponse } from "next/server";
import {
  parseAllowPreview,
  resolveUpdatedSchedule,
  ScheduleError,
} from "@/lib/schedule";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { StreamMode } from "@/lib/types";
import { isApprovedCreator } from "@/lib/vetting";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    title?: string;
    description?: string;
    mode?: StreamMode;
    scheduledFor?: string;
    visibility?: "private" | "public";
    startsAt?: string | null;
    endsAt?: string | null;
    allowPreview?: boolean;
  } | null;

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const db = readDb();
  const stream = db.streams.find((s) => s.id === id);
  if (!stream) {
    return NextResponse.json({ error: "Stream not found" }, { status: 404 });
  }
  if (stream.ownerEmail !== user.email && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (body.startsAt !== undefined || body.endsAt !== undefined) {
    try {
      const schedule = resolveUpdatedSchedule(stream, body);
      stream.startsAt = schedule.startsAt;
      stream.endsAt = schedule.endsAt;
    } catch (err) {
      if (err instanceof ScheduleError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  }
  if (body.allowPreview !== undefined) {
    stream.allowPreview = parseAllowPreview(body.allowPreview)
      ? true
      : undefined;
  }

  if (typeof body.title === "string" && body.title.trim()) {
    stream.title = body.title.trim();
  }
  if (typeof body.description === "string") {
    stream.description = body.description.trim();
  }
  if (
    body.mode === "live-impromptu" ||
    body.mode === "scheduled" ||
    body.mode === "recorded"
  ) {
    stream.mode = body.mode;
  }
  if (typeof body.scheduledFor === "string") {
    stream.scheduledFor = body.scheduledFor.trim() || undefined;
  }
  if (body.visibility === "private" || body.visibility === "public") {
    if (body.visibility === "public" && !isApprovedCreator(db, user.email)) {
      return NextResponse.json(
        {
          error:
            "Your account is pending administrator vetting. You must be approved before publishing lectures publicly.",
        },
        { status: 403 },
      );
    }
    stream.visibility = body.visibility;
  }

  writeDb(db);
  return NextResponse.json({ stream });
}
