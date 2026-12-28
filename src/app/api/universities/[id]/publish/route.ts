import { NextResponse } from "next/server";
import { PublishError, publishUniversityAll } from "@/lib/publish";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { Offer } from "@/lib/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const url = new URL(req.url);
  const queryDryRun =
    url.searchParams.get("dryRun") === "true" ||
    url.searchParams.get("dryRun") === "1";

  const body = (await req.json().catch(() => ({}))) as {
    courseIds?: string[];
    courseVisibility?: Offer;
    dryRun?: boolean;
  } | null;

  const dryRun = queryDryRun || Boolean(body?.dryRun);

  try {
    const db = readDb();
    const result = publishUniversityAll(db, {
      universityId: id,
      actorEmail: user.email,
      courseIds: body?.courseIds,
      courseVisibility: body?.courseVisibility,
      dryRun,
    });
    if (!dryRun) {
      writeDb(db);
    }
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PublishError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }
}
