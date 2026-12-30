import { NextResponse } from "next/server";
import {
  createStripeCheckoutSession,
  getPassPlanPrice,
  isStripeConfigured,
  normalizePassKind,
  PASS_PRICE_CONFIG,
  PaymentConfigError,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaidPassPlan, PaymentMethod } from "@/lib/types";
import { grantPass, isStudentPinIdentifier } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (user.isStudentPinAccount || isStudentPinIdentifier(user.email)) {
    return NextResponse.json(
      {
        error: "Student ID and PIN accounts are free for learning and cannot buy passes.",
        code: "STUDENT_ACCOUNT_FORBIDDEN",
      },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    plan?: PaidPassPlan;
    method?: PaymentMethod;
    pass?: string;
  } | null;

  const plan: PaidPassPlan = body?.plan === "annual" ? "annual" : "monthly";
  const method: PaymentMethod = body?.method ?? "card";
  const pass =
    body?.pass !== undefined ? normalizePassKind(body.pass) : "publishing";
  if (!pass) {
    return NextResponse.json(
      { error: "Unknown pass type.", code: "INVALID_PASS_KIND" },
      { status: 400 },
    );
  }

  const chosenPrice = getPassPlanPrice(pass, plan);
  if (!chosenPrice) {
    return NextResponse.json(
      {
        error: `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
        code: "PASS_PRICE_NOT_SET",
      },
      { status: 400 },
    );
  }

  if (
    isStripeConfigured() &&
    (method === "card" || method === "apple-pay" || method === "google-pay")
  ) {
    const origin =
      process.env.AUTH_URL ||
      new URL(req.url).origin ||
      "https://youteachyou.com";
    try {
      const session = await createStripeCheckoutSession({
        email: user.email,
        plan,
        pass,
        origin,
      });
      return NextResponse.json({ url: session.url, sessionId: session.id });
    } catch (err) {
      if (err instanceof PaymentConfigError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.status },
        );
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not start checkout." },
        { status: 502 },
      );
    }
  }

  // Sandbox / local test payment when Stripe keys are not configured
  const db = readDb();
  const ref = `sandbox-${pass}-${Date.now()}`;
  const passRecord = grantPass(db, user.email, {
    kind: pass,
    plan,
    name: user.name,
    paymentMethod: method,
    paymentRef: ref,
  });
  writeDb(db);

  return NextResponse.json({
    paid: true,
    pass,
    plan,
    expiresAt: passRecord.expiresAt ?? null,
    sandbox: !isStripeConfigured(),
    account: db.accounts[user.email.toLowerCase()],
  });
}
