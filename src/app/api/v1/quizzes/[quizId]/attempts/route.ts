import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { getVisibleQuizAttempts } from "@/lib/quizzes";
import { studentIdentifier } from "@/lib/students";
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
    { route: "/api/v1/quizzes/{quizId}/attempts", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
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
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have access to attempts for this quiz.",
        );
      }

      const canReadStudents = ctx.hasScope("students:write");
      const studentIdents = new Set(
        Object.values(ctx.db.students ?? {})
          .filter((s) => s.universityId === uni.id)
          .map((s) => studentIdentifier(s)),
      );

      const attempts = getVisibleQuizAttempts(ctx.db, {
        universityId: quiz.universityId,
        courseId: quiz.courseId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      }).filter(
        (a) =>
          a.quizId === quizId &&
          (canReadStudents ||
            a.learnerEmail === ctx.user.email ||
            !studentIdents.has(a.learnerEmail)),
      );

      return {
        status: 200,
        body: paginate(attempts, pagination),
      };
    },
  );
}
