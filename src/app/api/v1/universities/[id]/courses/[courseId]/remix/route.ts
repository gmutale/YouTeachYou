import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { remixCourse } from "@/lib/remix";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/remix",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const targetUniversityId =
        typeof data.targetUniversityId === "string"
          ? data.targetUniversityId.trim()
          : "";
      if (!targetUniversityId) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "targetUniversityId is required to remix a course.",
        );
      }

      const result = remixCourse(ctx.db, {
        sourceUniversityId: id,
        sourceCourseId: courseId,
        targetUniversityId,
        actorEmail: ctx.user.email,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: result.course.id,
        summary: `Remixed course "${result.course.title}" into university "${result.targetUniversityName}" as a private draft`,
      });

      return {
        status: 201,
        body: {
          course: result.course,
          quizzesCount: result.quizzes.length,
          copiedUploadCount: result.copiedUploadFilenames.length,
          filesCopied: Boolean(result.course.remixOrigin?.filesCopied),
          targetUniversityId: result.targetUniversityId,
          targetUniversityName: result.targetUniversityName,
        },
      };
    },
  );
}
