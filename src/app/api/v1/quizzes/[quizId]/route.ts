import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { deleteQuiz, updateQuiz } from "@/lib/quizzes";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  const { quizId } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/quizzes/{quizId}", requiredScope: "read" },
    (ctx) => {
      const quiz = (ctx.db.quizzes ?? []).find((q) => q.id === quizId);
      if (!quiz) {
        throw new ApiHttpError(404, "NOT_FOUND", "Quiz not found.");
      }
      const uni = ctx.db.universities.find((u) => u.id === quiz.universityId);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      const course = view?.courses.find((c) => c.id === quiz.courseId);
      if (
        !view ||
        !course ||
        (!course.study && !view.editor && !ctx.user.isAdmin)
      ) {
        throw new ApiHttpError(403, "FORBIDDEN", "You do not have access to this quiz.");
      }
      return { status: 200, body: { quiz } };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  const { quizId } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/quizzes/{quizId}", requiredScope: "content:write" },
    (ctx, body) => {
      const data = body ?? {};
      const quiz = updateQuiz(ctx.db, {
        quizId,
        title: typeof data.title === "string" ? data.title : undefined,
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

      ctx.markDirty();
      ctx.setAudit({
        targetType: "quiz",
        targetId: quiz.id,
        summary: `Updated quiz "${quiz.title}"`,
      });

      return { status: 200, body: { quiz } };
    },
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ quizId: string }> },
) {
  const { quizId } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/quizzes/{quizId}", requiredScope: "content:write" },
    (ctx) => {
      ctx.assertBuildCanDelete(quizId, "quiz");
      deleteQuiz(ctx.db, {
        quizId,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "quiz",
        targetId: quizId,
        summary: `Deleted quiz ${quizId}`,
      });

      return { status: 200, body: { deleted: true, quizId } };
    },
  );
}
