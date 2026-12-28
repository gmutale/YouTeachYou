import { NextResponse } from "next/server";
import { getOpenApiSpec } from "@/lib/openapiSpec";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getOpenApiSpec(), {
    headers: {
      "Cache-Control": "public, max-age=300",
    },
  });
}
