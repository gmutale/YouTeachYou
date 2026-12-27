import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { canViewStream, isApprovedCreator } from "@/lib/vetting";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json()) as { text?: string; timestamp?: string };

  if (!body.text?.trim()) {
    return NextResponse.json({ error: "Note text required" }, { status: 400 });
  }

  const db = readDb();
  const stream = db.streams.find((s) => s.id === id);
  if (!stream || !canViewStream(db, stream, user.email)) {
    return NextResponse.json({ error: "Stream not found" }, { status: 404 });
  }
  if (
    stream.ownerEmail !== user.email &&
    !isApprovedCreator(db, user.email)
  ) {
    return NextResponse.json(
      {
        error:
          "Your account is pending administrator vetting. You can take notes on your own private streams, but must be approved to post notes on others' streams.",
      },
      { status: 403 },
    );
  }

  const note = {
    id: `n-${Math.random().toString(36).slice(2, 8)}`,
    authorName: user.name,
    timestamp: body.timestamp?.trim() || "LIVE",
    text: body.text.trim(),
  };

  stream.streamNotes.push(note);
  writeDb(db);

  return NextResponse.json({ note, stream }, { status: 201 });
}
