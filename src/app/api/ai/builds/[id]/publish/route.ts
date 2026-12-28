import { NextResponse } from "next/server";
import { BuildManagerError, markBuildPublished } from "@/lib/ai/buildManager";
import { PublishError, publishUniversityAll } from "@/lib/publish";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { Offer } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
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
    const build = (db.aiBuilds ?? []).find((b) => b.id === id);
    if (!build) {
      return NextResponse.json({ error: "Build not found." }, { status: 404 });
    }
    if (build.userEmail.toLowerCase() !== user.email.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const createdUni = build.createdResources.find(
      (r) => r.type === "university",
    );
    const universityId = createdUni?.id || build.targetUniversityId;
    if (!universityId) {
      return NextResponse.json(
        { error: "This build did not create or target a university to publish." },
        { status: 400 },
      );
    }

    // If the build added courses to an existing university, default to those
    // created courses unless the caller passes explicit courseIds.
    let courseIds = body?.courseIds;
    if (!courseIds && !createdUni) {
      const createdCourses = build.createdResources
        .filter((r) => r.type === "course" && r.universityId === universityId)
        .map((r) => r.id);
      if (createdCourses.length > 0) {
        courseIds = createdCourses;
      }
    }

    const result = publishUniversityAll(db, {
      universityId,
      actorEmail: user.email,
      courseIds,
      courseVisibility: body?.courseVisibility,
      dryRun,
    });

    if (!dryRun) {
      writeDb(db);
      markBuildPublished(db, { buildId: id, userEmail: user.email });
    }

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PublishError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    if (err instanceof BuildManagerError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: "Could not publish build." },
      { status: 500 },
    );
  }
}
