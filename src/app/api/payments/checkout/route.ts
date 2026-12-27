import { NextResponse } from "next/server";
import {
  createStripeCheckoutSession,
  isStripeConfigured,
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
  } | null;

  const plan: "monthly" | "annual" =
    body?.plan === "annual" ? "annual" : "monthly";
  const method: PaymentMethod = body?.method ?? "card";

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
      origin,
    });
    return NextResponse.json({ url: session.url, sessionId: session.id });
  }

  // Sandbox / local test payment when Stripe keys are not configured
  const db = readDb();
  const { account } = ensureAccount(db, user.email, user.name);
  account.publishingPaid = true;
  account.publisherPlan = plan;
  account.paidAt = new Date().toISOString();
  account.paymentMethod = method;
  account.paymentRef = `sandbox-${Date.now()}`;
  writeDb(db);

  return NextResponse.json({
    paid: true,
    sandbox: !isStripeConfigured(),
    account,
  });
}
