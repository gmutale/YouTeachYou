import { NextResponse } from "next/server";
import { CheckoutFlowError, confirmPassCheckout } from "@/lib/passCheckout";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaymentGatewayId } from "@/lib/types";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    sessionId?: string;
    gateway?: PaymentGatewayId;
    transactionId?: string;
    txRef?: string;
  } | null;

  const db = readDb();
  try {
    const result = await confirmPassCheckout(db, {
      sessionId: body?.sessionId,
      gateway: body?.gateway,
      transactionId: body?.transactionId,
      txRef: body?.txRef,
      actorEmail: user.email,
      actorName: user.name,
      actorIsAdmin: user.isAdmin,
      actorIsStudentPin: user.isStudentPinAccount,
    });
    writeDb(db);
    return NextResponse.json({
      paid: true,
      gateway: result.gateway,
      pass: result.pass,
      plan: result.plan,
      ...(result.universityId ? { universityId: result.universityId } : {}),
      expiresAt: result.expiresAt,
      paymentId: result.paymentId,
      alreadyProcessed: Boolean(result.alreadyProcessed),
      billingMode: result.billingMode,
      ...(result.renewalReminderAt
        ? { renewalReminderAt: result.renewalReminderAt }
        : {}),
      ...(result.brandingPass ? { brandingPass: result.brandingPass } : {}),
      account: db.accounts[result.email],
    });
  } catch (err) {
    writeDb(db);
    if (err instanceof CheckoutFlowError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }
}
