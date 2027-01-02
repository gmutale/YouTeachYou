import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { readDb, writeDb } from "@/lib/store";
import {
  applyVerifiedStripeEvent,
  getStripeConnectClient,
  StripeConnectError,
  withStripeConnectHandling,
} from "@/lib/stripeConnect";

export async function POST(req: Request) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json(
      { error: "Missing stripe-signature header." },
      { status: 400 },
    );
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || "";
  const thinSecret =
    process.env.STRIPE_THIN_WEBHOOK_SECRET?.trim() || webhookSecret;

  if (!webhookSecret && !thinSecret) {
    // Fail closed when webhook secret is not configured
    return NextResponse.json(
      { error: "Stripe webhook secret is not configured." },
      { status: 500 },
    );
  }

  const rawBody = await req.text();
  let stripe: Stripe;
  try {
    stripe = getStripeConnectClient();
  } catch (err) {
    if (err instanceof StripeConnectError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }

  // Try v2 thin event notification first when payload is a thin event, or standard v1 event
  let parsedJson: { object?: string } | null = null;
  try {
    parsedJson = JSON.parse(rawBody) as { object?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const db = readDb();

  if (parsedJson?.object === "v2.core.event") {
    if (!thinSecret) {
      return NextResponse.json(
        { error: "Stripe thin webhook secret is not configured." },
        { status: 500 },
      );
    }
    let notification: Stripe.V2.Core.EventNotification;
    try {
      notification = stripe.parseEventNotification(rawBody, signature, thinSecret);
    } catch {
      return NextResponse.json(
        { error: "Invalid Stripe thin event signature." },
        { status: 400 },
      );
    }

    const relatedAccountId =
      "related_object" in notification &&
      notification.related_object &&
      typeof notification.related_object === "object" &&
      "id" in notification.related_object
        ? String(notification.related_object.id)
        : undefined;

    let fetchedAccount: Stripe.V2.Core.Account | undefined;
    if (relatedAccountId && relatedAccountId.startsWith("acct_")) {
      try {
        fetchedAccount = await withStripeConnectHandling(
          "webhook.accounts.retrieve",
          () =>
            stripe.v2.core.accounts.retrieve(relatedAccountId, {
              include: [
                "configuration.merchant",
                "configuration.customer",
                "requirements",
              ],
            }),
        );
      } catch {
        // Non-fatal: still record event idempotently
      }
    }

    const result = applyVerifiedStripeEvent(db, {
      id: notification.id,
      type: notification.type,
      relatedAccountId,
      fetchedAccount,
    });
    if (!result.duplicate) {
      writeDb(db);
    }
    return NextResponse.json({ received: true, ...result });
  }

  if (!webhookSecret) {
    return NextResponse.json(
      { error: "Stripe webhook secret is not configured." },
      { status: 500 },
    );
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return NextResponse.json(
      { error: "Invalid Stripe webhook signature." },
      { status: 400 },
    );
  }

  const result = applyVerifiedStripeEvent(db, {
    id: event.id,
    type: event.type,
    data: event.data.object as unknown as Record<string, unknown>,
  });
  if (!result.duplicate) {
    writeDb(db);
  }
  return NextResponse.json({ received: true, ...result });
}
