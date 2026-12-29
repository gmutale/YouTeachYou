import { NextResponse } from "next/server";
import {
  CreditError,
  grantEngagementCredit,
  listEngagementGrantsForUniversity,
  listGrantableEngagementsForUniversity,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { EngagementCreditKind } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || "";
  if (!universityId) {
    return NextResponse.json(
      { error: "universityId is required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  const norm = user.email.toLowerCase();
  const isEditor =
    uni.ownerEmail.toLowerCase() === norm ||
    (uni.collabMode !== "solo" &&
      uni.collaborators.some((c) => c.toLowerCase() === norm));
  if (!isEditor && !user.isAdmin) {
    return NextResponse.json(
      { error: "Only university editors can view engagement credit awards." },
      { status: 403 },
    );
  }

  const grants = listEngagementGrantsForUniversity(db, universityId, 100);
  const candidates = listGrantableEngagementsForUniversity(db, universityId, 40);
  return NextResponse.json({ grants, candidates });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    recipientEmail?: string;
    engagementKind?: EngagementCreditKind;
    engagementRefId?: string;
    courseId?: string;
    summary?: string;
    note?: string;
  } | null;

  if (!body?.universityId || !body.recipientEmail || !body.engagementKind || !body.engagementRefId) {
    return NextResponse.json(
      {
        error:
          "universityId, recipientEmail, engagementKind, and engagementRefId are required.",
      },
      { status: 400 },
    );
  }

  const db = readDb();
  try {
    const entry = grantEngagementCredit(db, {
      actorEmail: user.email,
      universityId: body.universityId,
      recipientEmail: body.recipientEmail,
      engagementKind: body.engagementKind,
      engagementRefId: body.engagementRefId,
      courseId: body.courseId,
      summary: body.summary,
      note: body.note,
    });
    writeDb(db);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
