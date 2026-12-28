import { listApiAuditLogs } from "@/lib/apiAudit";
import { ApiHttpError, handleApiV1, parsePagination } from "@/lib/apiV1";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/audit", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const { searchParams } = new URL(req.url);
      const requestedAll = searchParams.get("all") === "true";
      if (requestedAll && !ctx.user.isAdmin) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only site administrators can view API activity for all users.",
        );
      }

      const result = listApiAuditLogs(ctx.db, {
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
        all: requestedAll,
        limit: pagination.limit,
        offset: pagination.offset,
      });

      return {
        status: 200,
        body: {
          data: result.entries,
          pagination: {
            total: result.total,
            limit: result.limit,
            offset: result.offset,
            hasMore: result.hasMore,
            nextOffset: result.nextOffset,
          },
        },
      };
    },
  );
}
