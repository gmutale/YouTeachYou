import crypto from "node:crypto";
import { isEmailDeliveryConfigured, sendEmail } from "./email.ts";
import {
  DEFAULT_MERCHANT_ACCOUNT_ID,
  getPassPriceInCurrency,
  getPaymentGatewaySettings,
  isFlutterwaveConfigured,
  isGatewayAvailable,
  normalizeGatewayId,
  normalizePaymentCurrency,
  resolveGatewayForCheckout,
  resolveMerchantAccountId,
} from "./paymentGateways/config.ts";
import { getPaymentGateway } from "./paymentGateways/registry.ts";
import { PaymentGatewayError } from "./paymentGateways/types.ts";
import {
  getPassPlanPrice,
  isManualPassPaymentMethod,
  isStripeConfigured,
  normalizeAnyPassKind,
  PASS_PRICE_CONFIG,
  PaymentConfigError,
} from "./payments.ts";
import type {
  AnyPassKind,
  Database,
  ManualPassPaymentMethod,
  ManualPassPaymentRequest,
  PaidPassPlan,
  PassPaymentBillingMode,
  PassPaymentRecord,
  PassPaymentStatus,
  PaymentCurrency,
  PaymentGatewayId,
  PaymentMethod,
} from "./types.ts";
import {
  canBuyUniversityPass,
  getUniversityPassStatus,
  grantPass,
  grantUniversityPass,
  isStudentPinIdentifier,
  type UniversityPassStatus,
} from "./vetting.ts";

export class CheckoutFlowError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "CHECKOUT_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type CheckoutStartResult =
  | {
      mode: "stripe";
      gateway: "stripe";
      pass: AnyPassKind;
      plan: PaidPassPlan;
      universityId?: string;
      url: string;
      sessionId: string;
      paymentId: string;
      currency: PaymentCurrency;
      amountMinor: number;
      amount: number;
      billingMode: PassPaymentBillingMode;
      merchantAccountId: string;
    }
  | {
      mode: "flutterwave";
      gateway: "flutterwave";
      pass: AnyPassKind;
      plan: PaidPassPlan;
      universityId?: string;
      url: string;
      txRef: string;
      gatewayRef: string;
      paymentId: string;
      currency: PaymentCurrency;
      amountMinor: number;
      amount: number;
      billingMode: PassPaymentBillingMode;
      paymentPlanId?: string;
      merchantAccountId: string;
      environment: "test" | "live";
    }
  | {
      mode: "sandbox";
      pass: AnyPassKind;
      plan: PaidPassPlan;
      universityId?: string;
      expiresAt: string | null;
      sandbox: boolean;
      brandingPass?: UniversityPassStatus;
    };

const RENEWAL_REMINDER_LEAD_MS = 5 * 24 * 60 * 60 * 1000; // 5 days before expiry

export function computeRenewalReminderAt(
  expiresAtIso: string | undefined,
  nowMs: number = Date.now(),
): string | undefined {
  if (!expiresAtIso) return undefined;
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return undefined;
  const reminderMs = Math.max(nowMs, expMs - RENEWAL_REMINDER_LEAD_MS);
  return new Date(reminderMs).toISOString();
}

function generateTxRef(
  gateway: PaymentGatewayId,
  pass: AnyPassKind,
  plan: PaidPassPlan,
): string {
  const prefix = gateway === "flutterwave" ? "yty-flw" : "yty-str";
  return `${prefix}-${pass}-${plan}-${crypto.randomUUID().slice(0, 12)}`;
}

function markEventProcessed(db: Database, keys: Array<string | undefined>): void {
  db.processedPaymentEvents ??= [];
  for (const key of keys) {
    if (key && !db.processedPaymentEvents.includes(key)) {
      db.processedPaymentEvents.push(key);
    }
  }
  // Cap history at 5,000 entries to prevent unbounded growth in db.json
  if (db.processedPaymentEvents.length > 5000) {
    db.processedPaymentEvents.splice(0, db.processedPaymentEvents.length - 5000);
  }
}

function isEventProcessed(db: Database, keys: Array<string | undefined>): boolean {
  const list = db.processedPaymentEvents ?? [];
  return keys.some((key) => Boolean(key && list.includes(key)));
}

function resolveCachedFlutterwavePlanId(
  db: Database,
  pass: AnyPassKind,
  plan: PaidPassPlan,
  currency: PaymentCurrency,
  merchantAccountId: string,
  env: Record<string, string | undefined>,
): { cacheKey: string; planId?: string } {
  const cacheKey = `${pass}:${plan}:${currency}:${merchantAccountId}`;
  const envKey = `FLW_PLAN_${pass.toUpperCase()}_${plan.toUpperCase()}_${currency}`;
  const fromEnv = env[envKey]?.trim();
  if (fromEnv) return { cacheKey, planId: fromEnv };
  const fromDb =
    db.systemSettings?.paymentGateways?.flutterwavePlanIds?.[cacheKey]?.trim();
  return { cacheKey, planId: fromDb || undefined };
}

function saveCachedFlutterwavePlanId(
  db: Database,
  cacheKey: string,
  planId: string,
): void {
  db.systemSettings ??= {
    platformSharePercent: 20,
    minAdminScoresForContentRequest: 1,
    paymentGateways: {
      stripeEnabled: true,
      flutterwaveEnabled: true,
    },
  };
  db.systemSettings.paymentGateways ??= {
    stripeEnabled: true,
    flutterwaveEnabled: true,
  };
  db.systemSettings.paymentGateways.flutterwavePlanIds ??= {};
  db.systemSettings.paymentGateways.flutterwavePlanIds[cacheKey] = planId;
}

export async function startPassCheckout(
  db: Database,
  params: {
    buyerEmail: string;
    buyerName?: string;
    buyerIsAdmin?: boolean;
    buyerIsStudentPin?: boolean;
    pass?: unknown;
    plan?: PaidPassPlan;
    method?: PaymentMethod;
    gateway?: PaymentGatewayId | string;
    currency?: PaymentCurrency | string;
    country?: string;
    phoneNumber?: string;
    recurring?: boolean;
    universityId?: string;
    origin: string;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<CheckoutStartResult> {
  const email = (params.buyerEmail ?? "").trim().toLowerCase();
  if (!email) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.buyerIsStudentPin || isStudentPinIdentifier(email)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts are free for learning and cannot buy passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass =
    params.pass !== undefined
      ? normalizeAnyPassKind(params.pass)
      : ("publishing" as AnyPassKind);
  if (!pass) {
    throw new CheckoutFlowError("Unknown pass type.", 400, "INVALID_PASS_KIND");
  }

  const plan: PaidPassPlan = params.plan === "annual" ? "annual" : "monthly";
  const method: PaymentMethod = params.method ?? "card";
  const env = params.env ?? process.env;
  const requestedGateway =
    params.gateway !== undefined ? normalizeGatewayId(params.gateway) : null;
  if (params.gateway !== undefined && !requestedGateway) {
    throw new CheckoutFlowError(
      `Unsupported payment gateway "${String(params.gateway)}".`,
      400,
      "UNKNOWN_PAYMENT_GATEWAY",
    );
  }

  const chosenPrice = getPassPlanPrice(pass, plan, env);
  if (!chosenPrice) {
    throw new CheckoutFlowError(
      `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
      400,
      "PASS_PRICE_NOT_SET",
    );
  }

  let universityId: string | undefined;
  let universityName: string | undefined;
  if (pass === "branding") {
    universityId = params.universityId?.trim() || undefined;
    if (!universityId) {
      throw new CheckoutFlowError(
        "Choose a university for this Branding Pass.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, universityId, email, {
      isAdmin: params.buyerIsAdmin,
    });
    if (!authz.allowed || !authz.university) {
      throw new CheckoutFlowError(
        authz.error ||
          "Not authorised to buy a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    universityName = authz.university.name;
  }

  if (method === "credits") {
    throw new CheckoutFlowError(
      "To pay with University Credits, request a credit swap on /credits.",
      400,
      "USE_CREDITS_SWAP",
    );
  }

  const anyOnlineGatewayConfigured =
    isStripeConfigured(env) || isFlutterwaveConfigured(env);
  const flwActive = isGatewayAvailable(db, "flutterwave", env, pass);

  if (
    method === "bank-transfer" ||
    (method === "paypal" && anyOnlineGatewayConfigured) ||
    (method === "mobile-money" && !requestedGateway && !flwActive)
  ) {
    throw new CheckoutFlowError(
      "Submit your payment reference using the manual payment form so an administrator can verify and activate your pass.",
      400,
      "MANUAL_PAYMENT_REQUIRED",
    );
  }

  const currency: PaymentCurrency =
    method === "mobile-money"
      ? "ZMW"
      : normalizePaymentCurrency(params.currency);

  const resolved = resolveGatewayForCheckout(db, {
    pass,
    method,
    requestedGateway,
    currency,
    env,
  });

  if (requestedGateway && !resolved.gateway) {
    throw new CheckoutFlowError(
      resolved.reason || `${requestedGateway} is currently unavailable.`,
      503,
      "GATEWAY_UNAVAILABLE",
    );
  }

  // If online keys ARE configured on the server, never silently fall back to free sandbox mode
  // when an admin explicitly toggled gateways off.
  if (!resolved.gateway && anyOnlineGatewayConfigured) {
    const settings = getPaymentGatewaySettings(db);
    if (!settings.stripeEnabled && !settings.flutterwaveEnabled) {
      throw new CheckoutFlowError(
        "Online payment gateways are currently turned off by the administrator.",
        503,
        "GATEWAYS_DISABLED",
      );
    }
    if (resolved.reason) {
      throw new CheckoutFlowError(resolved.reason, 400, "GATEWAY_UNAVAILABLE");
    }
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (resolved.gateway === "stripe") {
    const adapter = getPaymentGateway("stripe");
    const txRef = generateTxRef("stripe", pass, plan);
    try {
      const created = await adapter.createCheckout({
        email,
        buyerName: params.buyerName,
        pass,
        plan,
        universityId,
        universityName,
        origin: params.origin,
        currency: "USD",
        amountMinor: chosenPrice.cents,
        txRef,
        paymentMethod: method,
        merchantAccountId: resolved.merchantAccountId,
        env,
        fetchImpl: params.fetchImpl,
      });

      const paymentRecord: PassPaymentRecord = {
        id: `pay-${crypto.randomUUID().slice(0, 12)}`,
        gateway: "stripe",
        merchantAccountId: created.merchantAccountId,
        gatewayRef: created.gatewayRef,
        txRef: created.txRef,
        pass,
        plan,
        accountEmail: email,
        ...(universityId ? { universityId } : {}),
        amountMinor: chosenPrice.cents,
        amount: Number((chosenPrice.cents / 100).toFixed(2)),
        currency: "USD",
        paymentMethod: method,
        billingMode: created.billingMode,
        status: "pending",
        passGranted: false,
        environment: created.environment,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.passPayments ??= [];
      db.passPayments.push(paymentRecord);

      return {
        mode: "stripe",
        gateway: "stripe",
        pass,
        plan,
        ...(universityId ? { universityId } : {}),
        url: created.checkoutUrl,
        sessionId: created.gatewayRef,
        paymentId: paymentRecord.id,
        currency: "USD",
        amountMinor: paymentRecord.amountMinor,
        amount: paymentRecord.amount,
        billingMode: paymentRecord.billingMode,
        merchantAccountId: paymentRecord.merchantAccountId,
      };
    } catch (err) {
      if (
        err instanceof PaymentConfigError ||
        err instanceof PaymentGatewayError
      ) {
        throw new CheckoutFlowError(err.message, err.status, err.code);
      }
      throw new CheckoutFlowError(
        err instanceof Error ? err.message : "Could not start checkout.",
        502,
        "STRIPE_ERROR",
      );
    }
  }

  if (resolved.gateway === "flutterwave") {
    const adapter = getPaymentGateway("flutterwave");
    const currencyPrice = getPassPriceInCurrency(db, pass, plan, currency, env);
    if (!currencyPrice) {
      throw new CheckoutFlowError(
        `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
        400,
        "PASS_PRICE_NOT_SET",
      );
    }

    const txRef = generateTxRef("flutterwave", pass, plan);
    const isMobileMoney = method === "mobile-money";
    // Recurring Flutterwave payment plans for card monthly/yearly passes;
    // mobile money falls back to a prepaid period with renewal reminders.
    const recurring = isMobileMoney ? false : params.recurring !== false;
    const planLookup = recurring
      ? resolveCachedFlutterwavePlanId(
          db,
          pass,
          plan,
          currency,
          resolved.merchantAccountId,
          env,
        )
      : null;

    try {
      const created = await adapter.createCheckout({
        email,
        buyerName: params.buyerName,
        pass,
        plan,
        universityId,
        universityName,
        origin: params.origin,
        currency,
        amountMinor: currencyPrice.amountMinor,
        txRef,
        paymentMethod: method,
        recurring,
        paymentPlanId: planLookup?.planId,
        merchantAccountId: resolved.merchantAccountId,
        phoneNumber: params.phoneNumber,
        env,
        fetchImpl: params.fetchImpl,
      });

      if (recurring && planLookup && created.paymentPlanId && !planLookup.planId) {
        saveCachedFlutterwavePlanId(db, planLookup.cacheKey, created.paymentPlanId);
      }

      const paymentRecord: PassPaymentRecord = {
        id: `pay-${crypto.randomUUID().slice(0, 12)}`,
        gateway: "flutterwave",
        merchantAccountId: created.merchantAccountId,
        gatewayRef: created.gatewayRef,
        txRef: created.txRef,
        pass,
        plan,
        accountEmail: email,
        ...(universityId ? { universityId } : {}),
        amountMinor: currencyPrice.amountMinor,
        amount: currencyPrice.amount,
        currency,
        paymentMethod: method,
        billingMode: created.billingMode,
        ...(created.paymentPlanId ? { paymentPlanId: created.paymentPlanId } : {}),
        status: "pending",
        passGranted: false,
        environment: created.environment,
        metadata: {
          pass,
          plan,
          account_id: email,
          tx_ref: created.txRef,
          ...(universityId ? { university_id: universityId } : {}),
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.passPayments ??= [];
      db.passPayments.push(paymentRecord);

      return {
        mode: "flutterwave",
        gateway: "flutterwave",
        pass,
        plan,
        ...(universityId ? { universityId } : {}),
        url: created.checkoutUrl,
        txRef: created.txRef,
        gatewayRef: created.gatewayRef,
        paymentId: paymentRecord.id,
        currency,
        amountMinor: paymentRecord.amountMinor,
        amount: paymentRecord.amount,
        billingMode: paymentRecord.billingMode,
        ...(created.paymentPlanId ? { paymentPlanId: created.paymentPlanId } : {}),
        merchantAccountId: paymentRecord.merchantAccountId,
        environment: created.environment,
      };
    } catch (err) {
      if (
        err instanceof PaymentConfigError ||
        err instanceof PaymentGatewayError
      ) {
        throw new CheckoutFlowError(err.message, err.status, err.code);
      }
      throw new CheckoutFlowError(
        err instanceof Error
          ? err.message
          : "Could not start Flutterwave checkout.",
        502,
        "FLUTTERWAVE_ERROR",
      );
    }
  }

  // Local dev sandbox fallback when neither Stripe nor Flutterwave keys are configured
  const ref = `sandbox-${pass}-${nowMs}`;

  if (pass === "branding" && universityId) {
    const passRecord = grantUniversityPass(db, universityId, {
      kind: "branding",
      plan,
      boughtBy: email,
      paymentMethod: method,
      paymentRef: ref,
      now: nowMs,
    });
    return {
      mode: "sandbox",
      pass,
      plan,
      universityId,
      expiresAt: passRecord.expiresAt ?? null,
      sandbox: !anyOnlineGatewayConfigured,
      brandingPass: getUniversityPassStatus(db, universityId, "branding", nowMs),
    };
  }

  const passRecord = grantPass(db, email, {
    kind: pass as Exclude<AnyPassKind, "branding">,
    plan,
    name: params.buyerName,
    paymentMethod: method,
    paymentRef: ref,
    now: nowMs,
  });

  return {
    mode: "sandbox",
    pass,
    plan,
    expiresAt: passRecord.expiresAt ?? null,
    sandbox: !anyOnlineGatewayConfigured,
  };
}

export interface CheckoutConfirmResult {
  paid: true;
  gateway: PaymentGatewayId;
  pass: AnyPassKind;
  plan: PaidPassPlan;
  email: string;
  universityId?: string;
  expiresAt: string | null;
  paymentId?: string;
  alreadyProcessed?: boolean;
  billingMode?: PassPaymentBillingMode;
  renewalReminderAt?: string;
  brandingPass?: UniversityPassStatus;
}

function findMatchingPassPayment(
  db: Database,
  params: {
    gateway?: PaymentGatewayId;
    gatewayRef?: string;
    txRef?: string;
    transactionId?: string;
  },
): PassPaymentRecord | undefined {
  const list = db.passPayments ?? [];
  return list.find((p) => {
    if (params.gateway && p.gateway !== params.gateway) return false;
    if (params.txRef && p.txRef === params.txRef) return true;
    if (params.gatewayRef && p.gatewayRef === params.gatewayRef) return true;
    if (
      params.transactionId &&
      p.gatewayTransactionId === params.transactionId
    ) {
      return true;
    }
    return false;
  });
}

function applyVerifiedPassGrant(
  db: Database,
  params: {
    gateway: PaymentGatewayId;
    pass: AnyPassKind;
    plan: PaidPassPlan;
    email: string;
    name?: string;
    universityId?: string;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    billingMode: PassPaymentBillingMode;
    subscriptionId?: string;
    actorIsAdmin?: boolean;
    nowMs: number;
  },
): {
  expiresAt: string | null;
  renewalReminderAt?: string;
  brandingPass?: UniversityPassStatus;
} {
  if (params.pass === "branding") {
    const universityId = params.universityId?.trim();
    if (!universityId) {
      throw new CheckoutFlowError(
        "Checkout session is missing the target university ID.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, universityId, params.email, {
      isAdmin: params.actorIsAdmin,
    });
    if (!authz.allowed) {
      throw new CheckoutFlowError(
        authz.error ||
          "Buyer is no longer authorised to activate a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    const passRecord = grantUniversityPass(db, universityId, {
      kind: "branding",
      plan: params.plan,
      boughtBy: params.email,
      paymentMethod: params.paymentMethod,
      paymentRef: params.paymentRef,
      gateway: params.gateway,
      billingMode: params.billingMode,
      subscriptionId: params.subscriptionId,
      now: params.nowMs,
    });
    const renewalReminderAt =
      params.billingMode === "prepaid"
        ? computeRenewalReminderAt(passRecord.expiresAt, params.nowMs)
        : undefined;
    if (renewalReminderAt) {
      passRecord.renewalReminderAt = renewalReminderAt;
    }
    return {
      expiresAt: passRecord.expiresAt ?? null,
      renewalReminderAt,
      brandingPass: getUniversityPassStatus(
        db,
        universityId,
        "branding",
        params.nowMs,
      ),
    };
  }

  const passRecord = grantPass(db, params.email, {
    kind: params.pass,
    plan: params.plan,
    name: params.name,
    paymentMethod: params.paymentMethod,
    paymentRef: params.paymentRef,
    gateway: params.gateway,
    billingMode: params.billingMode,
    subscriptionId: params.subscriptionId,
    now: params.nowMs,
  });
  const renewalReminderAt =
    params.billingMode === "prepaid"
      ? computeRenewalReminderAt(passRecord.expiresAt, params.nowMs)
      : undefined;
  if (renewalReminderAt) {
    passRecord.renewalReminderAt = renewalReminderAt;
  }
  return {
    expiresAt: passRecord.expiresAt ?? null,
    renewalReminderAt,
  };
}

export async function confirmPassCheckout(
  db: Database,
  params: {
    sessionId?: string;
    gateway?: PaymentGatewayId | string;
    transactionId?: string;
    txRef?: string;
    actorEmail: string;
    actorName?: string;
    actorIsAdmin?: boolean;
    actorIsStudentPin?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<CheckoutConfirmResult> {
  const actor = (params.actorEmail ?? "").trim().toLowerCase();
  if (!actor) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.actorIsStudentPin || isStudentPinIdentifier(actor)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts cannot hold passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const gateway: PaymentGatewayId =
    (params.gateway ? normalizeGatewayId(params.gateway) : null) ??
    (params.txRef || params.transactionId ? "flutterwave" : "stripe");

  const sessionId = params.sessionId?.trim() || "";
  const txRef = params.txRef?.trim() || "";
  const transactionId = params.transactionId?.trim() || "";

  if (gateway === "stripe" && !sessionId) {
    throw new CheckoutFlowError(
      "sessionId is required.",
      400,
      "MISSING_SESSION_ID",
    );
  }
  if (gateway === "flutterwave" && !txRef && !transactionId) {
    throw new CheckoutFlowError(
      "transactionId or txRef is required to verify a Flutterwave payment.",
      400,
      "MISSING_TRANSACTION_REFERENCE",
    );
  }

  const env = params.env ?? process.env;
  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const existingRecord = findMatchingPassPayment(db, {
    gateway,
    gatewayRef: gateway === "stripe" ? sessionId : txRef,
    txRef: txRef || undefined,
    transactionId: transactionId || undefined,
  });

  // Idempotent replay: if already verified & granted (e.g. via webhook or reload), do NOT grant twice!
  if (existingRecord?.passGranted) {
    if (!params.actorIsAdmin && existingRecord.accountEmail !== actor) {
      throw new CheckoutFlowError(
        "Sign in with the same account that started this checkout.",
        403,
        "BUYER_MISMATCH",
      );
    }
    return {
      paid: true,
      gateway: existingRecord.gateway,
      pass: existingRecord.pass,
      plan: existingRecord.plan,
      email: existingRecord.accountEmail,
      ...(existingRecord.universityId
        ? { universityId: existingRecord.universityId }
        : {}),
      expiresAt: existingRecord.passExpiresAt ?? null,
      paymentId: existingRecord.id,
      alreadyProcessed: true,
      billingMode: existingRecord.billingMode,
      ...(existingRecord.renewalReminderAt
        ? { renewalReminderAt: existingRecord.renewalReminderAt }
        : {}),
      ...(existingRecord.pass === "branding" && existingRecord.universityId
        ? {
            brandingPass: getUniversityPassStatus(
              db,
              existingRecord.universityId,
              "branding",
              nowMs,
            ),
          }
        : {}),
    };
  }

  const adapter = getPaymentGateway(gateway);
  const merchantAccountId =
    existingRecord?.merchantAccountId ||
    resolveMerchantAccountId(db, gateway, existingRecord?.pass, env);

  const verification = await adapter.confirmPayment({
    gatewayRef: gateway === "stripe" ? sessionId : txRef,
    transactionId: transactionId || undefined,
    txRef: existingRecord?.txRef || txRef || undefined,
    expectedAmountMinor: existingRecord?.amountMinor,
    expectedCurrency: existingRecord?.currency,
    merchantAccountId,
    env,
    fetchImpl: params.fetchImpl,
  });

  if (!verification.verified) {
    if (existingRecord) {
      existingRecord.status =
        verification.status === "pending" ? "pending" : "failed";
      existingRecord.failureReason = verification.failureReason;
      if (verification.gatewayTransactionId) {
        existingRecord.gatewayTransactionId = verification.gatewayTransactionId;
      }
      existingRecord.updatedAt = nowIso;
    } else if (gateway === "flutterwave") {
      db.passPayments ??= [];
      db.passPayments.push({
        id: `pay-${crypto.randomUUID().slice(0, 12)}`,
        gateway: "flutterwave",
        merchantAccountId,
        gatewayRef: verification.gatewayRef || txRef || transactionId,
        ...(verification.gatewayTransactionId
          ? { gatewayTransactionId: verification.gatewayTransactionId }
          : {}),
        ...(verification.txRef || txRef
          ? { txRef: verification.txRef || txRef }
          : {}),
        pass: verification.pass ?? "publishing",
        plan: verification.plan ?? "monthly",
        accountEmail: verification.email || actor,
        ...(verification.universityId
          ? { universityId: verification.universityId }
          : {}),
        amountMinor: verification.amountMinor ?? 0,
        amount: verification.amount ?? 0,
        currency: verification.currency || "ZMW",
        paymentMethod: verification.paymentMethod ?? "card",
        billingMode: verification.billingMode ?? "one-time",
        status: verification.status === "pending" ? "pending" : "failed",
        passGranted: false,
        failureReason: verification.failureReason,
        environment: adapter.getEnvironment(env, merchantAccountId),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (verification.tamperReason === "TAMPERED_AMOUNT") {
      throw new CheckoutFlowError(
        verification.failureReason ||
          "Verified payment amount did not match the expected pass price.",
        400,
        "TAMPERED_AMOUNT",
      );
    }
    if (verification.tamperReason === "CURRENCY_MISMATCH") {
      throw new CheckoutFlowError(
        verification.failureReason ||
          "Verified payment currency did not match the checkout currency.",
        400,
        "CURRENCY_MISMATCH",
      );
    }
    if (verification.tamperReason === "TX_REF_MISMATCH") {
      throw new CheckoutFlowError(
        verification.failureReason || "Transaction reference did not match.",
        400,
        "TX_REF_MISMATCH",
      );
    }
    throw new CheckoutFlowError(
      verification.failureReason || "Payment not completed.",
      402,
      "PAYMENT_INCOMPLETE",
    );
  }

  const targetEmail = (
    existingRecord?.accountEmail ||
    verification.email ||
    actor
  )
    .trim()
    .toLowerCase();
  if (isStudentPinIdentifier(targetEmail)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts cannot hold passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass: AnyPassKind =
    existingRecord?.pass ?? verification.pass ?? "publishing";
  const plan: PaidPassPlan =
    existingRecord?.plan ??
    (verification.plan === "annual" ? "annual" : "monthly");
  const universityId =
    existingRecord?.universityId ?? verification.universityId?.trim() ?? undefined;

  // Defense-in-depth price verification for Flutterwave even if no pending record was found
  if (gateway === "flutterwave" && !existingRecord) {
    const verifyCurrency = normalizePaymentCurrency(verification.currency);
    const expectedPrice = getPassPriceInCurrency(
      db,
      pass,
      plan,
      verifyCurrency,
      env,
    );
    if (
      expectedPrice &&
      verification.amountMinor !== undefined &&
      verification.amountMinor !== expectedPrice.amountMinor
    ) {
      throw new CheckoutFlowError(
        `Verified amount (${verification.amountMinor}) does not match expected pass price (${expectedPrice.amountMinor}).`,
        400,
        "TAMPERED_AMOUNT",
      );
    }
  }

  if (
    (pass === "branding" || gateway === "flutterwave") &&
    !params.actorIsAdmin &&
    targetEmail !== actor
  ) {
    throw new CheckoutFlowError(
      "Sign in with the same account that started this checkout.",
      403,
      "BUYER_MISMATCH",
    );
  }

  const paymentMethod: PaymentMethod =
    verification.paymentMethod ?? existingRecord?.paymentMethod ?? "card";
  const billingMode: PassPaymentBillingMode =
    existingRecord?.billingMode ??
    verification.billingMode ??
    (paymentMethod === "mobile-money" ? "prepaid" : "one-time");
  const paymentRef =
    gateway === "stripe"
      ? sessionId
      : verification.gatewayTransactionId ||
        verification.txRef ||
        txRef ||
        transactionId;

  const granted = applyVerifiedPassGrant(db, {
    gateway,
    pass,
    plan,
    email: targetEmail,
    name: params.actorName,
    universityId,
    paymentMethod,
    paymentRef,
    billingMode,
    subscriptionId:
      verification.subscriptionId ?? existingRecord?.subscriptionId,
    actorIsAdmin: params.actorIsAdmin,
    nowMs,
  });

  db.passPayments ??= [];
  let savedRecord: PassPaymentRecord;
  if (existingRecord) {
    existingRecord.status = "succeeded";
    existingRecord.passGranted = true;
    existingRecord.passGrantedAt = nowIso;
    existingRecord.passExpiresAt = granted.expiresAt ?? undefined;
    existingRecord.gatewayTransactionId =
      verification.gatewayTransactionId ?? existingRecord.gatewayTransactionId;
    existingRecord.subscriptionId =
      verification.subscriptionId ?? existingRecord.subscriptionId;
    existingRecord.paymentPlanId =
      verification.paymentPlanId ?? existingRecord.paymentPlanId;
    existingRecord.paymentMethod = paymentMethod;
    existingRecord.billingMode = billingMode;
    if (granted.renewalReminderAt) {
      existingRecord.renewalReminderAt = granted.renewalReminderAt;
    }
    existingRecord.failureReason = undefined;
    existingRecord.updatedAt = nowIso;
    savedRecord = existingRecord;
  } else {
    const usdOption = getPassPlanPrice(pass, plan, env);
    const amountMinor =
      verification.amountMinor ?? usdOption?.cents ?? 0;
    savedRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 12)}`,
      gateway,
      merchantAccountId: verification.merchantAccountId || merchantAccountId,
      gatewayRef: verification.gatewayRef || paymentRef,
      ...(verification.gatewayTransactionId
        ? { gatewayTransactionId: verification.gatewayTransactionId }
        : {}),
      ...(verification.txRef || txRef
        ? { txRef: verification.txRef || txRef }
        : {}),
      pass,
      plan,
      accountEmail: targetEmail,
      ...(universityId ? { universityId } : {}),
      amountMinor,
      amount:
        verification.amount ?? Number((amountMinor / 100).toFixed(2)),
      currency: verification.currency || "USD",
      paymentMethod,
      billingMode,
      ...(verification.subscriptionId
        ? { subscriptionId: verification.subscriptionId }
        : {}),
      ...(verification.paymentPlanId
        ? { paymentPlanId: verification.paymentPlanId }
        : {}),
      ...(granted.renewalReminderAt
        ? { renewalReminderAt: granted.renewalReminderAt }
        : {}),
      status: "succeeded",
      passGranted: true,
      passGrantedAt: nowIso,
      ...(granted.expiresAt ? { passExpiresAt: granted.expiresAt } : {}),
      environment: adapter.getEnvironment(env, merchantAccountId),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.passPayments.push(savedRecord);
  }

  // Mark transaction ID processed so a subsequent webhook for the same charge is idempotent
  markEventProcessed(db, [
    savedRecord.gatewayTransactionId
      ? `${gateway}:tx:${savedRecord.gatewayTransactionId}`
      : undefined,
    gateway === "flutterwave" && savedRecord.gatewayTransactionId
      ? `flutterwave:charge.completed:${savedRecord.gatewayTransactionId}`
      : undefined,
  ]);

  return {
    paid: true,
    gateway,
    pass,
    plan,
    email: targetEmail,
    ...(universityId ? { universityId } : {}),
    expiresAt: granted.expiresAt,
    paymentId: savedRecord.id,
    billingMode,
    ...(granted.renewalReminderAt
      ? { renewalReminderAt: granted.renewalReminderAt }
      : {}),
    ...(granted.brandingPass ? { brandingPass: granted.brandingPass } : {}),
  };
}

export interface FlutterwaveWebhookProcessResult {
  ok: boolean;
  httpStatus: number;
  duplicate?: boolean;
  verified?: boolean;
  renewed?: boolean;
  action?: string;
  pass?: AnyPassKind;
  plan?: PaidPassPlan;
  email?: string;
  expiresAt?: string | null;
  paymentId?: string;
  tamperReason?: string;
  error?: string;
}

/**
 * Processes an incoming Flutterwave webhook idempotently:
 * 1. Validates `verif-hash` against `FLW_SECRET_HASH` (fails closed).
 * 2. Ignores repeated deliveries of the same event/transaction without granting twice.
 * 3. Server-side verifies every `charge.completed` event against Flutterwave's verify
 *    endpoint, checking status, amount, currency, and `tx_ref`.
 * 4. Handles initial pass purchases, prepaid mobile money, recurring subscription
 *    renewals (extending expiry on each new verified charge), and `subscription.cancelled`.
 */
export async function processFlutterwaveWebhook(
  db: Database,
  params: {
    rawBody: string;
    headers: Headers | Record<string, string | undefined>;
    merchantAccountId?: string;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<FlutterwaveWebhookProcessResult> {
  const env = params.env ?? process.env;
  const adapter = getPaymentGateway("flutterwave");
  const parsed = await adapter.handleWebhook({
    rawBody: params.rawBody,
    headers: params.headers,
    merchantAccountId: params.merchantAccountId,
    env,
    fetchImpl: params.fetchImpl,
  });

  if (!parsed.valid) {
    return {
      ok: false,
      httpStatus: parsed.httpStatus ?? 401,
      error: parsed.error || "Invalid Flutterwave webhook.",
    };
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const txIdKey = parsed.transactionId
    ? `flutterwave:tx:${parsed.transactionId}`
    : undefined;
  if (isEventProcessed(db, [parsed.eventKey, txIdKey])) {
    return {
      ok: true,
      httpStatus: 200,
      duplicate: true,
      action: "duplicate_ignored",
    };
  }

  if (parsed.eventType === "subscription.cancelled") {
    const subId = parsed.subscriptionId || parsed.transactionId;
    const email = parsed.email;
    const pass = parsed.pass;
    if (email && db.accounts?.[email]?.passes) {
      for (const rec of Object.values(db.accounts[email].passes)) {
        if (
          rec &&
          ((subId && rec.subscriptionId === subId) ||
            (pass && pass !== "branding" && db.accounts[email].passes?.[pass] === rec))
        ) {
          rec.subscriptionCanceledAt = nowIso;
        }
      }
    }
    if (parsed.universityId) {
      const uni = db.universities.find((u) => u.id === parsed.universityId);
      if (uni?.brandingPass) {
        uni.brandingPass.subscriptionCanceledAt = nowIso;
      }
    }
    markEventProcessed(db, [parsed.eventKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      action: "subscription_cancelled",
    };
  }

  if (parsed.eventType !== "charge.completed") {
    markEventProcessed(db, [parsed.eventKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      action: `ignored_${parsed.eventType || "unknown"}`,
    };
  }

  // Locate any existing payment record for this tx_ref or subscription/plan
  const list = db.passPayments ?? [];
  const existingByTxRef = parsed.txRef
    ? list.find(
        (p) => p.gateway === "flutterwave" && p.txRef === parsed.txRef,
      )
    : undefined;

  // Duplicate check: same transaction ID already granted on an existing payment record
  if (
    parsed.transactionId &&
    list.some(
      (p) =>
        p.gateway === "flutterwave" &&
        p.gatewayTransactionId === parsed.transactionId &&
        p.passGranted,
    )
  ) {
    markEventProcessed(db, [parsed.eventKey, txIdKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: true,
      action: "duplicate_ignored",
    };
  }

  // Detect subscription renewal: either an already-granted payment with the same txRef/plan/sub
  // receiving a brand-new transactionId, or a renewal event with paymentPlanId/subscriptionId
  const priorSubscriptionRecord =
    (existingByTxRef?.passGranted ? existingByTxRef : undefined) ??
    (parsed.subscriptionId
      ? list.find(
          (p) =>
            p.gateway === "flutterwave" &&
            p.subscriptionId === parsed.subscriptionId &&
            p.passGranted,
        )
      : undefined) ??
    (parsed.paymentPlanId && parsed.email
      ? list.find(
          (p) =>
            p.gateway === "flutterwave" &&
            p.paymentPlanId === parsed.paymentPlanId &&
            p.accountEmail === parsed.email &&
            p.passGranted,
        )
      : undefined);

  const isRenewal = Boolean(
    priorSubscriptionRecord &&
      parsed.transactionId &&
      priorSubscriptionRecord.gatewayTransactionId !== parsed.transactionId,
  );

  // If the same non-renewal checkout was already granted (e.g. redirect confirm ran first),
  // ignore without granting twice!
  if (existingByTxRef?.passGranted && !isRenewal) {
    markEventProcessed(db, [parsed.eventKey, txIdKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: true,
      action: "duplicate_ignored",
    };
  }

  const pendingRecord =
    existingByTxRef && !existingByTxRef.passGranted
      ? existingByTxRef
      : undefined;

  const expectedPass: AnyPassKind | undefined =
    pendingRecord?.pass ?? priorSubscriptionRecord?.pass ?? parsed.pass;
  const expectedPlan: PaidPassPlan =
    pendingRecord?.plan ??
    priorSubscriptionRecord?.plan ??
    parsed.plan ??
    "monthly";
  const expectedCurrency: PaymentCurrency = normalizePaymentCurrency(
    pendingRecord?.currency ??
      priorSubscriptionRecord?.currency ??
      parsed.currency ??
      "ZMW",
  );
  const expectedAmountMinor =
    pendingRecord?.amountMinor ??
    priorSubscriptionRecord?.amountMinor ??
    (expectedPass
      ? getPassPriceInCurrency(db, expectedPass, expectedPlan, expectedCurrency, env)
          ?.amountMinor
      : undefined);

  const merchantAccountId =
    pendingRecord?.merchantAccountId ??
    priorSubscriptionRecord?.merchantAccountId ??
    parsed.merchantAccountId ??
    resolveMerchantAccountId(db, "flutterwave", expectedPass, env);

  // Always verify server-side with Flutterwave's verify endpoint!
  const verification = await adapter.confirmPayment({
    transactionId: parsed.transactionId,
    txRef: pendingRecord?.txRef ?? parsed.txRef,
    expectedAmountMinor,
    expectedCurrency,
    merchantAccountId,
    env,
    fetchImpl: params.fetchImpl,
  });

  if (!verification.verified) {
    if (pendingRecord) {
      pendingRecord.status =
        verification.status === "pending" ? "pending" : "failed";
      pendingRecord.failureReason = verification.failureReason;
      if (verification.gatewayTransactionId) {
        pendingRecord.gatewayTransactionId = verification.gatewayTransactionId;
      }
      pendingRecord.updatedAt = nowIso;
    } else {
      db.passPayments ??= [];
      db.passPayments.push({
        id: `pay-${crypto.randomUUID().slice(0, 12)}`,
        gateway: "flutterwave",
        merchantAccountId,
        gatewayRef: verification.gatewayRef || parsed.txRef || parsed.transactionId || "unknown",
        ...(verification.gatewayTransactionId
          ? { gatewayTransactionId: verification.gatewayTransactionId }
          : {}),
        ...(verification.txRef || parsed.txRef
          ? { txRef: verification.txRef || parsed.txRef }
          : {}),
        pass: expectedPass ?? verification.pass ?? "publishing",
        plan: expectedPlan,
        accountEmail:
          priorSubscriptionRecord?.accountEmail ||
          verification.email ||
          parsed.email ||
          "unknown",
        ...(verification.universityId || priorSubscriptionRecord?.universityId
          ? {
              universityId:
                verification.universityId ||
                priorSubscriptionRecord?.universityId,
            }
          : {}),
        amountMinor: verification.amountMinor ?? parsed.amountMinor ?? 0,
        amount: verification.amount ?? parsed.amount ?? 0,
        currency: verification.currency || expectedCurrency,
        paymentMethod: verification.paymentMethod ?? parsed.paymentMethod ?? "card",
        billingMode: isRenewal
          ? "subscription"
          : (verification.billingMode ?? "one-time"),
        status: verification.status === "pending" ? "pending" : "failed",
        passGranted: false,
        failureReason: verification.failureReason,
        environment: adapter.getEnvironment(env, merchantAccountId),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (verification.status === "failed") {
      markEventProcessed(db, [parsed.eventKey, txIdKey]);
    }
    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      verified: false,
      tamperReason: verification.tamperReason,
      error: verification.failureReason,
    };
  }

  const targetEmail = (
    pendingRecord?.accountEmail ||
    priorSubscriptionRecord?.accountEmail ||
    verification.email ||
    parsed.email ||
    ""
  )
    .trim()
    .toLowerCase();
  const pass: AnyPassKind =
    expectedPass ?? verification.pass ?? "publishing";
  const plan: PaidPassPlan = expectedPlan;
  const universityId =
    pendingRecord?.universityId ??
    priorSubscriptionRecord?.universityId ??
    verification.universityId ??
    parsed.universityId;

  if (!targetEmail || isStudentPinIdentifier(targetEmail)) {
    markEventProcessed(db, [parsed.eventKey, txIdKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      verified: false,
      error: "Webhook account is missing or is a student PIN account.",
    };
  }

  const paymentMethod: PaymentMethod =
    verification.paymentMethod ??
    pendingRecord?.paymentMethod ??
    parsed.paymentMethod ??
    "card";
  const billingMode: PassPaymentBillingMode = isRenewal
    ? "subscription"
    : (pendingRecord?.billingMode ??
      verification.billingMode ??
      (paymentMethod === "mobile-money" ? "prepaid" : "one-time"));
  const subscriptionId =
    parsed.subscriptionId ??
    verification.subscriptionId ??
    priorSubscriptionRecord?.subscriptionId ??
    pendingRecord?.subscriptionId ??
    (billingMode === "subscription" && verification.paymentPlanId
      ? `flw-sub-${verification.paymentPlanId}-${targetEmail}`
      : undefined);
  const paymentPlanId =
    verification.paymentPlanId ??
    parsed.paymentPlanId ??
    pendingRecord?.paymentPlanId ??
    priorSubscriptionRecord?.paymentPlanId;
  const paymentRef =
    verification.gatewayTransactionId ||
    parsed.transactionId ||
    verification.txRef ||
    parsed.txRef ||
    "flutterwave";

  let granted: ReturnType<typeof applyVerifiedPassGrant>;
  try {
    granted = applyVerifiedPassGrant(db, {
      gateway: "flutterwave",
      pass,
      plan,
      email: targetEmail,
      universityId,
      paymentMethod,
      paymentRef,
      billingMode,
      subscriptionId,
      nowMs,
    });
  } catch (err) {
    markEventProcessed(db, [parsed.eventKey, txIdKey]);
    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      verified: false,
      error: err instanceof Error ? err.message : "Could not grant pass.",
    };
  }

  db.passPayments ??= [];
  let savedRecord: PassPaymentRecord;
  if (pendingRecord) {
    pendingRecord.status = "succeeded";
    pendingRecord.passGranted = true;
    pendingRecord.passGrantedAt = nowIso;
    pendingRecord.passExpiresAt = granted.expiresAt ?? undefined;
    pendingRecord.gatewayTransactionId =
      verification.gatewayTransactionId ?? parsed.transactionId;
    pendingRecord.subscriptionId = subscriptionId;
    pendingRecord.paymentPlanId = paymentPlanId;
    pendingRecord.paymentMethod = paymentMethod;
    pendingRecord.billingMode = billingMode;
    if (granted.renewalReminderAt) {
      pendingRecord.renewalReminderAt = granted.renewalReminderAt;
    }
    pendingRecord.failureReason = undefined;
    pendingRecord.updatedAt = nowIso;
    savedRecord = pendingRecord;
  } else {
    const amountMinor =
      verification.amountMinor ?? expectedAmountMinor ?? 0;
    savedRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 12)}`,
      gateway: "flutterwave",
      merchantAccountId,
      gatewayRef: verification.gatewayRef || parsed.txRef || paymentRef,
      gatewayTransactionId:
        verification.gatewayTransactionId ?? parsed.transactionId,
      txRef: verification.txRef || parsed.txRef,
      pass,
      plan,
      accountEmail: targetEmail,
      ...(universityId ? { universityId } : {}),
      amountMinor,
      amount: verification.amount ?? Number((amountMinor / 100).toFixed(2)),
      currency: verification.currency || expectedCurrency,
      paymentMethod,
      billingMode,
      ...(subscriptionId ? { subscriptionId } : {}),
      ...(paymentPlanId ? { paymentPlanId } : {}),
      ...(granted.renewalReminderAt
        ? { renewalReminderAt: granted.renewalReminderAt }
        : {}),
      status: "succeeded",
      passGranted: true,
      passGrantedAt: nowIso,
      ...(granted.expiresAt ? { passExpiresAt: granted.expiresAt } : {}),
      environment: adapter.getEnvironment(env, merchantAccountId),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.passPayments.push(savedRecord);
  }

  markEventProcessed(db, [
    parsed.eventKey,
    txIdKey,
    savedRecord.gatewayTransactionId
      ? `flutterwave:tx:${savedRecord.gatewayTransactionId}`
      : undefined,
  ]);

  return {
    ok: true,
    httpStatus: 200,
    duplicate: false,
    verified: true,
    renewed: isRenewal,
    action: isRenewal ? "subscription_renewed" : "pass_granted",
    pass,
    plan,
    email: targetEmail,
    expiresAt: granted.expiresAt,
    paymentId: savedRecord.id,
  };
}

export function listPassPayments(
  db: Database,
  filter?: {
    gateway?: PaymentGatewayId;
    status?: PassPaymentStatus;
    accountEmail?: string;
    merchantAccountId?: string;
  },
): PassPaymentRecord[] {
  const list = [...(db.passPayments ?? [])];
  const filtered = list.filter((p) => {
    if (filter?.gateway && p.gateway !== filter.gateway) return false;
    if (filter?.status && p.status !== filter.status) return false;
    if (
      filter?.accountEmail &&
      p.accountEmail.toLowerCase() !== filter.accountEmail.trim().toLowerCase()
    ) {
      return false;
    }
    if (
      filter?.merchantAccountId &&
      p.merchantAccountId !== filter.merchantAccountId
    ) {
      return false;
    }
    return true;
  });
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function refundPassPayment(
  db: Database,
  params: {
    paymentId: string;
    adminEmail: string;
    amountMinor?: number;
    reason?: string;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<{ payment: PassPaymentRecord; refundId?: string }> {
  if (!params.adminEmail?.trim()) {
    throw new CheckoutFlowError("Admin sign-in required.", 401, "UNAUTHORIZED");
  }
  const payment = (db.passPayments ?? []).find((p) => p.id === params.paymentId);
  if (!payment) {
    throw new CheckoutFlowError("Payment record not found.", 404, "NOT_FOUND");
  }
  if (payment.status === "refunded") {
    throw new CheckoutFlowError(
      "This payment has already been refunded.",
      409,
      "ALREADY_REFUNDED",
    );
  }
  if (payment.status !== "succeeded") {
    throw new CheckoutFlowError(
      "Only succeeded payments can be refunded.",
      400,
      "INVALID_PAYMENT_STATUS",
    );
  }

  const txId = payment.gatewayTransactionId || payment.gatewayRef;
  const adapter = getPaymentGateway(payment.gateway);
  const res = await adapter.refund({
    gatewayTransactionId: txId,
    amountMinor: params.amountMinor,
    reason: params.reason,
    merchantAccountId: payment.merchantAccountId || DEFAULT_MERCHANT_ACCOUNT_ID,
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  if (!res.refunded) {
    throw new CheckoutFlowError(
      res.error || "Refund request was rejected by the payment gateway.",
      502,
      "REFUND_FAILED",
    );
  }

  const nowIso = new Date(
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now(),
  ).toISOString();

  payment.status = "refunded";
  payment.refundId = res.refundId;
  payment.refundedAt = nowIso;
  payment.updatedAt = nowIso;

  return { payment, refundId: res.refundId };
}

export async function cancelPassSubscription(
  db: Database,
  params: {
    pass: AnyPassKind;
    universityId?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<{ canceled: boolean; subscriptionId: string; gateway: PaymentGatewayId }> {
  const actor = (params.actorEmail ?? "").trim().toLowerCase();
  if (!actor) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }

  const nowIso = new Date(
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now(),
  ).toISOString();

  let gateway: PaymentGatewayId | undefined;
  let subscriptionId: string | undefined;
  let markCanceled: (() => void) | undefined;

  if (params.pass === "branding") {
    if (!params.universityId) {
      throw new CheckoutFlowError(
        "universityId is required for a Branding Pass subscription.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, params.universityId, actor, {
      isAdmin: params.actorIsAdmin,
    });
    if (!authz.allowed || !authz.university) {
      throw new CheckoutFlowError(
        authz.error || "Not authorised for this university.",
        authz.status,
        "FORBIDDEN",
      );
    }
    gateway = authz.university.brandingPass?.gateway;
    subscriptionId = authz.university.brandingPass?.subscriptionId;
    markCanceled = () => {
      if (authz.university?.brandingPass) {
        authz.university.brandingPass.subscriptionCanceledAt = nowIso;
      }
    };
  } else {
    const rec = db.accounts?.[actor]?.passes?.[params.pass];
    gateway = rec?.gateway;
    subscriptionId = rec?.subscriptionId;
    markCanceled = () => {
      if (rec) rec.subscriptionCanceledAt = nowIso;
    };
  }

  if (!gateway || !subscriptionId) {
    throw new CheckoutFlowError(
      "No active recurring subscription found for this pass.",
      404,
      "NO_ACTIVE_SUBSCRIPTION",
    );
  }

  const adapter = getPaymentGateway(gateway);
  const res = await adapter.cancelSubscription({
    subscriptionId,
    email: actor,
    merchantAccountId: resolveMerchantAccountId(
      db,
      gateway,
      params.pass,
      params.env,
    ),
    env: params.env,
    fetchImpl: params.fetchImpl,
  });

  if (!res.canceled) {
    throw new CheckoutFlowError(
      res.error || "Could not cancel subscription.",
      502,
      "CANCEL_SUBSCRIPTION_FAILED",
    );
  }

  markCanceled?.();
  return { canceled: true, subscriptionId: res.subscriptionId, gateway };
}

export interface DueRenewalReminder {
  paymentId: string;
  email: string;
  pass: AnyPassKind;
  plan: PaidPassPlan;
  universityId?: string;
  expiresAt: string;
  renewalReminderAt: string;
}

/**
 * Lists prepaid (non-recurring, e.g. mobile money) pass payments whose renewal
 * reminder is due and has not yet been sent.
 */
export function findDuePrepaidRenewalReminders(
  db: Database,
  now: Date | number = Date.now(),
): DueRenewalReminder[] {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const due: DueRenewalReminder[] = [];
  for (const payment of db.passPayments ?? []) {
    if (
      payment.status !== "succeeded" ||
      payment.billingMode !== "prepaid" ||
      !payment.renewalReminderAt ||
      payment.renewalReminderSentAt ||
      !payment.passExpiresAt
    ) {
      continue;
    }
    const remindMs = Date.parse(payment.renewalReminderAt);
    const expMs = Date.parse(payment.passExpiresAt);
    if (
      Number.isFinite(remindMs) &&
      Number.isFinite(expMs) &&
      remindMs <= nowMs &&
      expMs > nowMs
    ) {
      due.push({
        paymentId: payment.id,
        email: payment.accountEmail,
        pass: payment.pass,
        plan: payment.plan,
        ...(payment.universityId ? { universityId: payment.universityId } : {}),
        expiresAt: payment.passExpiresAt,
        renewalReminderAt: payment.renewalReminderAt,
      });
    }
  }
  return due;
}

/**
 * Sends renewal reminder emails for due prepaid (mobile money) passes and stamps
 * `renewalReminderSentAt` so each period sends at most one reminder.
 */
export async function sendDuePrepaidRenewalReminders(
  db: Database,
  options?: {
    origin?: string;
    now?: Date | number;
    env?: Record<string, string | undefined>;
  },
): Promise<{ sent: number; due: DueRenewalReminder[] }> {
  const nowMs =
    typeof options?.now === "number"
      ? options.now
      : options?.now instanceof Date
        ? options.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const due = findDuePrepaidRenewalReminders(db, nowMs);
  if (due.length === 0 || !isEmailDeliveryConfigured(options?.env)) {
    return { sent: 0, due };
  }

  const origin = (options?.origin || "https://youteachyou.com").replace(
    /\/+$/,
    "",
  );
  let sent = 0;

  for (const item of due) {
    const passCfg = PASS_PRICE_CONFIG[item.pass];
    const renewUrl = `${origin}${passCfg.returnPath}`;
    const expiryDate = item.expiresAt.slice(0, 10);
    await sendEmail(
      {
        to: item.email,
        subject: `Reminder: renew your ${passCfg.name} before ${expiryDate}`,
        text: [
          `Your prepaid ${passCfg.name} (${item.plan}) expires on ${expiryDate}.`,
          "",
          "Because mobile money payments do not auto-renew, renew when you are ready at:",
          renewUrl,
          "",
          "You Teach You",
        ].join("\n"),
      },
      options?.env,
    );

    const payment = (db.passPayments ?? []).find((p) => p.id === item.paymentId);
    if (payment) {
      payment.renewalReminderSentAt = nowIso;
      payment.updatedAt = nowIso;
    }
    if (item.pass === "branding" && item.universityId) {
      const uni = db.universities.find((u) => u.id === item.universityId);
      if (uni?.brandingPass) {
        uni.brandingPass.renewalReminderSentAt = nowIso;
      }
    } else if (item.pass !== "branding") {
      const passRec = db.accounts?.[item.email]?.passes?.[item.pass];
      if (passRec) {
        passRec.renewalReminderSentAt = nowIso;
      }
    }
    sent += 1;
  }

  return { sent, due };
}

export function listManualPassPaymentRequests(
  db: Database,
  options?: { buyerEmail?: string },
): ManualPassPaymentRequest[] {
  const list = [...(db.passPaymentRequests ?? [])];
  const filtered = options?.buyerEmail
    ? list.filter(
        (r) =>
          r.buyerEmail.toLowerCase() ===
          options.buyerEmail!.trim().toLowerCase(),
      )
    : list;
  return filtered.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export function submitManualPassPaymentRequest(
  db: Database,
  params: {
    buyerEmail: string;
    buyerName?: string;
    buyerIsAdmin?: boolean;
    buyerIsStudentPin?: boolean;
    pass?: unknown;
    plan?: PaidPassPlan;
    method?: unknown;
    universityId?: string;
    reference?: string;
    payerNote?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
  },
): ManualPassPaymentRequest {
  const email = (params.buyerEmail ?? "").trim().toLowerCase();
  if (!email) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.buyerIsStudentPin || isStudentPinIdentifier(email)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts are free for learning and cannot buy passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass = normalizeAnyPassKind(params.pass ?? "publishing");
  if (!pass) {
    throw new CheckoutFlowError("Unknown pass type.", 400, "INVALID_PASS_KIND");
  }

  if (!isManualPassPaymentMethod(params.method)) {
    throw new CheckoutFlowError(
      "Choose PayPal, Bank Transfer / Wise, or Mobile Money for reference-based payments.",
      400,
      "INVALID_PAYMENT_METHOD",
    );
  }
  const method: ManualPassPaymentMethod = params.method;

  const plan: PaidPassPlan = params.plan === "annual" ? "annual" : "monthly";
  const env = params.env ?? process.env;
  const chosenPrice = getPassPlanPrice(pass, plan, env);
  if (!chosenPrice) {
    throw new CheckoutFlowError(
      `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
      400,
      "PASS_PRICE_NOT_SET",
    );
  }

  const reference = (params.reference ?? "").trim().replace(/\s+/g, " ");
  if (reference.length < 4 || reference.length > 120) {
    throw new CheckoutFlowError(
      "Enter the payment transaction or receipt reference (4 to 120 characters).",
      400,
      "INVALID_REFERENCE",
    );
  }
  const payerNote = (params.payerNote ?? "").trim().slice(0, 300) || undefined;

  let universityId: string | undefined;
  let universityName: string | undefined;
  if (pass === "branding") {
    universityId = params.universityId?.trim() || undefined;
    if (!universityId) {
      throw new CheckoutFlowError(
        "Choose a university for this Branding Pass.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, universityId, email, {
      isAdmin: params.buyerIsAdmin,
    });
    if (!authz.allowed || !authz.university) {
      throw new CheckoutFlowError(
        authz.error ||
          "Not authorised to buy a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    universityName = authz.university.name;
  }

  db.passPaymentRequests ??= [];
  const normRef = reference.toLowerCase();
  const duplicate = db.passPaymentRequests.find(
    (r) =>
      r.method === method &&
      r.reference.toLowerCase() === normRef &&
      r.status !== "rejected",
  );
  if (duplicate) {
    throw new CheckoutFlowError(
      "That payment reference has already been submitted.",
      409,
      "DUPLICATE_REFERENCE",
    );
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const req: ManualPassPaymentRequest = {
    id: `mpr-${crypto.randomUUID().slice(0, 12)}`,
    buyerEmail: email,
    buyerName: (params.buyerName || email.split("@")[0]).trim(),
    pass,
    plan,
    ...(universityId ? { universityId, universityName } : {}),
    method,
    amountCents: chosenPrice.cents,
    reference,
    ...(payerNote ? { payerNote } : {}),
    status: "pending",
    submittedAt: new Date(nowMs).toISOString(),
  };
  db.passPaymentRequests.push(req);
  return req;
}

export function reviewManualPassPaymentRequest(
  db: Database,
  params: {
    requestId: string;
    decision: "approve" | "reject";
    adminEmail: string;
    reviewNote?: string;
    now?: Date | number;
  },
): {
  request: ManualPassPaymentRequest;
  expiresAt?: string | null;
} {
  const admin = (params.adminEmail ?? "").trim().toLowerCase();
  if (!admin) {
    throw new CheckoutFlowError("Admin sign-in required.", 401, "UNAUTHORIZED");
  }
  const list = db.passPaymentRequests ?? [];
  const req = list.find((r) => r.id === params.requestId);
  if (!req) {
    throw new CheckoutFlowError("Payment request not found.", 404, "NOT_FOUND");
  }
  if (req.status !== "pending") {
    throw new CheckoutFlowError(
      `This payment request was already ${req.status}.`,
      409,
      "ALREADY_REVIEWED",
    );
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const reviewNote = (params.reviewNote ?? "").trim().slice(0, 300) || undefined;

  if (params.decision === "reject") {
    req.status = "rejected";
    req.reviewedAt = nowIso;
    req.reviewedBy = admin;
    if (reviewNote) req.reviewNote = reviewNote;
    return { request: req };
  }

  const paymentRef = `manual:${req.method}:${req.reference}`;
  let expiresAt: string | null = null;

  if (req.pass === "branding") {
    if (!req.universityId) {
      throw new CheckoutFlowError(
        "Branding Pass payment request is missing its university.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, req.universityId, req.buyerEmail, {
      isAdmin: false,
    });
    if (!authz.allowed) {
      throw new CheckoutFlowError(
        authz.error ||
          "Buyer is no longer authorised for this university's Branding Pass.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    const rec = grantUniversityPass(db, req.universityId, {
      kind: "branding",
      plan: req.plan,
      boughtBy: req.buyerEmail,
      paymentMethod: req.method,
      paymentRef,
      now: nowMs,
    });
    expiresAt = rec.expiresAt ?? null;
  } else {
    const rec = grantPass(db, req.buyerEmail, {
      kind: req.pass,
      plan: req.plan,
      name: req.buyerName,
      paymentMethod: req.method,
      paymentRef,
      now: nowMs,
    });
    expiresAt = rec.expiresAt ?? null;
  }

  req.status = "approved";
  req.reviewedAt = nowIso;
  req.reviewedBy = admin;
  if (reviewNote) req.reviewNote = reviewNote;
  return { request: req, expiresAt };
}
