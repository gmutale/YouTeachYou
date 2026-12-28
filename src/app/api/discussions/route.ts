import { NextResponse } from "next/server";
import {
  createDiscussionPost,
  DiscussionError,
  getLessonDiscussionThread,
  moderateDiscussionPost,
  reportDiscussionPost,
  setLearnerDiscussionPaused,
  setLessonThreadLocked,
  updateCourseDiscussionSettings,
} from "@/lib/discussions";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { DiscussionVisibility } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || "";
  const courseId = searchParams.get("courseId")?.trim() || "";
  const itemId = searchParams.get("itemId")?.trim() || "";

  if (!universityId || !courseId || !itemId) {
    return NextResponse.json(
      { error: "universityId, courseId, and itemId are required." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    const thread = getLessonDiscussionThread(db, {
      universityId,
      courseId,
      itemId,
      viewerEmail: user.isGuest ? "" : user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ thread });
  } catch (err) {
    if (err instanceof DiscussionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to post in lesson discussions." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    itemId?: string;
    parentPostId?: string;
    body?: string;
    attachmentName?: string;
    attachmentUrl?: string;
    expectedOwnerEmail?: string;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this discussion post.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const post = createDiscussionPost(db, {
      universityId: body?.universityId ?? "",
      courseId: body?.courseId ?? "",
      itemId: body?.itemId ?? "",
      parentPostId: body?.parentPostId,
      body: body?.body ?? "",
      attachmentName: body?.attachmentName,
      attachmentUrl: body?.attachmentUrl,
      authorEmail: user.email,
      authorDisplayName: user.name,
      authorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json(
      {
        post: {
          id: post.id,
          itemId: post.itemId,
          parentPostId: post.parentPostId,
          authorDisplayName: post.authorDisplayName,
          isTeacherAnswer: post.isTeacherAnswer,
          body: post.body,
          status: post.status,
          heldReason: post.heldReason,
          pinned: post.pinned,
          createdAt: post.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof DiscussionError) {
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
      | "report"
      | "approve"
      | "hide"
      | "remove"
      | "restore"
      | "pin"
      | "unpin"
      | "lockThread"
      | "pauseLearner"
      | "updateSettings";
    postId?: string;
    universityId?: string;
    courseId?: string;
    itemId?: string;
    reason?: string;
    locked?: boolean;
    learnerEmail?: string;
    paused?: boolean;
    visibility?: DiscussionVisibility;
    allowStudentLinks?: boolean;
    allowStudentImages?: boolean;
    blockedWords?: string[] | string;
  } | null;

  try {
    const db = readDb();
    const action = body?.action;

    if (action === "report") {
      const res = reportDiscussionPost(db, {
        postId: body?.postId ?? "",
        reason: body?.reason ?? "",
        reporterEmail: user.email,
        reporterIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json(res);
    }

    if (
      action === "approve" ||
      action === "hide" ||
      action === "remove" ||
      action === "restore" ||
      action === "pin" ||
      action === "unpin"
    ) {
      const post = moderateDiscussionPost(db, {
        postId: body?.postId ?? "",
        action,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, status: post.status, pinned: post.pinned });
    }

    if (action === "lockThread") {
      const res = setLessonThreadLocked(db, {
        universityId: body?.universityId ?? "",
        courseId: body?.courseId ?? "",
        itemId: body?.itemId ?? "",
        locked: Boolean(body?.locked),
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "pauseLearner") {
      const res = setLearnerDiscussionPaused(db, {
        universityId: body?.universityId ?? "",
        learnerEmail: body?.learnerEmail ?? "",
        paused: Boolean(body?.paused),
        reason: body?.reason,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "updateSettings") {
      const settings = updateCourseDiscussionSettings(db, {
        universityId: body?.universityId ?? "",
        courseId: body?.courseId ?? "",
        visibility: body?.visibility,
        allowStudentLinks: body?.allowStudentLinks,
        allowStudentImages: body?.allowStudentImages,
        blockedWords: body?.blockedWords,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, settings });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof DiscussionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
