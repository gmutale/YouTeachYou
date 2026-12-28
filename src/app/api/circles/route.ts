import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createStudyCircle,
  getStudyCircleView,
  getUpcomingMeetupRemindersForUser,
  listCourseStudyCircles,
  listUniversityStudyCirclesForOversight,
  StudyCircleError,
} from "@/lib/studyCircles";
import type { StudyCircleJoinPolicy } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to access study circles." },
      { status: 401 },
    );
  }

  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || "";
  const courseId = searchParams.get("courseId")?.trim() || "";
  const oversight = searchParams.get("oversight") === "1";
  const reminders = searchParams.get("reminders") === "1";

  try {
    const db = readDb();

    if (reminders) {
      const items = getUpcomingMeetupRemindersForUser(db, {
        viewerEmail: user.email,
      });
      return NextResponse.json({ reminders: items });
    }

    if (oversight && universityId) {
      const data = listUniversityStudyCirclesForOversight(db, {
        universityId,
        viewerEmail: user.email,
        viewerIsAdmin: user.isAdmin,
      });
      return NextResponse.json(data);
    }

    if (!universityId || !courseId) {
      return NextResponse.json(
        { error: "universityId and courseId are required." },
        { status: 400 },
      );
    }

    const data = listCourseStudyCircles(db, {
      universityId,
      courseId,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof StudyCircleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to start a study circle." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    name?: string;
    description?: string;
    joinPolicy?: StudyCircleJoinPolicy;
    progressSharingEnabled?: boolean;
  } | null;

  try {
    const db = readDb();
    const created = createStudyCircle(db, {
      universityId: body?.universityId ?? "",
      courseId: body?.courseId ?? "",
      name: body?.name ?? "",
      description: body?.description,
      joinPolicy: body?.joinPolicy,
      progressSharingEnabled: Boolean(body?.progressSharingEnabled),
      creatorEmail: user.email,
      creatorDisplayName: user.name,
      creatorIsAdmin: user.isAdmin,
    });
    writeDb(db);

    const view = getStudyCircleView(db, {
      circleId: created.id,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ circle: view }, { status: 201 });
  } catch (err) {
    if (err instanceof StudyCircleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
