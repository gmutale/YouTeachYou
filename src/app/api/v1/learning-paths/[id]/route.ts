import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import {
  applyPathMutationToGoal,
  buildLearningPathView,
  canEditGoalOrPath,
  canViewSuggestedPath,
  type PathCourseInput,
} from "@/lib/learningPaths";
import {
  parseAllowPreview,
  parseScheduleWindow,
  resolveUpdatedSchedule,
} from "@/lib/schedule";
import { generateScaffoldedMilestones } from "@/lib/store";
import type { GoalTranslation } from "@/lib/types";
import { canViewGoal, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/learning-paths/{id}", requiredScope: "read" },
    (ctx) => {
      const goal = ctx.db.goals.find((g) => g.id === id);
      if (!goal) {
        throw new ApiHttpError(404, "NOT_FOUND", "Learning path not found.");
      }
      const visible = goal.suggestedByUniversityId
        ? canViewSuggestedPath(ctx.db, goal, ctx.user.email)
        : canViewGoal(ctx.db, goal, ctx.user.email) || ctx.user.isAdmin;
      if (!visible) {
        throw new ApiHttpError(404, "NOT_FOUND", "Learning path not found.");
      }

      return {
        status: 200,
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

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/learning-paths/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const data = body ?? {};
      const goal = ctx.db.goals.find((g) => g.id === id);
      if (!goal) {
        throw new ApiHttpError(404, "NOT_FOUND", "Learning path not found.");
      }
      if (!canEditGoalOrPath(ctx.db, goal, ctx.user.email, ctx.user.isAdmin)) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have permission to edit this learning path.",
        );
      }

      if (data.isPublic === true && !goal.isPublic) {
        ctx.requireScope("publish", "make a learning path public");
      }

      const hasPathMutation =
        data.title !== undefined ||
        data.description !== undefined ||
        data.discipline !== undefined ||
        data.translations !== undefined ||
        data.addPathCourse !== undefined ||
        data.removePathCourseStepId !== undefined ||
        data.movePathCourse !== undefined ||
        data.reorderPathCourseIds !== undefined ||
        data.updatePathCourseStep !== undefined ||
        data.setPathCourses !== undefined ||
        data.linkPathInOrder !== undefined;

      if (hasPathMutation) {
        applyPathMutationToGoal(ctx.db, goal, ctx.user.email, {
          title: typeof data.title === "string" ? data.title : undefined,
          description:
            typeof data.description === "string" ? data.description : undefined,
          discipline:
            typeof data.discipline === "string" ? data.discipline : undefined,
          translations: data.translations as
            | Record<string, GoalTranslation>
            | undefined,
          addPathCourse: data.addPathCourse as PathCourseInput | undefined,
          removePathCourseStepId:
            typeof data.removePathCourseStepId === "string"
              ? data.removePathCourseStepId
              : undefined,
          movePathCourse: data.movePathCourse as
            | { stepId: string; direction: "up" | "down" }
            | undefined,
          reorderPathCourseIds: Array.isArray(data.reorderPathCourseIds)
            ? (data.reorderPathCourseIds as string[])
            : undefined,
          updatePathCourseStep: data.updatePathCourseStep as
            | {
                stepId: string;
                prerequisiteStepIds?: string[];
                note?: string;
              }
            | undefined,
          setPathCourses: Array.isArray(data.setPathCourses)
            ? (data.setPathCourses as PathCourseInput[])
            : undefined,
          linkPathInOrder:
            typeof data.linkPathInOrder === "boolean"
              ? data.linkPathInOrder
              : undefined,
        });
      }

      if (data.startsAt !== undefined || data.endsAt !== undefined) {
        const schedule = resolveUpdatedSchedule(goal, data);
        goal.startsAt = schedule.startsAt;
        goal.endsAt = schedule.endsAt;
      }
      if (data.allowPreview !== undefined) {
        goal.allowPreview = parseAllowPreview(data.allowPreview)
          ? true
          : undefined;
      }

      if (typeof data.scaffoldingLevel === "number") {
        goal.scaffoldingLevel = Math.max(
          0,
          Math.min(100, data.scaffoldingLevel),
        );
        if (data.regenerateMilestones === true) {
          goal.milestones = generateScaffoldedMilestones(
            goal.title,
            goal.discipline,
            goal.scaffoldingLevel,
          );
        }
      }

      if (typeof data.newMilestoneTitle === "string" && data.newMilestoneTitle.trim()) {
        const mSchedule = parseScheduleWindow(
          data.newMilestoneStartsAt,
          data.newMilestoneEndsAt,
        );
        goal.milestones.push({
          id: `m-${Math.random().toString(36).slice(2, 8)}`,
          title: data.newMilestoneTitle.trim(),
          startsAt: mSchedule.startsAt,
          endsAt: mSchedule.endsAt,
          completed: false,
        });
      }

      if (typeof data.isPublic === "boolean" && !goal.suggestedByUniversityId) {
        if (data.isPublic && !isApprovedCreator(ctx.db, ctx.user.email)) {
          throw new ApiHttpError(
            403,
            "CREATOR_NOT_APPROVED",
            "Your account is pending administrator vetting. You can keep learning paths private, but must be approved before sharing them publicly.",
          );
        }
        goal.isPublic = data.isPublic;
      }

      goal.updatedAt = new Date().toISOString();
      ctx.markDirty();
      ctx.setAudit({
        targetType: "learningPath",
        targetId: goal.id,
        summary: `Updated learning path "${goal.title}"`,
      });

      return {
        status: 200,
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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/learning-paths/{id}", requiredScope: "content:write" },
    (ctx) => {
      ctx.assertBuildCanDelete(id, "learning path");
      const goal = ctx.db.goals.find((g) => g.id === id);
      if (!goal) {
        throw new ApiHttpError(404, "NOT_FOUND", "Learning path not found.");
      }
      if (!canEditGoalOrPath(ctx.db, goal, ctx.user.email, ctx.user.isAdmin)) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have permission to delete this learning path.",
        );
      }

      ctx.db.goals = ctx.db.goals.filter((g) => g.id !== id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "learningPath",
        targetId: id,
        summary: `Deleted learning path "${goal.title}"`,
      });

      return { status: 200, body: { deleted: true, id } };
    },
  );
}
