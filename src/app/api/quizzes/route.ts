import { NextResponse } from "next/server";
import {
  createQuiz,
  deleteQuiz,
  getVisibleQuizAttempts,
  QuizError,
  updateQuiz,
} from "@/lib/quizzes";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { hasMutualProgressConsent } from "@/lib/students";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || "";
  const courseId = searchParams.get("courseId")?.trim() || "";
  const itemId = searchParams.get("itemId")?.trim() || undefined;

  if (!universityId || !courseId) {
    return NextResponse.json(
      { error: "universityId and courseId are required." },
      { status: 400 },
    );
  }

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
  const course = view?.courses.find((c) => c.id === courseId);
  if (!view || !course || (!course.study && !view.editor && !user.isAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const activeItemIds = new Set(
    course.items.filter((i) => !i.locked).map((i) => i.id),
  );

  const quizzes = (db.quizzes ?? []).filter((q) => {
    if (q.universityId !== universityId || q.courseId !== courseId) return false;
    if (itemId !== undefined) {
      return (q.itemId ?? "") === itemId;
    }
    if (!view.editor && !user.isAdmin && q.itemId && !activeItemIds.has(q.itemId)) {
      return false;
    }
    return true;
  });

  const attempts = getVisibleQuizAttempts(db, {
    universityId,
    courseId,
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
  });

  return NextResponse.json({
    quizzes,
    attempts,
    myProgressShared: hasMutualProgressConsent(uni, user.email),
    isEditor: Boolean(view.editor || user.isAdmin),
  });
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
    title?: string;
    instructions?: string;
    showScoreToTeacher?: boolean;
    questions?: unknown;
  } | null;

  try {
    const db = readDb();
    const quiz = createQuiz(db, {
      universityId: body?.universityId ?? "",
      courseId: body?.courseId ?? "",
      itemId: body?.itemId,
      title: body?.title ?? "",
      instructions: body?.instructions,
      showScoreToTeacher: body?.showScoreToTeacher,
      questions: body?.questions,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ quiz }, { status: 201 });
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
    quizId?: string;
    title?: string;
    instructions?: string;
    showScoreToTeacher?: boolean;
    questions?: unknown;
  } | null;

  try {
    const db = readDb();
    const quiz = updateQuiz(db, {
      quizId: body?.quizId ?? "",
      title: body?.title,
      instructions: body?.instructions,
      showScoreToTeacher: body?.showScoreToTeacher,
      questions: body?.questions,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ quiz });
  } catch (err) {
    if (err instanceof QuizError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function DELETE(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const quizId = searchParams.get("quizId")?.trim() || "";

  try {
    const db = readDb();
    deleteQuiz(db, {
      quizId,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof QuizError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
