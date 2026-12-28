import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { createQuiz } from "@/lib/quizzes";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/quizzes",
      requiredScope: "read",
    },
    (ctx) => {
      const pagination = parsePagination(req);
      const itemId = new URL(req.url).searchParams.get("itemId")?.trim();
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      const course = view?.courses.find((c) => c.id === courseId);
      if (
        !view ||
        !course ||
        (!course.study && !view.editor && !ctx.user.isAdmin)
      ) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have access to quizzes for this course.",
        );
      }

      const activeItemIds = new Set(
        course.items.filter((i) => !i.locked).map((i) => i.id),
      );

      const quizzes = (ctx.db.quizzes ?? []).filter((q) => {
        if (q.universityId !== id || q.courseId !== courseId) return false;
        if (itemId !== undefined && itemId !== "") {
          return (q.itemId ?? "") === itemId;
        }
        if (
          !view.editor &&
          !ctx.user.isAdmin &&
          q.itemId &&
          !activeItemIds.has(q.itemId)
        ) {
          return false;
        }
        return true;
      });

      return {
        status: 200,
        body: paginate(quizzes, pagination),
      };
    },
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/quizzes",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const quiz = createQuiz(ctx.db, {
        universityId: id,
        courseId,
        itemId: typeof data.itemId === "string" ? data.itemId : undefined,
        title: typeof data.title === "string" ? data.title : "",
        instructions:
          typeof data.instructions === "string" ? data.instructions : undefined,
        showScoreToTeacher:
          typeof data.showScoreToTeacher === "boolean"
            ? data.showScoreToTeacher
            : undefined,
        questions: data.questions,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
      });

      ctx.recordBuildCreatedId(quiz.id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "quiz",
        targetId: quiz.id,
        summary: `Created quiz "${quiz.title}"`,
      });

      return {
        status: 201,
        body: { quiz },
      };
    },
  );
}
