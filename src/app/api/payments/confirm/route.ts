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
  account.publishingPaid = true;
  account.publisherPlan = verification.plan ?? "monthly";
  account.paidAt = new Date().toISOString();
  account.paymentMethod = "card";
  account.paymentRef = body.sessionId;
  writeDb(db);

  return NextResponse.json({ paid: true, account });
}
