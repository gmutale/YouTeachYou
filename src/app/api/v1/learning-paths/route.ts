import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import {
  buildLearningPathView,
  copyGoalOrSuggestedPath,
  createUniversitySuggestedPath,
  getVisibleSuggestedPaths,
  type PathCourseInput,
  validateAndBuildPathSteps,
} from "@/lib/learningPaths";
import { parseAllowPreview, parseScheduleWindow } from "@/lib/schedule";
import { generateScaffoldedMilestones } from "@/lib/store";
import type { Goal, GoalTranslation } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/learning-paths", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const { searchParams } = new URL(req.url);
      const universityId = searchParams.get("universityId")?.trim() || undefined;
      const scope = searchParams.get("scope")?.trim() || "all";
      const preferredLanguage =
        searchParams.get("lang")?.trim() || ctx.user.preferredLanguage;

      const personal =
        scope === "suggested"
          ? []
          : ctx.db.goals
              .filter(
                (g) =>
                  !g.suggestedByUniversityId &&
                  g.ownerEmail === ctx.user.email,
              )
              .map((g) => ({
                goal: g,
                pathView: buildLearningPathView(ctx.db, g, ctx.user.email, {
                  preferredLanguage,
                }),
              }));

      const suggested =
        scope === "personal"
          ? []
          : getVisibleSuggestedPaths(ctx.db, ctx.user.email, {
              universityId,
              preferredLanguage,
            }).map((pathView) => ({
              goal:
                ctx.db.goals.find((g) => g.id === pathView.goalId) ?? null,
              pathView,
            }));

      const combined = [...personal, ...suggested];
      return {
        status: 200,
        body: paginate(combined, pagination),
      };
    },
  );
}

export async function POST(req: Request) {
  return handleApiV1(
    req,
    {
      route: "/api/v1/learning-paths",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};

      if (data.isPublic === true) {
        if (!ctx.hasScope("publish")) {
          throw new ApiHttpError(
            403,
            "INSUFFICIENT_SCOPE",
            'This token does not have the "publish" scope. Learning paths created through the API always start private.',
            { requiredScope: "publish" },
          );
        }
        throw new ApiHttpError(
          400,
          "DRAFT_REQUIRED",
          "Learning paths created through the API always start private. Publish them afterwards with PATCH /api/v1/learning-paths/{id}.",
        );
      }

      // 1. Copy an existing suggested path or public goal
      if (typeof data.copyFromGoalId === "string" && data.copyFromGoalId.trim()) {
        const copied = copyGoalOrSuggestedPath(ctx.db, {
          sourceGoalId: data.copyFromGoalId.trim(),
          learnerEmail: ctx.user.email,
          title: typeof data.title === "string" ? data.title : undefined,
        });
        ctx.recordBuildCreatedId(copied.id);
        ctx.markDirty();
        ctx.setAudit({
          targetType: "learningPath",
          targetId: copied.id,
          summary: `Copied learning path "${copied.title}" as private draft`,
        });
        return {
          status: 201,
          body: {
            goal: copied,
            pathView: buildLearningPathView(ctx.db, copied, ctx.user.email, {
              preferredLanguage: ctx.user.preferredLanguage,
            }),
          },
        };
      }

      // 2. Create a university-suggested learning path
      if (
        typeof data.suggestedByUniversityId === "string" &&
        data.suggestedByUniversityId.trim()
      ) {
        const suggested = createUniversitySuggestedPath(ctx.db, {
          universityId: data.suggestedByUniversityId.trim(),
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
          title: typeof data.title === "string" ? data.title : "",
          description:
            typeof data.description === "string" ? data.description : undefined,
          discipline:
            typeof data.discipline === "string" ? data.discipline : undefined,
          pathCourses: Array.isArray(data.pathCourses)
            ? (data.pathCourses as PathCourseInput[])
            : [],
          translations: data.translations as
            | Record<string, GoalTranslation>
            | undefined,
        });
        suggested.isPublic = false;
        ctx.recordBuildCreatedId(suggested.id);
        ctx.markDirty();
        ctx.setAudit({
          targetType: "learningPath",
          targetId: suggested.id,
          summary: `Created university suggested learning path "${suggested.title}"`,
        });
        return {
          status: 201,
          body: {
            goal: suggested,
            pathView: buildLearningPathView(ctx.db, suggested, ctx.user.email, {
              preferredLanguage: ctx.user.preferredLanguage,
            }),
          },
        };
      }

      // 3. Create a personal goal / learning path (always private by default)
      const title = typeof data.title === "string" ? data.title.trim() : "";
      if (!title) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "title is required.",
        );
      }

      const schedule = parseScheduleWindow(data.startsAt, data.endsAt);
      const level = Math.max(
        0,
        Math.min(
          100,
          typeof data.scaffoldingLevel === "number"
            ? data.scaffoldingLevel
            : 50,
        ),
      );
      const discipline =
        typeof data.discipline === "string" && data.discipline.trim()
          ? data.discipline.trim()
          : "Interdisciplinary";

      const validatedSteps =
        Array.isArray(data.pathCourses) && data.pathCourses.length > 0
          ? validateAndBuildPathSteps(
              ctx.db,
              data.pathCourses as PathCourseInput[],
              ctx.user.email,
            )
          : undefined;

      const nowIso = new Date().toISOString();
      const goal: Goal = {
        id: `goal-${Math.random().toString(36).slice(2, 9)}`,
        ownerEmail: ctx.user.email,
        title,
        description:
          typeof data.description === "string" && data.description.trim()
            ? data.description.trim()
            : "Self-authored learning objective on You Teach You.",
        discipline,
        scaffoldingLevel: level,
        isPublic: false,
        startsAt: schedule.startsAt,
        endsAt: schedule.endsAt,
        ...(parseAllowPreview(data.allowPreview) ? { allowPreview: true } : {}),
        milestones: validatedSteps
          ? []
          : generateScaffoldedMilestones(title, discipline, level),
        ...(validatedSteps ? { pathCourses: validatedSteps } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      ctx.db.goals.unshift(goal);
      ctx.recordBuildCreatedId(goal.id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "learningPath",
        targetId: goal.id,
        summary: `Created private learning path "${goal.title}"`,
      });

      return {
        status: 201,
        body: {
          goal,
          pathView: buildLearningPathView(ctx.db, goal, ctx.user.email, {
            preferredLanguage: ctx.user.preferredLanguage,
          }),
        },
      };
    },
  );
}
