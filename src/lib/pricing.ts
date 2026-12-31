import {
  ALL_PASS_KINDS,
  getAllPassPricing,
  type PassPricingInfo,
} from "./payments.ts";
import type { AnyPassKind, PassKind } from "./types.ts";
import type { PassStatus } from "./vetting.ts";

export type PricingCardCtaKind =
  | "sign-in"
  | "buy"
  | "manage"
  | "coming-soon"
  | "student-free";

export interface PublicPricingCard {
  kind: AnyPassKind;
  name: string;
  perUniversity: boolean;
  requiresApproval: boolean;
  monthlyLabel: string | null;
  annualLabel: string | null;
  monthlyCents: number | null;
  annualCents: number | null;
  annualSavingsPercent: number | null;
  hasAnyPrice: boolean;
  isActiveForUser: boolean;
  ctaKind: PricingCardCtaKind;
  ctaHref: string | null;
}

export interface PublicPricingViewer {
  isGuest: boolean;
  isStudentPinAccount?: boolean;
  passes?: Partial<Record<PassKind, PassStatus>>;
}

export function computeAnnualSavingsPercent(
  monthlyCents: number | null,
  annualCents: number | null,
): number | null {
  if (monthlyCents === null || annualCents === null || monthlyCents <= 0) {
    return null;
  }
  const twelveMonths = monthlyCents * 12;
  if (annualCents >= twelveMonths) return null;
  const pct = Math.round(((twelveMonths - annualCents) / twelveMonths) * 100);
  return pct > 0 ? pct : null;
}

export function buildPassCheckoutPath(kind: AnyPassKind): string {
  if (kind === "publishing") return "/passes?pass=publishing";
  if (kind === "builder") return "/passes?pass=builder";
  return `/passes?pass=${kind}`;
}

export function buildPublicPricingCards(
  pricingByKind: Record<AnyPassKind, PassPricingInfo>,
  viewer: PublicPricingViewer = { isGuest: true },
): PublicPricingCard[] {
  return ALL_PASS_KINDS.map((kind) => {
    const info = pricingByKind[kind];
    const checkoutPath = buildPassCheckoutPath(kind);
    const isActiveForUser =
      !viewer.isGuest &&
      !viewer.isStudentPinAccount &&
      kind !== "branding" &&
      Boolean(viewer.passes?.[kind]?.active);

    let ctaKind: PricingCardCtaKind;
    let ctaHref: string | null = null;

    if (viewer.isStudentPinAccount) {
      ctaKind = "student-free";
    } else if (isActiveForUser) {
      ctaKind = "manage";
      ctaHref = checkoutPath;
    } else if (!info.hasAnyPrice) {
      ctaKind = "coming-soon";
    } else if (viewer.isGuest) {
      ctaKind = "sign-in";
      ctaHref = `/signin?next=${encodeURIComponent(checkoutPath)}`;
    } else {
      ctaKind = "buy";
      ctaHref = checkoutPath;
    }

    return {
      kind,
      name: info.name,
      perUniversity: Boolean(info.perUniversity),
      requiresApproval: info.requiresApproval,
      monthlyLabel: info.plans.monthly?.priceLabel ?? null,
      annualLabel: info.plans.annual?.priceLabel ?? null,
      monthlyCents: info.monthlyCents,
      annualCents: info.annualCents,
      annualSavingsPercent: computeAnnualSavingsPercent(
        info.monthlyCents,
        info.annualCents,
      ),
      hasAnyPrice: info.hasAnyPrice,
      isActiveForUser,
      ctaKind,
      ctaHref,
    };
  });
}

export function getPublicPricingCards(
  env: Record<string, string | undefined> = process.env,
  viewer: PublicPricingViewer = { isGuest: true },
): PublicPricingCard[] {
  return buildPublicPricingCards(getAllPassPricing(env), viewer);
}
