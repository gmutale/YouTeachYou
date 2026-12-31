import { NextResponse } from "next/server";
import {
  CheckoutFlowError,
  listManualPassPaymentRequests,
  submitManualPassPaymentRequest,
} from "@/lib/passCheckout";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaidPassPlan } from "@/lib/types";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  const requests = listManualPassPaymentRequests(db, {
    buyerEmail: user.email,
  });
  return NextResponse.json({ requests });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    pass?: string;
    plan?: PaidPassPlan;
    method?: string;
    universityId?: string;
    reference?: string;
    payerNote?: string;
  } | null;

  const db = readDb();
  try {
    const request = submitManualPassPaymentRequest(db, {
      buyerEmail: user.email,
      buyerName: user.name,
      buyerIsAdmin: user.isAdmin,
      buyerIsStudentPin: user.isStudentPinAccount,
      pass: body?.pass,
      plan: body?.plan,
      method: body?.method,
      universityId: body?.universityId,
      reference: body?.reference,
      payerNote: body?.payerNote,
    });
    writeDb(db);
    return NextResponse.json({ request }, { status: 201 });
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
