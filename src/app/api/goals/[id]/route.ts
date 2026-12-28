import { NextResponse } from "next/server";
import {
  applyPathMutationToGoal,
  buildLearningPathView,
  canEditGoalOrPath,
  LearningPathError,
  type PathCourseInput,
} from "@/lib/learningPaths";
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
import type { GoalTranslation } from "@/lib/types";
import { isApprovedCreator } from "@/lib/vetting";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    description?: string;
    discipline?: string;
    translations?: Record<string, GoalTranslation>;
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
    addPathCourse?: PathCourseInput;
    removePathCourseStepId?: string;
    movePathCourse?: { stepId: string; direction: "up" | "down" };
    reorderPathCourseIds?: string[];
    updatePathCourseStep?: {
      stepId: string;
      prerequisiteStepIds?: string[];
      note?: string;
    };
    setPathCourses?: PathCourseInput[];
    linkPathInOrder?: boolean;
  };

  const db = readDb();
  const goal = db.goals.find((g) => g.id === id);

  if (!goal) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }
  if (!canEditGoalOrPath(db, goal, user.email, user.isAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const hasPathMutation =
      body.title !== undefined ||
      body.description !== undefined ||
      body.discipline !== undefined ||
      body.translations !== undefined ||
      body.addPathCourse !== undefined ||
      body.removePathCourseStepId !== undefined ||
      body.movePathCourse !== undefined ||
      body.reorderPathCourseIds !== undefined ||
      body.updatePathCourseStep !== undefined ||
      body.setPathCourses !== undefined ||
      body.linkPathInOrder !== undefined;

    if (hasPathMutation) {
      applyPathMutationToGoal(db, goal, user.email, body);
    }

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
    if (err instanceof LearningPathError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  if (typeof body.isPublic === "boolean" && !goal.suggestedByUniversityId) {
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
  return NextResponse.json({
    goal,
    pathView: buildLearningPathView(db, goal, user.email, {
      preferredLanguage: user.preferredLanguage,
    }),
  });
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
  if (!canEditGoalOrPath(db, goal, user.email, user.isAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  db.goals = db.goals.filter((g) => g.id !== id);
  writeDb(db);
  return NextResponse.json({ ok: true });
}
