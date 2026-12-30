import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getAdminTtsUsageReport } from "@/lib/tts/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const rawLimit = Number(new URL(req.url).searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
    : 50;

  const db = readDb();
  const report = getAdminTtsUsageReport(db, { limit });
  return NextResponse.json(report, {
    headers: { "Cache-Control": "no-store" },
  });
}
