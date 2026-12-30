"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Heart,
  ShieldCheck,
  Smartphone,
  Upload,
  Wallet,
} from "lucide-react";
import {
  formatPassDate,
  formatPassesString,
  formatPassPlanLabel,
  formatPassStatusLabel,
  getPassesUiStrings,
} from "@/lib/passesI18n";
import { PASS_KINDS, type PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PaidPassPlan, PassKind, PaymentMethod } from "@/lib/types";

interface PassCheckoutClientProps {
  user: SessionUser;
  initialPass: PassKind;
  pricingByKind: Record<PassKind, PassPricingInfo>;
  stripeLive: boolean;
  justPaidPass?: PassKind | null;
  canceled?: boolean;
  showTabs?: boolean;
}

const METHODS: Array<{
  id: PaymentMethod;
  label: string;
  detail: string;
  icon: typeof CreditCard;
}> = [
  {
    id: "card",
    label: "Credit or Debit Card",
    detail: "Visa, Mastercard, Amex",
    icon: CreditCard,
  },
  {
    id: "apple-pay",
    label: "Apple Pay / Google Pay",
    detail: "Express wallet checkout",
    icon: Smartphone,
  },
  {
    id: "paypal",
    label: "PayPal",
    detail: "PayPal balance or linked bank",
    icon: Wallet,
  },
];

export function PassCheckoutClient({
  user,
  initialPass,
  pricingByKind,
  stripeLive,
  justPaidPass = null,
  canceled = false,
  showTabs = true,
}: PassCheckoutClientProps) {
  const s = getPassesUiStrings(user.preferredLanguage);
  const [activeKind, setActiveKind] = useState<PassKind>(initialPass);
  const pricing = pricingByKind[activeKind];
  const defaultPlan: PaidPassPlan = pricing.plans.monthly
    ? "monthly"
    : "annual";
  const [plan, setPlan] = useState<PaidPassPlan>(defaultPlan);
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [activatedPasses, setActivatedPasses] = useState<
    Partial<Record<PassKind, { plan: PaidPassPlan; expiresAt?: string | null }>>
  >(() =>
    justPaidPass
      ? {
          [justPaidPass]: {
            plan:
              user.passes[justPaidPass]?.plan === "annual"
                ? "annual"
                : "monthly",
            expiresAt: user.passes[justPaidPass]?.expiresAt ?? null,
          },
        }
      : {},
  );
  const [ngoStatus, setNgoStatus] = useState(user.ngoStatus ?? "none");
  const [orgName, setOrgName] = useState("");
  const [proof, setProof] = useState<{ url: string; name: string } | null>(
    null,
  );
  const [donationDismissed, setDonationDismissed] = useState(() => {
    if (!user.donationPromptDismissedAt) return false;
    const ms = Date.parse(user.donationPromptDismissedAt);
    return !Number.isNaN(ms) && Date.now() - ms < 30 * 24 * 60 * 60 * 1000;
  });
  const [donationDollars, setDonationDollars] = useState(10);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    canceled ? s.checkoutCanceled : null,
  );

  const selectedPlan: PaidPassPlan = pricing.plans[plan]
    ? plan
    : pricing.plans.monthly
      ? "monthly"
      : "annual";
  const selectedPlanOption = pricing.plans[selectedPlan];

  const passStatus = user.passes[activeKind];
  const localActivated = activatedPasses[activeKind];
  const hasPassRecord =
    Boolean(localActivated) ||
    passStatus.reason === "active" ||
    passStatus.reason === "not-approved";
  const isNgoPass =
    user.ngoStatus === "approved" || passStatus.plan === "ngo-free";
  const activeExpiry = localActivated?.expiresAt ?? passStatus.expiresAt;

  async function handleProofUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", "ngo");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      if (res.ok) {
        const data = (await res.json()) as { url: string; fileName: string };
        setProof({ url: data.url, name: data.fileName });
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage(err.error || "Could not upload proof document.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleNgoApply(e: React.FormEvent) {
    e.preventDefault();
    if (!orgName.trim() || !proof) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ngo/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgName: orgName.trim(),
          proofName: proof.name,
          proofUrl: proof.url,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMessage(data.error || "Could not submit NGO application.");
        return;
      }
      setNgoStatus("pending");
      setMessage(s.ngoSubmittedNotice);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckout() {
    if (!selectedPlanOption) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: selectedPlan,
          method,
          pass: activeKind,
        }),
      });
      const data = (await res.json()) as {
        url?: string;
        paid?: boolean;
        sandbox?: boolean;
        expiresAt?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setMessage(data.error || "Payment could not be started.");
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.paid) {
        setActivatedPasses((prev) => ({
          ...prev,
          [activeKind]: {
            plan: selectedPlan,
            expiresAt: data.expiresAt ?? null,
          },
        }));
        setMessage(
          formatPassesString(
            data.sandbox ? s.sandboxActivatedNotice : s.passActivatedNotice,
            { pass: s.passNames[activeKind] },
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (user.isStudentPinAccount) {
    return (
      <div className="space-y-4 max-w-2xl">
        <section className="panel space-y-2" role="status">
          <div className="kicker">{s.passesKicker}</div>
          <h1>{s.passesHeading}</h1>
          <p className="text-sm opacity-90">{s.studentAccountFreeNote}</p>
          <Link className="btn compact" href="/">
            Home
          </Link>
        </section>
      </div>
    );
  }

  const availablePlans = (["monthly", "annual"] as const).filter(
    (p) => pricing.plans[p] !== null,
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="space-y-2">
        <div className="kicker">{s.passesKicker}</div>
        <h1>{s.passNames[activeKind]}</h1>
        <p className="text-sm opacity-85">
          {s.passDescriptions[activeKind]} {s.passesSubtitle}
        </p>
      </section>

      {showTabs && (
        <div
          className="row flow"
          role="tablist"
          aria-label={s.passesHeading}
        >
          {PASS_KINDS.map((kind) => {
            const st = user.passes[kind];
            const isSelected = kind === activeKind;
            const isActive =
              Boolean(activatedPasses[kind]) || st.reason === "active";
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveKind(kind);
                  setMessage(null);
                  const nextPricing = pricingByKind[kind];
                  if (!nextPricing.plans[plan]) {
                    setPlan(nextPricing.plans.monthly ? "monthly" : "annual");
                  }
                }}
                className={`btn compact ${isSelected ? "" : "pale"}`}
              >
                <span>{s.passNames[kind]}</span>
                {isActive && (
                  <CheckCircle2
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Status summary */}
      <section className="panel grid gap-4 sm:grid-cols-2" aria-live="polite">
        <div className="space-y-1">
          <div className="kicker">{s.passNames[activeKind]}</div>
          <div className="row font-semibold">
            {hasPassRecord ? (
              <>
                <CheckCircle2
                  className="h-4 w-4 text-[#1F6F54]"
                  aria-hidden="true"
                />
                <span>
                  {localActivated
                    ? s.statusActive
                    : formatPassStatusLabel(s, passStatus.reason)}
                </span>
              </>
            ) : passStatus.reason === "expired" ? (
              <>
                <Clock
                  className="h-4 w-4 text-[#D94E28]"
                  aria-hidden="true"
                />
                <span>{s.statusExpired}</span>
              </>
            ) : (
              <>
                <ShieldCheck
                  className="h-4 w-4 text-[#D94E28]"
                  aria-hidden="true"
                />
                <span>{s.statusNotActive}</span>
              </>
            )}
          </div>
          <p className="text-xs opacity-80 !mb-0">
            {s.planLabel}:{" "}
            <strong>
              {formatPassPlanLabel(
                s,
                localActivated?.plan ?? passStatus.plan,
                user.isAdmin,
              )}
            </strong>{" "}
            · {s.expiryLabel}:{" "}
            <strong>
              {activeExpiry
                ? formatPassesString(
                    passStatus.reason === "expired" && !localActivated
                      ? s.endedOn
                      : s.expiresOn,
                    {
                      date: formatPassDate(
                        activeExpiry,
                        user.preferredLanguage,
                      ),
                    },
                  )
                : hasPassRecord || user.isAdmin
                  ? s.noExpiry
                  : "—"}
            </strong>
          </p>
        </div>

        {pricing.requiresApproval && (
          <div className="space-y-1">
            <div className="kicker">{s.requiresApprovalNote}</div>
            <div className="row font-semibold">
              {user.creatorStatus === "approved" || user.isAdmin ? (
                <>
                  <CheckCircle2
                    className="h-4 w-4 text-[#1F6F54]"
                    aria-hidden="true"
                  />
                  <span>{s.statusActive}</span>
                </>
              ) : (
                <>
                  <Clock
                    className="h-4 w-4 text-[#D94E28]"
                    aria-hidden="true"
                  />
                  <span>{s.statusNotApproved}</span>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {message && (
        <div className="panel" role="status" aria-live="polite">
          {message}
        </div>
      )}

      {hasPassRecord ? (
        <div className="space-y-4">
          <section className="panel space-y-3">
            <h2>
              {isNgoPass
                ? s.ngoApprovedHeading
                : formatPassesString(s.passActivatedNotice, {
                    pass: s.passNames[activeKind],
                  })}
            </h2>
            <p className="text-sm opacity-85">
              {isNgoPass
                ? s.ngoApprovedNote
                : pricing.requiresApproval &&
                    user.creatorStatus !== "approved" &&
                    !user.isAdmin
                  ? activeKind === "certificates"
                    ? s.lockedCertPendingNote
                    : s.lockedPublishPendingNote
                  : s.passDescriptions[activeKind]}
            </p>
            <div className="row flow">
              <Link className="btn compact" href="/university">
                My university
              </Link>
              <Link className="btn compact pale" href="/account">
                {s.passesHeading}
              </Link>
            </div>
          </section>

          {isNgoPass && stripeLive && !donationDismissed && (
            <section className="panel space-y-2">
              <div className="row between">
                <div className="row text-sm font-semibold">
                  <Heart
                    className="h-4 w-4 text-[#D94E28]"
                    aria-hidden="true"
                  />
                  {s.donationHeading}
                </div>
                <button
                  type="button"
                  className="text-link text-xs"
                  onClick={async () => {
                    setDonationDismissed(true);
                    await fetch("/api/payments/donate", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "dismiss" }),
                    });
                  }}
                >
                  {s.donationDismiss}
                </button>
              </div>
              <p className="text-xs opacity-85">{s.donationBody}</p>
              <div className="row flow">
                <select
                  aria-label="Donation amount"
                  value={donationDollars}
                  onChange={(e) => setDonationDollars(Number(e.target.value))}
                >
                  <option value={10}>$10</option>
                  <option value={25}>$25</option>
                  <option value={50}>$50</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  className="btn compact pale"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const res = await fetch("/api/payments/donate", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "donate",
                          amountDollars: donationDollars,
                        }),
                      });
                      const data = (await res.json()) as {
                        url?: string;
                        error?: string;
                      };
                      if (data.url) {
                        window.location.href = data.url;
                      } else if (data.error) {
                        setMessage(data.error);
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {s.donationButton}
                </button>
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <section className="panel space-y-5">
            {availablePlans.length === 0 ? (
              <div role="status" className="space-y-2">
                <div className="kicker">{s.passNames[activeKind]}</div>
                <p className="text-sm opacity-85 !mb-0">{s.priceNotSetNote}</p>
              </div>
            ) : (
              <>
                <div>
                  <div className="kicker mb-2">{s.choosePlanHeading}</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {availablePlans.map((id) => {
                      const p = pricing.plans[id]!;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setPlan(id)}
                          aria-pressed={selectedPlan === id}
                          className={`panel text-left transition ${
                            selectedPlan === id
                              ? "ring-2 ring-current"
                              : "opacity-80"
                          }`}
                        >
                          <div className="font-semibold">{p.label}</div>
                          <div className="text-lg font-bold mt-1">
                            {p.priceLabel}
                          </div>
                          <div className="text-xs opacity-75 mt-1">
                            {p.interval}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="kicker mb-2">{s.paymentMethodHeading}</div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {METHODS.map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMethod(m.id)}
                          aria-pressed={method === m.id}
                          className={`panel text-left transition ${
                            method === m.id
                              ? "ring-2 ring-current"
                              : "opacity-80"
                          }`}
                        >
                          <div className="row font-semibold text-sm">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            <span>{m.label}</span>
                          </div>
                          <div className="text-xs opacity-75 mt-1">
                            {m.detail}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="row between flow pt-2 border-t">
                  <span className="text-xs opacity-75">
                    {stripeLive ? s.stripeLiveNote : s.sandboxNote}
                  </span>
                  {selectedPlanOption && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCheckout}
                      className="btn"
                    >
                      {busy
                        ? s.checkoutProcessing
                        : formatPassesString(s.payButton, {
                            pass: s.passNames[activeKind],
                            price: selectedPlanOption.priceLabel,
                          })}
                    </button>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Free passes for Not-for-Profits & NGOs (covers all four passes) */}
          <section className="panel space-y-4">
            <div>
              <div className="kicker">{s.ngoKicker}</div>
              <h2>{s.ngoHeading}</h2>
              <p className="text-xs opacity-85 mt-1">{s.ngoDescription}</p>
            </div>
            {ngoStatus === "pending" ? (
              <p className="text-sm font-semibold" role="status">
                {s.ngoPendingNote}
              </p>
            ) : (
              <>
                {ngoStatus === "rejected" && (
                  <p className="text-xs text-[#8A1F11]" role="status">
                    <strong>{s.ngoRejectedPrefix}</strong>{" "}
                    {user.ngoRejectionReason ||
                      "Please upload clearer proof of not-for-profit status."}
                  </p>
                )}
                <form onSubmit={handleNgoApply} className="fields">
                  <label>
                    {s.ngoOrgNameLabel}
                    <input
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="e.g. Open Community Learning Trust"
                    />
                  </label>
                  <div className="row flow">
                    <label className="btn compact pale cursor-pointer">
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      {proof
                        ? formatPassesString(s.ngoUploadedLabel, {
                            name: proof.name,
                          })
                        : s.ngoUploadProofLabel}
                      <input
                        type="file"
                        accept=".pdf,image/*,.doc,.docx"
                        onChange={handleProofUpload}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !proof}
                      className="btn compact"
                    >
                      {s.ngoSubmitButton}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
