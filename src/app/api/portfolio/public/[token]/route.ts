import { NextResponse } from "next/server";
import { lookupPublicPortfolioByToken } from "@/lib/portfolios";
import { getPortfolioRobotsMetadata } from "@/lib/portfoliosShared";
import { readDb } from "@/lib/store";

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const db = readDb();
  const result = lookupPublicPortfolioByToken(db, {
    token: decodeURIComponent(token),
    headers: req.headers,
  });

  if (result.status === "rate-limited") {
    return NextResponse.json(
      { error: result.error },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  }

  if (result.status === "not-found") {
    return NextResponse.json(
      { error: "Portfolio unavailable." },
      {
        status: 404,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  }

  const robots = getPortfolioRobotsMetadata(result.portfolio);
  return NextResponse.json(
    { portfolio: result.portfolio },
    {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": robots.headerValue,
      },
    },
  );
}
