import type { Metadata } from "next";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  Coins,
  CreditCard,
  Heart,
  Landmark,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Wallet,
} from "lucide-react";
import { PassEmblem } from "@/components/PassBadge";
import { getBrandingUiStrings } from "@/lib/brandingI18n";
import { getPassesUiStrings } from "@/lib/passesI18n";
import { getPassVisualTheme } from "@/lib/passVisuals";
import {
  getAllPassPricing,
  getPassPaymentOptions,
  type PassPaymentOption,
} from "@/lib/payments";
import { buildPublicPricingCards } from "@/lib/pricing";
import { formatPricingString, getPricingUiStrings } from "@/lib/pricingI18n";
import { getSessionUser } from "@/lib/session";
import type { AnyPassKind } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing — You Teach You",
  description:
    "Learning and private study are always free. View transparent monthly and annual pricing for optional You Teach You passes.",
};

const PAYMENT_ICONS: Record<PassPaymentOption["id"], typeof CreditCard> = {
  card: CreditCard,
  "apple-pay": Smartphone,
  paypal: Wallet,
  "bank-transfer": Landmark,
  "mobile-money": Phone,
  credits: Coins,
};

export default async function PricingPage() {
  const user = await getSessionUser();
  const pricingByKind = getAllPassPricing();
  const paymentOptions = getPassPaymentOptions();
  const cards = buildPublicPricingCards(pricingByKind, {
    isGuest: user.isGuest,
    isStudentPinAccount: user.isStudentPinAccount,
    passes: user.passes,
  });

  const p = getPricingUiStrings(user.preferredLanguage);
  const s = getPassesUiStrings(user.preferredLanguage);
  const b = getBrandingUiStrings(user.preferredLanguage);

  const passDisplayName = (kind: AnyPassKind) =>
    kind === "branding" ? b.passName : s.passNames[kind];
  const passDisplayDescription = (kind: AnyPassKind) =>
    kind === "branding" ? b.passDescription : s.passDescriptions[kind];

  return (
    <div className="space-y-8">
      <header className="space-y-3 max-w-3xl">
        <div className="kicker">{p.kicker}</div>
        <h1>{p.heading}</h1>
        <p className="text-base opacity-90">{p.subtitle}</p>
      </header>

      <section
        aria-labelledby="always-free-heading"
        className="panel space-y-4"
      >
        <div className="row between flow">
          <div className="space-y-1">
            <div className="kicker">{p.alwaysFreeKicker}</div>
            <h2 id="always-free-heading">{p.alwaysFreeHeading}</h2>
          </div>
          <span className="inline-flex items-center rounded-full border border-[#c6d6cd] bg-[#edf5f0] px-3.5 py-1.5 text-sm font-semibold text-[#164a43]">
            {p.alwaysFreePrice}
          </span>
        </div>
        <ul className="space-y-2.5 text-sm">
          {p.alwaysFreePoints.map((point) => (
            <li key={point} className="flex items-start gap-2.5">
              <Check
                size={16}
                aria-hidden="true"
                className="mt-0.5 text-[#164a43]"
              />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="passes-heading" className="space-y-4">
        <div className="space-y-1 max-w-3xl">
          <div className="kicker">{p.passesSectionKicker}</div>
          <h2 id="passes-heading">{p.passesSectionHeading}</h2>
          <p className="text-sm opacity-85">{p.passesSectionSubtitle}</p>
        </div>

        <div className="grid gap-5 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const name = passDisplayName(card.kind);
            const description = passDisplayDescription(card.kind);
            const scopeLabel = card.perUniversity
              ? p.scopePerUniversity
              : p.scopePerAccount;
            const visual = getPassVisualTheme(card.kind);

            return (
              <article
                key={card.kind}
                aria-labelledby={`pass-card-${card.kind}`}
                className="panel flex flex-col justify-between gap-5"
                style={{ borderTop: `4px solid ${visual.stripe}` }}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <PassEmblem kind={card.kind} size="lg" />
                    <div className="flex flex-col items-end gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                        style={{
                          backgroundColor: visual.surface,
                          borderColor: visual.border,
                          color: visual.primary,
                        }}
                      >
                        {card.perUniversity && (
                          <Sparkles size={12} aria-hidden="true" />
                        )}
                        {scopeLabel}
                      </span>
                      {card.isActiveForUser && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#c6d6cd] bg-[#edf5f0] px-2.5 py-0.5 text-xs font-semibold text-[#164a43]">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          {p.activeBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 id={`pass-card-${card.kind}`}>{name}</h3>
                    <p className="text-sm">{description}</p>
                  </div>

                  {card.hasAnyPrice ? (
                    <dl className="space-y-2 rounded-lg border border-[var(--line)] bg-[#fffefa] p-3 text-sm">
                      {card.monthlyLabel && (
                        <div className="row between">
                          <dt className="text-[var(--muted)]">
                            {p.monthlyLabel}
                          </dt>
                          <dd className="font-semibold text-[var(--foreground)]">
                            {card.monthlyLabel}
                          </dd>
                        </div>
                      )}
                      {card.annualLabel && (
                        <div className="row between">
                          <dt className="text-[var(--muted)] row">
                            <span>{p.annualLabel}</span>
                            {card.annualSavingsPercent && (
                              <span className="rounded-full bg-[#edf5f0] px-2 py-0.5 text-xs font-semibold text-[#164a43]">
                                {formatPricingString(p.savePercentBadge, {
                                  pct: card.annualSavingsPercent,
                                })}
                              </span>
                            )}
                          </dt>
                          <dd className="font-semibold text-[var(--foreground)]">
                            {card.annualLabel}
                          </dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <div className="rounded-lg border border-[var(--line)] bg-[#fffefa] p-3 text-sm text-[var(--muted)]">
                      <div className="font-semibold text-[var(--foreground)]">
                        {p.comingSoonBadge}
                      </div>
                      <div className="mt-0.5 text-xs">{s.priceNotSetNote}</div>
                    </div>
                  )}

                  {card.requiresApproval && (
                    <p className="flex items-start gap-1.5 text-xs text-[var(--muted)]">
                      <ShieldCheck
                        size={14}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-[#164a43]"
                      />
                      <span>{s.requiresApprovalNote}</span>
                    </p>
                  )}

                  {card.perUniversity && (
                    <p className="text-xs text-[var(--muted)]">
                      {b.perUniversityNote}
                    </p>
                  )}
                </div>

                <div className="pt-1">
                  {card.ctaKind === "student-free" ? (
                    <p className="text-xs text-[var(--muted)]">
                      {s.studentAccountFreeNote}
                    </p>
                  ) : card.ctaKind === "manage" && card.ctaHref ? (
                    <Link
                      className="btn compact pale w-full"
                      href={card.ctaHref}
                    >
                      {p.managePassCta}
                    </Link>
                  ) : card.ctaKind === "buy" && card.ctaHref ? (
                    <Link className="btn compact w-full" href={card.ctaHref}>
                      {p.buyPassCta}
                    </Link>
                  ) : card.ctaKind === "sign-in" && card.ctaHref ? (
                    <Link className="btn compact w-full" href={card.ctaHref}>
                      {p.signInToGetPass}
                    </Link>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="ways-to-pay-heading"
        className="panel space-y-4"
      >
        <div className="space-y-1 max-w-3xl">
          <div className="kicker">Ways to pay</div>
          <h2 id="ways-to-pay-heading">
            Flexible payment options — card via Stripe is preferred
          </h2>
          <p className="text-sm opacity-85">
            <strong>Credit or Debit Card (via Stripe)</strong> is our preferred
            option because it activates your pass automatically with no waiting.
            If a card isn&apos;t convenient, you can also use Apple Pay / Google
            Pay, PayPal, Bank Transfer / Wise, Mobile Money, or earned
            University Credits.
          </p>
        </div>

        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {paymentOptions.map((opt) => {
            const Icon = PAYMENT_ICONS[opt.id] ?? CreditCard;
            return (
              <div
                key={opt.id}
                className={`rounded-xl border p-4 space-y-2 ${
                  opt.preferred
                    ? "border-[#164a43] bg-[#edf5f0] ring-1 ring-[#164a43]"
                    : "border-[#d9ded6] bg-[#fffefa]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="row font-semibold text-sm text-[var(--foreground)]">
                    <Icon className="h-4 w-4 shrink-0 text-[#164a43]" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </div>
                </div>
                <div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      opt.preferred
                        ? "bg-[#164a43] text-white"
                        : "bg-[#f0eee6] text-[#506763]"
                    }`}
                  >
                    {opt.preferred && (
                      <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                    )}
                    {opt.badge}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)] !m-0 leading-relaxed">
                  {opt.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="ngo-pricing-heading"
        className="panel space-y-3"
      >
        <div className="kicker">
          <Heart size={14} aria-hidden="true" />
          {p.ngoSectionKicker}
        </div>
        <h2 id="ngo-pricing-heading">{p.ngoSectionHeading}</h2>
        <p className="text-sm max-w-3xl">{p.ngoSectionBody}</p>
        {!user.isStudentPinAccount && (
          <div className="row flow pt-1">
            <Link
              className="btn compact pale"
              href={
                user.isGuest
                  ? `/signin?next=${encodeURIComponent("/passes")}`
                  : "/passes"
              }
            >
              {user.isGuest ? p.ngoSignInCta : p.ngoApplyCta}
            </Link>
          </div>
        )}
      </section>

      <section aria-labelledby="pricing-faq-heading" className="panel space-y-4">
        <h2 id="pricing-faq-heading">{p.faqHeading}</h2>
        <dl className="space-y-4">
          {p.faqs.map((item) => (
            <div key={item.q} className="space-y-1">
              <dt className="font-semibold text-[var(--foreground)]">
                {item.q}
              </dt>
              <dd className="text-sm text-[var(--muted)]">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="row flow">
        <Link className="btn compact" href="/discover">
          {p.exploreUniversitiesCta}
        </Link>
        {!user.isGuest && (
          <Link className="btn compact pale" href="/passes/guide">
            Read the Pass User Guide →
          </Link>
        )}
        <Link className="btn compact pale" href="/credits">
          {p.universityCreditsCta}
        </Link>
      </div>
    </div>
  );
}
