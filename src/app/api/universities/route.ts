import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import type { CollabMode, University, Visibility } from "@/lib/types";

export async function GET() {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const visibleUniversities = db.universities.filter(
    (u) =>
      u.ownerEmail === user.email ||
      u.collaborators.includes(user.email) ||
      u.visibility === "public"
  );

  return NextResponse.json({
    universities: visibleUniversities,
    activeUniversityId: prefs.activeUniversityId,
    user,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  const body = (await req.json()) as {
    name?: string;
    motto?: string;
    manifesto?: string;
    visibility?: Visibility;
    collabMode?: CollabMode;
  };

  if (!body.name?.trim()) {
    return NextResponse.json({ error: "University name is required" }, { status: 400 });
  }

  const db = readDb();
  const newUni: University = {
    id: `uni-${Math.random().toString(36).slice(2, 9)}`,
    ownerEmail: user.email,
    ownerName: user.name,
    name: body.name.trim(),
    motto: body.motto?.trim() || "Your rules. Your curriculum.",
    manifesto:
      body.manifesto?.trim() ||
      "A sovereign learning institution built on self-directed inquiry.",
    visibility: body.visibility ?? "private",
    collabMode: body.collabMode ?? "solo",
    inviteCode: `YTY-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    collaborators: [],
    courses: [
      {
        id: `crs-${Math.random().toString(36).slice(2, 8)}`,
        title: "Foundations & First Principles",
        department: "Core",
        visibilityOverride: "inherit",
        items: [],
      },
    ],
    createdAt: new Date().toISOString(),
  };

  db.universities.unshift(newUni);
  const prefs = getOrCreatePreferences(db, user.email);
  prefs.activeUniversityId = newUni.id;
  writeDb(db);

  return NextResponse.json({ university: newUni }, { status: 201 });
}
