import { summarizeApiToken } from "@/lib/apiTokens";
import { handleApiV1 } from "@/lib/apiV1";
import type { PassKind } from "@/lib/types";
import type { PassStatus } from "@/lib/vetting";

export const dynamic = "force-dynamic";

function formatApiPassStatus(st: PassStatus) {
  return {
    active: st.active,
    status: st.reason,
    plan: st.plan ?? null,
    expiresAt: st.expiresAt ?? null,
    requiresApproval: st.requiresApproval,
  };
}

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/me", requiredScope: "read" },
    (ctx) => {
      const passes: Record<
        PassKind,
        ReturnType<typeof formatApiPassStatus>
      > = {
        publishing: formatApiPassStatus(ctx.user.passes.publishing),
        voice: formatApiPassStatus(ctx.user.passes.voice),
        certificates: formatApiPassStatus(ctx.user.passes.certificates),
        builder: formatApiPassStatus(ctx.user.passes.builder),
      };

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
            passes,
          },
          token: summarizeApiToken(ctx.token),
        },
      };
    },
  );
}
