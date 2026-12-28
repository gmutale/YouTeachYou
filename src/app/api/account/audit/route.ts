import { NextResponse } from "next/server";
import { listApiAuditLogs } from "@/lib/apiAudit";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const all = searchParams.get("all") === "true" && user.isAdmin;
  const limit = Number.parseInt(searchParams.get("limit") ?? "50", 10);
  const offset = Number.parseInt(searchParams.get("offset") ?? "0", 10);

  const db = readDb();
  const result = listApiAuditLogs(db, {
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
    all,
    limit: Number.isFinite(limit) ? limit : 50,
    offset: Number.isFinite(offset) ? offset : 0,
  });

  return NextResponse.json({
    ...result,
    isAdmin: user.isAdmin,
    showingAll: all,
  });
}
