import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createCourseDirectPaymentIntent,
  StripeConnectError,
} from "@/lib/stripeConnect";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
  } | null;

  const universityId =
    typeof body?.universityId === "string" ? body.universityId.trim() : "";
  const courseId =
    typeof body?.courseId === "string" ? body.courseId.trim() : "";

  if (!universityId || !courseId) {
    return NextResponse.json(
      { error: "universityId and courseId are required." },
      { status: 400 },
    );
  }

  const idempotencyKey =
    req.headers.get("Idempotency-Key")?.trim() || undefined;

  const db = readDb();
  try {
    const result = await createCourseDirectPaymentIntent(db, {
      universityId,
      courseId,
      buyerEmail: user.email,
      idempotencyKey,
    });
    writeDb(db);
    return NextResponse.json({
      clientSecret: result.clientSecret,
      paymentIntentId: result.paymentIntentId,
      connectedAccountId: result.connectedAccountId,
      amountCents: result.amountCents,
      currency: result.currency,
      applicationFeeCents: result.applicationFeeCents,
      publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || null,
    });
  } catch (err) {
    if (err instanceof StripeConnectError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }
}
