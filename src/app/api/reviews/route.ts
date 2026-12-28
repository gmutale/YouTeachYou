import { NextResponse } from "next/server";
import {
  createCourseReview,
  flagCourseReview,
  getCourseReviewsView,
  getFlaggedReviewsQueue,
  moderateCourseReview,
  ReviewError,
  updateCourseReview,
  upsertTeacherReply,
} from "@/lib/reviews";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function GET(req: Request) {
  const user = await getSessionUser();
  const { searchParams } = new URL(req.url);
  const queue = searchParams.get("queue");
  const universityId = searchParams.get("universityId")?.trim() || "";
  const courseId = searchParams.get("courseId")?.trim() || "";

  try {
    const db = readDb();

    if (queue === "1" || queue === "true") {
      if (user.isGuest) {
        return NextResponse.json({ error: "Sign in first." }, { status: 401 });
      }
      const items = getFlaggedReviewsQueue(db, {
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
        universityId: universityId || undefined,
      });
      return NextResponse.json({ items });
    }

    if (!universityId || !courseId) {
      return NextResponse.json(
        { error: "universityId and courseId are required." },
        { status: 400 },
      );
    }

    const data = getCourseReviewsView(db, {
      universityId,
      courseId,
      viewerEmail: user.isGuest ? "" : user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ data });
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to post a course review." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    answers?: unknown;
    comment?: unknown;
  } | null;

  const universityId =
    typeof body?.universityId === "string" ? body.universityId.trim() : "";
  const courseId =
    typeof body?.courseId === "string" ? body.courseId.trim() : "";

  if (!universityId || !courseId) {
    return NextResponse.json(
      { error: "universityId and courseId are required." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    // Completion, student-account status, and reviewer identity are always
    // computed strictly on the server — never trusted from the request body.
    createCourseReview(db, {
      universityId,
      courseId,
      reviewerEmail: user.email,
      reviewerName: user.name,
      answers: body?.answers,
      comment: body?.comment,
    });
    writeDb(db);
    const data = getCourseReviewsView(db, {
      universityId,
      courseId,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "editReview"
      | "teacherReply"
      | "flag"
      | "hide"
      | "restore"
      | "dismissFlags";
    reviewId?: string;
    answers?: unknown;
    comment?: unknown;
    body?: unknown;
    reason?: unknown;
    detail?: unknown;
  } | null;

  const reviewId =
    typeof body?.reviewId === "string" ? body.reviewId.trim() : "";

  if (!reviewId) {
    return NextResponse.json(
      { error: "reviewId is required." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    const action = body?.action;

    if (action === "editReview") {
      const review = updateCourseReview(db, {
        reviewId,
        reviewerEmail: user.email,
        reviewerName: user.name,
        answers: body?.answers,
        comment: body?.comment,
      });
      writeDb(db);
      const data = getCourseReviewsView(db, {
        universityId: review.universityId,
        courseId: review.courseId,
        viewerEmail: user.email,
        viewerIsAdmin: user.isAdmin,
      });
      return NextResponse.json({ ok: true, data });
    }

    if (action === "teacherReply") {
      const review = upsertTeacherReply(db, {
        reviewId,
        teacherEmail: user.email,
        teacherName: user.name,
        body: body?.body,
      });
      writeDb(db);
      const data = getCourseReviewsView(db, {
        universityId: review.universityId,
        courseId: review.courseId,
        viewerEmail: user.email,
        viewerIsAdmin: user.isAdmin,
      });
      return NextResponse.json({ ok: true, data });
    }

    if (action === "flag") {
      const res = flagCourseReview(db, {
        reviewId,
        reporterEmail: user.email,
        reporterIsAdmin: user.isAdmin,
        reason: body?.reason,
        detail: body?.detail,
      });
      writeDb(db);
      return NextResponse.json(res);
    }

    if (action === "hide" || action === "restore" || action === "dismissFlags") {
      const review = moderateCourseReview(db, {
        reviewId,
        action,
        reason: body?.reason,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({
        ok: true,
        status: review.status,
        hiddenReason: review.hiddenReason,
      });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof ReviewError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
