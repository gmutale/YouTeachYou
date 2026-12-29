import { NextResponse } from "next/server";
import {
  getEffectiveFxRates,
  getUserCreditSummary,
  listLedgerForUser,
  listMonetaryTransactionsForUser,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const summary = getUserCreditSummary(db, user.email);
  const ledger = listLedgerForUser(db, user.email, 200);
  const monetaryTransactions = listMonetaryTransactionsForUser(db, user.email);
  const swapOffers = (db.creditSwapOffers ?? [])
    .filter((o) => o.active)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const swapRequests = (db.creditSwapRequests ?? [])
    .filter((r) => r.userEmail.toLowerCase() === user.email.toLowerCase())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const fxRates = getEffectiveFxRates(db);

  return NextResponse.json({
    summary,
    ledger,
    monetaryTransactions,
    swapOffers,
    swapRequests,
    fxRates,
  });
}
