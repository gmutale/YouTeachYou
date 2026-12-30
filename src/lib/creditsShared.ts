import type {
  AnyPassKind,
  CreditSwapCategory,
  EngagementCreditKind,
  MonetaryPaymentProvider,
} from "./types";

/** 1 University credit = 100 credit-cents = AU$1.00. */
export const CREDIT_UNIT_CENTS = 100;

/** Default exchange rates expressed as AUD per 1 unit of currency. */
export const DEFAULT_FX_RATES_TO_AUD: Record<string, number> = {
  AUD: 1,
  USD: 1.54,
  EUR: 1.66,
  GBP: 1.94,
  NZD: 0.91,
  CAD: 1.12,
  SGD: 1.15,
  ZAR: 0.085,
  ZMW: 0.058,
  KES: 0.012,
  NGN: 0.001,
  INR: 0.018,
  JPY: 0.01,
};

export const ENGAGEMENT_CREDIT_KINDS: readonly {
  value: EngagementCreditKind;
  label: string;
}[] = [
  { value: "lesson", label: "Lesson completed" },
  { value: "assignment", label: "Assignment hand-in" },
  { value: "teachback", label: "Teach-back lesson" },
  { value: "discussion", label: "Discussion contribution" },
  { value: "review", label: "Course review" },
  { value: "circle", label: "Study circle contribution" },
  { value: "enrolment", label: "Enrolment" },
  { value: "other", label: "Other unique engagement" },
];

export const MONETARY_PAYMENT_PROVIDERS: readonly {
  value: MonetaryPaymentProvider;
  label: string;
}[] = [
  { value: "paypal", label: "PayPal" },
  { value: "bank-transfer", label: "Bank transfer" },
  { value: "stripe", label: "Stripe" },
  { value: "wise", label: "Wise" },
  { value: "mobile-money", label: "Mobile money" },
  { value: "cash", label: "Cash / In-person" },
  { value: "other", label: "Other external service" },
];

export const CREDIT_SWAP_CATEGORIES: readonly {
  value: CreditSwapCategory;
  label: string;
}[] = [
  { value: "cash", label: "Hard cash payout" },
  { value: "service", label: "Platform service" },
  { value: "publishing-pass", label: "Publishing Pass" },
  { value: "voice-pass", label: "Enhanced Voice Pass" },
  { value: "certificates-pass", label: "Certificate Pass" },
  { value: "builder-pass", label: "Builder Pass" },
  { value: "branding-pass", label: "Branding Pass (per university)" },
  { value: "custom", label: "Custom swap" },
];

export function passKindForSwapCategory(
  category: CreditSwapCategory | string | undefined,
): AnyPassKind | null {
  if (category === "publishing-pass" || category === "publisher-pass") {
    return "publishing";
  }
  if (category === "voice-pass") return "voice";
  if (category === "certificates-pass") return "certificates";
  if (category === "builder-pass") return "builder";
  if (category === "branding-pass") return "branding";
  return null;
}

export function normalizeSwapCategory(
  category: CreditSwapCategory,
): CreditSwapCategory {
  return category === "publisher-pass" ? "publishing-pass" : category;
}

export function formatCreditNumber(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "-" : "";
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  const wholeStr = whole.toLocaleString("en-AU");
  if (rem === 0) return `${sign}${wholeStr}`;
  return `${sign}${wholeStr}.${String(rem).padStart(2, "0")}`;
}

export function formatCreditsLabel(cents: number): string {
  const num = formatCreditNumber(cents);
  const unit = Math.abs(Math.round(cents)) === 100 ? "University credit" : "University credits";
  return `${num} ${unit}`;
}

export function formatSignedCredits(cents: number): string {
  const safe = Math.round(cents);
  const prefix = safe > 0 ? "+" : "";
  return `${prefix}${formatCreditNumber(safe)}`;
}

export function formatMoneyFromCents(cents: number, currency = "AUD"): string {
  const code = (currency || "AUD").toUpperCase();
  const amount = (Math.round(cents) / 100).toFixed(2);
  if (code === "AUD") return `AU$${amount}`;
  if (code === "USD") return `US$${amount}`;
  if (code === "EUR") return `€${amount}`;
  if (code === "GBP") return `£${amount}`;
  return `${code} ${amount}`;
}

export function providerLabel(provider: MonetaryPaymentProvider): string {
  return (
    MONETARY_PAYMENT_PROVIDERS.find((p) => p.value === provider)?.label ??
    provider
  );
}

export function engagementKindLabel(kind: EngagementCreditKind): string {
  return (
    ENGAGEMENT_CREDIT_KINDS.find((k) => k.value === kind)?.label ?? kind
  );
}

export function swapCategoryLabel(category: CreditSwapCategory): string {
  const normalized = normalizeSwapCategory(category);
  return (
    CREDIT_SWAP_CATEGORIES.find((c) => c.value === normalized)?.label ??
    normalized
  );
}

export function computeAudCentsFromAmount(
  amountCents: number,
  currency: string,
  fxRateToAud: number,
): number {
  const cur = currency.trim().toUpperCase();
  if (cur === "AUD") return Math.round(amountCents);
  return Math.round(amountCents * fxRateToAud);
}
