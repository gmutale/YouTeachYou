import { DEFAULT_FX_RATES_TO_AUD } from "../creditsShared.ts";
import { getPassPlanPrice, isStripeConfigured } from "../payments.ts";
import type {
  AnyPassKind,
  Database,
  PaidPassPlan,
  PassMerchantRouteOverride,
  PaymentCurrency,
  PaymentGatewayId,
  PaymentGatewaySettings,
  PaymentMethod,
} from "../types.ts";

export const SUPPORTED_PAYMENT_CURRENCIES: readonly PaymentCurrency[] = [
  "USD",
  "AUD",
  "ZMW",
] as const;

export const DEFAULT_MERCHANT_ACCOUNT_ID = "default";

export function normalizePaymentCurrency(raw: unknown): PaymentCurrency {
  if (typeof raw !== "string") return "USD";
  const upper = raw.trim().toUpperCase();
  if (upper === "ZMW" || upper === "AUD" || upper === "USD") {
    return upper;
  }
  return "USD";
}

export function normalizeCountryCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().slice(0, 4);
}

export function normalizeGatewayId(raw: unknown): PaymentGatewayId | null {
  if (typeof raw !== "string") return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "stripe") return "stripe";
  if (lower === "flutterwave" || lower === "flw") return "flutterwave";
  return null;
}

export function normalizeMerchantAccountId(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_MERCHANT_ACCOUNT_ID;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || DEFAULT_MERCHANT_ACCOUNT_ID;
}

function merchantEnvSegment(merchantAccountId?: string): string | null {
  const norm = normalizeMerchantAccountId(merchantAccountId);
  if (norm === DEFAULT_MERCHANT_ACCOUNT_ID) return null;
  return norm.replace(/[^a-z0-9]+/gi, "_").toUpperCase();
}

export function resolveStripeCredentials(
  env: Record<string, string | undefined> = process.env,
  merchantAccountId?: string,
): {
  merchantAccountId: string;
  secretKey: string;
  webhookSecret: string;
  environment: "test" | "live";
} {
  const account = normalizeMerchantAccountId(
    merchantAccountId || env.STRIPE_MERCHANT_ACCOUNT_ID,
  );
  const seg = merchantEnvSegment(account);
  const secretKey = (
    (seg ? env[`STRIPE_MERCHANT_${seg}_SECRET_KEY`] : undefined) ||
    env.STRIPE_SECRET_KEY ||
    ""
  ).trim();
  const webhookSecret = (
    (seg ? env[`STRIPE_MERCHANT_${seg}_WEBHOOK_SECRET`] : undefined) ||
    env.STRIPE_WEBHOOK_SECRET ||
    ""
  ).trim();
  const environment: "test" | "live" = secretKey.startsWith("sk_live_")
    ? "live"
    : "test";
  return {
    merchantAccountId: account,
    secretKey,
    webhookSecret,
    environment,
  };
}

export function resolveFlutterwaveCredentials(
  env: Record<string, string | undefined> = process.env,
  merchantAccountId?: string,
): {
  merchantAccountId: string;
  publicKey: string;
  secretKey: string;
  secretHash: string;
  environment: "test" | "live";
  baseUrl: string;
} {
  const account = normalizeMerchantAccountId(
    merchantAccountId || env.FLW_MERCHANT_ACCOUNT_ID,
  );
  const seg = merchantEnvSegment(account);
  const publicKey = (
    (seg ? env[`FLW_MERCHANT_${seg}_PUBLIC_KEY`] : undefined) ||
    env.FLW_PUBLIC_KEY ||
    ""
  ).trim();
  const secretKey = (
    (seg ? env[`FLW_MERCHANT_${seg}_SECRET_KEY`] : undefined) ||
    env.FLW_SECRET_KEY ||
    ""
  ).trim();
  const secretHash = (
    (seg ? env[`FLW_MERCHANT_${seg}_SECRET_HASH`] : undefined) ||
    env.FLW_SECRET_HASH ||
    ""
  ).trim();
  const rawEnv = (
    (seg ? env[`FLW_MERCHANT_${seg}_ENV`] : undefined) ||
    env.FLW_ENV ||
    "test"
  )
    .trim()
    .toLowerCase();
  const environment: "test" | "live" = rawEnv === "live" ? "live" : "test";
  const baseUrl = (
    env.FLW_BASE_URL?.trim() || "https://api.flutterwave.com/v3"
  ).replace(/\/+$/, "");

  return {
    merchantAccountId: account,
    publicKey,
    secretKey,
    secretHash,
    environment,
    baseUrl,
  };
}

export function isFlutterwaveConfigured(
  env: Record<string, string | undefined> = process.env,
  merchantAccountId?: string,
): boolean {
  const creds = resolveFlutterwaveCredentials(env, merchantAccountId);
  return Boolean(creds.secretKey);
}

export function getPaymentGatewaySettings(
  db: Database,
): PaymentGatewaySettings {
  const existing = db.systemSettings?.paymentGateways;
  return {
    stripeEnabled: existing?.stripeEnabled ?? true,
    flutterwaveEnabled: existing?.flutterwaveEnabled ?? true,
    ...(existing?.passGatewayOverrides
      ? { passGatewayOverrides: { ...existing.passGatewayOverrides } }
      : {}),
    ...(existing?.merchantAccounts
      ? {
          merchantAccounts: {
            ...(existing.merchantAccounts.stripe
              ? { stripe: existing.merchantAccounts.stripe }
              : {}),
            ...(existing.merchantAccounts.flutterwave
              ? { flutterwave: existing.merchantAccounts.flutterwave }
              : {}),
            ...(existing.merchantAccounts.byPass
              ? { byPass: { ...existing.merchantAccounts.byPass } }
              : {}),
          },
        }
      : {}),
    ...(existing?.flutterwavePlanIds
      ? { flutterwavePlanIds: { ...existing.flutterwavePlanIds } }
      : {}),
  };
}

export function updatePaymentGatewaySettings(
  db: Database,
  params: {
    adminEmail: string;
    stripeEnabled?: boolean;
    flutterwaveEnabled?: boolean;
    passGatewayOverrides?: Partial<Record<AnyPassKind, PaymentGatewayId | null>>;
    merchantAccounts?: {
      stripe?: string;
      flutterwave?: string;
      byPass?: Partial<
        Record<AnyPassKind, PassMerchantRouteOverride | null>
      >;
    };
  },
): PaymentGatewaySettings {
  const current = getPaymentGatewaySettings(db);
  const nextOverrides: Partial<Record<AnyPassKind, PaymentGatewayId>> = {
    ...(current.passGatewayOverrides ?? {}),
  };
  if (params.passGatewayOverrides) {
    for (const [passKey, val] of Object.entries(params.passGatewayOverrides)) {
      const k = passKey as AnyPassKind;
      if (val === null || val === undefined) {
        delete nextOverrides[k];
      } else {
        const norm = normalizeGatewayId(val);
        if (norm) nextOverrides[k] = norm;
      }
    }
  }

  const nextMerchantByPass: Partial<
    Record<AnyPassKind, PassMerchantRouteOverride>
  > = {
    ...(current.merchantAccounts?.byPass ?? {}),
  };
  if (params.merchantAccounts?.byPass) {
    for (const [passKey, override] of Object.entries(
      params.merchantAccounts.byPass,
    )) {
      const k = passKey as AnyPassKind;
      if (!override) {
        delete nextMerchantByPass[k];
      } else {
        const gw = override.gateway
          ? normalizeGatewayId(override.gateway) ?? undefined
          : undefined;
        const acct = override.merchantAccountId
          ? normalizeMerchantAccountId(override.merchantAccountId)
          : undefined;
        if (!gw && !acct) {
          delete nextMerchantByPass[k];
        } else {
          nextMerchantByPass[k] = {
            ...(gw ? { gateway: gw } : {}),
            ...(acct ? { merchantAccountId: acct } : {}),
          };
        }
      }
    }
  }

  const next: PaymentGatewaySettings = {
    stripeEnabled:
      params.stripeEnabled !== undefined
        ? Boolean(params.stripeEnabled)
        : current.stripeEnabled,
    flutterwaveEnabled:
      params.flutterwaveEnabled !== undefined
        ? Boolean(params.flutterwaveEnabled)
        : current.flutterwaveEnabled,
    ...(Object.keys(nextOverrides).length > 0
      ? { passGatewayOverrides: nextOverrides }
      : {}),
    merchantAccounts: {
      stripe: normalizeMerchantAccountId(
        params.merchantAccounts?.stripe ?? current.merchantAccounts?.stripe,
      ),
      flutterwave: normalizeMerchantAccountId(
        params.merchantAccounts?.flutterwave ??
          current.merchantAccounts?.flutterwave,
      ),
      ...(Object.keys(nextMerchantByPass).length > 0
        ? { byPass: nextMerchantByPass }
        : {}),
    },
    ...(current.flutterwavePlanIds
      ? { flutterwavePlanIds: current.flutterwavePlanIds }
      : {}),
  };

  db.systemSettings ??= {
    platformSharePercent: 20,
    minAdminScoresForContentRequest: 1,
  };
  db.systemSettings.paymentGateways = next;
  db.systemSettings.updatedAt = new Date().toISOString();
  db.systemSettings.updatedBy = params.adminEmail.trim().toLowerCase();
  return next;
}

export function resolveMerchantAccountId(
  db: Database,
  gateway: PaymentGatewayId,
  pass?: AnyPassKind,
  env: Record<string, string | undefined> = process.env,
): string {
  const settings = getPaymentGatewaySettings(db);
  if (pass) {
    const passRoute = settings.merchantAccounts?.byPass?.[pass];
    if (
      passRoute?.merchantAccountId &&
      (!passRoute.gateway || passRoute.gateway === gateway)
    ) {
      return normalizeMerchantAccountId(passRoute.merchantAccountId);
    }
  }
  const gatewayLevel = settings.merchantAccounts?.[gateway];
  if (gatewayLevel) return normalizeMerchantAccountId(gatewayLevel);
  if (gateway === "flutterwave" && env.FLW_MERCHANT_ACCOUNT_ID?.trim()) {
    return normalizeMerchantAccountId(env.FLW_MERCHANT_ACCOUNT_ID);
  }
  if (gateway === "stripe" && env.STRIPE_MERCHANT_ACCOUNT_ID?.trim()) {
    return normalizeMerchantAccountId(env.STRIPE_MERCHANT_ACCOUNT_ID);
  }
  return DEFAULT_MERCHANT_ACCOUNT_ID;
}

export function isGatewayAvailable(
  db: Database,
  gateway: PaymentGatewayId,
  env: Record<string, string | undefined> = process.env,
  pass?: AnyPassKind,
): boolean {
  const settings = getPaymentGatewaySettings(db);
  const merchantAccountId = resolveMerchantAccountId(db, gateway, pass, env);
  if (gateway === "stripe") {
    return (
      settings.stripeEnabled &&
      (isStripeConfigured(env) ||
        Boolean(resolveStripeCredentials(env, merchantAccountId).secretKey))
    );
  }
  return (
    settings.flutterwaveEnabled &&
    isFlutterwaveConfigured(env, merchantAccountId)
  );
}

/**
 * Picks which payment gateway should handle a checkout from configuration and
 * buyer selection rather than hard-coding any single vendor.
 */
export function resolveGatewayForCheckout(
  db: Database,
  params: {
    pass: AnyPassKind;
    method: PaymentMethod;
    requestedGateway?: PaymentGatewayId | null;
    currency?: PaymentCurrency;
    env?: Record<string, string | undefined>;
  },
): {
  gateway: PaymentGatewayId | null;
  merchantAccountId: string;
  reason?: string;
} {
  const env = params.env ?? process.env;
  const settings = getPaymentGatewaySettings(db);
  const currency = params.currency ?? "USD";

  // 1. Explicit gateway choice from buyer/caller
  if (params.requestedGateway) {
    const gw = params.requestedGateway;
    const merchantAccountId = resolveMerchantAccountId(db, gw, params.pass, env);
    if (gw === "stripe" && !settings.stripeEnabled) {
      return {
        gateway: null,
        merchantAccountId,
        reason: "Stripe payments are currently disabled by the administrator.",
      };
    }
    if (gw === "flutterwave" && !settings.flutterwaveEnabled) {
      return {
        gateway: null,
        merchantAccountId,
        reason:
          "Flutterwave payments are currently disabled by the administrator.",
      };
    }
    if (!isGatewayAvailable(db, gw, env, params.pass)) {
      return {
        gateway: null,
        merchantAccountId,
        reason:
          gw === "flutterwave"
            ? "Flutterwave is not configured on this server yet."
            : "Stripe is not configured on this server yet.",
      };
    }
    return { gateway: gw, merchantAccountId };
  }

  // 2. Mobile money or ZMW currency routes to Flutterwave when enabled & configured
  if (params.method === "mobile-money" || currency === "ZMW") {
    if (isGatewayAvailable(db, "flutterwave", env, params.pass)) {
      return {
        gateway: "flutterwave",
        merchantAccountId: resolveMerchantAccountId(
          db,
          "flutterwave",
          params.pass,
          env,
        ),
      };
    }
    return {
      gateway: null,
      merchantAccountId: DEFAULT_MERCHANT_ACCOUNT_ID,
      reason: "Flutterwave is not enabled or configured for ZMW/mobile money.",
    };
  }

  // 3. Per-pass configured routing override (supports gradual migration to a Zambian company)
  const passOverride =
    settings.merchantAccounts?.byPass?.[params.pass]?.gateway ??
    settings.passGatewayOverrides?.[params.pass];
  if (passOverride && isGatewayAvailable(db, passOverride, env, params.pass)) {
    return {
      gateway: passOverride,
      merchantAccountId: resolveMerchantAccountId(
        db,
        passOverride,
        params.pass,
        env,
      ),
    };
  }

  // 4. Default card / express wallet routing: Stripe first if active, else Flutterwave
  if (isGatewayAvailable(db, "stripe", env, params.pass)) {
    return {
      gateway: "stripe",
      merchantAccountId: resolveMerchantAccountId(
        db,
        "stripe",
        params.pass,
        env,
      ),
    };
  }

  if (
    params.method === "card" &&
    isGatewayAvailable(db, "flutterwave", env, params.pass)
  ) {
    return {
      gateway: "flutterwave",
      merchantAccountId: resolveMerchantAccountId(
        db,
        "flutterwave",
        params.pass,
        env,
      ),
    };
  }

  return { gateway: null, merchantAccountId: DEFAULT_MERCHANT_ACCOUNT_ID };
}

/**
 * Computes pass price in USD, AUD, or ZMW from the canonical USD pass price
 * and either explicit env overrides or the platform FX table (`db.creditFxRates`
 * / `DEFAULT_FX_RATES_TO_AUD`).
 */
export function getPassPriceInCurrency(
  db: Database | null,
  pass: AnyPassKind,
  plan: PaidPassPlan,
  currency: PaymentCurrency,
  env: Record<string, string | undefined> = process.env,
): {
  currency: PaymentCurrency;
  amountMinor: number;
  amount: number;
  formatted: string;
  usdCents: number;
} | null {
  const usdOption = getPassPlanPrice(pass, plan, env);
  if (!usdOption) return null;

  if (currency === "USD") {
    const amount = Number((usdOption.cents / 100).toFixed(2));
    return {
      currency: "USD",
      amountMinor: usdOption.cents,
      amount,
      formatted: formatPassCurrencyPrice(usdOption.cents, "USD", plan),
      usdCents: usdOption.cents,
    };
  }

  const usdToAud =
    parsePositiveRate(env.YTY_PASS_AUD_PER_USD) ??
    db?.creditFxRates?.USD?.rateToAud ??
    DEFAULT_FX_RATES_TO_AUD.USD ??
    1.54;

  if (currency === "AUD") {
    const audCents = Math.max(100, Math.round(usdOption.cents * usdToAud));
    return {
      currency: "AUD",
      amountMinor: audCents,
      amount: Number((audCents / 100).toFixed(2)),
      formatted: formatPassCurrencyPrice(audCents, "AUD", plan),
      usdCents: usdOption.cents,
    };
  }

  // ZMW: compute ZMW per USD from explicit override or FX rates (USD->AUD / ZMW->AUD)
  const explicitZmwPerUsd = parsePositiveRate(env.YTY_PASS_ZMW_PER_USD);
  const zmwToAud =
    db?.creditFxRates?.ZMW?.rateToAud ?? DEFAULT_FX_RATES_TO_AUD.ZMW ?? 0.058;
  const zmwPerUsd = explicitZmwPerUsd ?? usdToAud / zmwToAud;
  // Round to whole Kwacha so mobile money prompts are clean and easy to verify
  const wholeKwacha = Math.max(1, Math.round((usdOption.cents / 100) * zmwPerUsd));
  const amountMinor = wholeKwacha * 100;

  return {
    currency: "ZMW",
    amountMinor,
    amount: wholeKwacha,
    formatted: formatPassCurrencyPrice(amountMinor, "ZMW", plan),
    usdCents: usdOption.cents,
  };
}

function parsePositiveRate(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function formatPassCurrencyPrice(
  amountMinor: number,
  currency: PaymentCurrency,
  plan?: PaidPassPlan,
): string {
  const whole = amountMinor % 100 === 0;
  const num = whole
    ? String(amountMinor / 100)
    : (amountMinor / 100).toFixed(2);
  let base: string;
  if (currency === "ZMW") {
    base = `ZMW ${num}`;
  } else if (currency === "AUD") {
    base = `AU$${num}`;
  } else {
    base = `$${num}`;
  }
  if (!plan) return base;
  return plan === "annual" ? `${base} / year` : `${base} / month`;
}

export interface CheckoutGatewayChoice {
  id: string;
  gateway: PaymentGatewayId;
  method: PaymentMethod;
  label: string;
  shortLabel: string;
  badge: string;
  detail: string;
  currencies: PaymentCurrency[];
  supportsRecurring: boolean;
  recommended: boolean;
  environment: "test" | "live";
}

/**
 * Returns the ordered list of instant online gateway checkout choices for a buyer.
 * When the buyer selects Zambia (`country === "ZM"`) or Zambian Kwacha (`currency === "ZMW"`),
 * Flutterwave Mobile Money (MTN MoMo, Airtel Money, Zamtel Kwacha) is shown FIRST —
 * strictly from explicit buyer currency/country selection, never guessed from IP alone.
 */
export function getOrderedGatewayChoices(
  db: Database,
  options?: {
    country?: string;
    currency?: PaymentCurrency;
    pass?: AnyPassKind;
    env?: Record<string, string | undefined>;
  },
): {
  stripeAvailable: boolean;
  flutterwaveAvailable: boolean;
  flutterwaveEnv: "test" | "live";
  stripeEnv: "test" | "live";
  zambiaFirst: boolean;
  choices: CheckoutGatewayChoice[];
} {
  const env = options?.env ?? process.env;
  const currency = normalizePaymentCurrency(options?.currency);
  const country = normalizeCountryCode(options?.country);
  const zambiaFirst = country === "ZM" || currency === "ZMW";

  const stripeAvailable = isGatewayAvailable(db, "stripe", env, options?.pass);
  const flutterwaveAvailable = isGatewayAvailable(
    db,
    "flutterwave",
    env,
    options?.pass,
  );
  const flwCreds = resolveFlutterwaveCredentials(env);
  const stripeCreds = resolveStripeCredentials(env);

  const flwMobileMoney: CheckoutGatewayChoice = {
    id: "flutterwave-mobile-money",
    gateway: "flutterwave",
    method: "mobile-money",
    label: "Mobile Money (MTN MoMo · Airtel Money · Zamtel)",
    shortLabel: "Mobile Money (Flutterwave)",
    badge: zambiaFirst ? "Recommended in Zambia · Instant" : "ZMW · Prepaid",
    detail:
      "Pay in ZMW with MTN MoMo, Airtel Money, or Zamtel Kwacha via Flutterwave. Prepaid period with automatic renewal reminders.",
    currencies: ["ZMW"],
    supportsRecurring: false,
    recommended: zambiaFirst,
    environment: flwCreds.environment,
  };

  const flwCard: CheckoutGatewayChoice = {
    id: "flutterwave-card",
    gateway: "flutterwave",
    method: "card",
    label: "Card via Flutterwave",
    shortLabel: "Card (Flutterwave)",
    badge:
      !stripeAvailable
        ? "Preferred · Instant"
        : zambiaFirst
          ? "ZMW / USD / AUD · Auto-renew"
          : "USD / AUD / ZMW · Instant",
    detail:
      "Visa or Mastercard via Flutterwave in ZMW, USD, or AUD with recurring monthly/yearly plans.",
    currencies: ["ZMW", "USD", "AUD"],
    supportsRecurring: true,
    recommended: !stripeAvailable && !zambiaFirst,
    environment: flwCreds.environment,
  };

  const stripeCard: CheckoutGatewayChoice = {
    id: "stripe-card",
    gateway: "stripe",
    method: "card",
    label: "Credit or Debit Card (Stripe)",
    shortLabel: "Card (Stripe)",
    badge: !zambiaFirst ? "Preferred · Instant" : "USD · Instant",
    detail:
      "Visa, Mastercard, or Amex via Stripe Checkout — instant activation in USD.",
    currencies: ["USD"],
    supportsRecurring: false,
    recommended: !zambiaFirst,
    environment: stripeCreds.environment,
  };

  const stripeWallet: CheckoutGatewayChoice = {
    id: "stripe-wallet",
    gateway: "stripe",
    method: "apple-pay",
    label: "Apple Pay / Google Pay (Stripe)",
    shortLabel: "Apple Pay / Google Pay",
    badge: "Instant",
    detail:
      "Express mobile and browser wallet checkout via Stripe with immediate pass activation.",
    currencies: ["USD"],
    supportsRecurring: false,
    recommended: false,
    environment: stripeCreds.environment,
  };

  const choices: CheckoutGatewayChoice[] = [];

  if (zambiaFirst) {
    if (flutterwaveAvailable) {
      choices.push(flwMobileMoney, flwCard);
    }
    if (stripeAvailable) {
      choices.push(stripeCard, stripeWallet);
    }
  } else {
    if (stripeAvailable) {
      choices.push(stripeCard, stripeWallet);
    }
    if (flutterwaveAvailable) {
      choices.push(flwCard, flwMobileMoney);
    }
  }

  return {
    stripeAvailable,
    flutterwaveAvailable,
    flutterwaveEnv: flwCreds.environment,
    stripeEnv: stripeCreds.environment,
    zambiaFirst,
    choices,
  };
}
