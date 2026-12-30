import { NextResponse } from "next/server";
import { getTeacherLearnerPathProgress } from "@/lib/learningPaths";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  resetStudentPin,
  StudentError,
  studentIdentifier,
} from "@/lib/students";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }

  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  if (!view?.editor && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const studentsByIdent = new Map(
    Object.values(db.students ?? {})
      .filter((s) => s.universityId === id)
      .map((s) => [studentIdentifier(s), s]),
  );

  // Include every learner (Google/email accounts + student-PIN accounts)
  const allIdents = [
    ...new Set([
      ...(uni.learners ?? []),
      ...uni.courses.flatMap((c) => c.learners ?? []),
      ...studentsByIdent.keys(),
    ]),
  ];

  const learners = allIdents.map((ident) => {
    const stu = studentsByIdent.get(ident);
    const acc = db.accounts?.[ident];
    const sharing = uni.progressSharing?.[ident];
    const bothAgreed = Boolean(
      sharing?.teacherRequested && sharing?.learnerApproved,
    );
    const doneSet = new Set(uni.progress?.[ident] ?? []);

    const progressByCourse = bothAgreed
      ? uni.courses.map((c) => ({
          courseId: c.id,
          courseTitle: c.title,
          completedCount: c.items.filter((i) => doneSet.has(i.id)).length,
          totalCount: c.items.length,
          languages: Object.keys(c.translations ?? {}),
        }))
      : null;

    const handIns = bothAgreed
      ? [
          ...(db.submissions ?? [])
            .filter((s) => s.universityId === id && s.learnerEmail === ident)
            .map((s) => {
              const c = uni.courses.find((cr) => cr.id === s.courseId);
              const it = c?.items.find((i) => i.id === s.itemId);
              return {
                id: s.id,
                courseTitle: c?.title ?? "Course",
                itemTitle: it?.title ?? "Project",
                status: s.status,
                createdAt: s.createdAt,
              };
            }),
          ...(db.teachBacks ?? [])
            .filter(
              (tb) =>
                tb.universityId === id &&
                tb.authorEmail === ident &&
                tb.submittedForReview &&
                tb.status !== "removed",
            )
            .map((tb) => {
              const c = uni.courses.find((cr) => cr.id === tb.courseId);
              const it = c?.items.find((i) => i.id === tb.itemId);
              return {
                id: tb.id,
                courseTitle: c?.title ?? "Course",
                itemTitle: `${it?.title ?? "Lesson"} · Teach-back: ${tb.title}`,
                status: tb.reviewStatus ?? "submitted",
                createdAt: tb.createdAt,
              };
            }),
        ]
      : null;

    const learningPaths = bothAgreed
      ? getTeacherLearnerPathProgress(db, {
          universityId: id,
          learnerEmail: ident,
          actorEmail: user.email,
          actorIsAdmin: user.isAdmin,
        })
      : null;

    return {
      ident,
      studentId: stu?.id,
      displayName: stu?.displayName || acc?.name || ident,
      email: stu ? stu.email : ident,
      isStudentPin: Boolean(stu),
      lastActiveAt: stu?.lastActiveAt,
      lockedUntil: stu?.lockedUntil,
      teacherRequestedProgress: Boolean(sharing?.teacherRequested),
      learnerApprovedProgress: Boolean(sharing?.learnerApproved),
      progressByCourse,
      handIns,
      learningPaths,
    };
  });

  return NextResponse.json({ learners });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  if (uni.ownerEmail !== user.email && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!user.isAdmin && !canPublishUniversity(db, uni.ownerEmail)) {
    return NextResponse.json(
      {
        error:
          "Creating student ID and PIN accounts requires an approved creator account and an active Publishing Pass.",
      },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      displayName?: string;
      pin?: string;
      studentId?: string;
      consentConfirmed?: boolean;
      email?: string;
    } | null;

    const student = createStudentAccount(db, {
      universityId: id,
      displayName: body?.displayName ?? "",
      pin: body?.pin ?? "",
      studentId: body?.studentId,
      consentConfirmed: Boolean(body?.consentConfirmed),
      createdBy: user.email,
      email: body?.email,
    });
    writeDb(db);

    return NextResponse.json(
      {
        student: {
          id: student.id,
          displayName: student.displayName,
          email: student.email,
          createdAt: student.createdAt,
          lastActiveAt: student.lastActiveAt,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof StudentError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    throw error;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  const isEditor = Boolean(view?.editor) || user.isAdmin;

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "resetPin"
      | "confirmEmail"
      | "toggleTeacherProgress"
      | "toggleLearnerProgress";
    studentId?: string;
    newPin?: string;
    newEmail?: string;
    email?: string;
  } | null;

  try {
    if (body?.action === "toggleLearnerProgress") {
      uni.progressSharing ??= {};
      const current = uni.progressSharing[user.email] ?? {};
      uni.progressSharing[user.email] = {
        ...current,
        learnerApproved: !current.learnerApproved,
      };
      writeDb(db);
      return NextResponse.json({
        sharing: uni.progressSharing[user.email],
      });
    }

    if (!isEditor) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (body?.action === "resetPin") {
      const student = resetStudentPin(
        db,
        id,
        body.studentId ?? "",
        body.newPin ?? "",
      );
      writeDb(db);
      return NextResponse.json({ ok: true, id: student.id });
    }

    if (body?.action === "confirmEmail") {
      if (uni.ownerEmail !== user.email && !user.isAdmin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const { student } = adminConfirmStudentEmail(
        db,
        id,
        body.studentId ?? "",
        body.newEmail ?? "",
      );
      writeDb(db);
      return NextResponse.json({
        ok: true,
        id: student.id,
        email: student.email,
      });
    }

    if (body?.action === "toggleTeacherProgress") {
      const ident = body.email?.trim().toLowerCase();
      if (!ident) {
        return NextResponse.json(
          { error: "Learner identifier required." },
          { status: 400 },
        );
      }
      uni.progressSharing ??= {};
      const current = uni.progressSharing[ident] ?? {};
      uni.progressSharing[ident] = {
        ...current,
        teacherRequested: !current.teacherRequested,
      };
      writeDb(db);
      return NextResponse.json({
        sharing: uni.progressSharing[ident],
      });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (error) {
    if (error instanceof StudentError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    throw error;
  }
}
