import { NextResponse } from "next/server";
import { isStripeConfigured } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { ensureAccount } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?: "dismiss" | "donate";
    amountDollars?: number;
  } | null;

  if (body?.action === "dismiss") {
    const db = readDb();
    const { account } = ensureAccount(db, user.email, user.name);
    account.donationPromptDismissedAt = new Date().toISOString();
    writeDb(db);
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "donate") {
    if (!isStripeConfigured()) {
      return NextResponse.json(
        { error: "Online donations are not configured yet." },
        { status: 400 },
      );
    }
    const dollars = Math.max(
      1,
      Math.min(5000, Math.round(Number(body.amountDollars) || 10)),
    );
    const origin =
      process.env.AUTH_URL ||
      new URL(req.url).origin ||
      "https://youteachyou.com";
    const secret = process.env.STRIPE_SECRET_KEY!.trim();

    const params = new URLSearchParams({
      mode: "payment",
      customer_email: user.email,
      success_url: `${origin}/publish?donated=1`,
      cancel_url: `${origin}/publish`,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(dollars * 100),
      "line_items[0][price_data][product_data][name]":
        "You Teach You — Optional One-Time Community Donation",
      "metadata[email]": user.email,
      "metadata[kind]": "donation",
    });

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    const data = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !data.url) {
      return NextResponse.json(
        { error: data.error?.message || "Could not start donation." },
        { status: 500 },
      );
    }
    return NextResponse.json({ url: data.url });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
