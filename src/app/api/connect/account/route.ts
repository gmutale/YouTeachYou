import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  ensureSellerConnectedAccount,
  getStripeConnectClient,
  StripeConnectError,
  syncAccountReadinessToUser,
  withStripeConnectHandling,
} from "@/lib/stripeConnect";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  const accountRecord = db.accounts?.[user.email.toLowerCase()];
  if (!accountRecord) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  if (!accountRecord.stripeAccountId) {
    return NextResponse.json({
      connected: false,
      ready: false,
      cardPaymentsStatus: "unrequested",
      requirementsCount: 0,
      payments: [],
    });
  }

  try {
    const stripe = getStripeConnectClient();
    const acct = await withStripeConnectHandling("accounts.retrieve", () =>
      stripe.v2.core.accounts.retrieve(accountRecord.stripeAccountId!, {
        include: ["configuration.merchant", "configuration.customer", "requirements"],
      }),
    );
    const readiness = syncAccountReadinessToUser(accountRecord, acct);
    writeDb(db);
    const payments = (db.stripeConnectPayments ?? [])
      .filter((p) => p.sellerEmail === user.email.toLowerCase())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50);

    return NextResponse.json({
      connected: true,
      accountId: acct.id,
      ...readiness,
      payments,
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

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    country?: string;
    websiteUrl?: string;
  } | null;

  const db = readDb();
  try {
    const result = await ensureSellerConnectedAccount(db, {
      sellerEmail: user.email,
      sellerName: user.name,
      country: body?.country,
      websiteUrl: body?.websiteUrl,
    });
    writeDb(db);
    return NextResponse.json({ connected: true, ...result }, { status: 201 });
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
