import { summarizeApiToken } from "@/lib/apiTokens";
import { handleApiV1 } from "@/lib/apiV1";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/me", requiredScope: "read" },
    (ctx) => {
      return {
        status: 200,
        body: {
          user: {
            email: ctx.user.email,
            name: ctx.user.name,
            isAdmin: ctx.user.isAdmin,
            creatorStatus: ctx.user.creatorStatus,
            publishingPaid: ctx.user.publishingPaid,
            canPublish: ctx.user.canPublish,
          },
          token: summarizeApiToken(ctx.token),
        },
      };
    },
  );
}
