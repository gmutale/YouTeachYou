import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { effectiveScheduleWindow, evaluateSchedule } from "@/lib/schedule";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { AssignmentSubmission } from "@/lib/types";
import { universityView } from "@/lib/universities";
import { validateAssignmentAttachmentUrl } from "@/lib/uploads";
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
    expectedOwnerEmail?: string;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this hand-in.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  if (!body?.universityId || !body?.courseId || !body?.itemId) {
    return NextResponse.json(
      { error: "universityId, courseId, and itemId are required." },
      { status: 400 },
    );
  }
  if (!body.answerText?.trim() && !body.attachmentUrl) {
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
      {
        error: "Enrol in this course before handing in work.",
        code: "NOT_ENROLLED",
      },
      { status: 403 },
    );
  }

  const attachmentCheck = validateAssignmentAttachmentUrl(
    db,
    user.email,
    body.universityId,
    body.courseId,
    body.attachmentUrl,
  );
  if (!attachmentCheck.ok) {
    return NextResponse.json(
      { error: attachmentCheck.error },
      { status: attachmentCheck.status },
    );
  }

  // Validate that itemId exists in the course and is a project
  const rawCourse = uni.courses.find((c) => c.id === body.courseId);
  const targetItem = rawCourse?.items.find((i) => i.id === body.itemId);
  if (!targetItem || targetItem.type !== "project") {
    return NextResponse.json(
      { error: "Assignment project not found in this course." },
      { status: 400 },
    );
  }

  if (!view?.editor && !user.isAdmin) {
    const scheduleStatus = evaluateSchedule(
      effectiveScheduleWindow(uni, rawCourse, targetItem),
    );
    if (!scheduleStatus.active) {
      return NextResponse.json(
        {
          error:
            scheduleStatus.reason ||
            "This assignment is outside its scheduled availability window.",
          code: "OUTSIDE_SCHEDULE_WINDOW",
        },
        { status: 403 },
      );
    }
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
    status?: "submitted" | "returned" | "reviewed";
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
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const isEditor = Boolean(view?.editor) || user.isAdmin;

  // Learners can resubmit their own returned work within the strict schedule window
  if (
    body.status === "submitted" &&
    submission.learnerEmail === user.email &&
    !isEditor
  ) {
    const rawCourse = uni.courses.find((c) => c.id === submission.courseId);
    const targetItem = rawCourse?.items.find((i) => i.id === submission.itemId);
    const scheduleStatus = evaluateSchedule(
      effectiveScheduleWindow(uni, rawCourse, targetItem),
    );
    if (!scheduleStatus.active) {
      return NextResponse.json(
        {
          error:
            scheduleStatus.reason ||
            "This assignment is outside its scheduled availability window.",
          code: "OUTSIDE_SCHEDULE_WINDOW",
        },
        { status: 403 },
      );
    }
    submission.status = "submitted";
    writeDb(db);
    return NextResponse.json({ submission });
  }

  if (!isEditor) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (body.teacherComment !== undefined) {
    submission.teacherComment = body.teacherComment.trim();
  }
  const nextStatus =
    body.status === "returned"
      ? "returned"
      : body.status === "reviewed" || body.markReviewed
        ? "reviewed"
        : undefined;
  if (nextStatus) {
    submission.status = nextStatus;
    submission.reviewedBy = user.email;
    submission.reviewedAt = new Date().toISOString();
  }
  writeDb(db);

  return NextResponse.json({ submission });
}
