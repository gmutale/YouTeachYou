import { NextResponse } from "next/server";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  parseAllowPreview,
  parseScheduleWindow,
  resolveUpdatedSchedule,
  ScheduleError,
} from "@/lib/schedule";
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
    newMilestoneStartsAt?: string;
    newMilestoneEndsAt?: string;
    updateMilestoneSchedule?: {
      milestoneId: string;
      startsAt?: string | null;
      endsAt?: string | null;
    };
    startsAt?: string | null;
    endsAt?: string | null;
    allowPreview?: boolean;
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

  try {
    if (body.startsAt !== undefined || body.endsAt !== undefined) {
      const schedule = resolveUpdatedSchedule(goal, body);
      goal.startsAt = schedule.startsAt;
      goal.endsAt = schedule.endsAt;
    }
    if (body.allowPreview !== undefined) {
      goal.allowPreview = parseAllowPreview(body.allowPreview)
        ? true
        : undefined;
    }

    if (body.updateMilestoneSchedule) {
      const target = goal.milestones.find(
        (m) => m.id === body.updateMilestoneSchedule?.milestoneId,
      );
      if (!target) {
        return NextResponse.json(
          { error: "Milestone not found" },
          { status: 404 },
        );
      }
      const schedule = resolveUpdatedSchedule(
        target,
        body.updateMilestoneSchedule,
      );
      target.startsAt = schedule.startsAt;
      target.endsAt = schedule.endsAt;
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
      if (m) {
        const status = evaluateSchedule(effectiveScheduleWindow(goal, m));
        if (!status.active) {
          return NextResponse.json(
            {
              error:
                status.reason ||
                "This milestone is outside its scheduled availability window.",
              code: "OUTSIDE_SCHEDULE_WINDOW",
            },
            { status: 403 },
          );
        }
        m.completed = !m.completed;
      }
    }

    if (body.newMilestoneTitle?.trim()) {
      const mSchedule = parseScheduleWindow(
        body.newMilestoneStartsAt,
        body.newMilestoneEndsAt,
      );
      goal.milestones.push({
        id: `m-${Math.random().toString(36).slice(2, 8)}`,
        title: body.newMilestoneTitle.trim(),
        startsAt: mSchedule.startsAt,
        endsAt: mSchedule.endsAt,
        completed: false,
      });
    }
  } catch (err) {
    if (err instanceof ScheduleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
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
