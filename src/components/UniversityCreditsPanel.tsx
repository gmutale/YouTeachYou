"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Coins, Receipt, Sparkles } from "lucide-react";
import type { GrantableEngagementCandidate } from "@/lib/credits";
import {
  computeAudCentsFromAmount,
  ENGAGEMENT_CREDIT_KINDS,
  engagementKindLabel,
  formatCreditsLabel,
  formatMoneyFromCents,
  MONETARY_PAYMENT_PROVIDERS,
  providerLabel,
} from "@/lib/creditsShared";
import type {
  CreditFxRate,
  CreditLedgerEntry,
  EngagementCreditKind,
  MonetaryPaymentProvider,
  MonetaryTransaction,
} from "@/lib/types";
import type { UniversityView } from "@/lib/universities";

interface UniversityCreditsPanelProps {
  uni: UniversityView;
  guest: boolean;
  viewerEmail?: string;
  ownerCreditBalanceCents?: number | null;
  fxRates?: Record<string, CreditFxRate>;
  onNotice?: (message: string) => void;
}

export function UniversityCreditsPanel({
  uni,
  guest,
  viewerEmail,
  ownerCreditBalanceCents,
  fxRates = { AUD: { currency: "AUD", rateToAud: 1, updatedAt: "", updatedBy: "fixed" } },
  onNotice,
}: UniversityCreditsPanelProps) {
  const router = useRouter();
  const [candidates, setCandidates] = useState<GrantableEngagementCandidate[]>([]);
  const [grants, setGrants] = useState<CreditLedgerEntry[]>([]);
  const [transactions, setTransactions] = useState<MonetaryTransaction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Custom engagement grant form
  const [recipientEmail, setRecipientEmail] = useState("");
  const [engagementKind, setEngagementKind] =
    useState<EngagementCreditKind>("other");
  const [engagementRefId, setEngagementRefId] = useState("");
  const [engagementCourseId, setEngagementCourseId] = useState("");
  const [engagementSummary, setEngagementSummary] = useState("");

  // Monetary payment form
  const paidCourses = useMemo(
    () => uni.courses.filter((c) => c.listingType === "paid"),
    [uni.courses],
  );
  const [txCourseId, setTxCourseId] = useState<string>(paidCourses[0]?.id ?? "");
  const [txBuyerEmail, setTxBuyerEmail] = useState("");
  const [txProvider, setTxProvider] = useState<MonetaryPaymentProvider>("paypal");
  const [txRef, setTxRef] = useState("");
  const [txCurrency, setTxCurrency] = useState<string>(
    (paidCourses[0]?.priceCurrency || "AUD").toUpperCase(),
  );
  const [txAmount, setTxAmount] = useState<string>(
    paidCourses[0]?.priceCents
      ? (paidCourses[0].priceCents / 100).toFixed(2)
      : "100.00",
  );
  const [txFxRate, setTxFxRate] = useState<string>(() => {
    const cur = (paidCourses[0]?.priceCurrency || "AUD").toUpperCase();
    return cur === "AUD" ? "1" : String(fxRates[cur]?.rateToAud ?? 1);
  });
  const [txReceiptNote, setTxReceiptNote] = useState("");

  const normViewer = (viewerEmail || "").toLowerCase();
  const currencyCodes = useMemo(() => Object.keys(fxRates).sort(), [fxRates]);

  const previewCreditsCents = useMemo(() => {
    const major = Number(txAmount);
    const rate = txCurrency === "AUD" ? 1 : Number(txFxRate);
    if (!Number.isFinite(major) || major <= 0 || !Number.isFinite(rate) || rate <= 0) {
      return 0;
    }
    return computeAudCentsFromAmount(Math.round(major * 100), txCurrency, rate);
  }, [txAmount, txCurrency, txFxRate]);

  async function loadData() {
    if (guest) return;
    try {
      const promises: Promise<void>[] = [];
      if (uni.editor) {
        promises.push(
          fetch(`/api/credits/engagement?universityId=${encodeURIComponent(uni.id)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (data) {
                setCandidates(data.candidates ?? []);
                setGrants(data.grants ?? []);
              }
            }),
        );
      }
      promises.push(
        fetch(`/api/credits/monetary?universityId=${encodeURIComponent(uni.id)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data) {
              setTransactions(data.transactions ?? []);
            }
          }),
      );
      await Promise.all(promises);
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    if (!guest && (uni.editor || paidCourses.length > 0 || uni.enrolled)) {
      void loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uni.id, uni.editor, guest]);

  function handleCourseSelect(newCourseId: string) {
    setTxCourseId(newCourseId);
    const course = uni.courses.find((c) => c.id === newCourseId);
    if (course?.listingType === "paid" && course.priceCents) {
      setTxAmount((course.priceCents / 100).toFixed(2));
      const cur = (course.priceCurrency || "AUD").toUpperCase();
      setTxCurrency(cur);
      setTxFxRate(cur === "AUD" ? "1" : String(fxRates[cur]?.rateToAud ?? 1));
    }
  }

  function handleCurrencySelect(code: string) {
    const cur = code.toUpperCase();
    setTxCurrency(cur);
    setTxFxRate(cur === "AUD" ? "1" : String(fxRates[cur]?.rateToAud ?? 1));
  }

  async function grantCredit(payload: {
    recipientEmail: string;
    engagementKind: EngagementCreditKind;
    engagementRefId: string;
    courseId?: string;
    summary?: string;
  }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/credits/engagement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId: uni.id,
          ...payload,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not grant engagement credit.");
        return;
      }
      onNotice?.(
        `Granted 1 University credit to ${payload.recipientEmail} for ${engagementKindLabel(payload.engagementKind).toLowerCase()}.`,
      );
      setRecipientEmail("");
      setEngagementRefId("");
      setEngagementSummary("");
      await loadData();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitCustomEngagement(e: React.FormEvent) {
    e.preventDefault();
    await grantCredit({
      recipientEmail,
      engagementKind,
      engagementRefId,
      courseId: engagementCourseId || undefined,
      summary: engagementSummary || undefined,
    });
  }

  async function submitMonetary(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/credits/monetary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId: uni.id,
          courseId: txCourseId || undefined,
          buyerEmail: uni.editor ? txBuyerEmail : undefined,
          provider: txProvider,
          externalReference: txRef,
          currency: txCurrency,
          amountMajor: txAmount,
          fxRateToAud: txCurrency === "AUD" ? 1 : txFxRate,
          receiptNote: txReceiptNote || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        transaction?: MonetaryTransaction;
        error?: string;
      };
      if (!res.ok || !data.transaction) {
        setError(data.error || "Could not record payment.");
        return;
      }
      setTxRef("");
      setTxReceiptNote("");
      onNotice?.(
        data.transaction.status === "pending-buyer"
          ? `Recorded payment ${data.transaction.externalReference}. Waiting for buyer confirmation to recognise ${formatCreditsLabel(data.transaction.creditsCents)}.`
          : `Submitted payment ${data.transaction.externalReference}. Waiting for ${uni.name} to confirm receipt.`,
      );
      await loadData();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function confirmTx(tx: MonetaryTransaction) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/credits/monetary/${encodeURIComponent(tx.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "confirm",
            enrolBuyerInCourse: uni.editor && Boolean(tx.courseId),
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not confirm payment.");
        return;
      }
      onNotice?.(
        `Confirmed ${tx.externalReference} — ${formatCreditsLabel(tx.creditsCents)} recognised for ${tx.sellerName}.`,
      );
      await loadData();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (guest) return null;

  // Non-editors only see this panel if the university has paid courses or they have transactions with it
  const myPendingTxs = transactions.filter(
    (tx) =>
      (tx.status === "pending-buyer" && tx.buyerEmail.toLowerCase() === normViewer) ||
      (tx.status === "pending-seller" && uni.editor),
  );

  if (!uni.editor && paidCourses.length === 0 && transactions.length === 0) {
    return null;
  }

  return (
    <details
      className="panel space-y-3"
      open={myPendingTxs.length > 0}
    >
      <summary className="font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <Coins size={15} aria-hidden="true" />
          University credits
          {myPendingTxs.length > 0 ? ` (${myPendingTxs.length} to confirm)` : ""}
        </span>
      </summary>

      <div className="space-y-4 pt-2 text-sm">
        {typeof ownerCreditBalanceCents === "number" && (
          <div className="text-xs text-[#506763]">
            University owner balance:{" "}
            <strong className="text-[#164a43]">
              {formatCreditsLabel(ownerCreditBalanceCents)}
            </strong>{" "}
            ·{" "}
            <Link href="/credits" className="underline">
              Open full credits ledger
            </Link>
          </div>
        )}

        {error && (
          <div className="rounded border border-[#e4b9b0] bg-[#fdf1ee] p-2 text-xs text-[#8b2c1a]" role="alert">
            {error}
          </div>
        )}

        {myPendingTxs.length > 0 && (
          <div className="space-y-2 rounded-lg border border-[#e7cb93] bg-[#fdf8ed] p-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#8a5112]">
              Awaiting your confirmation
            </div>
            {myPendingTxs.map((tx) => (
              <div key={tx.id} className="space-y-1 border-t border-[#ebd9b1] pt-2 first:border-t-0 first:pt-0">
                <div className="text-xs">
                  <strong>{formatCreditsLabel(tx.creditsCents)}</strong> ·{" "}
                  {providerLabel(tx.provider)} ref{" "}
                  <code>{tx.externalReference}</code>
                  {tx.courseTitle ? ` · ${tx.courseTitle}` : ""}
                </div>
                <div className="text-xs text-[#506763]">
                  {formatMoneyFromCents(tx.amountCents, tx.currency)}
                  {tx.currency !== "AUD"
                    ? ` × ${tx.fxRateToAud} = ${formatMoneyFromCents(tx.audCents, "AUD")}`
                    : ""}
                  {typeof tx.platformShareCents === "number" &&
                  tx.platformShareCents > 0
                    ? ` · Platform share (${tx.platformSharePercent ?? 20}%): ${formatMoneyFromCents(tx.platformShareCents, "AUD")}`
                    : ""}{" "}
                  · Buyer: {tx.buyerName}
                </div>
                <button
                  type="button"
                  className="btn compact"
                  disabled={busy}
                  onClick={() => void confirmTx(tx)}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {uni.editor ? "Confirm funds received" : "Confirm payment"}
                </button>
              </div>
            ))}
          </div>
        )}

        {uni.editor && (
          <div className="space-y-3 border-t border-[#d9ded6] pt-3">
            <div className="kicker">
              <Sparkles size={13} aria-hidden="true" /> Grant 1 credit for engagement
            </div>
            <p className="!my-0 text-xs text-[#506763]">
              Grant <strong>1 University credit</strong> to any engaging learner
              for each unique piece of engagement (assignments, teach-backs,
              reviews, lessons, discussions). Each unique piece can only be
              credited once.
            </p>

            {loaded && candidates.filter((c) => !c.alreadyGranted).length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#39504d]">
                  Recent uncredited engagements
                </div>
                {candidates
                  .filter((c) => !c.alreadyGranted)
                  .slice(0, 6)
                  .map((c) => (
                    <div
                      key={`${c.recipientEmail}-${c.engagementKind}-${c.engagementRefId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#d9ded6] bg-[#faf9f4] p-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#172f31]">
                          {c.recipientName}
                        </div>
                        <div className="text-[#506763]">{c.summary}</div>
                      </div>
                      <button
                        type="button"
                        className="btn compact pale"
                        disabled={busy}
                        onClick={() =>
                          void grantCredit({
                            recipientEmail: c.recipientEmail,
                            engagementKind: c.engagementKind,
                            engagementRefId: c.engagementRefId,
                            courseId: c.courseId,
                            summary: c.summary,
                          })
                        }
                      >
                        +1 credit
                      </button>
                    </div>
                  ))}
              </div>
            )}

            <form onSubmit={submitCustomEngagement} className="space-y-2">
              <div className="text-xs font-semibold text-[#39504d]">
                Or grant for a specific unique engagement
              </div>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="Engaging user email"
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={engagementKind}
                  onChange={(e) =>
                    setEngagementKind(e.target.value as EngagementCreditKind)
                  }
                >
                  {ENGAGEMENT_CREDIT_KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={engagementRefId}
                  onChange={(e) => setEngagementRefId(e.target.value)}
                  placeholder="Unique engagement ID (e.g. workshop-01)"
                />
              </div>
              {uni.courses.length > 0 && (
                <select
                  value={engagementCourseId}
                  onChange={(e) => setEngagementCourseId(e.target.value)}
                >
                  <option value="">Any course (university-wide)</option>
                  {uni.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                maxLength={240}
                value={engagementSummary}
                onChange={(e) => setEngagementSummary(e.target.value)}
                placeholder="Short note (optional)"
              />
              <button type="submit" className="btn compact pale" disabled={busy}>
                Grant 1 University credit
              </button>
            </form>

            {grants.length > 0 && (
              <div className="text-xs text-[#506763]">
                {grants.length} engagement{" "}
                {grants.length === 1 ? "credit" : "credits"} granted by this
                university so far.
              </div>
            )}
          </div>
        )}

        <div className="space-y-2 border-t border-[#d9ded6] pt-3">
          <div className="kicker">
            <Receipt size={13} aria-hidden="true" />{" "}
            {uni.editor
              ? "Record external course payment"
              : "Record external payment to this university"}
          </div>
          <p className="!my-0 text-xs text-[#506763]">
            AU$1 = 1 University credit. Requires a unique external payment
            reference and confirmation from both university and buyer.
          </p>
          <form onSubmit={submitMonetary} className="space-y-2">
            {uni.courses.length > 0 && (
              <select
                value={txCourseId}
                onChange={(e) => handleCourseSelect(e.target.value)}
              >
                <option value="">General university payment</option>
                {uni.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.listingType === "paid" && c.priceCents
                      ? ` (${formatMoneyFromCents(c.priceCents, c.priceCurrency || "USD")})`
                      : ""}
                  </option>
                ))}
              </select>
            )}
            {uni.editor && (
              <input
                type="email"
                required
                value={txBuyerEmail}
                onChange={(e) => setTxBuyerEmail(e.target.value)}
                placeholder="Student / buyer email"
              />
            )}
            <div className="grid gap-2 sm:grid-cols-2">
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
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                placeholder="Unique external ref (e.g. PayPal ID)"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={txCurrency}
                onChange={(e) => handleCurrencySelect(e.target.value)}
              >
                {currencyCodes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="Amount"
              />
              <input
                type="number"
                step="0.0001"
                min="0.000001"
                disabled={txCurrency === "AUD"}
                value={txCurrency === "AUD" ? "1" : txFxRate}
                onChange={(e) => setTxFxRate(e.target.value)}
                title="FX rate to AUD"
              />
            </div>
            <input
              type="text"
              maxLength={500}
              value={txReceiptNote}
              onChange={(e) => setTxReceiptNote(e.target.value)}
              placeholder="Receipt note (optional)"
            />
            <div className="text-xs text-[#164a43]">
              Recognises <strong>{formatCreditsLabel(previewCreditsCents)}</strong>{" "}
              once both sides confirm.
            </div>
            <button
              type="submit"
              className="btn compact"
              disabled={busy || previewCreditsCents <= 0}
            >
              {uni.editor ? "Record payment" : "Submit payment for confirmation"}
            </button>
          </form>
        </div>
      </div>
    </details>
  );
}
