import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { changeUniversity } from "@/lib/universities";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/reorder",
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

      if (Array.isArray(data.itemIds)) {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "reorderItems", courseId, itemIds: data.itemIds },
          { ownerApproved, actorApproved },
        );
      } else if (
        typeof data.itemId === "string" &&
        (data.direction === "up" || data.direction === "down")
      ) {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "moveItem",
            courseId,
            itemId: data.itemId,
            direction: data.direction,
          },
          { ownerApproved, actorApproved },
        );
      } else {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          'Provide either "itemIds" (full ordered array) or "itemId" and "direction" ("up" or "down").',
        );
      }

      const course = uni.courses.find((c) => c.id === courseId);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: courseId,
        summary: `Reordered items in course "${course?.title ?? courseId}"`,
      });

      return {
        status: 200,
        body: {
          courseId,
          itemIds: course?.items.map((i) => i.id) ?? [],
        },
      };
    },
  );
}
