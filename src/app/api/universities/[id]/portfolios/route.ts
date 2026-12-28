import { NextResponse } from "next/server";
import { isMemberOfUniversity } from "@/lib/portfolioAccess";
import { getUniversitySharedPortfolios } from "@/lib/portfolios";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  if (!user.isAdmin && !isMemberOfUniversity(db, uni, user.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const portfolios = getUniversitySharedPortfolios(db, {
    universityId: uni.id,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
  });

  return NextResponse.json(
    { portfolios },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
