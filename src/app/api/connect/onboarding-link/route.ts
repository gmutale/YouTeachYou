import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createSellerOnboardingLink,
  StripeConnectError,
} from "@/lib/stripeConnect";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    country?: string;
    websiteUrl?: string;
  } | null;

  const origin = (
    process.env.AUTH_URL ||
    new URL(req.url).origin ||
    "https://youteachyou.com"
  ).replace(/\/$/, "");

  const db = readDb();
  try {
    const link = await createSellerOnboardingLink(db, {
      sellerEmail: user.email,
      refreshUrl: `${origin}/account?connect=refresh`,
      returnUrl: `${origin}/account?connect=return`,
      country: body?.country,
      websiteUrl: body?.websiteUrl || origin,
    });
    writeDb(db);
    return NextResponse.json(link);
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
