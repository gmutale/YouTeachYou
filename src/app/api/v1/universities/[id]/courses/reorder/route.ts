import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { changeUniversity, universityView } from "@/lib/universities";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/reorder",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);

      if (Array.isArray(data.courseIds)) {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "reorderCourses", courseIds: data.courseIds },
          { ownerApproved, actorApproved },
        );
      } else if (
        typeof data.courseId === "string" &&
        (data.direction === "up" || data.direction === "down")
      ) {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "moveCourse",
            courseId: data.courseId,
            direction: data.direction,
          },
          { ownerApproved, actorApproved },
        );
      } else {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          'Provide either "courseIds" (full ordered array) or "courseId" and "direction" ("up" or "down").',
        );
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "university",
        targetId: uni.id,
        summary: `Reordered courses in university "${uni.name}"`,
      });

      const view = universityView(uni, ctx.user.email, ownerApproved);
      return {
        status: 200,
        body: {
          courseIds: uni.courses.map((c) => c.id),
          courses: view?.courses ?? [],
        },
      };
    },
  );
}
