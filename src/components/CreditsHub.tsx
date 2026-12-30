"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  Receipt,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { UserCreditSummary } from "@/lib/credits";
import {
  computeAudCentsFromAmount,
  engagementKindLabel,
  formatCreditNumber,
  formatCreditsLabel,
  formatMoneyFromCents,
  formatSignedCredits,
  MONETARY_PAYMENT_PROVIDERS,
  providerLabel,
  swapCategoryLabel,
} from "@/lib/creditsShared";
import type {
  CreditFxRate,
  CreditLedgerEntry,
  CreditSwapOffer,
  CreditSwapRequest,
  MonetaryPaymentProvider,
  MonetaryTransaction,
} from "@/lib/types";

export interface CreditUniversityOption {
  id: string;
  name: string;
  ownerEmail: string;
  ownerName: string;
  isEditor: boolean;
  courses: {
    id: string;
    title: string;
    listingType: "free" | "paid";
    priceCents?: number;
    priceCurrency?: string;
  }[];
}

interface CreditsHubProps {
  userEmail: string;
  initialSummary: UserCreditSummary;
  initialLedger: CreditLedgerEntry[];
  initialMonetary: MonetaryTransaction[];
  initialOffers: CreditSwapOffer[];
  initialSwaps: CreditSwapRequest[];
  fxRates: Record<string, CreditFxRate>;
  universities: CreditUniversityOption[];
}

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusPillClass(status: string): string {
  if (status === "verified" || status === "settled") {
    return "bg-[#e3f1e9] text-[#164a43] border-[#b7d6c5]";
  }
  if (status === "pending-buyer" || status === "pending-seller" || status === "requested") {
    return "bg-[#fdf4e3] text-[#8a5112] border-[#ebd09c]";
  }
  return "bg-[#f9e8e5] text-[#8b2c1a] border-[#e4b9b0]";
}

export function CreditsHub({
  userEmail,
  initialSummary,
  initialLedger,
  initialMonetary,
  initialOffers,
  initialSwaps,
  fxRates,
  universities,
}: CreditsHubProps) {
  const router = useRouter();
  const [summary, setSummary] = useState<UserCreditSummary>(initialSummary);
  const [ledger, setLedger] = useState<CreditLedgerEntry[]>(initialLedger);
  const [monetary, setMonetary] = useState<MonetaryTransaction[]>(initialMonetary);
  const [offers, setOffers] = useState<CreditSwapOffer[]>(initialOffers);
  const [swaps, setSwaps] = useState<CreditSwapRequest[]>(initialSwaps);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Monetary transaction form state
  const [txUniId, setTxUniId] = useState<string>(universities[0]?.id ?? "");
  const [txCourseId, setTxCourseId] = useState<string>("");
  const [txBuyerEmail, setTxBuyerEmail] = useState<string>("");
  const [txProvider, setTxProvider] = useState<MonetaryPaymentProvider>("paypal");
  const [txRef, setTxRef] = useState<string>("");
  const [txCurrency, setTxCurrency] = useState<string>("AUD");
  const [txAmount, setTxAmount] = useState<string>("100.00");
  const [txFxRate, setTxFxRate] = useState<string>("1");
  const [txReceiptNote, setTxReceiptNote] = useState<string>("");
  const [txReceiptUrl, setTxReceiptUrl] = useState<string>("");

  // Swap form state
  const [swapOfferId, setSwapOfferId] = useState<string>(initialOffers[0]?.id ?? "");
  const [swapAmount, setSwapAmount] = useState<string>(
    initialOffers[0] ? (initialOffers[0].creditsRequiredCents / 100).toFixed(2) : "",
  );
  const [swapPayoutDetails, setSwapPayoutDetails] = useState<string>("");
  const editableUnis = useMemo(
    () => universities.filter((u) => u.isEditor),
    [universities],
  );
  const [swapUniversityId, setSwapUniversityId] = useState<string>(
    universities.find((u) => u.isEditor)?.id ?? "",
  );

  // Dispute reason per tx
  const [disputeOpenId, setDisputeOpenId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState<string>("");

  const normUser = userEmail.toLowerCase();
  const selectedUni = useMemo(
    () => universities.find((u) => u.id === txUniId),
    [universities, txUniId],
  );
  const currencyCodes = useMemo(() => Object.keys(fxRates).sort(), [fxRates]);

  const previewCreditsCents = useMemo(() => {
    const major = Number(txAmount);
    const rate = txCurrency === "AUD" ? 1 : Number(txFxRate);
    if (!Number.isFinite(major) || major <= 0 || !Number.isFinite(rate) || rate <= 0) {
      return 0;
    }
    return computeAudCentsFromAmount(Math.round(major * 100), txCurrency, rate);
  }, [txAmount, txCurrency, txFxRate]);

  const awaitingMyConfirmation = useMemo(
    () =>
      monetary.filter((tx) => {
        if (tx.status === "pending-buyer") {
          return tx.buyerEmail.toLowerCase() === normUser;
        }
        if (tx.status === "pending-seller") {
          if (tx.sellerEmail.toLowerCase() === normUser) return true;
          const u = universities.find((uni) => uni.id === tx.universityId);
          return Boolean(u?.isEditor);
        }
        return false;
      }),
    [monetary, normUser, universities],
  );

  const selectedOffer = useMemo(
    () => offers.find((o) => o.id === swapOfferId) ?? null,
    [offers, swapOfferId],
  );

  async function refreshAll() {
    const res = await fetch("/api/credits");
    if (!res.ok) return;
    const data = (await res.json()) as {
      summary: UserCreditSummary;
      ledger: CreditLedgerEntry[];
      monetaryTransactions: MonetaryTransaction[];
      swapOffers: CreditSwapOffer[];
      swapRequests: CreditSwapRequest[];
    };
    setSummary(data.summary);
    setLedger(data.ledger);
    setMonetary(data.monetaryTransactions);
    setOffers(data.swapOffers);
    setSwaps(data.swapRequests);
    router.refresh();
  }

  function handleUniChange(newUniId: string) {
    setTxUniId(newUniId);
    setTxCourseId("");
  }

  function handleCourseChange(newCourseId: string) {
    setTxCourseId(newCourseId);
    const course = selectedUni?.courses.find((c) => c.id === newCourseId);
    if (course?.listingType === "paid" && course.priceCents) {
      setTxAmount((course.priceCents / 100).toFixed(2));
      const cur = (course.priceCurrency || "AUD").toUpperCase();
      setTxCurrency(cur);
      const rate = fxRates[cur]?.rateToAud ?? 1;
      setTxFxRate(String(rate));
    }
  }

  function handleCurrencyChange(newCur: string) {
    const code = newCur.toUpperCase();
    setTxCurrency(code);
    const rate = code === "AUD" ? 1 : (fxRates[code]?.rateToAud ?? 1);
    setTxFxRate(String(rate));
  }

  async function submitMonetaryTx(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/credits/monetary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId: txUniId,
          courseId: txCourseId || undefined,
          buyerEmail: selectedUni?.isEditor ? txBuyerEmail : undefined,
          provider: txProvider,
          externalReference: txRef,
          currency: txCurrency,
          amountMajor: txAmount,
          fxRateToAud: txCurrency === "AUD" ? 1 : txFxRate,
          receiptNote: txReceiptNote || undefined,
          receiptUrl: txReceiptUrl || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        transaction?: MonetaryTransaction;
        error?: string;
      };
      if (!res.ok || !data.transaction) {
        setError(data.error || "Could not record monetary transaction.");
        return;
      }
      setTxRef("");
      setTxReceiptNote("");
      setTxReceiptUrl("");
      setNotice(
        data.transaction.status === "pending-buyer"
          ? `Recorded payment ${data.transaction.externalReference}. Waiting for the buyer (${data.transaction.buyerEmail}) to confirm before ${formatCreditsLabel(data.transaction.creditsCents)} are minted.`
          : `Submitted payment ${data.transaction.externalReference}. Waiting for ${data.transaction.universityName} to confirm receipt before ${formatCreditsLabel(data.transaction.creditsCents)} are recognised.`,
      );
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleTxAction(
    txId: string,
    action: "confirm" | "dispute" | "cancel",
    extra?: { reason?: string; enrolBuyerInCourse?: boolean },
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/credits/monetary/${encodeURIComponent(txId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        transaction?: MonetaryTransaction;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not update transaction.");
        return;
      }
      if (action === "confirm" && data.transaction) {
        setNotice(
          `Verified! ${formatCreditsLabel(data.transaction.creditsCents)} recognised for ${data.transaction.sellerName} (ref: ${data.transaction.externalReference}).`,
        );
      } else if (action === "dispute") {
        setDisputeOpenId(null);
        setDisputeReason("");
        setNotice("Transaction marked as disputed. No credits were minted.");
      } else {
        setNotice("Pending transaction cancelled.");
      }
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function submitSwapRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!swapOfferId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/credits/swaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId: swapOfferId,
          creditsAmount: selectedOffer?.variableAmount ? swapAmount : undefined,
          payoutDetails: swapPayoutDetails || undefined,
          ...(selectedOffer?.category === "branding-pass"
            ? { universityId: swapUniversityId }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        swapRequest?: CreditSwapRequest;
        error?: string;
      };
      if (!res.ok || !data.swapRequest) {
        setError(data.error || "Could not submit swap request.");
        return;
      }
      setSwapPayoutDetails("");
      setNotice(
        `Swap requested for ${formatCreditsLabel(data.swapRequest.creditsCents)}. Those credits are reserved until the platform owner settles or cancels the swap.`,
      );
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function cancelSwap(swapId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/credits/swaps/${encodeURIComponent(swapId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not cancel swap request.");
        return;
      }
      setNotice("Swap request cancelled and reserved credits released.");
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="panel space-y-4">
        <div className="row between flow">
          <div>
            <div className="kicker">
              <Coins size={15} aria-hidden="true" /> University credits
            </div>
            <h1 className="mt-1">
              {formatCreditsLabel(summary.balanceCents)}
            </h1>
            <p className="!mb-0">
              AU$1.00 equals <strong>1 University credit</strong> (or the AUD
              equivalent from other currencies). Universities can grant 1
              University credit for each unique piece of engagement, and
              dual-confirmed external course payments credit the university
              owner.
            </p>
          </div>
          <div className="rounded-xl border border-[#c8d8ce] bg-[#edf5f0] px-5 py-4 text-right">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#3b5d56]">
              Available to swap
            </div>
            <div className="text-2xl font-bold text-[#164a43]">
              {formatCreditNumber(summary.availableCents)} credits
            </div>
            <div className="text-xs text-[#506763]">
              {formatMoneyFromCents(summary.availableCents, "AUD")} equivalent
              {summary.reservedCents > 0
                ? ` · ${formatCreditNumber(summary.reservedCents)} reserved in open swaps`
                : ""}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
            <div className="text-xs text-[#506763]">From engagement</div>
            <div className="text-lg font-semibold text-[#172f31]">
              {formatCreditNumber(summary.engagementEarnedCents)}
            </div>
            <div className="text-xs text-[#506763]">
              {summary.engagementCount} unique{" "}
              {summary.engagementCount === 1 ? "award" : "awards"}
            </div>
          </div>
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
            <div className="text-xs text-[#506763]">From verified payments</div>
            <div className="text-lg font-semibold text-[#172f31]">
              {formatCreditNumber(summary.monetaryEarnedCents)}
            </div>
            <div className="text-xs text-[#506763]">
              {summary.verifiedMonetaryCount} confirmed{" "}
              {summary.verifiedMonetaryCount === 1 ? "payment" : "payments"}
            </div>
          </div>
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
            <div className="text-xs text-[#506763]">Swapped / redeemed</div>
            <div className="text-lg font-semibold text-[#172f31]">
              {formatCreditNumber(summary.swappedCents)}
            </div>
            <div className="text-xs text-[#506763]">
              {formatMoneyFromCents(summary.swappedCents, "AUD")} settled
            </div>
          </div>
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
            <div className="text-xs text-[#506763]">Pending verification</div>
            <div className="text-lg font-semibold text-[#172f31]">
              {summary.pendingMonetaryCount}
            </div>
            <div className="text-xs text-[#506763]">
              {summary.pendingMonetarySellerCents > 0
                ? `${formatCreditNumber(summary.pendingMonetarySellerCents)} credits pending as seller`
                : "Awaiting counterparty confirmation"}
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <div
          className="panel border-[#b7d6c5] bg-[#edf6f1] text-[#164a43]"
          role="status"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          className="panel border-[#e4b9b0] bg-[#fdf1ee] text-[#8b2c1a]"
          role="alert"
        >
          <strong>Error:</strong> {error}
        </div>
      )}

      {awaitingMyConfirmation.length > 0 && (
        <section className="panel border-[#e7cb93] bg-[#fdf8ed] space-y-4">
          <div>
            <div className="kicker">
              <ShieldCheck size={15} aria-hidden="true" /> Action needed — Dual confirmation
            </div>
            <h2 className="mt-1">
              Confirm external monetary transactions ({awaitingMyConfirmation.length})
            </h2>
            <p className="!mb-0">
              Monetary credit recognition requires both seller and buyer to
              confirm the exact external reference and AUD credit amount.
            </p>
          </div>
          <div className="space-y-3">
            {awaitingMyConfirmation.map((tx) => {
              const amSeller = tx.status === "pending-seller";
              return (
                <div
                  key={tx.id}
                  className="rounded-lg border border-[#e3d2ab] bg-[#faf9f4] p-4 space-y-2"
                >
                  <div className="row between flow">
                    <div>
                      <strong>{tx.universityName}</strong>
                      {tx.courseTitle ? ` · ${tx.courseTitle}` : ""}
                      <div className="text-xs text-[#506763]">
                        Seller: {tx.sellerName} ({tx.sellerEmail}) · Buyer:{" "}
                        {tx.buyerName} ({tx.buyerEmail})
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-[#164a43]">
                        {formatCreditsLabel(tx.creditsCents)}
                      </div>
                      <div className="text-xs text-[#506763]">
                        {formatMoneyFromCents(tx.amountCents, tx.currency)}
                        {tx.currency !== "AUD"
                          ? ` × ${tx.fxRateToAud} = ${formatMoneyFromCents(tx.audCents, "AUD")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-[#39504d]">
                    <strong>{providerLabel(tx.provider)}</strong> · Reference:{" "}
                    <code>{tx.externalReference}</code> · Tx ID:{" "}
                    <code>{tx.id}</code>
                    {tx.receiptNote ? ` · Note: ${tx.receiptNote}` : ""}
                    {tx.receiptUrl && (
                      <>
                        {" "}
                        ·{" "}
                        <a
                          href={tx.receiptUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="underline inline-flex items-center gap-1"
                        >
                          Receipt <ExternalLink size={12} />
                        </a>
                      </>
                    )}
                  </div>
                  <div className="row flow pt-1">
                    <button
                      type="button"
                      className="btn compact"
                      disabled={busy}
                      onClick={() =>
                        void handleTxAction(tx.id, "confirm", {
                          enrolBuyerInCourse: amSeller && Boolean(tx.courseId),
                        })
                      }
                    >
                      <CheckCircle2 size={15} aria-hidden="true" />
                      {amSeller
                        ? "Confirm funds received & recognise credits"
                        : "Confirm I made this payment"}
                    </button>
                    <button
                      type="button"
                      className="btn compact pale"
                      disabled={busy}
                      onClick={() =>
                        setDisputeOpenId(disputeOpenId === tx.id ? null : tx.id)
                      }
                    >
                      Dispute
                    </button>
                  </div>
                  {disputeOpenId === tx.id && (
                    <div className="row flow pt-2">
                      <input
                        type="text"
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                        placeholder="Why is this transaction incorrect or unrecognized?"
                        className="flex-1 min-w-[220px]"
                      />
                      <button
                        type="button"
                        className="btn compact pale"
                        disabled={busy || disputeReason.trim().length < 3}
                        onClick={() =>
                          void handleTxAction(tx.id, "dispute", {
                            reason: disputeReason,
                          })
                        }
                      >
                        Submit dispute
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel space-y-4">
        <div>
          <div className="kicker">
            <Receipt size={15} aria-hidden="true" /> Monetary credit recognition
          </div>
          <h2 className="mt-1">Record a traceable external payment</h2>
          <p className="!mb-0">
            Paid a university externally (for example via PayPal or bank
            transfer), or received funds for a paid course? Record the unique
            payment reference here. Credits are recognised at{" "}
            <strong>AU$1 = 1 University credit</strong> once both seller and
            buyer confirm.
          </p>
        </div>

        {universities.length === 0 ? (
          <p className="text-sm">
            No universities are visible to your account yet.{" "}
            <Link href="/discover" className="underline">
              Explore universities
            </Link>{" "}
            or{" "}
            <Link href="/university?new=1" className="underline">
              build your own
            </Link>
            .
          </p>
        ) : (
          <form onSubmit={submitMonetaryTx} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  University
                </span>
                <select
                  value={txUniId}
                  onChange={(e) => handleUniChange(e.target.value)}
                  required
                >
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} {u.isEditor ? "(You teach here — seller)" : "(Buyer)"}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Course (optional, recommended for traceability)
                </span>
                <select
                  value={txCourseId}
                  onChange={(e) => handleCourseChange(e.target.value)}
                >
                  <option value="">General university payment</option>
                  {(selectedUni?.courses ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                      {c.listingType === "paid" && c.priceCents
                        ? ` (${formatMoneyFromCents(c.priceCents, c.priceCurrency || "USD")})`
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {selectedUni?.isEditor && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                    Buyer / student email
                  </span>
                  <input
                    type="email"
                    required
                    value={txBuyerEmail}
                    onChange={(e) => setTxBuyerEmail(e.target.value)}
                    placeholder="student@example.org"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  External payment service
                </span>
                <select
                  value={txProvider}
                  onChange={(e) =>
                    setTxProvider(e.target.value as MonetaryPaymentProvider)
                  }
                >
                  {MONETARY_PAYMENT_PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Unique transaction / receipt ID
                </span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={txRef}
                  onChange={(e) => setTxRef(e.target.value)}
                  placeholder="e.g. PAYPAL-9X21K8842"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Currency
                </span>
                <select
                  value={txCurrency}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                >
                  {currencyCodes.map((code) => (
                    <option key={code} value={code}>
                      {code} (1 {code} = {fxRates[code].rateToAud} AUD)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Amount paid ({txCurrency})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  FX rate to AUD (1 {txCurrency} → AUD)
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min="0.000001"
                  required
                  disabled={txCurrency === "AUD"}
                  value={txCurrency === "AUD" ? "1" : txFxRate}
                  onChange={(e) => setTxFxRate(e.target.value)}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Receipt / payment note (optional)
                </span>
                <input
                  type="text"
                  maxLength={500}
                  value={txReceiptNote}
                  onChange={(e) => setTxReceiptNote(e.target.value)}
                  placeholder="e.g. Paid via PayPal invoice #442 for Term 1 enrolment"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                  Receipt link (optional https://)
                </span>
                <input
                  type="url"
                  maxLength={500}
                  value={txReceiptUrl}
                  onChange={(e) => setTxReceiptUrl(e.target.value)}
                  placeholder="https://..."
                />
              </label>
            </div>

            <div className="row between flow rounded-lg border border-[#d9ded6] bg-[#faf9f4] px-4 py-3">
              <div className="text-sm">
                Recognised upon dual confirmation:{" "}
                <strong className="text-[#164a43]">
                  {formatCreditsLabel(previewCreditsCents)}
                </strong>{" "}
                <span className="text-xs text-[#506763]">
                  ({formatMoneyFromCents(previewCreditsCents, "AUD")} → credited to{" "}
                  {selectedUni?.ownerName || "university owner"})
                </span>
              </div>
              <button type="submit" className="btn compact" disabled={busy || previewCreditsCents <= 0}>
                {selectedUni?.isEditor
                  ? "Record payment & request buyer confirmation"
                  : "Submit payment & request university confirmation"}
              </button>
            </div>
          </form>
        )}

        {monetary.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[#d9ded6]">
            <h3 className="!mt-0">Your monetary transactions</h3>
            <div className="space-y-2">
              {monetary.map((tx) => {
                const canCancel =
                  (tx.status === "pending-buyer" || tx.status === "pending-seller") &&
                  tx.initiatedByEmail.toLowerCase() === normUser;
                return (
                  <div
                    key={tx.id}
                    className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 text-sm space-y-1"
                  >
                    <div className="row between flow">
                      <div>
                        <strong>{tx.universityName}</strong>
                        {tx.courseTitle ? ` · ${tx.courseTitle}` : ""}
                        <span
                          className={`ml-2 inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${statusPillClass(tx.status)}`}
                        >
                          {tx.status === "pending-buyer"
                            ? "Waiting for buyer"
                            : tx.status === "pending-seller"
                              ? "Waiting for university"
                              : tx.status}
                        </span>
                      </div>
                      <div className="font-semibold text-[#164a43]">
                        {formatCreditsLabel(tx.creditsCents)}
                      </div>
                    </div>
                    <div className="text-xs text-[#506763]">
                      {providerLabel(tx.provider)} · Ref:{" "}
                      <code>{tx.externalReference}</code> ·{" "}
                      {formatMoneyFromCents(tx.amountCents, tx.currency)}
                      {tx.currency !== "AUD"
                        ? ` (rate ${tx.fxRateToAud} → ${formatMoneyFromCents(tx.audCents, "AUD")})`
                        : ""}{" "}
                      · Seller: {tx.sellerName} · Buyer: {tx.buyerName} ·{" "}
                      {formatDate(tx.createdAt)}
                      {tx.ledgerEntryId ? ` · Ledger: ${tx.ledgerEntryId}` : ""}
                    </div>
                    {tx.disputeReason && (
                      <div className="text-xs text-[#8b2c1a]">
                        Dispute reason: {tx.disputeReason}
                      </div>
                    )}
                    {canCancel && (
                      <div className="pt-1">
                        <button
                          type="button"
                          className="text-link text-xs"
                          disabled={busy}
                          onClick={() => void handleTxAction(tx.id, "cancel")}
                        >
                          Cancel pending record
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="panel space-y-4">
        <div>
          <div className="kicker">
            <ArrowLeftRight size={15} aria-hidden="true" /> Platform owner swaps
          </div>
          <h2 className="mt-1">Swap University credits</h2>
          <p className="!mb-0">
            The platform owner may publish offers to swap your University
            credits for hard cash payouts, platform services, or Publisher
            Passes.
          </p>
        </div>

        {offers.length === 0 ? (
          <p className="text-sm">
            No active swap offers are published right now. Check back later or
            contact the platform owner.
          </p>
        ) : (
          <form onSubmit={submitSwapRequest} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {offers.map((offer) => {
                const selected = offer.id === swapOfferId;
                return (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => {
                      setSwapOfferId(offer.id);
                      setSwapAmount((offer.creditsRequiredCents / 100).toFixed(2));
                    }}
                    className={`rounded-lg border p-4 text-left transition ${
                      selected
                        ? "border-[#164a43] bg-[#edf5f0]"
                        : "border-[#d9ded6] bg-[#faf9f4]"
                    }`}
                  >
                    <div className="row between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                        {swapCategoryLabel(offer.category)}
                      </span>
                      <span className="text-sm font-semibold text-[#164a43]">
                        {offer.variableAmount ? "Min " : ""}
                        {formatCreditsLabel(offer.creditsRequiredCents)}
                      </span>
                    </div>
                    <div className="mt-1 font-semibold text-[#172f31]">
                      {offer.title}
                    </div>
                    {offer.description && (
                      <div className="mt-1 text-xs text-[#506763]">
                        {offer.description}
                      </div>
                    )}
                    {offer.payoutDescription && (
                      <div className="mt-1 text-xs font-medium text-[#164a43]">
                        {offer.payoutDescription}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedOffer && (
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedOffer.variableAmount && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                      Credits to swap (min{" "}
                      {formatCreditNumber(selectedOffer.creditsRequiredCents)})
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min={(selectedOffer.creditsRequiredCents / 100).toFixed(2)}
                      max={(summary.availableCents / 100).toFixed(2)}
                      required
                      value={swapAmount}
                      onChange={(e) => setSwapAmount(e.target.value)}
                    />
                  </label>
                )}
                {selectedOffer.category === "branding-pass" && (
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                      University to receive Branding Pass
                    </span>
                    {editableUnis.length === 0 ? (
                      <p className="text-xs text-[#8A1F11] !m-0">
                        You need to own or edit a university to swap credits for a Branding Pass.
                      </p>
                    ) : (
                      <select
                        required
                        value={swapUniversityId}
                        onChange={(e) => setSwapUniversityId(e.target.value)}
                      >
                        {editableUnis.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                )}
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
                    Payout or fulfillment details (e.g. PayPal email, bank BSB/account, or service note)
                  </span>
                  <input
                    type="text"
                    maxLength={400}
                    value={swapPayoutDetails}
                    onChange={(e) => setSwapPayoutDetails(e.target.value)}
                    placeholder="Optional payout destination or notes for the platform owner"
                  />
                </label>
              </div>
            )}

            <div className="row between flow">
              <small>
                Available balance:{" "}
                <strong>{formatCreditsLabel(summary.availableCents)}</strong>
              </small>
              <button
                type="submit"
                className="btn compact"
                disabled={
                  busy ||
                  !selectedOffer ||
                  summary.availableCents < (selectedOffer?.creditsRequiredCents ?? 0) ||
                  (selectedOffer.category === "branding-pass" && !swapUniversityId)
                }
              >
                Request swap
              </button>
            </div>
          </form>
        )}

        {swaps.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[#d9ded6]">
            <h3 className="!mt-0">Your swap history</h3>
            {swaps.map((req) => (
              <div
                key={req.id}
                className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 text-sm space-y-1"
              >
                <div className="row between flow">
                  <div>
                    <strong>{req.offerTitle}</strong>{" "}
                    <span
                      className={`ml-1 inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${statusPillClass(req.status)}`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <div className="font-semibold">
                    {formatCreditsLabel(req.creditsCents)} (
                    {formatMoneyFromCents(req.audEquivalentCents, "AUD")})
                  </div>
                </div>
                <div className="text-xs text-[#506763]">
                  {swapCategoryLabel(req.category)} · Requested{" "}
                  {formatDate(req.createdAt)}
                  {req.settlementReference
                    ? ` · Settlement ref: ${req.settlementReference}`
                    : ""}
                  {req.adminNote ? ` · Note: ${req.adminNote}` : ""}
                </div>
                {req.status === "requested" && (
                  <button
                    type="button"
                    className="text-link text-xs"
                    disabled={busy}
                    onClick={() => void cancelSwap(req.id)}
                  >
                    Cancel request
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel space-y-3">
        <div>
          <div className="kicker">
            <Sparkles size={15} aria-hidden="true" /> Traceable ledger
          </div>
          <h2 className="mt-1">Credit history ({ledger.length})</h2>
        </div>

        {ledger.length === 0 ? (
          <p className="text-sm !mb-0">
            No credit entries yet. Earn 1 University credit when a university
            recognises your engagement, or recognise paid course transactions
            after both seller and buyer confirm.
          </p>
        ) : (
          <div className="space-y-2">
            {ledger.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 text-sm"
              >
                <div className="row between flow">
                  <div>
                    <span className="font-semibold">
                      {entry.kind === "engagement"
                        ? `Engagement grant (${engagementKindLabel(entry.engagementKind ?? "other")})`
                        : entry.kind === "monetary"
                          ? `Verified payment (${providerLabel(entry.externalProvider ?? "other")})`
                          : "Platform owner swap"}
                    </span>
                    {entry.universityName ? ` · ${entry.universityName}` : ""}
                    {entry.courseTitle ? ` · ${entry.courseTitle}` : ""}
                  </div>
                  <div
                    className={`font-bold ${
                      entry.deltaCents >= 0 ? "text-[#164a43]" : "text-[#8b2c1a]"
                    }`}
                  >
                    {formatSignedCredits(entry.deltaCents)} credits
                  </div>
                </div>
                <div className="mt-1 text-xs text-[#506763]">
                  Entry <code>{entry.id}</code>
                  {entry.engagementRefId
                    ? ` · Engagement ref: ${entry.engagementRefId}`
                    : ""}
                  {entry.engagementSummary
                    ? ` · ${entry.engagementSummary}`
                    : ""}
                  {entry.monetaryTxId ? ` · Tx: ${entry.monetaryTxId}` : ""}
                  {entry.externalReference
                    ? ` · External ref: ${entry.externalReference}`
                    : ""}
                  {entry.swapRequestId ? ` · Swap: ${entry.swapRequestId}` : ""}
                  {entry.counterpartyName
                    ? ` · Counterparty: ${entry.counterpartyName}`
                    : ""}
                  {entry.note ? ` · ${entry.note}` : ""} ·{" "}
                  {formatDate(entry.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
