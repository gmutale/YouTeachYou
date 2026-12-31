import type {
  AnyPassKind,
  ManualPassPaymentMethod,
  PaidPassPlan,
  PassKind,
  PassPlan,
  PaymentMethod,
  UniversityPassKind,
} from "./types.ts";

export type {
  AnyPassKind,
  PaidPassPlan,
  PassKind,
  PassPlan,
  UniversityPassKind,
};

export const PASS_KINDS: readonly PassKind[] = [
  "publishing",
  "voice",
  "certificates",
  "builder",
] as const;

export const UNIVERSITY_PASS_KINDS: readonly UniversityPassKind[] = [
  "branding",
] as const;

export const ALL_PASS_KINDS: readonly AnyPassKind[] = [
  ...PASS_KINDS,
  ...UNIVERSITY_PASS_KINDS,
] as const;

export const DEFAULT_BRANDING_GRACE_DAYS = 30;

export function getBrandingGraceDays(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.YTY_BRANDING_GRACE_DAYS;
  if (!raw?.trim()) return DEFAULT_BRANDING_GRACE_DAYS;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 3650) {
    return DEFAULT_BRANDING_GRACE_DAYS;
  }
  return parsed;
}

export interface PassPlanOption {
  plan: PaidPassPlan;
  label: string;
  priceLabel: string;
  cents: number;
  interval: string;
}

export interface PassPricingInfo {
  kind: AnyPassKind;
  name: string;
  returnPath: string;
  requiresApproval: boolean;
  perUniversity?: boolean;
  monthlyCents: number | null;
  annualCents: number | null;
  hasAnyPrice: boolean;
  plans: {
    monthly: PassPlanOption | null;
    annual: PassPlanOption | null;
  };
}

export interface PassPriceConfig {
  defaultMonthlyCents: number | null;
  defaultAnnualCents: number | null;
  monthlyEnvVar: string;
  annualEnvVar: string;
  name: string;
  returnPath: string;
  requiresApproval: boolean;
  perUniversity?: boolean;
  monthlyDescription: string;
  annualDescription: string;
}

/**
 * Single source of truth for all passes and their pricing.
 * - Publishing Pass: $7/mo, $59/yr (save 30%).
 * - Enhanced Voice Pass: $10/mo, $89/yr (save 26%).
 * - Certificate Pass: $5/mo, $42/yr (save 30%).
 * - Builder Pass: $12/mo, $99/yr (save 31%).
 * - Branding Pass (per university): $9/mo, $79/yr (save 27%).
 * Any pass can be overridden or hidden via its YTY_PASS_*_CENTS env vars ("unset"/"none" hides its Buy button).
 */
export const PASS_PRICE_CONFIG: Record<AnyPassKind, PassPriceConfig> = {
  publishing: {
    defaultMonthlyCents: 700,
    defaultAnnualCents: 5900,
    monthlyEnvVar: "YTY_PASS_PUBLISHING_MONTHLY_CENTS",
    annualEnvVar: "YTY_PASS_PUBLISHING_ANNUAL_CENTS",
    name: "Publishing Pass",
    returnPath: "/publish",
    requiresApproval: true,
    monthlyDescription:
      "1 month of publishing universities and courses, student accounts, and course uploads",
    annualDescription:
      "12 months of publishing universities and courses, student accounts, and course uploads (save 30%)",
  },
  voice: {
    defaultMonthlyCents: 1000,
    defaultAnnualCents: 8900,
    monthlyEnvVar: "YTY_PASS_VOICE_MONTHLY_CENTS",
    annualEnvVar: "YTY_PASS_VOICE_ANNUAL_CENTS",
    name: "Enhanced Voice Pass",
    returnPath: "/passes?pass=voice",
    requiresApproval: false,
    monthlyDescription:
      "1 month of ElevenLabs enhanced read-aloud playback and audio generation",
    annualDescription:
      "12 months of ElevenLabs enhanced read-aloud playback and audio generation (save 26%)",
  },
  certificates: {
    defaultMonthlyCents: 500,
    defaultAnnualCents: 4200,
    monthlyEnvVar: "YTY_PASS_CERTIFICATES_MONTHLY_CENTS",
    annualEnvVar: "YTY_PASS_CERTIFICATES_ANNUAL_CENTS",
    name: "Certificate Pass",
    returnPath: "/passes?pass=certificates",
    requiresApproval: true,
    monthlyDescription:
      "1 month of issuing verifiable completion certificates for your university",
    annualDescription:
      "12 months of issuing verifiable completion certificates for your university (save 30%)",
  },
  builder: {
    defaultMonthlyCents: 1200,
    defaultAnnualCents: 9900,
    monthlyEnvVar: "YTY_PASS_BUILDER_MONTHLY_CENTS",
    annualEnvVar: "YTY_PASS_BUILDER_ANNUAL_CENTS",
    name: "Builder Pass",
    returnPath: "/builder-pass",
    requiresApproval: false,
    monthlyDescription:
      "1 month of Prompt to Build AI drafting and curriculum generation",
    annualDescription:
      "12 months of Prompt to Build AI drafting and curriculum generation (save 31%)",
  },
  branding: {
    defaultMonthlyCents: 900,
    defaultAnnualCents: 7900,
    monthlyEnvVar: "YTY_PASS_BRANDING_MONTHLY_CENTS",
    annualEnvVar: "YTY_PASS_BRANDING_ANNUAL_CENTS",
    name: "Branding Pass",
    returnPath: "/passes?pass=branding",
    requiresApproval: false,
    perUniversity: true,
    monthlyDescription:
      "1 month of custom university branding (logo, icon, colours, banner, font, footer, and branded student sign-in)",
    annualDescription:
      "12 months of custom university branding (logo, icon, colours, banner, font, footer, and branded student sign-in; save 27%)",
  },
};

export function normalizePassKind(raw: unknown): PassKind | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "publishing" || cleaned === "publisher") return "publishing";
  if (cleaned === "voice" || cleaned === "enhanced-voice") return "voice";
  if (cleaned === "certificates" || cleaned === "certificate") {
    return "certificates";
  }
  if (cleaned === "builder") return "builder";
  return null;
}

export function normalizeAnyPassKind(raw: unknown): AnyPassKind | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === "branding" || cleaned === "brand") return "branding";
  return normalizePassKind(cleaned);
}

export function formatUsdPriceLabel(cents: number, plan: PaidPassPlan): string {
  const whole = cents % 100 === 0;
  const amount = whole ? String(cents / 100) : (cents / 100).toFixed(2);
  return plan === "annual" ? `$${amount} / year` : `$${amount} / month`;
}

function parseConfiguredCents(
  raw: string | undefined,
  fallback: number | null,
): number | null {
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "unset") {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export function getPassPricing(
  kind: AnyPassKind,
  env: Record<string, string | undefined> = process.env,
): PassPricingInfo {
  const cfg = PASS_PRICE_CONFIG[kind];
  const monthlyCents = parseConfiguredCents(
    env[cfg.monthlyEnvVar],
    cfg.defaultMonthlyCents,
  );
  const annualCents = parseConfiguredCents(
    env[cfg.annualEnvVar],
    cfg.defaultAnnualCents,
  );

  const monthly: PassPlanOption | null =
    monthlyCents !== null
      ? {
          plan: "monthly",
          label: `Monthly ${cfg.name}`,
          priceLabel: formatUsdPriceLabel(monthlyCents, "monthly"),
          cents: monthlyCents,
          interval: cfg.monthlyDescription,
        }
      : null;

  const annual: PassPlanOption | null =
    annualCents !== null
      ? {
          plan: "annual",
          label: `Annual ${cfg.name}`,
          priceLabel: formatUsdPriceLabel(annualCents, "annual"),
          cents: annualCents,
          interval: cfg.annualDescription,
        }
      : null;

  return {
    kind,
    name: cfg.name,
    returnPath: cfg.returnPath,
    requiresApproval: cfg.requiresApproval,
    ...(cfg.perUniversity ? { perUniversity: true } : {}),
    monthlyCents,
    annualCents,
    hasAnyPrice: monthly !== null || annual !== null,
    plans: { monthly, annual },
  };
}

export const PREFERRED_PAYMENT_METHOD: PaymentMethod = "card";

export type PassPaymentFlow = "instant" | "manual" | "credits";

export interface PassPaymentOption {
  id: Exclude<PaymentMethod, "google-pay" | "sandbox">;
  label: string;
  shortLabel: string;
  badge: string;
  detail: string;
  preferred: boolean;
  flow: PassPaymentFlow;
  /** Optional operator-configured transfer instructions (for PayPal / Bank / Mobile Money). */
  instructions?: string;
  /** Placeholder for the transaction / receipt reference input on manual methods. */
  referencePlaceholder?: string;
}

export function isManualPassPaymentMethod(
  method: unknown,
): method is ManualPassPaymentMethod {
  return (
    method === "paypal" ||
    method === "bank-transfer" ||
    method === "mobile-money"
  );
}

/**
 * Single source of truth for all ways a user can pay for passes.
 * Credit or Debit Card (via Stripe) is clearly designated as the preferred option
 * because it activates passes immediately with automatic confirmation.
 */
export function getPassPaymentOptions(
  env: Record<string, string | undefined> = process.env,
): PassPaymentOption[] {
  const supportEmail =
    env.YTY_PASS_PAYMENT_SUPPORT_EMAIL?.trim() ||
    env.EMAIL_FROM?.trim() ||
    "the platform administrator";
  const paypalDetails =
    env.YTY_PAYPAL_DETAILS?.trim() ||
    `Send the pass amount via PayPal to ${supportEmail} with your account email in the note, then submit your PayPal transaction ID below.`;
  const bankDetails =
    env.YTY_BANK_TRANSFER_DETAILS?.trim() ||
    `Pay via bank transfer or Wise (contact ${supportEmail} if you need an invoice or local account details), then submit your transfer reference below.`;
  const mobileMoneyDetails =
    env.YTY_MOBILE_MONEY_DETAILS?.trim() ||
    `Pay via M-Pesa, MTN MoMo, or Airtel Money (contact ${supportEmail} for the merchant/receiving number), then submit your SMS receipt code below.`;

  return [
    {
      id: "card",
      label: "Credit or Debit Card",
      shortLabel: "Card (Stripe)",
      badge: "Preferred · Instant",
      detail:
        "Visa, Mastercard, or Amex via Stripe Checkout — automatic instant activation and lowest overhead.",
      preferred: true,
      flow: "instant",
    },
    {
      id: "apple-pay",
      label: "Apple Pay / Google Pay",
      shortLabel: "Apple Pay / Google Pay",
      badge: "Instant",
      detail:
        "Express mobile and browser wallet checkout via Stripe with immediate pass activation.",
      preferred: false,
      flow: "instant",
    },
    {
      id: "paypal",
      label: "PayPal",
      shortLabel: "PayPal",
      badge: "Wallet or transfer",
      detail:
        "Pay with your PayPal balance or linked bank and submit your PayPal transaction ID for activation.",
      preferred: false,
      flow: "manual",
      instructions: paypalDetails,
      referencePlaceholder: "e.g. 7AB12345CD678901E",
    },
    {
      id: "bank-transfer",
      label: "Bank Transfer / Wise",
      shortLabel: "Bank / Wise",
      badge: "Schools & orgs",
      detail:
        "Ideal for schools, colleges, and organisations paying by bank transfer or Wise without a card.",
      preferred: false,
      flow: "manual",
      instructions: bankDetails,
      referencePlaceholder: "e.g. WISE-2027-44910 or bank ref",
    },
    {
      id: "mobile-money",
      label: "Mobile Money",
      shortLabel: "Mobile Money",
      badge: "M-Pesa · MoMo · Airtel",
      detail:
        "Pay from your phone using M-Pesa, MTN MoMo, or Airtel Money and submit your receipt reference.",
      preferred: false,
      flow: "manual",
      instructions: mobileMoneyDetails,
      referencePlaceholder: "e.g. MP270101.1422.A83912",
    },
    {
      id: "credits",
      label: "University Credits",
      shortLabel: "University Credits",
      badge: "Earned on platform",
      detail:
        "Swap University Credits earned from teaching and community engagement for any pass at /credits.",
      preferred: false,
      flow: "credits",
    },
  ];
}

export function getAllPassPricing(
  env: Record<string, string | undefined> = process.env,
): Record<AnyPassKind, PassPricingInfo> {
  return {
    publishing: getPassPricing("publishing", env),
    voice: getPassPricing("voice", env),
    certificates: getPassPricing("certificates", env),
    builder: getPassPricing("builder", env),
    branding: getPassPricing("branding", env),
  };
}

export function getPassPlanPrice(
  kind: AnyPassKind,
  plan: PaidPassPlan,
  env: Record<string, string | undefined> = process.env,
): PassPlanOption | null {
  return getPassPricing(kind, env).plans[plan];
}

export function isPassPriceConfigured(
  kind: AnyPassKind,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return getPassPricing(kind, env).hasAnyPrice;
}

/**
 * Adds one full plan length (1 calendar month or 1 calendar year in UTC,
 * clamping month-end days cleanly) to a starting timestamp.
 */
export function computePassExpiry(
  plan: PaidPassPlan,
  from: Date | number = Date.now(),
): string {
  const base = typeof from === "number" ? new Date(from) : from;
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const day = base.getUTCDate();
  const targetYear = plan === "annual" ? year + 1 : year;
  const targetMonth = plan === "annual" ? month : month + 1;
  const lastDayOfTarget = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTarget);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds(),
    ),
  ).toISOString();
}

// Legacy exports kept for backward compatibility with existing UI/tests.
export const PUBLISHER_PLANS: Record<
  PaidPassPlan,
  { label: string; priceLabel: string; cents: number; interval: string }
> = {
  monthly: {
    label: "Monthly Publishing Pass",
    priceLabel: "$7 / month",
    cents: 700,
    interval: PASS_PRICE_CONFIG.publishing.monthlyDescription,
  },
  annual: {
    label: "Annual Publishing Pass",
    priceLabel: "$59 / year",
    cents: 5900,
    interval: PASS_PRICE_CONFIG.publishing.annualDescription,
  },
};

export const BUILDER_PLANS: Record<
  PaidPassPlan,
  { label: string; priceLabel: string; cents: number; interval: string }
> = {
  monthly: {
    label: "Monthly Builder Pass",
    priceLabel: "$12 / month",
    cents: 1200,
    interval: PASS_PRICE_CONFIG.builder.monthlyDescription,
  },
  annual: {
    label: "Annual Builder Pass",
    priceLabel: "$99 / year",
    cents: 9900,
    interval: PASS_PRICE_CONFIG.builder.annualDescription,
  },
};

export class PaymentConfigError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "PAYMENT_CONFIG_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isStripeConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.STRIPE_SECRET_KEY?.trim());
}

function appendQueryParam(baseUrl: string, key: string, rawValue: string): string {
  const sep = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${sep}${key}=${rawValue}`;
}

export async function createStripeCheckoutSession(params: {
  email: string;
  plan: PaidPassPlan;
  pass?: AnyPassKind | "publisher";
  universityId?: string;
  universityName?: string;
  origin: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; url: string }> {
  const env = params.env ?? process.env;
  const fetchFn = params.fetchImpl ?? fetch;
  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    throw new PaymentConfigError(
      "STRIPE_SECRET_KEY is not configured.",
      503,
      "STRIPE_NOT_CONFIGURED",
    );
  }

  const normEmail = params.email.trim().toLowerCase();
  if (!normEmail || normEmail.startsWith("student:")) {
    throw new PaymentConfigError(
      "Student ID and PIN accounts never pay for passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass = normalizeAnyPassKind(params.pass ?? "publishing");
  if (!pass) {
    throw new PaymentConfigError(
      "Invalid pass type.",
      400,
      "INVALID_PASS_KIND",
    );
  }

  const universityId = params.universityId?.trim() || undefined;
  if (pass === "branding" && !universityId) {
    throw new PaymentConfigError(
      "Choose a university for this Branding Pass.",
      400,
      "UNIVERSITY_ID_REQUIRED",
    );
  }

  const chosen = getPassPlanPrice(pass, params.plan, env);
  if (!chosen) {
    throw new PaymentConfigError(
      `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${params.plan}) is not set yet.`,
      400,
      "PASS_PRICE_NOT_SET",
    );
  }

  let returnBase = `${params.origin}${PASS_PRICE_CONFIG[pass].returnPath}`;
  if (pass === "branding" && universityId) {
    returnBase = appendQueryParam(
      returnBase,
      "university",
      encodeURIComponent(universityId),
    );
  }
  const successUrl = appendQueryParam(
    returnBase,
    "session_id",
    "{CHECKOUT_SESSION_ID}",
  );
  const cancelUrl = appendQueryParam(returnBase, "canceled", "1");

  const productName =
    pass === "branding" && params.universityName?.trim()
      ? `You Teach You — ${chosen.label} (${params.universityName.trim()})`
      : `You Teach You — ${chosen.label}`;

  const body = new URLSearchParams({
    mode: "payment",
    customer_email: normEmail,
    success_url: successUrl,
    cancel_url: cancelUrl,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(chosen.cents),
    "line_items[0][price_data][product_data][name]": productName,
    "line_items[0][price_data][product_data][description]": chosen.interval,
    "metadata[email]": normEmail,
    "metadata[plan]": params.plan,
    "metadata[pass]": pass,
    ...(universityId ? { "metadata[universityId]": universityId } : {}),
  });

  const res = await fetchFn("https://api.stripe.com/v1/checkout/sessions", {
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

export async function verifyStripeCheckoutSession(
  sessionId: string,
  options?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  },
): Promise<{
  paid: boolean;
  email?: string;
  plan?: PaidPassPlan;
  pass?: AnyPassKind;
  universityId?: string;
}> {
  const env = options?.env ?? process.env;
  const fetchFn = options?.fetchImpl ?? fetch;
  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) return { paid: false };

  const res = await fetchFn(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
    },
  );
  if (!res.ok) return { paid: false };

  const data = (await res.json()) as {
    payment_status?: string;
    customer_email?: string;
    metadata?: {
      email?: string;
      plan?: string;
      pass?: string;
      universityId?: string;
    };
  };

  const plan: PaidPassPlan =
    data.metadata?.plan === "annual" ? "annual" : "monthly";
  const pass: AnyPassKind =
    normalizeAnyPassKind(data.metadata?.pass) ?? "publishing";
  const universityId = data.metadata?.universityId?.trim() || undefined;

  return {
    paid: data.payment_status === "paid",
    email: (data.metadata?.email || data.customer_email || "").toLowerCase(),
    plan,
    pass,
    ...(universityId ? { universityId } : {}),
  };
}
