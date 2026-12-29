import { NextResponse } from "next/server";
import {
  confirmMonetaryTransaction,
  CreditError,
  disputeOrCancelMonetaryTransaction,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as {
    action?: "confirm" | "dispute" | "cancel";
    reason?: string;
    enrolBuyerInCourse?: boolean;
  } | null;

  if (
    !body?.action ||
    !["confirm", "dispute", "cancel"].includes(body.action)
  ) {
    return NextResponse.json(
      { error: 'Action must be "confirm", "dispute", or "cancel".' },
      { status: 400 },
    );
  }

  const db = readDb();
  try {
    if (body.action === "confirm") {
      const result = confirmMonetaryTransaction(db, {
        txId: id,
        actorEmail: user.email,
        enrolBuyerInCourse: body.enrolBuyerInCourse,
      });
      writeDb(db);
      return NextResponse.json(result);
    }

    const transaction = disputeOrCancelMonetaryTransaction(db, {
      txId: id,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
      action: body.action,
      reason: body.reason,
    });
    writeDb(db);
    return NextResponse.json({ transaction });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
