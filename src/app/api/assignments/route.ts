import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { AssignmentSubmission } from "@/lib/types";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId");
  const courseId = searchParams.get("courseId");

  const db = readDb();
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  if (!view) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const list = (db.submissions ?? []).filter((s) => {
    if (s.universityId !== universityId) return false;
    if (courseId && s.courseId !== courseId) return false;
    if (view.editor) return true;
    return s.learnerEmail === user.email;
  });

  return NextResponse.json({ submissions: list });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    itemId?: string;
    answerText?: string;
    attachmentName?: string;
    attachmentUrl?: string;
    attachmentDataUrl?: string;
  } | null;

  if (!body?.universityId || !body?.courseId || !body?.itemId) {
    return NextResponse.json(
      { error: "universityId, courseId, and itemId are required." },
      { status: 400 },
    );
  }
  if (
    !body.answerText?.trim() &&
    !body.attachmentUrl &&
    !body.attachmentDataUrl
  ) {
    return NextResponse.json(
      { error: "Enter an answer or attach a file or photo." },
      { status: 400 },
    );
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === body.universityId);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const course = view?.courses.find((c) => c.id === body.courseId);
  if (!course || !course.study) {
    return NextResponse.json(
      { error: "Enrol in this course before handing in work." },
      { status: 403 },
    );
  }

  const submission: AssignmentSubmission = {
    id: crypto.randomUUID(),
    universityId: body.universityId,
    courseId: body.courseId,
    itemId: body.itemId,
    learnerEmail: user.email,
    learnerName: user.name,
    answerText: body.answerText?.trim() || undefined,
    attachmentName: body.attachmentName,
    attachmentUrl: body.attachmentUrl,
    attachmentDataUrl: body.attachmentDataUrl,
    status: "submitted",
    createdAt: new Date().toISOString(),
  };

  db.submissions ??= [];
  db.submissions.unshift(submission);
  writeDb(db);

  return NextResponse.json({ submission }, { status: 201 });
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    submissionId?: string;
    teacherComment?: string;
    markReviewed?: boolean;
  } | null;

  if (!body?.submissionId) {
    return NextResponse.json(
      { error: "submissionId is required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const submission = (db.submissions ?? []).find(
    (s) => s.id === body.submissionId,
  );
  if (!submission) {
    return NextResponse.json(
      { error: "Submission not found." },
      { status: 404 },
    );
  }

  const uni = db.universities.find((u) => u.id === submission.universityId);
  const isEditor =
    uni &&
    (uni.ownerEmail === user.email ||
      (uni.collabMode !== "solo" && uni.collaborators.includes(user.email)));
  if (!isEditor && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (body.teacherComment !== undefined) {
    submission.teacherComment = body.teacherComment.trim();
  }
  if (body.markReviewed) {
    submission.status = "reviewed";
    submission.reviewedBy = user.email;
    submission.reviewedAt = new Date().toISOString();
  }
  writeDb(db);

  return NextResponse.json({ submission });
}
