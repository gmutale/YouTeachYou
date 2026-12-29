import { NextResponse } from "next/server";
import {
  cancelCreditSwapRequest,
  CreditError,
  getUserCreditSummary,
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
    action?: "cancel";
  } | null;

  if (body?.action !== "cancel") {
    return NextResponse.json(
      { error: 'Only action "cancel" is supported here.' },
      { status: 400 },
    );
  }

  const db = readDb();
  try {
    const swapRequest = cancelCreditSwapRequest(db, {
      swapId: id,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    const summary = getUserCreditSummary(db, user.email);
    return NextResponse.json({ swapRequest, summary });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
