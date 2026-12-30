import { buildApiMePayload, handleApiV1 } from "@/lib/apiV1";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/me", requiredScope: "read" },
    (ctx) => ({
      status: 200,
      body: buildApiMePayload(ctx),
    }),
  );
}
