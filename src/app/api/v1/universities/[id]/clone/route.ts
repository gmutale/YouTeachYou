import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { getOrCreatePreferences } from "@/lib/store";
import { cloneUniversity, universityView } from "@/lib/universities";
import { cloneUniversityBrandingUploads } from "@/lib/uploads";
import { canPublishUniversity, getUniversityPassStatus } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/clone",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const source = ctx.db.universities.find((u) => u.id === id);
      if (!source) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const sourceApproved = canPublishUniversity(ctx.db, source.ownerEmail);
      const cloned = cloneUniversity(
        source,
        ctx.user.email,
        ctx.user.name,
        body ?? {},
        sourceApproved,
      );

      cloneUniversityBrandingUploads(ctx.db, source, cloned, ctx.user.email);
      ctx.db.universities.unshift(cloned);
      getOrCreatePreferences(ctx.db, ctx.user.email).activeUniversityId =
        cloned.id;
      ctx.markDirty();
      ctx.setAudit({
        targetType: "university",
        targetId: cloned.id,
        summary: `Cloned university "${source.name}" into private draft "${cloned.name}"`,
      });

      return {
        status: 201,
        body: {
          university: universityView(
            cloned,
            ctx.user.email,
            canPublishUniversity(ctx.db, ctx.user.email),
            Date.now(),
            {
              brandingPassStatus: getUniversityPassStatus(
                ctx.db,
                cloned.id,
                "branding",
              ),
            },
          ),
        },
      };
    },
  );
}
