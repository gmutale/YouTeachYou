import { handleApiV1 } from "@/lib/apiV1";
import { publishUniversityAll } from "@/lib/publish";
import type { Offer } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/publish",
      requiredScope: "publish",
    },
    (ctx, body) => {
      const url = new URL(req.url);
      const queryDryRun =
        url.searchParams.get("dryRun") === "true" ||
        url.searchParams.get("dryRun") === "1";
      const data = body ?? {};
      const dryRun = queryDryRun || Boolean(data.dryRun);

      if (dryRun) {
        ctx.setAudit({ skipAudit: true });
      }

      const result = publishUniversityAll(ctx.db, {
        universityId: id,
        actorEmail: ctx.user.email,
        courseIds: data.courseIds as string[] | undefined,
        courseVisibility: data.courseVisibility as Offer | undefined,
        dryRun,
      });

      if (!dryRun) {
        ctx.markDirty();
        ctx.setAudit({
          targetType: "university",
          targetId: id,
          summary: `Published university "${result.university.name}" (${result.published.length} course${result.published.length === 1 ? "" : "s"} published, ${result.skipped.length} skipped)`,
        });
      }

      return {
        status: 200,
        body: result,
      };
    },
  );
}
