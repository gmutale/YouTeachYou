import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createStudyCirclePost,
  moderateStudyCirclePost,
  reportStudyCirclePost,
  StudyCircleError,
} from "@/lib/studyCircles";
import type { StudyCirclePostKind } from "@/lib/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to post in this study circle." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    body?: string;
    kind?: StudyCirclePostKind;
    expectedOwnerEmail?: string;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this circle post.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const post = createStudyCirclePost(db, {
      circleId: id,
      body: body?.body ?? "",
      kind: body?.kind,
      authorEmail: user.email,
      authorDisplayName: user.name,
      authorIsAdmin: user.isAdmin,
    });
    writeDb(db);

    return NextResponse.json(
      {
        post: {
          id: post.id,
          circleId: post.circleId,
          kind: post.kind,
          authorDisplayName: post.authorDisplayName,
          isTeacherPost: Boolean(post.isTeacherPost),
          body: post.body,
          status: post.status,
          heldReason: post.heldReason,
          createdAt: post.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof StudyCircleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id: circleId } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?: "report" | "approve" | "hide" | "restore" | "remove";
    postId?: string;
    reason?: string;
  } | null;

  try {
    const db = readDb();
    const post = (db.studyCirclePosts ?? []).find(
      (p) => p.id === body?.postId && p.circleId === circleId,
    );
    if (!post) {
      throw new StudyCircleError("Post not found.", 404);
    }

    if (body?.action === "report") {
      const res = reportStudyCirclePost(db, {
        postId: post.id,
        reason: body.reason ?? "",
        reporterEmail: user.email,
        reporterIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json(res);
    }

    if (
      body?.action === "approve" ||
      body?.action === "hide" ||
      body?.action === "restore" ||
      body?.action === "remove"
    ) {
      const updated = moderateStudyCirclePost(db, {
        postId: post.id,
        action: body.action,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, status: updated.status });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof StudyCircleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
