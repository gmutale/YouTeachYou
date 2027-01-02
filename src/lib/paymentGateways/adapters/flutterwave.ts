import crypto from "node:crypto";
import {
  normalizeAnyPassKind,
  PASS_PRICE_CONFIG,
} from "../../payments.ts";
import type {
  AnyPassKind,
  PaidPassPlan,
  PassPaymentBillingMode,
  PaymentCurrency,
  PaymentMethod,
} from "../../types.ts";
import { resolveFlutterwaveCredentials } from "../config.ts";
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

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function appendQueryParam(baseUrl: string, key: string, value: string): string {
  const sep = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function mapFlutterwavePaymentType(rawType: unknown): PaymentMethod {
  const s = typeof rawType === "string" ? rawType.trim().toLowerCase() : "";
  if (
    s.includes("mobilemoney") ||
    s.includes("momo") ||
    s.includes("airtel") ||
    s.includes("zamtel") ||
    s === "mobile-money"
  ) {
    return "mobile-money";
  }
  return "card";
}

function buildPaymentOptions(
  method: PaymentMethod,
  currency: PaymentCurrency,
): string {
  if (currency === "ZMW") {
    if (method === "mobile-money") {
      return "mobilemoneyzambia";
    }
    // For ZMW card checkout, allow card (and optionally mobilemoneyzambia as fallback on hosted page)
    return "card";
  }
  // USD and AUD support card payments on Flutterwave Standard
  return "card";
}

/**
 * Creates a Flutterwave v3 payment plan for recurring monthly or annual card passes.
 * Mobile money in Zambia does not support automatic recurring plans on Flutterwave,
 * so callers fall back to a prepaid period with renewal reminders for mobile money.
 */
export async function createFlutterwavePaymentPlan(params: {
  pass: AnyPassKind;
  plan: PaidPassPlan;
  currency: PaymentCurrency;
  amountMajor: number;
  merchantAccountId?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; interval: "monthly" | "yearly" }> {
  const creds = resolveFlutterwaveCredentials(
    params.env,
    params.merchantAccountId,
  );
  if (!creds.secretKey) {
    throw new PaymentGatewayError(
      "FLW_SECRET_KEY is not configured.",
      503,
      "FLUTTERWAVE_NOT_CONFIGURED",
    );
  }
  const fetchFn = params.fetchImpl ?? fetch;
  const interval: "monthly" | "yearly" =
    params.plan === "annual" ? "yearly" : "monthly";
  const passName = PASS_PRICE_CONFIG[params.pass].name;

  const res = await fetchFn(`${creds.baseUrl}/payment-plans`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountMajor,
      name: `You Teach You — ${passName} (${interval}, ${params.currency})`,
      interval,
      currency: params.currency,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    status?: string;
    message?: string;
    data?: { id?: number | string };
  };

  if (!res.ok || data.status !== "success" || !data.data?.id) {
    throw new PaymentGatewayError(
      data.message || "Failed to create Flutterwave payment plan.",
      502,
      "FLUTTERWAVE_PLAN_ERROR",
    );
  }

  return {
    id: String(data.data.id),
    interval,
  };
}

/**
 * Flutterwave v3 payment gateway adapter (Standard hosted checkout).
 * Supports:
 * - ZMW mobile money (MTN MoMo, Airtel Money, Zamtel Kwacha via `mobilemoneyzambia`)
 * - ZMW, USD, and AUD cards (`card`)
 * - Recurring monthly/yearly card passes via Flutterwave Payment Plans
 * - Prepaid periods with renewal reminders when mobile money cannot auto-recur
 * - Strict server-side transaction verification (status, amount, currency, tx_ref)
 * - `verif-hash` webhook verification, refunds, and subscription cancellation
 */
export const flutterwaveGatewayAdapter: PaymentGatewayAdapter = {
  id: "flutterwave",
  displayName: "Flutterwave",

  isConfigured(env = process.env, merchantAccountId) {
    return Boolean(
      resolveFlutterwaveCredentials(env, merchantAccountId).secretKey,
    );
  },

  getEnvironment(env = process.env, merchantAccountId) {
    return resolveFlutterwaveCredentials(env, merchantAccountId).environment;
  },

  async createCheckout(
    input: GatewayCreateCheckoutInput,
  ): Promise<GatewayCreateCheckoutOutput> {
    const creds = resolveFlutterwaveCredentials(
      input.env,
      input.merchantAccountId,
    );
    if (!creds.secretKey) {
      throw new PaymentGatewayError(
        "FLW_SECRET_KEY is not configured.",
        503,
        "FLUTTERWAVE_NOT_CONFIGURED",
      );
    }

    const normEmail = input.email.trim().toLowerCase();
    if (!normEmail || normEmail.startsWith("student:")) {
      throw new PaymentGatewayError(
        "Student ID and PIN accounts never pay for passes.",
        403,
        "STUDENT_ACCOUNT_FORBIDDEN",
      );
    }

    if (
      input.paymentMethod === "mobile-money" &&
      input.currency !== "ZMW"
    ) {
      throw new PaymentGatewayError(
        "Mobile Money (MTN MoMo, Airtel Money, Zamtel Kwacha) is billed in ZMW.",
        400,
        "MOBILE_MONEY_REQUIRES_ZMW",
      );
    }

    const amountMajor = Number((input.amountMinor / 100).toFixed(2));
    const passCfg = PASS_PRICE_CONFIG[input.pass];
    const isMobileMoney = input.paymentMethod === "mobile-money";

    // Mobile money cannot auto-recur on Flutterwave Zambia -> fall back to prepaid period
    const wantsRecurring = Boolean(input.recurring) && !isMobileMoney;
    const billingMode: PassPaymentBillingMode = isMobileMoney
      ? "prepaid"
      : wantsRecurring
        ? "subscription"
        : "one-time";

    let paymentPlanId = input.paymentPlanId?.trim() || undefined;
    if (wantsRecurring && !paymentPlanId) {
      const createdPlan = await createFlutterwavePaymentPlan({
        pass: input.pass,
        plan: input.plan,
        currency: input.currency,
        amountMajor,
        merchantAccountId: creds.merchantAccountId,
        env: input.env,
        fetchImpl: input.fetchImpl,
      });
      paymentPlanId = createdPlan.id;
    }

    let redirectUrl = `${input.origin}${passCfg.returnPath}`;
    if (input.pass === "branding" && input.universityId) {
      redirectUrl = appendQueryParam(redirectUrl, "university", input.universityId);
    }
    redirectUrl = appendQueryParam(redirectUrl, "gateway", "flutterwave");
    redirectUrl = appendQueryParam(redirectUrl, "tx_ref", input.txRef);

    const planLabel = input.plan === "annual" ? "Annual" : "Monthly";
    const description =
      input.pass === "branding" && input.universityName?.trim()
        ? `${planLabel} ${passCfg.name} (${input.universityName.trim()})`
        : `${planLabel} ${passCfg.name}`;

    const payload: Record<string, unknown> = {
      tx_ref: input.txRef,
      amount: amountMajor,
      currency: input.currency,
      redirect_url: redirectUrl,
      payment_options: buildPaymentOptions(input.paymentMethod, input.currency),
      ...(paymentPlanId ? { payment_plan: paymentPlanId } : {}),
      customer: {
        email: normEmail,
        name: (input.buyerName || normEmail.split("@")[0]).trim(),
        ...(input.phoneNumber?.trim()
          ? { phonenumber: input.phoneNumber.trim() }
          : {}),
      },
      meta: {
        pass: input.pass,
        plan: input.plan,
        account_id: normEmail,
        tx_ref: input.txRef,
        payment_method: input.paymentMethod,
        billing_mode: billingMode,
        merchant_account_id: creds.merchantAccountId,
        ...(input.universityId ? { university_id: input.universityId } : {}),
      },
      customizations: {
        title: "You Teach You",
        description,
      },
    };

    const fetchFn = input.fetchImpl ?? fetch;
    const res = await fetchFn(`${creds.baseUrl}/payments`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      data?: { link?: string };
    };

    if (!res.ok || data.status !== "success" || !data.data?.link) {
      throw new PaymentGatewayError(
        data.message || "Failed to start Flutterwave checkout.",
        502,
        "FLUTTERWAVE_CHECKOUT_ERROR",
      );
    }

    return {
      gateway: "flutterwave",
      checkoutUrl: data.data.link,
      gatewayRef: input.txRef,
      txRef: input.txRef,
      billingMode,
      ...(paymentPlanId ? { paymentPlanId } : {}),
      merchantAccountId: creds.merchantAccountId,
      environment: creds.environment,
    };
  },

  async confirmPayment(
    input: GatewayConfirmPaymentInput,
  ): Promise<GatewayConfirmPaymentOutput> {
    const creds = resolveFlutterwaveCredentials(
      input.env,
      input.merchantAccountId,
    );
    const txRefInput = (input.txRef || input.gatewayRef || "").trim();
    const txIdInput = (input.transactionId || "").trim();

    if (!creds.secretKey) {
      return {
        verified: false,
        status: "failed",
        gateway: "flutterwave",
        gatewayRef: txRefInput,
        failureReason: "FLW_SECRET_KEY is not configured.",
      };
    }

    if (!txIdInput && !txRefInput) {
      return {
        verified: false,
        status: "failed",
        gateway: "flutterwave",
        gatewayRef: "",
        failureReason: "Missing Flutterwave transaction ID or tx_ref.",
      };
    }

    const fetchFn = input.fetchImpl ?? fetch;
    const verifyUrl = txIdInput
      ? `${creds.baseUrl}/transactions/${encodeURIComponent(txIdInput)}/verify`
      : `${creds.baseUrl}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRefInput)}`;

    const res = await fetchFn(verifyUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${creds.secretKey}`,
        "Content-Type": "application/json",
      },
    });

    const body = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      data?: {
        id?: number | string;
        tx_ref?: string;
        flw_ref?: string;
        amount?: number | string;
        charged_amount?: number | string;
        currency?: string;
        status?: string;
        payment_type?: string;
        plan?: number | string;
        customer?: { email?: string; name?: string };
        meta?: Record<string, unknown>;
      };
    };

    const tx = body.data;
    if (!res.ok || body.status !== "success" || !tx) {
      return {
        verified: false,
        status: "failed",
        gateway: "flutterwave",
        gatewayRef: txRefInput,
        gatewayTransactionId: txIdInput || undefined,
        txRef: txRefInput || undefined,
        merchantAccountId: creds.merchantAccountId,
        failureReason:
          body.message || "Flutterwave transaction verification failed.",
      };
    }

    const rawStatus = String(tx.status ?? "").trim().toLowerCase();
    const actualTxRef = String(tx.tx_ref ?? "").trim();
    const actualCurrency = String(tx.currency ?? "").trim().toUpperCase();
    const actualAmount = Number(tx.amount);
    const actualAmountMinor = Number.isFinite(actualAmount)
      ? Math.round(actualAmount * 100)
      : NaN;
    const meta = (tx.meta ?? {}) as Record<string, unknown>;
    const pass = normalizeAnyPassKind(meta.pass) ?? undefined;
    const plan: PaidPassPlan | undefined =
      meta.plan === "annual"
        ? "annual"
        : meta.plan === "monthly"
          ? "monthly"
          : undefined;
    const email = String(meta.account_id || tx.customer?.email || "")
      .trim()
      .toLowerCase();
    const universityId =
      typeof meta.university_id === "string" && meta.university_id.trim()
        ? meta.university_id.trim()
        : undefined;
    const paymentMethod =
      meta.payment_method === "mobile-money"
        ? "mobile-money"
        : mapFlutterwavePaymentType(tx.payment_type);
    const paymentPlanId =
      tx.plan !== undefined && tx.plan !== null && String(tx.plan).trim()
        ? String(tx.plan).trim()
        : undefined;
    const billingMode: PassPaymentBillingMode =
      meta.billing_mode === "prepaid" || paymentMethod === "mobile-money"
        ? "prepaid"
        : meta.billing_mode === "subscription" || Boolean(paymentPlanId)
          ? "subscription"
          : "one-time";

    const baseResult: Omit<
      GatewayConfirmPaymentOutput,
      "verified" | "status" | "tamperReason" | "failureReason"
    > = {
      gateway: "flutterwave",
      gatewayRef: actualTxRef || txRefInput,
      gatewayTransactionId:
        tx.id !== undefined && tx.id !== null ? String(tx.id) : txIdInput || undefined,
      txRef: actualTxRef || txRefInput || undefined,
      amountMinor: Number.isFinite(actualAmountMinor)
        ? actualAmountMinor
        : undefined,
      amount: Number.isFinite(actualAmount) ? actualAmount : undefined,
      currency: actualCurrency || undefined,
      email: email || undefined,
      pass,
      plan,
      universityId,
      paymentMethod,
      billingMode,
      ...(paymentPlanId ? { paymentPlanId } : {}),
      merchantAccountId:
        typeof meta.merchant_account_id === "string" &&
        meta.merchant_account_id.trim()
          ? meta.merchant_account_id.trim()
          : creds.merchantAccountId,
      rawStatus,
    };

    if (rawStatus !== "successful") {
      return {
        ...baseResult,
        verified: false,
        status: rawStatus === "pending" ? "pending" : "failed",
        failureReason: `Flutterwave transaction status is "${rawStatus || "unknown"}".`,
      };
    }

    // Strict server-side integrity checks: tx_ref, currency, and amount
    if (txRefInput && actualTxRef && actualTxRef !== txRefInput) {
      return {
        ...baseResult,
        verified: false,
        status: "failed",
        tamperReason: "TX_REF_MISMATCH",
        failureReason: `Transaction reference mismatch (expected ${txRefInput}, received ${actualTxRef}).`,
      };
    }

    if (
      input.expectedCurrency &&
      actualCurrency !== input.expectedCurrency.trim().toUpperCase()
    ) {
      return {
        ...baseResult,
        verified: false,
        status: "failed",
        tamperReason: "CURRENCY_MISMATCH",
        failureReason: `Currency mismatch (expected ${input.expectedCurrency.toUpperCase()}, received ${actualCurrency}).`,
      };
    }

    if (
      typeof input.expectedAmountMinor === "number" &&
      input.expectedAmountMinor > 0 &&
      (!Number.isFinite(actualAmountMinor) ||
        actualAmountMinor !== input.expectedAmountMinor)
    ) {
      return {
        ...baseResult,
        verified: false,
        status: "failed",
        tamperReason: "TAMPERED_AMOUNT",
        failureReason: `Amount mismatch (expected ${input.expectedAmountMinor} minor units, received ${actualAmountMinor}).`,
      };
    }

    return {
      ...baseResult,
      verified: true,
      status: "succeeded",
    };
  },

  async handleWebhook(
    input: GatewayHandleWebhookInput,
  ): Promise<GatewayHandleWebhookOutput> {
    const creds = resolveFlutterwaveCredentials(
      input.env,
      input.merchantAccountId,
    );
    if (!creds.secretHash) {
      return {
        valid: false,
        httpStatus: 500,
        error: "FLW_SECRET_HASH is not configured.",
        gateway: "flutterwave",
      };
    }

    const receivedHash = getHeader(input.headers, "verif-hash");
    if (!receivedHash) {
      return {
        valid: false,
        httpStatus: 401,
        error: "Missing verif-hash header.",
        gateway: "flutterwave",
      };
    }

    if (!timingSafeEqualString(receivedHash, creds.secretHash)) {
      return {
        valid: false,
        httpStatus: 401,
        error: "Invalid Flutterwave webhook signature.",
        gateway: "flutterwave",
      };
    }

    let payload: {
      event?: string;
      "event.type"?: string;
      data?: Record<string, unknown>;
      meta_data?: Record<string, unknown>;
    };
    try {
      payload = JSON.parse(input.rawBody) as typeof payload;
    } catch {
      return {
        valid: false,
        httpStatus: 400,
        error: "Invalid JSON webhook payload.",
        gateway: "flutterwave",
      };
    }

    const eventType = String(payload.event || payload["event.type"] || "").trim();
    const data = (payload.data ?? {}) as Record<string, unknown>;
    const meta = {
      ...((data.meta as Record<string, unknown> | undefined) ?? {}),
      ...(payload.meta_data ?? {}),
    };
    const customer = (data.customer ?? {}) as Record<string, unknown>;

    const transactionId =
      data.id !== undefined && data.id !== null ? String(data.id).trim() : "";
    const txRef = typeof data.tx_ref === "string" ? data.tx_ref.trim() : "";
    const rawStatus = String(data.status ?? "").trim().toLowerCase();
    const amount = Number(data.amount);
    const amountMinor = Number.isFinite(amount)
      ? Math.round(amount * 100)
      : undefined;
    const currency =
      typeof data.currency === "string"
        ? data.currency.trim().toUpperCase()
        : undefined;
    const email = String(meta.account_id || customer.email || "")
      .trim()
      .toLowerCase();
    const pass = normalizeAnyPassKind(meta.pass) ?? undefined;
    const plan: PaidPassPlan | undefined =
      meta.plan === "annual"
        ? "annual"
        : meta.plan === "monthly"
          ? "monthly"
          : undefined;
    const universityId =
      typeof meta.university_id === "string" && meta.university_id.trim()
        ? meta.university_id.trim()
        : undefined;
    const paymentMethod =
      meta.payment_method === "mobile-money"
        ? "mobile-money"
        : mapFlutterwavePaymentType(data.payment_type);
    const paymentPlanId =
      data.plan !== undefined && data.plan !== null && String(data.plan).trim()
        ? String(data.plan).trim()
        : typeof data.payment_plan === "string" && data.payment_plan.trim()
          ? data.payment_plan.trim()
          : undefined;
    const subscriptionId =
      data.subscription_id !== undefined && data.subscription_id !== null
        ? String(data.subscription_id).trim()
        : eventType === "subscription.cancelled" && transactionId
          ? transactionId
          : undefined;

    const isRenewal =
      eventType === "charge.completed" &&
      (Boolean(paymentPlanId) ||
        Boolean(subscriptionId) ||
        meta.billing_mode === "subscription");

    const eventKey = transactionId
      ? `flutterwave:${eventType || "event"}:${transactionId}`
      : txRef
        ? `flutterwave:${eventType || "event"}:${txRef}`
        : `flutterwave:hash:${crypto.createHash("sha256").update(input.rawBody).digest("hex").slice(0, 24)}`;

    const status =
      eventType === "subscription.cancelled"
        ? "canceled"
        : rawStatus === "successful"
          ? "succeeded"
          : rawStatus === "pending"
            ? "pending"
            : "failed";

    return {
      valid: true,
      gateway: "flutterwave",
      eventKey,
      eventType,
      transactionId: transactionId || undefined,
      txRef: txRef || undefined,
      gatewayRef: txRef || transactionId || undefined,
      status,
      amountMinor,
      amount: Number.isFinite(amount) ? amount : undefined,
      currency,
      email: email || undefined,
      pass,
      plan,
      universityId,
      paymentMethod,
      billingMode:
        paymentMethod === "mobile-money"
          ? "prepaid"
          : isRenewal
            ? "subscription"
            : "one-time",
      subscriptionId,
      paymentPlanId,
      isRenewal,
      merchantAccountId:
        typeof meta.merchant_account_id === "string" &&
        meta.merchant_account_id.trim()
          ? meta.merchant_account_id.trim()
          : creds.merchantAccountId,
    };
  },

  async refund(input: GatewayRefundInput): Promise<GatewayRefundOutput> {
    const creds = resolveFlutterwaveCredentials(
      input.env,
      input.merchantAccountId,
    );
    if (!creds.secretKey) {
      throw new PaymentGatewayError(
        "FLW_SECRET_KEY is not configured.",
        503,
        "FLUTTERWAVE_NOT_CONFIGURED",
      );
    }
    const fetchFn = input.fetchImpl ?? fetch;
    const payload: Record<string, unknown> = {};
    if (input.amountMinor && input.amountMinor > 0) {
      payload.amount = Number((input.amountMinor / 100).toFixed(2));
    }
    if (input.reason?.trim()) {
      payload.comments = input.reason.trim();
    }

    const res = await fetchFn(
      `${creds.baseUrl}/transactions/${encodeURIComponent(input.gatewayTransactionId)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${creds.secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      data?: { id?: number | string; status?: string; amount_refunded?: number };
    };
    if (!res.ok || data.status !== "success") {
      return {
        refunded: false,
        status: "failed",
        error: data.message || "Flutterwave refund failed.",
      };
    }
    return {
      refunded: true,
      refundId: data.data?.id !== undefined ? String(data.data.id) : undefined,
      status: data.data?.status || "completed",
      amountMinor:
        typeof data.data?.amount_refunded === "number"
          ? Math.round(data.data.amount_refunded * 100)
          : input.amountMinor,
    };
  },

  async cancelSubscription(
    input: GatewayCancelSubscriptionInput,
  ): Promise<GatewayCancelSubscriptionOutput> {
    const creds = resolveFlutterwaveCredentials(
      input.env,
      input.merchantAccountId,
    );
    if (!creds.secretKey) {
      throw new PaymentGatewayError(
        "FLW_SECRET_KEY is not configured.",
        503,
        "FLUTTERWAVE_NOT_CONFIGURED",
      );
    }
    const fetchFn = input.fetchImpl ?? fetch;
    const res = await fetchFn(
      `${creds.baseUrl}/subscriptions/${encodeURIComponent(input.subscriptionId)}/cancel`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${creds.secretKey}`,
          "Content-Type": "application/json",
        },
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      data?: { id?: number | string; status?: string };
    };
    if (!res.ok || data.status !== "success") {
      return {
        canceled: false,
        subscriptionId: input.subscriptionId,
        status: "failed",
        error: data.message || "Flutterwave subscription cancellation failed.",
      };
    }
    return {
      canceled: true,
      subscriptionId:
        data.data?.id !== undefined
          ? String(data.data.id)
          : input.subscriptionId,
      status: data.data?.status || "cancelled",
    };
  },
};
