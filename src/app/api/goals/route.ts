import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { generateScaffoldedMilestones, readDb, writeDb } from "@/lib/store";
import type { Goal } from "@/lib/types";
import { canViewGoal, isApprovedCreator } from "@/lib/vetting";

export async function GET() {
  const user = await getSessionUser();
  const db = readDb();

  const myGoals = db.goals.filter((g) => g.ownerEmail === user.email);
  const inspirationGoals = db.goals.filter(
    (g) => g.ownerEmail !== user.email && canViewGoal(db, g, user.email),
  );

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
  };

  if (!body.title?.trim()) {
    return NextResponse.json(
      { error: "Goal title is required" },
      { status: 400 },
    );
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
