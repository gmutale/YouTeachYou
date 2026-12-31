"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Heart,
  Landmark,
  Phone,
  ShieldCheck,
  Smartphone,
  Star,
  Upload,
  Wallet,
} from "lucide-react";
import {
  formatBrandingPlanLabel,
  formatBrandingStatusLabel,
  formatBrandingString,
  getBrandingUiStrings,
} from "@/lib/brandingI18n";
import { formatCreditsLabel } from "@/lib/creditsShared";
import { PassEmblem } from "./PassBadge";
import {
  formatPassDate,
  formatPassesString,
  formatPassPlanLabel,
  formatPassStatusLabel,
  getPassesUiStrings,
} from "@/lib/passesI18n";
import {
  ALL_PASS_KINDS,
  getPassPaymentOptions,
  type PassPaymentOption,
  type PassPricingInfo,
} from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type {
  AnyPassKind,
  ManualPassPaymentRequest,
  PaidPassPlan,
  PassKind,
  PaymentMethod,
} from "@/lib/types";
import type { UniversityPassStatus } from "@/lib/vetting";

export interface UniversityBrandingCheckoutOption {
  id: string;
  name: string;
  isOwner: boolean;
  brandingPass: UniversityPassStatus;
}

interface PassCheckoutClientProps {
  user: SessionUser;
  initialPass: AnyPassKind;
  initialUniversityId?: string;
  editableUniversities?: UniversityBrandingCheckoutOption[];
  pricingByKind: Record<AnyPassKind, PassPricingInfo>;
  paymentOptions?: PassPaymentOption[];
  initialManualRequests?: ManualPassPaymentRequest[];
  stripeLive: boolean;
  justPaidPass?: AnyPassKind | null;
  canceled?: boolean;
  initialError?: string | null;
  showTabs?: boolean;
}

const METHOD_ICONS: Record<PassPaymentOption["id"], typeof CreditCard> = {
  card: CreditCard,
  "apple-pay": Smartphone,
  paypal: Wallet,
  "bank-transfer": Landmark,
  "mobile-money": Phone,
  credits: Coins,
};

export function PassCheckoutClient({
  user,
  initialPass,
  initialUniversityId,
  editableUniversities = [],
  pricingByKind,
  paymentOptions,
  initialManualRequests = [],
  stripeLive,
  justPaidPass = null,
  canceled = false,
  initialError = null,
  showTabs = true,
}: PassCheckoutClientProps) {
  const methods = paymentOptions ?? getPassPaymentOptions({});
  const s = getPassesUiStrings(user.preferredLanguage);
  const b = getBrandingUiStrings(user.preferredLanguage);
  const [activeKind, setActiveKind] = useState<AnyPassKind>(initialPass);
  const [selectedUniId, setSelectedUniId] = useState<string>(() => {
    if (
      initialUniversityId &&
      editableUniversities.some((u) => u.id === initialUniversityId)
    ) {
      return initialUniversityId;
    }
    return editableUniversities[0]?.id ?? "";
  });
  const [uniStatusOverrides, setUniStatusOverrides] = useState<
    Record<string, UniversityPassStatus>
  >({});
  const pricing = pricingByKind[activeKind];
  const defaultPlan: PaidPassPlan = pricing.plans.monthly
    ? "monthly"
    : "annual";
  const [plan, setPlan] = useState<PaidPassPlan>(defaultPlan);
  const [method, setMethod] = useState<PassPaymentOption["id"]>("card");
  const [manualReference, setManualReference] = useState("");
  const [manualPayerNote, setManualPayerNote] = useState("");
  const [manualRequests, setManualRequests] = useState<
    ManualPassPaymentRequest[]
  >(initialManualRequests);
  const [activatedPasses, setActivatedPasses] = useState<
    Partial<Record<PassKind, { plan: PaidPassPlan; expiresAt?: string | null }>>
  >(() =>
    justPaidPass && justPaidPass !== "branding"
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
    initialError ?? (canceled ? s.checkoutCanceled : null),
  );

  const selectedPlan: PaidPassPlan = pricing.plans[plan]
    ? plan
    : pricing.plans.monthly
      ? "monthly"
      : "annual";
  const selectedPlanOption = pricing.plans[selectedPlan];

  const isBrandingTab = activeKind === "branding";
  const selectedUni = editableUniversities.find((u) => u.id === selectedUniId);
  const selectedUniStatus: UniversityPassStatus | undefined = selectedUni
    ? (uniStatusOverrides[selectedUni.id] ?? selectedUni.brandingPass)
    : undefined;

  const userPassStatus = !isBrandingTab ? user.passes[activeKind] : undefined;
  const localActivated = !isBrandingTab
    ? activatedPasses[activeKind]
    : undefined;
  const hasPassRecord = isBrandingTab
    ? Boolean(selectedUniStatus?.active && !selectedUniStatus?.isGracePeriod)
    : Boolean(localActivated) ||
      userPassStatus?.reason === "active" ||
      userPassStatus?.reason === "not-approved";
  const isNgoPass = isBrandingTab
    ? selectedUniStatus?.coveredBy === "ngo-free"
    : user.ngoStatus === "approved" || userPassStatus?.plan === "ngo-free";
  const activeExpiry = isBrandingTab
    ? selectedUniStatus?.expiresAt
    : (localActivated?.expiresAt ?? userPassStatus?.expiresAt);
  const passDisplayName = (kind: AnyPassKind) =>
    kind === "branding" ? b.passName : s.passNames[kind];
  const passDisplayDescription = (kind: AnyPassKind) =>
    kind === "branding" ? b.passDescription : s.passDescriptions[kind];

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

  const selectedMethodOption =
    methods.find((m) => m.id === method) ?? methods[0];

  async function handleManualPaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlanOption) return;
    if (isBrandingTab && !selectedUniId) return;
    if (!manualReference.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pass: activeKind,
          plan: selectedPlan,
          method,
          ...(isBrandingTab ? { universityId: selectedUniId } : {}),
          reference: manualReference.trim(),
          payerNote: manualPayerNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        request?: ManualPassPaymentRequest;
        error?: string;
      };
      if (!res.ok || !data.request) {
        setMessage(data.error || "Could not submit payment reference.");
        return;
      }
      setManualRequests((prev) => [data.request!, ...prev]);
      setManualReference("");
      setManualPayerNote("");
      setMessage(
        `Submitted ${selectedMethodOption.label} payment reference (${data.request.reference}) for ${passDisplayName(activeKind)}. An administrator will verify and activate your pass shortly.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckout() {
    if (!selectedPlanOption) return;
    if (isBrandingTab && !selectedUniId) return;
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
          ...(isBrandingTab ? { universityId: selectedUniId } : {}),
        }),
      });
      const data = (await res.json()) as {
        url?: string;
        paid?: boolean;
        sandbox?: boolean;
        expiresAt?: string | null;
        brandingPass?: UniversityPassStatus;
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
        if (isBrandingTab && selectedUniId && data.brandingPass) {
          setUniStatusOverrides((prev) => ({
            ...prev,
            [selectedUniId]: data.brandingPass!,
          }));
        } else if (!isBrandingTab) {
          setActivatedPasses((prev) => ({
            ...prev,
            [activeKind]: {
              plan: selectedPlan,
              expiresAt: data.expiresAt ?? null,
            },
          }));
        }
        setMessage(
          formatPassesString(
            data.sandbox ? s.sandboxActivatedNotice : s.passActivatedNotice,
            { pass: passDisplayName(activeKind) },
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
        <div className="flex items-start gap-4">
          <PassEmblem kind={activeKind} size="lg" className="mt-0.5" />
          <div className="space-y-1.5 min-w-0">
            <div className="kicker">{s.passesKicker}</div>
            <h1>{passDisplayName(activeKind)}</h1>
            <p className="text-sm opacity-85">
              {passDisplayDescription(activeKind)}{" "}
              {isBrandingTab ? b.perUniversityNote : s.passesSubtitle}{" "}
              <Link
                href={
                  isBrandingTab
                    ? "/passes/guide#branding-pass"
                    : "/passes/guide"
                }
                className="underline font-medium"
              >
                Read the visual Pass User Guide →
              </Link>
            </p>
          </div>
        </div>
      </section>

      {showTabs && (
        <div
          className="row flow"
          role="tablist"
          aria-label={s.passesHeading}
        >
          {ALL_PASS_KINDS.map((kind) => {
            const isSelected = kind === activeKind;
            const isActive =
              kind === "branding"
                ? editableUniversities.some(
                    (u) =>
                      (uniStatusOverrides[u.id] ?? u.brandingPass).active,
                  )
                : Boolean(activatedPasses[kind]) ||
                  user.passes[kind].reason === "active";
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
                <PassEmblem kind={kind} size="xs" />
                <span>{passDisplayName(kind)}</span>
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

      {/* University picker for Branding Pass */}
      {isBrandingTab && (
        <section className="panel space-y-3">
          {editableUniversities.length === 0 ? (
            <div className="space-y-2">
              <p className="text-sm !m-0">{b.noEditableUniversitiesNote}</p>
              <Link href="/university?new=1" className="btn compact">
                {b.createUniversityLink}
              </Link>
            </div>
          ) : (
            <div className="fields !py-0">
              <label>
                {b.chooseUniversityLabel}
                <select
                  value={selectedUniId}
                  onChange={(e) => {
                    setSelectedUniId(e.target.value);
                    setMessage(null);
                  }}
                >
                  {editableUniversities.map((u) => {
                    const st = uniStatusOverrides[u.id] ?? u.brandingPass;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.name} ({formatBrandingStatusLabel(b, st.reason, st.isGracePeriod)})
                      </option>
                    );
                  })}
                </select>
              </label>
              <small>{b.chooseUniversityHint}</small>
            </div>
          )}
        </section>
      )}

      {/* Status summary */}
      {(!isBrandingTab || selectedUni) && (
        <section className="panel grid gap-4 sm:grid-cols-2" aria-live="polite">
          <div className="space-y-1">
            <div className="kicker">
              {isBrandingTab && selectedUni
                ? `${b.passName} · ${selectedUni.name}`
                : passDisplayName(activeKind)}
            </div>
            <div className="row font-semibold">
              {isBrandingTab && selectedUniStatus ? (
                selectedUniStatus.active ? (
                  <>
                    {selectedUniStatus.isGracePeriod ? (
                      <Clock className="h-4 w-4 text-[#D94E28]" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-[#1F6F54]" aria-hidden="true" />
                    )}
                    <span>
                      {formatBrandingStatusLabel(
                        b,
                        selectedUniStatus.reason,
                        selectedUniStatus.isGracePeriod,
                      )}
                    </span>
                  </>
                ) : selectedUniStatus.reason === "expired" ? (
                  <>
                    <Clock className="h-4 w-4 text-[#D94E28]" aria-hidden="true" />
                    <span>{b.statusExpired}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4 text-[#D94E28]" aria-hidden="true" />
                    <span>{b.statusNotActive}</span>
                  </>
                )
              ) : hasPassRecord ? (
                <>
                  <CheckCircle2
                    className="h-4 w-4 text-[#1F6F54]"
                    aria-hidden="true"
                  />
                  <span>
                    {localActivated
                      ? s.statusActive
                      : formatPassStatusLabel(
                          s,
                          userPassStatus?.reason ?? "no-pass",
                        )}
                  </span>
                </>
              ) : userPassStatus?.reason === "expired" ? (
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
                {isBrandingTab && selectedUniStatus
                  ? formatBrandingPlanLabel(
                      b,
                      selectedUniStatus.plan,
                      selectedUniStatus.coveredBy,
                    )
                  : formatPassPlanLabel(
                      s,
                      localActivated?.plan ?? userPassStatus?.plan,
                      user.isAdmin,
                    )}
              </strong>{" "}
              · {s.expiryLabel}:{" "}
              <strong>
                {activeExpiry
                  ? formatPassesString(
                      ((isBrandingTab
                        ? selectedUniStatus?.reason === "expired"
                        : userPassStatus?.reason === "expired" &&
                          !localActivated)
                        ? s.endedOn
                        : s.expiresOn),
                      {
                        date: formatPassDate(
                          activeExpiry,
                          user.preferredLanguage,
                        ),
                      },
                    )
                  : hasPassRecord || (!isBrandingTab && user.isAdmin)
                    ? s.noExpiry
                    : "—"}
              </strong>
            </p>
            {isBrandingTab &&
              selectedUniStatus?.active &&
              selectedUniStatus.isGracePeriod &&
              selectedUniStatus.expiresAt && (
                <p className="text-xs text-[#8c3517] !mt-1 !mb-0">
                  {formatBrandingString(b.graceNotice, {
                    date: formatPassDate(
                      selectedUniStatus.expiresAt,
                      user.preferredLanguage,
                    ),
                  })}
                </p>
              )}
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
      )}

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
                    pass: passDisplayName(activeKind),
                  })}
            </h2>
            <p className="text-sm opacity-85">
              {isNgoPass
                ? isBrandingTab
                  ? b.ngoCoveredNotice
                  : s.ngoApprovedNote
                : pricing.requiresApproval &&
                    user.creatorStatus !== "approved" &&
                    !user.isAdmin
                  ? activeKind === "certificates"
                    ? s.lockedCertPendingNote
                    : s.lockedPublishPendingNote
                  : passDisplayDescription(activeKind)}
            </p>
            <div className="row flow">
              <Link
                className="btn compact"
                href={
                  isBrandingTab && selectedUni
                    ? `/university?id=${encodeURIComponent(selectedUni.id)}`
                    : "/university"
                }
              >
                {isBrandingTab && selectedUni
                  ? selectedUni.name
                  : "My university"}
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
      ) : !isBrandingTab || selectedUni ? (
        <div className="space-y-6">
          <section className="panel space-y-5">
            {availablePlans.length === 0 ? (
              <div role="status" className="space-y-2">
                <div className="kicker">{passDisplayName(activeKind)}</div>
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

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="kicker">{s.paymentMethodHeading}</div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#164a43]">
                      <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      Preferred: Credit or Debit Card (instant activation)
                    </span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {methods.map((m) => {
                      const Icon = METHOD_ICONS[m.id] ?? CreditCard;
                      const isSelected = method === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setMethod(m.id);
                            setMessage(null);
                          }}
                          aria-pressed={isSelected}
                          className={`panel text-left transition flex flex-col justify-between gap-2 ${
                            isSelected
                              ? "ring-2 ring-[#164a43] bg-[#f4faf6]"
                              : m.preferred
                                ? "border-[#8fb5a4] bg-[#f7fbf8]"
                                : "opacity-85 hover:opacity-100"
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="row font-semibold text-sm">
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>{m.label}</span>
                              </div>
                            </div>
                            <div>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  m.preferred
                                    ? "bg-[#164a43] text-white"
                                    : "bg-[#f0eee6] text-[#506763]"
                                }`}
                              >
                                {m.preferred && (
                                  <Star
                                    className="h-3 w-3 fill-current"
                                    aria-hidden="true"
                                  />
                                )}
                                {m.badge}
                              </span>
                            </div>
                            <div className="text-xs opacity-80 leading-snug">
                              {m.detail}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedMethodOption.flow === "instant" && (
                  <div className="row between flow pt-3 border-t border-[var(--line)]">
                    <span className="text-xs opacity-80">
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
                              pass: passDisplayName(activeKind),
                              price: selectedPlanOption.priceLabel,
                            })}
                      </button>
                    )}
                  </div>
                )}

                {selectedMethodOption.flow === "manual" && selectedPlanOption && (
                  <form
                    onSubmit={handleManualPaymentSubmit}
                    className="space-y-3 pt-3 border-t border-[var(--line)]"
                  >
                    <div className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-3 text-xs space-y-1">
                      <div className="font-semibold text-[var(--foreground)]">
                        How to pay via {selectedMethodOption.label} (
                        {selectedPlanOption.priceLabel})
                      </div>
                      <p className="!m-0 opacity-85">
                        {selectedMethodOption.instructions}
                      </p>
                      <p className="!m-0 opacity-75">
                        Need instant automatic activation instead? Switch back to{" "}
                        <button
                          type="button"
                          className="underline font-semibold text-[#164a43]"
                          onClick={() => setMethod("card")}
                        >
                          Credit or Debit Card (Preferred)
                        </button>
                        .
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs font-semibold block">
                        <span>Transaction or receipt reference *</span>
                        <input
                          required
                          minLength={4}
                          maxLength={120}
                          value={manualReference}
                          onChange={(e) => setManualReference(e.target.value)}
                          placeholder={
                            selectedMethodOption.referencePlaceholder ||
                            "Enter transaction reference"
                          }
                          className="w-full"
                        />
                      </label>
                      <label className="space-y-1 text-xs font-semibold block">
                        <span>Sender name or note (optional)</span>
                        <input
                          maxLength={300}
                          value={manualPayerNote}
                          onChange={(e) => setManualPayerNote(e.target.value)}
                          placeholder="e.g. Paid from school account or phone ending 42"
                          className="w-full"
                        />
                      </label>
                    </div>
                    <div className="row between flow">
                      <span className="text-xs opacity-75">
                        An administrator verifies your reference and activates{" "}
                        <strong>{passDisplayName(activeKind)}</strong>
                        {isBrandingTab && selectedUni
                          ? ` for ${selectedUni.name}`
                          : ""}
                        .
                      </span>
                      <button
                        type="submit"
                        disabled={busy || manualReference.trim().length < 4}
                        className="btn compact"
                      >
                        {busy
                          ? s.checkoutProcessing
                          : `Submit ${selectedMethodOption.shortLabel} reference`}
                      </button>
                    </div>
                  </form>
                )}

                {selectedMethodOption.flow === "credits" && (
                  <div className="rounded-lg border border-[#c6d6cd] bg-[#edf5f0] p-4 space-y-2.5 text-sm">
                    <div className="row between flow">
                      <div className="font-semibold text-[#164a43] row">
                        <Coins className="h-4 w-4" aria-hidden="true" />
                        <span>Pay with University Credits</span>
                      </div>
                      <span className="text-xs font-semibold text-[#164a43]">
                        Balance: {formatCreditsLabel(user.creditBalanceCents)}
                      </span>
                    </div>
                    <p className="text-xs !m-0 opacity-90">
                      Swap earned University Credits for any account pass or a
                      Branding Pass for a chosen university. Open the University
                      Credits hub to pick a pass swap offer.
                    </p>
                    <div className="row flow">
                      <Link className="btn compact" href="/credits">
                        Open University Credits swaps →
                      </Link>
                      <button
                        type="button"
                        className="btn compact pale"
                        onClick={() => setMethod("card")}
                      >
                        Or pay instantly by Card (Preferred)
                      </button>
                    </div>
                  </div>
                )}

                {manualRequests.length > 0 && (
                  <div className="pt-3 border-t border-[var(--line)] space-y-2">
                    <div className="kicker">Your submitted payment references</div>
                    <ul className="space-y-1.5 text-xs">
                      {manualRequests.slice(0, 5).map((req) => (
                        <li
                          key={req.id}
                          className="row between flow rounded-lg border border-[#d9ded6] bg-[#fffefa] px-3 py-2"
                        >
                          <span>
                            <strong>{passDisplayName(req.pass)}</strong>
                            {req.universityName ? ` · ${req.universityName}` : ""}{" "}
                            ({req.plan}) via <code>{req.method}</code> · Ref:{" "}
                            <code>{req.reference}</code>
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              req.status === "approved"
                                ? "bg-[#edf6f1] text-[#1F6F54]"
                                : req.status === "rejected"
                                  ? "bg-[#fdf3ef] text-[#8A1F11]"
                                  : "bg-[#fff4e5] text-[#8c3517]"
                            }`}
                          >
                            {req.status === "pending"
                              ? "Pending verification"
                              : req.status === "approved"
                                ? "Approved"
                                : "Rejected"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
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
      ) : null}
    </div>
  );
}
