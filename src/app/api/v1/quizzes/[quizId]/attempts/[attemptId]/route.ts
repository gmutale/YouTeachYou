import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { reviewQuizOpenResponse } from "@/lib/quizzes";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ quizId: string; attemptId: string }> },
) {
  const { quizId, attemptId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/quizzes/{quizId}/attempts/{attemptId}",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const existing = (ctx.db.quizAttempts ?? []).find(
        (a) => a.id === attemptId && a.quizId === quizId,
      );
      if (!existing) {
        throw new ApiHttpError(404, "NOT_FOUND", "Quiz attempt not found.");
      }

      const status = data.status;
      if (
        status !== "submitted" &&
        status !== "returned" &&
        status !== "reviewed"
      ) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          'status must be "submitted", "returned", or "reviewed".',
        );
      }

      const attempt = reviewQuizOpenResponse(ctx.db, {
        attemptId,
        questionId: typeof data.questionId === "string" ? data.questionId : "",
        status,
        teacherComment:
          typeof data.teacherComment === "string"
            ? data.teacherComment
            : undefined,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "quizAttempt",
        targetId: attempt.id,
        summary: `Marked quiz response as "${status}"`,
      });

      return { status: 200, body: { attempt } };
    },
  );
}
