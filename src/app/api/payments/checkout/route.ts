import { NextResponse } from "next/server";
import {
  createStripeCheckoutSession,
  isStripeConfigured,
  type PassKind,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaymentMethod } from "@/lib/types";
import { ensureAccount } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    plan?: "monthly" | "annual";
    method?: PaymentMethod;
    pass?: PassKind;
  } | null;

  const plan: "monthly" | "annual" =
    body?.plan === "annual" ? "annual" : "monthly";
  const method: PaymentMethod = body?.method ?? "card";
  const pass: PassKind = body?.pass === "builder" ? "builder" : "publisher";

  if (
    isStripeConfigured() &&
    (method === "card" || method === "apple-pay" || method === "google-pay")
  ) {
    const origin =
      process.env.AUTH_URL ||
      new URL(req.url).origin ||
      "https://youteachyou.com";
    const session = await createStripeCheckoutSession({
      email: user.email,
      plan,
      pass,
      origin,
    });
    return NextResponse.json({ url: session.url, sessionId: session.id });
  }

  // Sandbox / local test payment when Stripe keys are not configured
  const db = readDb();
  const { account } = ensureAccount(db, user.email, user.name);
  const now = new Date().toISOString();
  const ref = `sandbox-${Date.now()}`;
  if (pass === "builder") {
    account.builderPaid = true;
    account.builderPlan = plan;
    account.builderPaidAt = now;
    account.builderPaymentMethod = method;
    account.builderPaymentRef = ref;
  } else {
    account.publishingPaid = true;
    account.publisherPlan = plan;
    account.paidAt = now;
    account.paymentMethod = method;
    account.paymentRef = ref;
  }
  writeDb(db);

  return NextResponse.json({
    paid: true,
    pass,
    sandbox: !isStripeConfigured(),
    account,
  });
}
