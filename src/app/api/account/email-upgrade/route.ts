import { NextResponse } from "next/server";
import { unstable_update } from "@/auth";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/email";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  confirmEmailUpgrade,
  EMAIL_UPGRADE_TTL_MS,
  requestEmailUpgrade,
  StudentError,
  studentIdentifier,
} from "@/lib/students";

const EMAIL_DISABLED_ERROR =
  "Self-serve email confirmation is unavailable until email delivery is configured. Ask your university administrator to confirm your email in person.";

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
    selfServeEnabled: isEmailDeliveryConfigured(),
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
      if (!isEmailDeliveryConfigured()) {
        return NextResponse.json(
          { error: EMAIL_DISABLED_ERROR },
          { status: 503 },
        );
      }
      const result = requestEmailUpgrade(db, user.email, body.newEmail ?? "");
      const ttlMinutes = Math.round(EMAIL_UPGRADE_TTL_MS / 60_000);
      try {
        await sendEmail({
          to: result.newEmail,
          subject: "Confirm your You Teach You email address",
          text: [
            "You requested to link this email address to your You Teach You account.",
            "",
            `Your confirmation code is: ${result.code}`,
            "",
            `This code expires in ${ttlMinutes} minutes. If you did not request this, you can ignore this email.`,
          ].join("\n"),
        });
      } catch {
        // Do not save a pending upgrade token if delivery failed.
        return NextResponse.json(
          {
            error:
              "Could not send the confirmation email right now. Please try again later or ask a university administrator to confirm your email in person.",
          },
          { status: 502 },
        );
      }
      writeDb(db);
      // Never return the confirmation code in the HTTP response.
      return NextResponse.json({
        ok: true,
        newEmail: result.newEmail,
        expiresInMinutes: ttlMinutes,
      });
    }

    if (body?.action === "confirm") {
      if (!isEmailDeliveryConfigured()) {
        return NextResponse.json(
          { error: EMAIL_DISABLED_ERROR },
          { status: 503 },
        );
      }
      let student;
      try {
        student = confirmEmailUpgrade(db, user.email, body.code ?? "");
      } finally {
        // Always persist incremented failed attempt counts or expired/exhausted token removals.
        writeDb(db);
      }

      let sessionRefreshed = false;
      if (student.email) {
        try {
          await unstable_update({ user: { email: student.email } });
          sessionRefreshed = true;
        } catch {
          sessionRefreshed = false;
        }
      }

      return NextResponse.json({
        ok: true,
        email: student.email,
        oldEmail: user.email,
        sessionRefreshed,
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
          {
            error:
              "Add and confirm an email before turning off ID + PIN sign-in.",
          },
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
