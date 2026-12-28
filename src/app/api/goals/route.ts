import { NextResponse } from "next/server";
import {
  buildLearningPathView,
  copyGoalOrSuggestedPath,
  createUniversitySuggestedPath,
  getAvailableCoursesForLearner,
  getVisibleSuggestedPaths,
  LearningPathError,
  type PathCourseInput,
  validateAndBuildPathSteps,
} from "@/lib/learningPaths";
import {
  parseAllowPreview,
  parseScheduleWindow,
  ScheduleError,
} from "@/lib/schedule";
import { getSessionUser } from "@/lib/session";
import { generateScaffoldedMilestones, readDb, writeDb } from "@/lib/store";
import type { Goal, GoalTranslation } from "@/lib/types";
import { isApprovedCreator, viewGoal } from "@/lib/vetting";

export async function GET(req: Request) {
  const user = await getSessionUser();
  const db = readDb();
  const url = new URL(req.url);
  const universityId = url.searchParams.get("universityId")?.trim() || undefined;
  const preferredLanguage =
    url.searchParams.get("lang")?.trim() || user.preferredLanguage;

  const myGoals = user.isGuest
    ? []
    : db.goals.filter(
        (g) => !g.suggestedByUniversityId && g.ownerEmail === user.email,
      );
  const myPathViews = myGoals.map((g) =>
    buildLearningPathView(db, g, user.email, { preferredLanguage }),
  );
  const inspirationGoals = db.goals
    .filter(
      (g) => !g.suggestedByUniversityId && g.ownerEmail !== user.email,
    )
    .map((g) => viewGoal(db, g, user.email))
    .filter((g) => g !== null);

  const suggestedPaths = getVisibleSuggestedPaths(db, user.email, {
    universityId,
    preferredLanguage,
  });

  const availableCourses = user.isGuest
    ? []
    : getAvailableCoursesForLearner(db, user.email, preferredLanguage);

  return NextResponse.json({
    myGoals,
    myPathViews,
    inspirationGoals,
    suggestedPaths,
    availableCourses,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest)
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    description?: string;
    discipline?: string;
    scaffoldingLevel?: number;
    isPublic?: boolean;
    inspiredBy?: string;
    startsAt?: string;
    endsAt?: string;
    allowPreview?: boolean;
    pathCourses?: PathCourseInput[];
    suggestedByUniversityId?: string;
    copyFromGoalId?: string;
    translations?: Record<string, GoalTranslation>;
  };

  const db = readDb();

  try {
    // 1. Copy a university's suggested path (or public goal) into a learner-owned copy
    if (body.copyFromGoalId) {
      const copied = copyGoalOrSuggestedPath(db, {
        sourceGoalId: body.copyFromGoalId,
        learnerEmail: user.email,
        title: body.title,
      });
      writeDb(db);
      return NextResponse.json(
        {
          goal: copied,
          pathView: buildLearningPathView(db, copied, user.email, {
            preferredLanguage: user.preferredLanguage,
          }),
        },
        { status: 201 },
      );
    }

    // 2. Publish a university-suggested learning path
    if (body.suggestedByUniversityId) {
      const suggested = createUniversitySuggestedPath(db, {
        universityId: body.suggestedByUniversityId,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
        title: body.title ?? "",
        description: body.description,
        discipline: body.discipline,
        pathCourses: Array.isArray(body.pathCourses) ? body.pathCourses : [],
        translations: body.translations,
      });
      writeDb(db);
      return NextResponse.json(
        {
          goal: suggested,
          pathView: buildLearningPathView(db, suggested, user.email, {
            preferredLanguage: user.preferredLanguage,
          }),
        },
        { status: 201 },
      );
    }

    // 3. Create a personal goal (optionally with ordered courses forming a learning path)
    if (!body.title?.trim()) {
      return NextResponse.json(
        { error: "Goal title is required" },
        { status: 400 },
      );
    }

    const schedule = parseScheduleWindow(body.startsAt, body.endsAt);
    const level = Math.max(0, Math.min(100, body.scaffoldingLevel ?? 50));
    const discipline = body.discipline?.trim() || "Interdisciplinary";

    if (body.isPublic && !isApprovedCreator(db, user.email)) {
      return NextResponse.json(
        {
          error:
            "Your account is pending administrator vetting. You can create private goals, but must be approved before sharing them publicly.",
        },
        { status: 403 },
      );
    }

    const validatedSteps =
      Array.isArray(body.pathCourses) && body.pathCourses.length > 0
        ? validateAndBuildPathSteps(db, body.pathCourses, user.email)
        : undefined;

    const nowIso = new Date().toISOString();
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
      milestones: validatedSteps
        ? []
        : generateScaffoldedMilestones(body.title.trim(), discipline, level),
      ...(validatedSteps ? { pathCourses: validatedSteps } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.goals.unshift(goal);
    writeDb(db);

    return NextResponse.json(
      {
        goal,
        pathView: buildLearningPathView(db, goal, user.email, {
          preferredLanguage: user.preferredLanguage,
        }),
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof ScheduleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof LearningPathError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
