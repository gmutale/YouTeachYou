import { NextResponse } from "next/server";
import {
  QuizError,
  reviewQuizOpenResponse,
  submitQuizAttempt,
} from "@/lib/quizzes";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    quizId?: string;
    expectedOwnerEmail?: string;
    responses?: Array<{
      questionId: string;
      selectedOptionIndex?: number;
      shortAnswer?: string;
      openText?: string;
      attachmentName?: string;
      attachmentUrl?: string;
    }>;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this quiz answer.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const { attempt, evaluation } = submitQuizAttempt(db, {
      quizId: body?.quizId ?? "",
      learnerEmail: user.email,
      learnerName: user.name,
      responses: body?.responses ?? [],
    });
    writeDb(db);
    return NextResponse.json({ attempt, evaluation }, { status: 201 });
  } catch (err) {
    if (err instanceof QuizError) {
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
    attemptId?: string;
    questionId?: string;
    status?: "submitted" | "returned" | "reviewed";
    teacherComment?: string;
  } | null;

  if (
    body?.status !== "submitted" &&
    body?.status !== "returned" &&
    body?.status !== "reviewed"
  ) {
    return NextResponse.json(
      { error: "Status must be submitted, returned, or reviewed." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    const attempt = reviewQuizOpenResponse(db, {
      attemptId: body?.attemptId ?? "",
      questionId: body?.questionId ?? "",
      status: body.status,
      teacherComment: body?.teacherComment,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ attempt });
  } catch (err) {
    if (err instanceof QuizError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
