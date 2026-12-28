import { NextResponse } from "next/server";
import {
  parseAllowPreview,
  parseScheduleWindow,
  ScheduleError,
} from "@/lib/schedule";
import { getSessionUser } from "@/lib/session";
import { generateScaffoldedMilestones, readDb, writeDb } from "@/lib/store";
import type { Goal } from "@/lib/types";
import { isApprovedCreator, viewGoal } from "@/lib/vetting";

export async function GET() {
  const user = await getSessionUser();
  const db = readDb();

  const myGoals = db.goals.filter((g) => g.ownerEmail === user.email);
  const inspirationGoals = db.goals
    .filter((g) => g.ownerEmail !== user.email)
    .map((g) => viewGoal(db, g, user.email))
    .filter((g) => g !== null);

  return NextResponse.json({ myGoals, inspirationGoals });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json()) as {
    title?: string;
    description?: string;
    discipline?: string;
    scaffoldingLevel?: number;
    isPublic?: boolean;
    inspiredBy?: string;
    startsAt?: string;
    endsAt?: string;
    allowPreview?: boolean;
  };

  if (!body.title?.trim()) {
    return NextResponse.json(
      { error: "Goal title is required" },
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

  const level = Math.max(0, Math.min(100, body.scaffoldingLevel ?? 50));
  const discipline = body.discipline?.trim() || "Interdisciplinary";

  const db = readDb();
  if (body.isPublic && !isApprovedCreator(db, user.email)) {
    return NextResponse.json(
      {
        error:
          "Your account is pending administrator vetting. You can create private goals, but must be approved before sharing them publicly.",
      },
      { status: 403 },
    );
  }
  const goal: Goal = {
    id: `goal-${Math.random().toString(36).slice(2, 9)}`,
    ownerEmail: user.email,
    title: body.title.trim(),
    description:
      body.description?.trim() ||
      "Self-authored learning objective on You Teach You.",
    discipline,
    scaffoldingLevel: level,
    isPublic: body.isPublic ?? false,
    inspiredBy: body.inspiredBy,
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    ...(parseAllowPreview(body.allowPreview) ? { allowPreview: true } : {}),
    milestones: generateScaffoldedMilestones(
      body.title.trim(),
      discipline,
      level,
    ),
    createdAt: new Date().toISOString(),
  };

  db.goals.unshift(goal);
  writeDb(db);

  return NextResponse.json({ goal }, { status: 201 });
}
