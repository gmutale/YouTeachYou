import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createTeachBackComment,
  moderateTeachBackComment,
  reportTeachBackComment,
  TeachBackError,
} from "@/lib/teachBacks";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to comment on teach-backs." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    body?: string;
    parentCommentId?: string;
    expectedOwnerEmail?: string;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this comment.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const comment = createTeachBackComment(db, {
      teachBackId: id,
      parentCommentId: body?.parentCommentId,
      body: body?.body ?? "",
      authorEmail: user.email,
      authorDisplayName: user.name,
      authorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json(
      {
        comment: {
          id: comment.id,
          teachBackId: comment.teachBackId,
          parentCommentId: comment.parentCommentId,
          authorDisplayName: comment.authorDisplayName,
          isTeacherAnswer: comment.isTeacherAnswer,
          body: comment.body,
          status: comment.status,
          heldReason: comment.heldReason,
          pinned: comment.pinned,
          createdAt: comment.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof TeachBackError) {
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
      | "unpin";
    commentId?: string;
    reason?: string;
  } | null;

  try {
    const db = readDb();
    const action = body?.action;

    if (action === "report") {
      const res = reportTeachBackComment(db, {
        commentId: body?.commentId ?? "",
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
      const comment = moderateTeachBackComment(db, {
        commentId: body?.commentId ?? "",
        action,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({
        ok: true,
        status: comment.status,
        pinned: comment.pinned,
      });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof TeachBackError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
