import { NextResponse } from "next/server";
import {
  CheckoutFlowError,
  listManualPassPaymentRequests,
  reviewManualPassPaymentRequest,
} from "@/lib/passCheckout";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }
  const db = readDb();
  return NextResponse.json({
    requests: listManualPassPaymentRequests(db),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    requestId?: string;
    decision?: "approve" | "reject";
    reviewNote?: string;
  } | null;

  if (
    !body?.requestId ||
    (body.decision !== "approve" && body.decision !== "reject")
  ) {
    return NextResponse.json(
      { error: "Provide requestId and decision ('approve' or 'reject')." },
      { status: 400 },
    );
  }

  const db = readDb();
  try {
    const result = reviewManualPassPaymentRequest(db, {
      requestId: body.requestId,
      decision: body.decision,
      adminEmail: user.email,
      reviewNote: body.reviewNote,
    });
    writeDb(db);
    return NextResponse.json(result);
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
