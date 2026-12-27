import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createStudentAccount,
  linkStudentEmail,
  resetStudentPin,
  StudentError,
  studentIdentifier,
} from "@/lib/students";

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
  const isOwnerOrEditor =
    uni.ownerEmail === user.email || uni.collaborators.includes(user.email);
  if (!isOwnerOrEditor && !user.isAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const students = Object.values(db.students ?? {})
    .filter((s) => s.universityId === id)
    .map((s) => {
      const ident = studentIdentifier(s);
      const sharing = uni.progressSharing?.[ident];
      const bothAgreed = Boolean(
        sharing?.teacherRequested && sharing?.learnerApproved,
      );
      const completedCount = bothAgreed ? (uni.progress?.[ident]?.length ?? 0) : null;
      return {
        id: s.id,
        displayName: s.displayName,
        email: s.email,
        consentConfirmed: s.consentConfirmed,
        consentAt: s.consentAt,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        lockedUntil: s.lockedUntil,
        failedAttempts: s.failedAttempts,
        teacherRequestedProgress: Boolean(sharing?.teacherRequested),
        learnerApprovedProgress: Boolean(sharing?.learnerApproved),
        completedCount,
      };
    });

  return NextResponse.json({ students });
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
  const isOwnerOrEditor =
    uni.ownerEmail === user.email ||
    uni.collaborators.includes(user.email) ||
    user.isAdmin;

  const body = (await req.json().catch(() => null)) as {
    action?: "resetPin" | "linkEmail" | "toggleTeacherProgress" | "toggleLearnerProgress";
    studentId?: string;
    newPin?: string;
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

    if (!isOwnerOrEditor) {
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

    if (body?.action === "linkEmail") {
      const student = linkStudentEmail(
        db,
        id,
        body.studentId ?? "",
        body.email ?? "",
      );
      writeDb(db);
      return NextResponse.json({ ok: true, id: student.id, email: student.email });
    }

    if (body?.action === "toggleTeacherProgress") {
      const ident = body.email?.trim().toLowerCase();
      if (!ident) {
        return NextResponse.json({ error: "Learner identifier required." }, { status: 400 });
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
