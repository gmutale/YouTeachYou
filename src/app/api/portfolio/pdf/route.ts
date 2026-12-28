import { NextResponse } from "next/server";
import { generatePortfolioPdfBytes } from "@/lib/portfolioPdf";
import { getLearnerPortfolioView } from "@/lib/portfolios";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "public" ? "public" : "all";
  const db = readDb();
  const view = getLearnerPortfolioView(db, user.email);
  const items =
    scope === "public" ? view.items.filter((i) => i.isPublic) : view.items;

  const verifyBase = `${url.origin}/verify`;
  const bytes = generatePortfolioPdfBytes(
    {
      displayName: view.displayName,
      bio: view.bio || undefined,
      items,
    },
    verifyBase,
  );
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const slug =
    view.displayName
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "learner";

  return new NextResponse(copy, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${slug}-portfolio.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
