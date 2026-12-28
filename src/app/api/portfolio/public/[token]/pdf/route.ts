import { NextResponse } from "next/server";
import { generatePortfolioPdfBytes } from "@/lib/portfolioPdf";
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

  const url = new URL(req.url);
  const verifyBase = `${url.origin}/verify`;
  const bytes = generatePortfolioPdfBytes(
    {
      displayName: result.portfolio.displayName,
      bio: result.portfolio.bio,
      items: result.portfolio.items,
    },
    verifyBase,
  );
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const slug =
    result.portfolio.displayName
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "learner";
  const robots = getPortfolioRobotsMetadata(result.portfolio);

  return new NextResponse(copy, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${slug}-portfolio.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": robots.headerValue,
    },
  });
}
