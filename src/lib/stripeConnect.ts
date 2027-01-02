import crypto from "node:crypto";
import Stripe from "stripe";
import { computeRevenueSplit, getSystemSettings } from "./credits.ts";
import type {
  Database,
  StripeConnectPaymentRecord,
  UserAccount,
} from "./types";

/**
 * Pinned Stripe API version matching the installed stripe@23.4.0 SDK
 * (overrideable via STRIPE_CONNECT_API_VERSION for preview headers if needed).
 */
export const STRIPE_PINNED_API_VERSION =
  (process.env.STRIPE_CONNECT_API_VERSION?.trim() as Stripe.LatestApiVersion) ||
  ("2026-12-16.endive" as Stripe.LatestApiVersion);

export class StripeConnectError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "STRIPE_CONNECT_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let cachedClient: { key: string; apiVersion: string; client: Stripe } | null =
  null;

export function isSandboxStripeKey(key: string): boolean {
  return key.startsWith("sk_test_") || key.startsWith("rk_test_");
}

export function getStripeConnectClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim() || "";
  if (!key) {
    throw new StripeConnectError(
      "STRIPE_SECRET_KEY is not configured.",
      503,
      "STRIPE_NOT_CONFIGURED",
    );
  }
  if (!isSandboxStripeKey(key) && process.env.YTY_ALLOW_LIVE_STRIPE !== "1") {
    throw new StripeConnectError(
      "Sandbox Stripe keys only (sk_test_ or rk_test_).",
      400,
      "LIVE_KEY_REJECTED",
    );
  }
  if (
    cachedClient &&
    cachedClient.key === key &&
    cachedClient.apiVersion === STRIPE_PINNED_API_VERSION
  ) {
    return cachedClient.client;
  }
  const client = new Stripe(key, {
    apiVersion: STRIPE_PINNED_API_VERSION,
    maxNetworkRetries: 2,
  });
  cachedClient = { key, apiVersion: STRIPE_PINNED_API_VERSION, client };
  return client;
}

/**
 * Retries transient StripeConnectionError with exponential backoff, logs
 * StripeInvalidRequestError as an application bug, and surfaces StripeCardError
 * messages cleanly to the caller.
 */
export async function withStripeConnectHandling<T>(
  opName: string,
  fn: () => Promise<T>,
): Promise<T> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Stripe.errors.StripeConnectionError) {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 250 * 2 ** (attempt - 1)));
          continue;
        }
        throw new StripeConnectError(
          "Could not reach Stripe. Please try again in a moment.",
          503,
          "STRIPE_CONNECTION_ERROR",
        );
      }
      if (err instanceof Stripe.errors.StripeCardError) {
        throw new StripeConnectError(
          err.message || "Your card was declined.",
          402,
          err.code || "CARD_ERROR",
        );
      }
      if (err instanceof Stripe.errors.StripeInvalidRequestError) {
        console.error(`[stripeConnect:${opName}] InvalidRequestError:`, {
          message: err.message,
          param: err.param,
          code: err.code,
        });
        throw new StripeConnectError(
          err.message || "Invalid Stripe request.",
          400,
          err.code || "INVALID_REQUEST",
        );
      }
      if (err instanceof StripeConnectError) throw err;
      const msg =
        err instanceof Error ? err.message : "Unexpected Stripe error.";
      throw new StripeConnectError(msg, 502, "STRIPE_ERROR");
    }
  }
  throw new StripeConnectError("Stripe request failed.", 503);
}

/**
 * Builds the exact locked Accounts v2 payload:
 * - dashboard: "express"
 * - defaults.responsibilities: { fees_collector: "stripe", losses_collector: "stripe" }
 * - configuration: merchant (card_payments requested) + customer
 */
export function buildLockedV2AccountCreateParams(params: {
  email: string;
  name?: string;
  country?: string;
  websiteUrl?: string;
}): Stripe.V2.Core.AccountCreateParams {
  const email = params.email.trim().toLowerCase();
  const websiteUrl = (params.websiteUrl || "https://youteachyou.com").trim();
  const country = (params.country || "US").trim().toUpperCase();
  return {
    contact_email: email,
    ...(params.name?.trim() ? { display_name: params.name.trim() } : {}),
    dashboard: "express",
    defaults: {
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
      },
      profile: {
        business_url: websiteUrl,
      },
    },
    identity: {
      country,
    },
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { requested: true },
        },
      },
      customer: {},
    },
    include: ["configuration.merchant", "configuration.customer", "requirements"],
  };
}

export function extractAccountReadiness(account: Stripe.V2.Core.Account): {
  cardPaymentsStatus: string;
  ready: boolean;
  requirementsCount: number;
  requirementsSummary: string;
} {
  const cardPaymentsStatus =
    account.configuration?.merchant?.capabilities?.card_payments?.status ??
    "unrequested";
  const entries = account.requirements?.entries ?? [];
  const currentlyDue = entries.filter(
    (e) => e.awaiting_action_from === "user",
  );
  const requirementsSummary = currentlyDue
    .slice(0, 5)
    .map((e) => e.description)
    .filter(Boolean)
    .join("; ");
  return {
    cardPaymentsStatus,
    ready: cardPaymentsStatus === "active",
    requirementsCount: currentlyDue.length,
    requirementsSummary,
  };
}

export function syncAccountReadinessToUser(
  user: UserAccount,
  account: Stripe.V2.Core.Account,
): ReturnType<typeof extractAccountReadiness> {
  const readiness = extractAccountReadiness(account);
  user.stripeAccountId = account.id;
  user.stripeCardPaymentsStatus = readiness.cardPaymentsStatus;
  user.stripeRequirementsCount = readiness.requirementsCount;
  user.stripeRequirementsSummary = readiness.requirementsSummary || undefined;
  user.stripeUpdatedAt = new Date().toISOString();
  return readiness;
}

export async function ensureSellerConnectedAccount(
  db: Database,
  params: {
    sellerEmail: string;
    sellerName?: string;
    country?: string;
    websiteUrl?: string;
  },
): Promise<{
  accountId: string;
  cardPaymentsStatus: string;
  ready: boolean;
  requirementsCount: number;
  requirementsSummary: string;
}> {
  const norm = params.sellerEmail.trim().toLowerCase();
  const user = db.accounts?.[norm];
  if (!user) {
    throw new StripeConnectError("Seller account not found.", 404);
  }
  const stripe = getStripeConnectClient();

  if (user.stripeAccountId) {
    const account = await withStripeConnectHandling("accounts.retrieve", () =>
      stripe.v2.core.accounts.retrieve(user.stripeAccountId!, {
        include: ["configuration.merchant", "configuration.customer", "requirements"],
      }),
    );
    const readiness = syncAccountReadinessToUser(user, account);
    return { accountId: account.id, ...readiness };
  }

  const payload = buildLockedV2AccountCreateParams({
    email: norm,
    name: params.sellerName || user.name,
    country: params.country,
    websiteUrl: params.websiteUrl,
  });
  const account = await withStripeConnectHandling("accounts.create", () =>
    stripe.v2.core.accounts.create(payload, {
      idempotencyKey: `acct-create-${norm}`,
    }),
  );
  const readiness = syncAccountReadinessToUser(user, account);
  return { accountId: account.id, ...readiness };
}

export async function createSellerOnboardingLink(
  db: Database,
  params: {
    sellerEmail: string;
    refreshUrl: string;
    returnUrl: string;
    country?: string;
    websiteUrl?: string;
  },
): Promise<{ url: string; accountId: string; expiresAt: string }> {
  if (
    params.refreshUrl.includes("localhost") ||
    params.returnUrl.includes("localhost")
  ) {
    throw new StripeConnectError(
      "Stripe Account Links reject localhost URLs. Set AUTH_URL to a public/tunnel HTTPS URL during development.",
      400,
      "LOCALHOST_NOT_ALLOWED",
    );
  }
  const { accountId } = await ensureSellerConnectedAccount(db, {
    sellerEmail: params.sellerEmail,
    country: params.country,
    websiteUrl: params.websiteUrl,
  });
  const stripe = getStripeConnectClient();
  const link = await withStripeConnectHandling("accountLinks.create", () =>
    stripe.v2.core.accountLinks.create(
      {
        account: accountId,
        use_case: {
          type: "account_onboarding",
          account_onboarding: {
            refresh_url: params.refreshUrl,
            return_url: params.returnUrl,
          },
        },
      },
      {
        idempotencyKey: `acct-link-${accountId}-${crypto.randomUUID()}`,
      },
    ),
  );
  return {
    url: link.url,
    accountId,
    expiresAt: link.expires_at,
  };
}

/**
 * Computes direct-charge amount and platform application_fee_amount on the
 * server from the stored course price and SystemSettings.platformSharePercent.
 */
export function computeCourseDirectChargeAmounts(
  db: Database,
  params: { universityId: string; courseId: string },
): {
  amountCents: number;
  currency: string;
  applicationFeeCents: number;
  sellerEmail: string;
  courseTitle: string;
} {
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    throw new StripeConnectError("University not found.", 404);
  }
  const course = uni.courses.find((c) => c.id === params.courseId);
  if (!course) {
    throw new StripeConnectError("Course not found.", 404);
  }
  if (course.listingType !== "paid" || !course.priceCents || course.priceCents <= 0) {
    throw new StripeConnectError("This course is not a paid listing.", 400);
  }
  const { platformSharePercent } = getSystemSettings(db);
  const { platformShareCents } = computeRevenueSplit(
    course.priceCents,
    platformSharePercent,
  );
  return {
    amountCents: course.priceCents,
    currency: (course.priceCurrency || "AUD").toLowerCase(),
    applicationFeeCents: platformShareCents,
    sellerEmail: uni.ownerEmail.toLowerCase(),
    courseTitle: course.title,
  };
}

/**
 * Creates a direct-charge PaymentIntent on the seller's connected account
 * using the `Stripe-Account` header and server-computed `application_fee_amount`.
 */
export async function createCourseDirectPaymentIntent(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    buyerEmail: string;
    idempotencyKey?: string;
  },
): Promise<{
  clientSecret: string;
  paymentIntentId: string;
  connectedAccountId: string;
  amountCents: number;
  currency: string;
  applicationFeeCents: number;
  record: StripeConnectPaymentRecord;
}> {
  const buyerEmail = params.buyerEmail.trim().toLowerCase();
  if (!buyerEmail) {
    throw new StripeConnectError("Sign in first.", 401);
  }
  const {
    amountCents,
    currency,
    applicationFeeCents,
    sellerEmail,
    courseTitle,
  } = computeCourseDirectChargeAmounts(db, params);

  const sellerAccount = db.accounts?.[sellerEmail];
  if (!sellerAccount?.stripeAccountId) {
    throw new StripeConnectError(
      "This creator has not connected a Stripe payout account yet.",
      409,
      "SELLER_NOT_ONBOARDED",
    );
  }

  // Verify live readiness from Stripe (never rely solely on return_url or cached flags)
  const stripe = getStripeConnectClient();
  const account = await withStripeConnectHandling("accounts.retrieve", () =>
    stripe.v2.core.accounts.retrieve(sellerAccount.stripeAccountId!, {
      include: ["configuration.merchant", "requirements"],
    }),
  );
  const readiness = syncAccountReadinessToUser(sellerAccount, account);
  if (!readiness.ready) {
    throw new StripeConnectError(
      "Seller card_payments capability is not active yet. Complete Stripe onboarding first.",
      409,
      "SELLER_NOT_READY",
    );
  }

  const idemKey =
    params.idempotencyKey ||
    `pi-${params.universityId}-${params.courseId}-${buyerEmail}-${crypto.randomUUID()}`;

  const pi = await withStripeConnectHandling("paymentIntents.create", () =>
    stripe.paymentIntents.create(
      {
        amount: amountCents,
        currency,
        application_fee_amount: applicationFeeCents,
        automatic_payment_methods: { enabled: true },
        description: `Course enrolment: ${courseTitle}`,
        metadata: {
          universityId: params.universityId,
          courseId: params.courseId,
          buyerEmail,
          sellerEmail,
        },
      },
      {
        stripeAccount: sellerAccount.stripeAccountId,
        idempotencyKey: idemKey,
      },
    ),
  );

  const nowIso = new Date().toISOString();
  const record: StripeConnectPaymentRecord = {
    id: `scp-${crypto.randomUUID().slice(0, 12)}`,
    paymentIntentId: pi.id,
    connectedAccountId: sellerAccount.stripeAccountId,
    universityId: params.universityId,
    courseId: params.courseId,
    sellerEmail,
    buyerEmail,
    amountCents,
    currency: currency.toUpperCase(),
    applicationFeeCents,
    status: pi.status as StripeConnectPaymentRecord["status"],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.stripeConnectPayments ??= [];
  db.stripeConnectPayments.push(record);

  if (!pi.client_secret) {
    throw new StripeConnectError("Missing PaymentIntent client_secret.", 502);
  }

  return {
    clientSecret: pi.client_secret,
    paymentIntentId: pi.id,
    connectedAccountId: sellerAccount.stripeAccountId,
    amountCents,
    currency: currency.toUpperCase(),
    applicationFeeCents,
    record,
  };
}

/**
 * Idempotently applies a verified Stripe event (v1 standard or v2 thin event
 * notification) to the database.
 */
export function applyVerifiedStripeEvent(
  db: Database,
  event: {
    id: string;
    type: string;
    data?: Record<string, unknown>;
    relatedAccountId?: string;
    fetchedAccount?: Stripe.V2.Core.Account;
  },
): { duplicate: boolean; handled: boolean } {
  db.processedStripeEventIds ??= [];
  if (db.processedStripeEventIds.includes(event.id)) {
    return { duplicate: true, handled: false };
  }

  const nowIso = new Date().toISOString();
  let handled = false;

  if (
    event.type === "v2.core.account.updated" ||
    event.type === "v2.core.account[requirements].updated" ||
    event.type.startsWith("v2.core.account[configuration.")
  ) {
    const accountId = event.relatedAccountId || event.fetchedAccount?.id;
    if (accountId && event.fetchedAccount) {
      const user = Object.values(db.accounts ?? {}).find(
        (a) => a.stripeAccountId === accountId,
      );
      if (user) {
        syncAccountReadinessToUser(user, event.fetchedAccount);
        handled = true;
      }
    }
  } else if (event.type === "payment_intent.succeeded") {
    const piId = typeof event.data?.id === "string" ? event.data.id : "";
    const rec = (db.stripeConnectPayments ?? []).find(
      (p) => p.paymentIntentId === piId,
    );
    if (rec) {
      rec.status = "succeeded";
      rec.updatedAt = nowIso;
      const uni = db.universities.find((u) => u.id === rec.universityId);
      const course = uni?.courses.find((c) => c.id === rec.courseId);
      if (course) {
        course.learners ??= [];
        if (!course.learners.some((l) => l.toLowerCase() === rec.buyerEmail)) {
          course.learners.push(rec.buyerEmail);
        }
      }
      handled = true;
    }
  } else if (event.type === "payment_intent.payment_failed") {
    const piId = typeof event.data?.id === "string" ? event.data.id : "";
    const rec = (db.stripeConnectPayments ?? []).find(
      (p) => p.paymentIntentId === piId,
    );
    if (rec) {
      rec.status = "failed";
      const lastErr = event.data?.last_payment_error as
        | { message?: string }
        | undefined;
      rec.lastError = lastErr?.message || "Payment failed.";
      rec.updatedAt = nowIso;
      handled = true;
    }
  } else if (event.type === "charge.refunded") {
    const piId =
      typeof event.data?.payment_intent === "string"
        ? event.data.payment_intent
        : "";
    const rec = (db.stripeConnectPayments ?? []).find(
      (p) => p.paymentIntentId === piId,
    );
    if (rec) {
      rec.status = "refunded";
      rec.refundedCents =
        typeof event.data?.amount_refunded === "number"
          ? event.data.amount_refunded
          : rec.amountCents;
      rec.updatedAt = nowIso;
      handled = true;
    }
  } else if (event.type === "charge.dispute.created") {
    const piId =
      typeof event.data?.payment_intent === "string"
        ? event.data.payment_intent
        : "";
    const rec = (db.stripeConnectPayments ?? []).find(
      (p) => p.paymentIntentId === piId,
    );
    if (rec) {
      rec.status = "disputed";
      rec.disputeId =
        typeof event.data?.id === "string" ? event.data.id : undefined;
      rec.disputeStatus =
        typeof event.data?.status === "string" ? event.data.status : "open";
      rec.updatedAt = nowIso;
      handled = true;
    }
  } else if (event.type === "payout.failed") {
    handled = true;
  }

  db.processedStripeEventIds.push(event.id);
  if (db.processedStripeEventIds.length > 1000) {
    db.processedStripeEventIds = db.processedStripeEventIds.slice(-1000);
  }
  return { duplicate: false, handled };
}
