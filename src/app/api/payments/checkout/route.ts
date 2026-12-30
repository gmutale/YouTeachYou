import { NextResponse } from "next/server";
import { CheckoutFlowError, startPassCheckout } from "@/lib/passCheckout";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaidPassPlan, PaymentMethod } from "@/lib/types";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    plan?: PaidPassPlan;
    method?: PaymentMethod;
    pass?: string;
    universityId?: string;
  } | null;

  const origin =
    process.env.AUTH_URL ||
    new URL(req.url).origin ||
    "https://youteachyou.com";

  const db = readDb();
  try {
    const result = await startPassCheckout(db, {
      buyerEmail: user.email,
      buyerName: user.name,
      buyerIsAdmin: user.isAdmin,
      buyerIsStudentPin: user.isStudentPinAccount,
      pass: body?.pass,
      plan: body?.plan,
      method: body?.method,
      universityId: body?.universityId,
      origin,
    });

    if (result.mode === "stripe") {
      return NextResponse.json({
        url: result.url,
        sessionId: result.sessionId,
      });
    }

    writeDb(db);
    return NextResponse.json({
      paid: true,
      pass: result.pass,
      plan: result.plan,
      ...(result.universityId ? { universityId: result.universityId } : {}),
      expiresAt: result.expiresAt,
      sandbox: result.sandbox,
      ...(result.brandingPass ? { brandingPass: result.brandingPass } : {}),
      account: db.accounts[user.email.toLowerCase()],
    });
  } catch (err) {
    if (err instanceof CheckoutFlowError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }
}
