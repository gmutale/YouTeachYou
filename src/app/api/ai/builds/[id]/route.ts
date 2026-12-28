import { NextResponse } from "next/server";
import { sanitizeBuildForClient } from "@/lib/ai/buildManager";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
  const db = readDb();
  const build = (db.aiBuilds ?? []).find((b) => b.id === id);
  if (!build) {
    return NextResponse.json({ error: "Build not found." }, { status: 404 });
  }
  if (build.userEmail.toLowerCase() !== user.email.toLowerCase() && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  return NextResponse.json({ build: sanitizeBuildForClient(build) });
}
