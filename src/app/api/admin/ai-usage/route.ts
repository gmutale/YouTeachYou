import { NextResponse } from "next/server";
import { listAiUsageLogs } from "@/lib/ai/buildManager";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return NextResponse.json({ error: "Administrator access required." }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const limit = Number(searchParams.get("limit") ?? 50);
  const offset = Number(searchParams.get("offset") ?? 0);

  const db = readDb();
  const data = listAiUsageLogs(db, {
    limit: Number.isFinite(limit) ? limit : 50,
    offset: Number.isFinite(offset) ? offset : 0,
  });
  return NextResponse.json(data);
}
