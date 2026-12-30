import { NextResponse } from "next/server";
import {
  CreditError,
  getUserCreditSummary,
  requestCreditSwap,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const offers = (db.creditSwapOffers ?? [])
    .filter((o) => user.isAdmin || o.active)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const requests = (db.creditSwapRequests ?? [])
    .filter(
      (r) =>
        user.isAdmin ||
        r.userEmail.toLowerCase() === user.email.toLowerCase(),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const summary = getUserCreditSummary(db, user.email);

  return NextResponse.json({ offers, requests, summary });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    offerId?: string;
    creditsCents?: number;
    creditsAmount?: number | string;
    payoutDetails?: string;
    universityId?: string;
  } | null;

  if (!body?.offerId) {
    return NextResponse.json({ error: "offerId is required." }, { status: 400 });
  }

  let creditsCents: number | undefined;
  if (body.creditsCents !== undefined) {
    creditsCents = Math.round(Number(body.creditsCents));
  } else if (body.creditsAmount !== undefined && body.creditsAmount !== "") {
    const num = Number(body.creditsAmount);
    if (Number.isFinite(num)) {
      creditsCents = Math.round(num * 100);
    }
  }

  const db = readDb();
  try {
    const swapRequest = requestCreditSwap(db, {
      userEmail: user.email,
      offerId: body.offerId,
      creditsCents,
      payoutDetails: body.payoutDetails,
      universityId:
        typeof body.universityId === "string" ? body.universityId : undefined,
    });
    writeDb(db);
    const summary = getUserCreditSummary(db, user.email);
    return NextResponse.json({ swapRequest, summary }, { status: 201 });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
