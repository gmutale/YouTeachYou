import { NextResponse } from "next/server";
import {
  CreditError,
  getEffectiveFxRates,
  listMonetaryTransactionsForUser,
  recordMonetaryTransaction,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { MonetaryPaymentProvider } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || undefined;
  const db = readDb();
  const transactions = listMonetaryTransactionsForUser(db, user.email, {
    universityId,
    isAdmin: user.isAdmin,
  });
  const fxRates = getEffectiveFxRates(db);
  return NextResponse.json({ transactions, fxRates });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    buyerEmail?: string;
    provider?: MonetaryPaymentProvider;
    externalReference?: string;
    currency?: string;
    amountCents?: number;
    amountMajor?: number | string;
    fxRateToAud?: number | string;
    receiptNote?: string;
    receiptUrl?: string;
  } | null;

  if (!body?.universityId || !body.provider || !body.externalReference) {
    return NextResponse.json(
      { error: "universityId, provider, and externalReference are required." },
      { status: 400 },
    );
  }

  let amountCents =
    body.amountCents !== undefined ? Number(body.amountCents) : NaN;
  if (!Number.isFinite(amountCents) && body.amountMajor !== undefined) {
    const major = Number(body.amountMajor);
    if (Number.isFinite(major)) {
      amountCents = Math.round(major * 100);
    }
  }

  const fxRate =
    body.fxRateToAud !== undefined && body.fxRateToAud !== ""
      ? Number(body.fxRateToAud)
      : undefined;

  const db = readDb();
  try {
    const transaction = recordMonetaryTransaction(db, {
      actorEmail: user.email,
      universityId: body.universityId,
      courseId: body.courseId || undefined,
      buyerEmail: body.buyerEmail,
      provider: body.provider,
      externalReference: body.externalReference,
      currency: body.currency || "AUD",
      amountCents,
      fxRateToAud: fxRate,
      receiptNote: body.receiptNote,
      receiptUrl: body.receiptUrl,
    });
    writeDb(db);
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
