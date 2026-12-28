import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { attachRemixNoticesToUniversityView } from "@/lib/remix";
import { changeUniversity, universityView } from "@/lib/universities";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/universities/{id}/courses", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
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
      if (!view) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      return {
        status: 200,
        body: paginate(view.courses, pagination),
      };
    },
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      if (
        data.visibilityOverride !== undefined &&
        data.visibilityOverride !== "private"
      ) {
        if (!ctx.hasScope("publish")) {
          throw new ApiHttpError(
            403,
            "INSUFFICIENT_SCOPE",
            'This token does not have the "publish" scope. Courses created through the API always start private.',
            { requiredScope: "publish" },
          );
        }
        throw new ApiHttpError(
          400,
          "DRAFT_REQUIRED",
          "Courses created through the API always start private. Publish them in a separate step using PATCH or POST /api/v1/universities/{id}/publish.",
        );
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

      changeUniversity(
        uni,
        ctx.user.email,
        {
          action: "addCourse",
          courseTitle: data.title ?? data.courseTitle,
          department: data.department,
          language: data.language,
          description: data.description,
          visibilityOverride: "private",
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          allowPreview: data.allowPreview,
          remixSettings: data.remixSettings,
          remixTerms: data.remixTerms,
          remixAllowFileCopy: data.remixAllowFileCopy,
          listingType: data.listingType,
          priceCents: data.priceCents,
          priceCurrency: data.priceCurrency,
        },
        { ownerApproved, actorApproved },
      );

      const created = uni.courses[uni.courses.length - 1];
      const view = universityView(uni, ctx.user.email, ownerApproved);
      const courseView = view?.courses.find((c) => c.id === created?.id);

      ctx.recordBuildCreatedId(created?.id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: created?.id,
        summary: `Created private course "${created?.title}" in university "${uni.name}"`,
      });

      return {
        status: 201,
        body: { course: courseView ?? created },
      };
    },
  );
}
