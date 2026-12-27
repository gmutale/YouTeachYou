import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  confirmEmailUpgrade,
  requestEmailUpgrade,
  StudentError,
  studentIdentifier,
} from "@/lib/students";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === user.email,
  );
  return NextResponse.json({
    isStudentAccount: Boolean(student),
    studentId: student?.id,
    email: student?.email,
    pinLoginEnabled: student?.pinLoginEnabled ?? true,
    pendingNewEmail: db.emailUpgrades?.[user.email]?.newEmail,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?: "request" | "confirm" | "togglePinLogin";
    newEmail?: string;
    code?: string;
    enabled?: boolean;
  } | null;

  const db = readDb();
  try {
    if (body?.action === "request") {
      const result = requestEmailUpgrade(db, user.email, body.newEmail ?? "");
      writeDb(db);
      return NextResponse.json({
        ok: true,
        newEmail: result.newEmail,
        // Returned in-app until email delivery is added in a later phase
        confirmationCode: result.code,
      });
    }

    if (body?.action === "confirm") {
      const student = confirmEmailUpgrade(db, user.email, body.code ?? "");
      writeDb(db);
      return NextResponse.json({
        ok: true,
        email: student.email,
      });
    }

    if (body?.action === "togglePinLogin") {
      const student = Object.values(db.students ?? {}).find(
        (s) => studentIdentifier(s) === user.email,
      );
      if (!student) {
        return NextResponse.json(
          { error: "Student account not found." },
          { status: 404 },
        );
      }
      if (!body.enabled && !student.email) {
        return NextResponse.json(
          { error: "Add and confirm an email before turning off ID + PIN sign-in." },
          { status: 400 },
        );
      }
      student.pinLoginEnabled = Boolean(body.enabled);
      writeDb(db);
      return NextResponse.json({
        ok: true,
        pinLoginEnabled: student.pinLoginEnabled,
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
