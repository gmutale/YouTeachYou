import { NextResponse } from "next/server";
import { verifyStripeCheckoutSession } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { grantPass, isStudentPinIdentifier } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (user.isStudentPinAccount || isStudentPinIdentifier(user.email)) {
    return NextResponse.json(
      {
        error: "Student ID and PIN accounts cannot hold passes.",
        code: "STUDENT_ACCOUNT_FORBIDDEN",
      },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    sessionId?: string;
  } | null;
  if (!body?.sessionId) {
    return NextResponse.json(
      { error: "sessionId is required." },
      { status: 400 },
    );
  }

  const verification = await verifyStripeCheckoutSession(body.sessionId);
  if (!verification.paid) {
    return NextResponse.json(
      { error: "Payment not completed." },
      { status: 402 },
    );
  }

  const targetEmail = (verification.email || user.email).trim().toLowerCase();
  if (isStudentPinIdentifier(targetEmail)) {
    return NextResponse.json(
      { error: "Student ID and PIN accounts cannot hold passes." },
      { status: 403 },
    );
  }

  const pass = verification.pass ?? "publishing";
  const plan = verification.plan === "annual" ? "annual" : "monthly";
  const db = readDb();
  const passRecord = grantPass(db, targetEmail, {
    kind: pass,
    plan,
    name: user.name,
    paymentMethod: "card",
    paymentRef: body.sessionId,
  });
  writeDb(db);

  return NextResponse.json({
    paid: true,
    pass,
    plan,
    expiresAt: passRecord.expiresAt ?? null,
    account: db.accounts[targetEmail],
  });
}
