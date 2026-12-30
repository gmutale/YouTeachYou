import type { BuilderPlan, PublisherPlan } from "./types";

export type PassKind = "publisher" | "builder";

export const PUBLISHER_PLANS: Record<
  "monthly" | "annual",
  { label: string; priceLabel: string; cents: number; interval: string }
> = {
  monthly: {
    label: "Monthly Publisher Pass",
    priceLabel: "$12 / month",
    cents: 1200,
    interval: "1 month of active university oversight & moderation",
  },
  annual: {
    label: "Annual Publisher Pass",
    priceLabel: "$99 / year",
    cents: 9900,
    interval: "12 months of active university oversight & moderation (save 31%)",
  },
};

export const BUILDER_PLANS: Record<
  "monthly" | "annual",
  { label: string; priceLabel: string; cents: number; interval: string }
> = {
  monthly: {
    label: "Monthly Builder Pass",
    priceLabel: "$15 / month",
    cents: 1500,
    interval: "1 month of Prompt to Build AI drafting & curriculum generation",
  },
  annual: {
    label: "Annual Builder Pass",
    priceLabel: "$129 / year",
    cents: 12900,
    interval: "12 months of Prompt to Build AI drafting & curriculum generation (save 28%)",
  },
};

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export async function createStripeCheckoutSession(params: {
  email: string;
  plan: "monthly" | "annual";
  pass?: PassKind;
  origin: string;
}): Promise<{ id: string; url: string }> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }

  const pass: PassKind = params.pass === "builder" ? "builder" : "publisher";
  const chosen =
    pass === "builder"
      ? BUILDER_PLANS[params.plan]
      : PUBLISHER_PLANS[params.plan];
  const returnPath = pass === "builder" ? "/builder-pass" : "/publish";
  const body = new URLSearchParams({
    mode: "payment",
    customer_email: params.email,
    success_url: `${params.origin}${returnPath}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${params.origin}${returnPath}?canceled=1`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(chosen.cents),
    "line_items[0][price_data][product_data][name]": `You Teach You — ${chosen.label}`,
    "line_items[0][price_data][product_data][description]": chosen.interval,
    "metadata[email]": params.email,
    "metadata[plan]": params.plan,
    "metadata[pass]": pass,
  });

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  const data = (await res.json()) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.id || !data.url) {
    throw new Error(data.error?.message || "Failed to create Stripe session.");
  }
  return { id: data.id, url: data.url };
}

export async function verifyStripeCheckoutSession(sessionId: string): Promise<{
  paid: boolean;
  email?: string;
  plan?: PublisherPlan | BuilderPlan;
  pass?: PassKind;
}> {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secret) return { paid: false };

  const res = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
    },
  );
  if (!res.ok) return { paid: false };

  const data = (await res.json()) as {
    payment_status?: string;
    customer_email?: string;
    metadata?: { email?: string; plan?: string; pass?: string };
  };

  const plan =
    data.metadata?.plan === "annual" ? "annual" : ("monthly" as const);
  const pass: PassKind =
    data.metadata?.pass === "builder" ? "builder" : "publisher";

  return {
    paid: data.payment_status === "paid",
    email: (data.metadata?.email || data.customer_email || "").toLowerCase(),
    plan,
    pass,
  };
}
