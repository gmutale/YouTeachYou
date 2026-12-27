import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { generateScaffoldedMilestones, readDb, writeDb } from "@/lib/store";
import { isApprovedCreator } from "@/lib/vetting";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json()) as {
    scaffoldingLevel?: number;
    regenerateMilestones?: boolean;
    toggleMilestoneId?: string;
    newMilestoneTitle?: string;
    isPublic?: boolean;
  };

  const db = readDb();
  const goal = db.goals.find((g) => g.id === id);

  if (!goal) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }
  if (goal.ownerEmail !== user.email) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (typeof body.scaffoldingLevel === "number") {
    goal.scaffoldingLevel = Math.max(0, Math.min(100, body.scaffoldingLevel));
    if (body.regenerateMilestones) {
      goal.milestones = generateScaffoldedMilestones(
        goal.title,
        goal.discipline,
        goal.scaffoldingLevel,
      );
    }
  }

  if (body.toggleMilestoneId) {
    const m = goal.milestones.find(
      (item) => item.id === body.toggleMilestoneId,
    );
    if (m) m.completed = !m.completed;
  }

  if (body.newMilestoneTitle?.trim()) {
    goal.milestones.push({
      id: `m-${Math.random().toString(36).slice(2, 8)}`,
      title: body.newMilestoneTitle.trim(),
      completed: false,
    });
  }

  if (typeof body.isPublic === "boolean") {
    if (body.isPublic && !isApprovedCreator(db, user.email)) {
      return NextResponse.json(
        {
          error:
            "Your account is pending administrator vetting. You can keep goals private, but must be approved before sharing them publicly.",
        },
        { status: 403 },
      );
    }
    goal.isPublic = body.isPublic;
  }

  writeDb(db);
  return NextResponse.json({ goal });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = readDb();
  const goal = db.goals.find((g) => g.id === id);

  if (!goal) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }
  if (goal.ownerEmail !== user.email) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  db.goals = db.goals.filter((g) => g.id !== id);
  writeDb(db);
  return NextResponse.json({ ok: true });
}
