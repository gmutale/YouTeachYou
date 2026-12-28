import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { attachRemixNoticesToUniversityView } from "@/lib/remix";
import {
  changeUniversity,
  deleteCourseFromUniversity,
  universityView,
} from "@/lib/universities";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}",
      requiredScope: "read",
    },
    (ctx) => {
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = attachRemixNoticesToUniversityView(
        attachMediaVariantsToUniversityView(
          universityView(
            uni,
            ctx.user.email,
            canPublishUniversity(ctx.db, uni.ownerEmail),
          ),
          ctx.db,
        ),
        ctx.db,
        ctx.user.email,
      );
      const course = view?.courses.find((c) => c.id === courseId);
      if (!course) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }
      return { status: 200, body: { course } };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const existingCourse = uni.courses.find((c) => c.id === courseId);
      if (!existingCourse) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }

      if (
        data.visibilityOverride !== undefined &&
        data.visibilityOverride !== "private" &&
        data.visibilityOverride !== existingCourse.visibilityOverride
      ) {
        ctx.requireScope("publish", "change course visibility from private");
      }

      if (ctx.isBuildToken) {
        const paymentFields = [
          "listingType",
          "priceCents",
          "priceDollars",
          "priceCurrency",
        ];
        if (paymentFields.some((k) => data[k] !== undefined)) {
          ctx.assertBuildAllowed(
            false,
            "Build tokens cannot configure course payments or pricing.",
          );
        }
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);

      const updateFields = [
        "title",
        "courseTitle",
        "department",
        "language",
        "description",
        "visibilityOverride",
        "startsAt",
        "endsAt",
        "allowPreview",
        "remixSettings",
        "remixTerms",
        "remixAllowFileCopy",
        "listingType",
        "priceCents",
        "priceDollars",
        "priceCurrency",
      ];
      if (updateFields.some((k) => data[k] !== undefined)) {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "updateCourse",
            courseId,
            ...(data.title !== undefined
              ? { courseTitle: data.title }
              : data.courseTitle !== undefined
                ? { courseTitle: data.courseTitle }
                : {}),
            department: data.department,
            language: data.language,
            description: data.description,
            visibilityOverride: data.visibilityOverride,
            startsAt: data.startsAt,
            endsAt: data.endsAt,
            allowPreview: data.allowPreview,
            remixSettings: data.remixSettings,
            remixTerms: data.remixTerms,
            remixAllowFileCopy: data.remixAllowFileCopy,
            listingType: data.listingType,
            priceCents: data.priceCents,
            priceDollars: data.priceDollars,
            priceCurrency: data.priceCurrency,
          },
          { ownerApproved, actorApproved },
        );
      }

      if (typeof data.dismissRemixSourceHash === "string") {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "dismissRemixNotice",
            courseId,
            sourceHash: data.dismissRemixSourceHash,
          },
          { ownerApproved, actorApproved },
        );
      }

      if (data.moveDirection === "up" || data.moveDirection === "down") {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "moveCourse",
            courseId,
            direction: data.moveDirection,
          },
          { ownerApproved, actorApproved },
        );
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: courseId,
        summary: `Updated course "${existingCourse.title}"`,
      });

      const view = attachRemixNoticesToUniversityView(
        attachMediaVariantsToUniversityView(
          universityView(uni, ctx.user.email, ownerApproved),
          ctx.db,
        ),
        ctx.db,
        ctx.user.email,
      );
      const course = view?.courses.find((c) => c.id === courseId);
      return { status: 200, body: { course } };
    },
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}",
      requiredScope: "content:write",
    },
    (ctx) => {
      ctx.assertBuildCanDelete(courseId, "course");
      const removed = deleteCourseFromUniversity(ctx.db, {
        universityId: id,
        courseId,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
      });
      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: removed.courseId,
        summary: `Deleted course "${removed.title}"`,
      });
      return {
        status: 200,
        body: { deleted: true, courseId: removed.courseId },
      };
    },
  );
}
