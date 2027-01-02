import Stripe from "stripe";
import {
  createStripeCheckoutSession,
  normalizeAnyPassKind,
  verifyStripeCheckoutSession,
} from "../../payments.ts";
import { resolveStripeCredentials } from "../config.ts";
import {
  PaymentGatewayError,
  type GatewayCancelSubscriptionInput,
  type GatewayCancelSubscriptionOutput,
  type GatewayConfirmPaymentInput,
  type GatewayConfirmPaymentOutput,
  type GatewayCreateCheckoutInput,
  type GatewayCreateCheckoutOutput,
  type GatewayHandleWebhookInput,
  type GatewayHandleWebhookOutput,
  type GatewayRefundInput,
  type GatewayRefundOutput,
  type PaymentGatewayAdapter,
} from "../types.ts";

function getHeader(
  headers: Headers | Record<string, string | undefined>,
  name: string,
): string {
  if (typeof (headers as Headers).get === "function") {
    return ((headers as Headers).get(name) ?? "").trim();
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(
    headers as Record<string, string | undefined>,
  )) {
    if (k.toLowerCase() === target && typeof v === "string") {
      return v.trim();
    }
  }
  return "";
}

/**
 * Stripe payment gateway adapter.
 * Wraps the existing Stripe checkout and verification logic with zero behaviour change,
 * and exposes webhook handling, refund, and subscription cancellation behind the
 * unified PaymentGatewayAdapter interface.
 */
export const stripeGatewayAdapter: PaymentGatewayAdapter = {
  id: "stripe",
  displayName: "Stripe",

  isConfigured(env = process.env, merchantAccountId) {
    return Boolean(resolveStripeCredentials(env, merchantAccountId).secretKey);
  },

  getEnvironment(env = process.env, merchantAccountId) {
    return resolveStripeCredentials(env, merchantAccountId).environment;
  },

  async createCheckout(
    input: GatewayCreateCheckoutInput,
  ): Promise<GatewayCreateCheckoutOutput> {
    const creds = resolveStripeCredentials(input.env, input.merchantAccountId);
    const scopedEnv = creds.secretKey
      ? { ...(input.env ?? process.env), STRIPE_SECRET_KEY: creds.secretKey }
      : input.env;

    const session = await createStripeCheckoutSession({
      email: input.email,
      plan: input.plan,
      pass: input.pass,
      universityId: input.universityId,
      universityName: input.universityName,
      origin: input.origin,
      env: scopedEnv,
      fetchImpl: input.fetchImpl,
    });

    return {
      gateway: "stripe",
      checkoutUrl: session.url,
      gatewayRef: session.id,
      txRef: input.txRef || session.id,
      billingMode: "one-time",
      merchantAccountId: creds.merchantAccountId,
      environment: creds.environment,
    };
  },

  async confirmPayment(
    input: GatewayConfirmPaymentInput,
  ): Promise<GatewayConfirmPaymentOutput> {
    const sessionId = (input.gatewayRef || input.transactionId || "").trim();
    if (!sessionId) {
      return {
        verified: false,
        status: "failed",
        gateway: "stripe",
        gatewayRef: "",
        failureReason: "Missing Stripe session ID.",
      };
    }

    const creds = resolveStripeCredentials(input.env, input.merchantAccountId);
    const scopedEnv = creds.secretKey
      ? { ...(input.env ?? process.env), STRIPE_SECRET_KEY: creds.secretKey }
      : input.env;

    const verification = await verifyStripeCheckoutSession(sessionId, {
      env: scopedEnv,
      fetchImpl: input.fetchImpl,
    });

    return {
      verified: verification.paid,
      status: verification.paid ? "succeeded" : "failed",
      gateway: "stripe",
      gatewayRef: sessionId,
      gatewayTransactionId: sessionId,
      txRef: input.txRef || sessionId,
      email: verification.email,
      pass: verification.pass,
      plan: verification.plan,
      universityId: verification.universityId,
      paymentMethod: "card",
      billingMode: "one-time",
      merchantAccountId: creds.merchantAccountId,
      ...(verification.paid ? {} : { failureReason: "Payment not completed." }),
    };
  },

  async handleWebhook(
    input: GatewayHandleWebhookInput,
  ): Promise<GatewayHandleWebhookOutput> {
    const creds = resolveStripeCredentials(input.env, input.merchantAccountId);
    const signature = getHeader(input.headers, "stripe-signature");
    if (!signature) {
      return {
        valid: false,
        httpStatus: 400,
        error: "Missing stripe-signature header.",
        gateway: "stripe",
      };
    }
    if (!creds.webhookSecret) {
      return {
        valid: false,
        httpStatus: 500,
        error: "Stripe webhook secret is not configured.",
        gateway: "stripe",
      };
    }

    let event: Stripe.Event;
    try {
      const stripe = new Stripe(creds.secretKey || "sk_test_placeholder");
      event = stripe.webhooks.constructEvent(
        input.rawBody,
        signature,
        creds.webhookSecret,
      );
    } catch {
      return {
        valid: false,
        httpStatus: 400,
        error: "Invalid Stripe webhook signature.",
        gateway: "stripe",
      };
    }

    const obj = (event.data?.object ?? {}) as unknown as Record<string, unknown>;
    const metadata = (obj.metadata ?? {}) as Record<string, string | undefined>;
    const pass = normalizeAnyPassKind(metadata.pass) ?? undefined;
    const plan = metadata.plan === "annual" ? "annual" : "monthly";
    const email = (
      metadata.email ||
      (typeof obj.customer_email === "string" ? obj.customer_email : "")
    )
      .trim()
      .toLowerCase();

    return {
      valid: true,
      gateway: "stripe",
      eventKey: `stripe:${event.id}`,
      eventType: event.type,
      transactionId:
        typeof obj.payment_intent === "string"
          ? obj.payment_intent
          : typeof obj.id === "string"
            ? obj.id
            : undefined,
      gatewayRef: typeof obj.id === "string" ? obj.id : undefined,
      status:
        event.type === "checkout.session.completed" ||
        event.type === "invoice.paid"
          ? "succeeded"
          : event.type === "customer.subscription.deleted"
            ? "canceled"
            : "pending",
      amountMinor:
        typeof obj.amount_total === "number"
          ? obj.amount_total
          : typeof obj.amount_paid === "number"
            ? obj.amount_paid
            : undefined,
      currency:
        typeof obj.currency === "string" ? obj.currency.toUpperCase() : "USD",
      email: email || undefined,
      pass,
      plan,
      universityId: metadata.universityId?.trim() || undefined,
      paymentMethod: "card",
      billingMode:
        event.type === "invoice.paid" ? "subscription" : "one-time",
      subscriptionId:
        typeof obj.subscription === "string" ? obj.subscription : undefined,
      isRenewal: event.type === "invoice.paid",
      merchantAccountId: creds.merchantAccountId,
    };
  },

  async refund(input: GatewayRefundInput): Promise<GatewayRefundOutput> {
    const creds = resolveStripeCredentials(input.env, input.merchantAccountId);
    if (!creds.secretKey) {
      throw new PaymentGatewayError(
        "Stripe secret key is not configured.",
        503,
        "STRIPE_NOT_CONFIGURED",
      );
    }
    const fetchFn = input.fetchImpl ?? fetch;
    const body = new URLSearchParams();
    if (input.gatewayTransactionId.startsWith("ch_")) {
      body.set("charge", input.gatewayTransactionId);
    } else {
      body.set("payment_intent", input.gatewayTransactionId);
    }
    if (input.amountMinor && input.amountMinor > 0) {
      body.set("amount", String(Math.round(input.amountMinor)));
    }
    if (input.reason) {
      body.set("reason", "requested_by_customer");
    }

    const res = await fetchFn("https://api.stripe.com/v1/refunds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      amount?: number;
      error?: { message?: string };
    };
    if (!res.ok || !data.id) {
      return {
        refunded: false,
        status: "failed",
        error: data.error?.message || "Stripe refund failed.",
      };
    }
    return {
      refunded: true,
      refundId: data.id,
      status: data.status || "succeeded",
      amountMinor: data.amount,
    };
  },

  async cancelSubscription(
    input: GatewayCancelSubscriptionInput,
  ): Promise<GatewayCancelSubscriptionOutput> {
    const creds = resolveStripeCredentials(input.env, input.merchantAccountId);
    if (!creds.secretKey) {
      throw new PaymentGatewayError(
        "Stripe secret key is not configured.",
        503,
        "STRIPE_NOT_CONFIGURED",
      );
    }
    const fetchFn = input.fetchImpl ?? fetch;
    const res = await fetchFn(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${creds.secretKey}` },
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        canceled: false,
        subscriptionId: input.subscriptionId,
        status: "failed",
        error: data.error?.message || "Stripe subscription cancellation failed.",
      };
    }
    return {
      canceled: true,
      subscriptionId: data.id || input.subscriptionId,
      status: data.status || "canceled",
    };
  },
};
