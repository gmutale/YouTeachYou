import { NextResponse } from "next/server";
import { verifyStripeCheckoutSession } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { ensureAccount } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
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

  const targetEmail = verification.email || user.email;
  const db = readDb();
  const { account } = ensureAccount(db, targetEmail, user.name);
  const now = new Date().toISOString();
  if (verification.pass === "builder") {
    account.builderPaid = true;
    account.builderPlan = verification.plan === "annual" ? "annual" : "monthly";
    account.builderPaidAt = now;
    account.builderPaymentMethod = "card";
    account.builderPaymentRef = body.sessionId;
  } else {
    account.publishingPaid = true;
    account.publisherPlan = verification.plan ?? "monthly";
    account.paidAt = now;
    account.paymentMethod = "card";
    account.paymentRef = body.sessionId;
  }
  writeDb(db);

  return NextResponse.json({
    paid: true,
    pass: verification.pass ?? "publisher",
    account,
  });
}
