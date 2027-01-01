"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeftRight, Coins, Globe2, Plus } from "lucide-react";
import type { UserCreditSummary } from "@/lib/credits";
import {
  CREDIT_SWAP_CATEGORIES,
  formatCreditNumber,
  formatCreditsLabel,
  formatMoneyFromCents,
  passKindForSwapCategory,
  providerLabel,
  swapCategoryLabel,
} from "@/lib/creditsShared";
import type {
  CreditFxRate,
  CreditSwapCategory,
  CreditSwapOffer,
  CreditSwapRequest,
  MonetaryTransaction,
  SystemSettings,
} from "@/lib/types";

interface AdminCreditsPanelProps {
  initialUserSummaries: UserCreditSummary[];
  initialFxRates: Record<string, CreditFxRate>;
  initialSystemSettings?: SystemSettings;
  initialOffers: CreditSwapOffer[];
  initialSwapRequests: CreditSwapRequest[];
  initialMonetary: MonetaryTransaction[];
  universities?: Array<{ id: string; name: string; ownerEmail: string }>;
}

export function AdminCreditsPanel({
  initialUserSummaries,
  initialFxRates,
  initialSystemSettings,
  initialOffers,
  initialSwapRequests,
  initialMonetary,
  universities = [],
}: AdminCreditsPanelProps) {
  const router = useRouter();
  const [summaries, setSummaries] =
    useState<UserCreditSummary[]>(initialUserSummaries);
  const [fxRates, setFxRates] =
    useState<Record<string, CreditFxRate>>(initialFxRates);
  const [offers, setOffers] = useState<CreditSwapOffer[]>(initialOffers);
  const [swapRequests, setSwapRequests] =
    useState<CreditSwapRequest[]>(initialSwapRequests);
  const [monetary, setMonetary] =
    useState<MonetaryTransaction[]>(initialMonetary);
  const [platformSharePercent, setPlatformSharePercent] = useState<string>(
    String(initialSystemSettings?.platformSharePercent ?? 20),
  );
  const [minAdminScores, setMinAdminScores] = useState<string>(
    String(initialSystemSettings?.minAdminScoresForContentRequest ?? 1),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New swap offer form
  const [offerTitle, setOfferTitle] = useState("");
  const [offerDesc, setOfferDesc] = useState("");
  const [offerCategory, setOfferCategory] = useState<CreditSwapCategory>("cash");
  const [offerCredits, setOfferCredits] = useState("50");
  const [offerVariable, setOfferVariable] = useState(true);
  const [offerPayoutDesc, setOfferPayoutDesc] = useState(
    "AU$1.00 bank transfer or PayPal per credit",
  );

  // Settlement fields per swap request
  const [settleRefs, setSettleRefs] = useState<Record<string, string>>({});
  const [settleNotes, setSettleNotes] = useState<Record<string, string>>({});

  // Direct admin swap form
  const [directUserEmail, setDirectUserEmail] = useState(
    initialUserSummaries.find((u) => u.availableCents > 0)?.email ?? "",
  );
  const [directCredits, setDirectCredits] = useState("10");
  const [directCategory, setDirectCategory] =
    useState<CreditSwapCategory>("cash");
  const [directTitle, setDirectTitle] = useState("Cash payout swap");
  const [directRef, setDirectRef] = useState("");
  const [directNote, setDirectNote] = useState("");
  const [directActivatePass, setDirectActivatePass] = useState(false);
  const [directUniversityId, setDirectUniversityId] = useState(
    universities[0]?.id ?? "",
  );

  // FX rate form
  const [fxCurrency, setFxCurrency] = useState("USD");
  const [fxRateVal, setFxRateVal] = useState(
    String(initialFxRates.USD?.rateToAud ?? 1.54),
  );

  async function refresh() {
    const res = await fetch("/api/admin/credits");
    if (!res.ok) return;
    const data = (await res.json()) as {
      userSummaries: UserCreditSummary[];
      fxRates: Record<string, CreditFxRate>;
      offers: CreditSwapOffer[];
      swapRequests: CreditSwapRequest[];
      monetaryTransactions: MonetaryTransaction[];
    };
    setSummaries(data.userSummaries);
    setFxRates(data.fxRates);
    setOffers(data.offers);
    setSwapRequests(data.swapRequests);
    setMonetary(data.monetaryTransactions);
    router.refresh();
  }

  async function callAdmin(payload: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Action failed.");
        return false;
      }
      setNotice(okMessage);
      await refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  const openRequests = swapRequests.filter((r) => r.status === "requested");
  const totalCirculatingCents = summaries.reduce(
    (acc, u) => acc + u.balanceCents,
    0,
  );

  return (
    <section className="panel space-y-6">
      <div className="row between flow">
        <div>
          <div className="kicker">
            <Coins size={15} aria-hidden="true" /> Platform owner — University credits &amp; swaps
          </div>
          <h2 className="mt-1">University credits administration</h2>
          <p className="!mb-0">
            Offer swaps for hard cash, services, or Publisher Passes, settle
            user swap requests, execute direct swaps, and maintain AUD FX rates.
          </p>
        </div>
        <div className="rounded-lg border border-[#c8d8ce] bg-[#edf5f0] px-4 py-3 text-right">
          <div className="text-xs uppercase tracking-wide text-[#3b5d56]">
            Total circulating balance
          </div>
          <div className="text-xl font-bold text-[#164a43]">
            {formatCreditsLabel(totalCirculatingCents)}
          </div>
          <div className="text-xs text-[#506763]">
            {formatMoneyFromCents(totalCirculatingCents, "AUD")} equivalent
          </div>
        </div>
      </div>

      {notice && (
        <div
          className="rounded-lg border border-[#b7d6c5] bg-[#edf6f1] p-3 text-sm text-[#164a43]"
          role="status"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          className="rounded-lg border border-[#e4b9b0] bg-[#fdf1ee] p-3 text-sm text-[#8b2c1a]"
          role="alert"
        >
          <strong>Error:</strong> {error}
        </div>
      )}

      {/* Open swap requests */}
      <div className="space-y-3 border-t border-[#d9ded6] pt-4">
        <h3 className="!mt-0">
          Open swap requests ({openRequests.length})
        </h3>
        {openRequests.length === 0 ? (
          <p className="text-sm !my-0">No pending user swap requests.</p>
        ) : (
          <div className="space-y-3">
            {openRequests.map((req) => (
              <div
                key={req.id}
                className="rounded-lg border border-[#e3d2ab] bg-[#fdf8ed] p-4 space-y-2 text-sm"
              >
                <div className="row between flow">
                  <div>
                    <strong>{req.userName}</strong> ({req.userEmail}) →{" "}
                    <strong>{req.offerTitle}</strong> (
                    {swapCategoryLabel(req.category)})
                  </div>
                  <div className="font-bold text-[#164a43]">
                    {formatCreditsLabel(req.creditsCents)} (
                    {formatMoneyFromCents(req.audEquivalentCents, "AUD")})
                  </div>
                </div>
                {req.universityName && (
                  <div className="text-xs text-[#39504d]">
                    Target university: <strong>{req.universityName}</strong>
                  </div>
                )}
                {req.payoutDetails && (
                  <div className="text-xs text-[#39504d]">
                    User payout details: <strong>{req.payoutDetails}</strong>
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={settleRefs[req.id] ?? ""}
                    onChange={(e) =>
                      setSettleRefs((prev) => ({
                        ...prev,
                        [req.id]: e.target.value,
                      }))
                    }
                    placeholder="Settlement reference (e.g. Bank/PayPal payout ID)"
                  />
                  <input
                    type="text"
                    value={settleNotes[req.id] ?? ""}
                    onChange={(e) =>
                      setSettleNotes((prev) => ({
                        ...prev,
                        [req.id]: e.target.value,
                      }))
                    }
                    placeholder="Admin note (optional)"
                  />
                </div>
                <div className="row flow">
                  <button
                    type="button"
                    className="btn compact"
                    disabled={busy}
                    onClick={() =>
                      void callAdmin(
                        {
                          action: "settleSwap",
                          swapId: req.id,
                          settlementReference: settleRefs[req.id] || undefined,
                          adminNote: settleNotes[req.id] || undefined,
                          activatePass:
                            passKindForSwapCategory(req.category) ?? undefined,
                          ...(req.universityId
                            ? { universityId: req.universityId }
                            : {}),
                        },
                        `Settled swap for ${req.userEmail} (${formatCreditsLabel(req.creditsCents)}).`,
                      )
                    }
                  >
                    Settle &amp; deduct credits
                  </button>
                  <button
                    type="button"
                    className="btn compact pale"
                    disabled={busy}
                    onClick={() =>
                      void callAdmin(
                        {
                          action: "rejectSwap",
                          swapId: req.id,
                          adminNote: settleNotes[req.id] || undefined,
                        },
                        `Rejected swap request from ${req.userEmail} and released reserved credits.`,
                      )
                    }
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Direct platform-owner swap */}
      <details className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3">
        <summary className="font-semibold">
          System settings · Platform revenue share &amp; assessment
        </summary>
        <form
          className="space-y-3 pt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAdmin(
              {
                action: "updateSystemSettings",
                platformSharePercent: Number(platformSharePercent),
                minAdminScoresForContentRequest: Number(minAdminScores),
              },
              `System settings saved (${platformSharePercent}% platform share, min ${minAdminScores} admin score(s) to award Content Creation Requests).`,
            );
            if (ok) {
              router.refresh();
            }
          }}
        >
          <p className="text-xs text-[#506763] !m-0">
            For paid content where payment goes to the user or university (not
            platform passes), this percentage goes to the platform and the
            remainder goes to the user/university.
          </p>
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-xs font-semibold">
              Platform share (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                required
                value={platformSharePercent}
                onChange={(e) => setPlatformSharePercent(e.target.value)}
                className="mt-1 w-32"
              />
            </label>
            <label className="text-xs font-semibold">
              Min admin scores to award Content Creation Request
              <input
                type="number"
                min="1"
                max="50"
                step="1"
                required
                value={minAdminScores}
                onChange={(e) => setMinAdminScores(e.target.value)}
                className="mt-1 w-32"
              />
            </label>
            <button type="submit" className="btn compact" disabled={busy}>
              Save system settings
            </button>
          </div>
        </form>
      </details>

      {/* Direct platform-owner swap */}
      <details className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3">
        <summary className="font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeftRight size={15} aria-hidden="true" />
            Execute a direct swap against a user&apos;s balance
          </span>
        </summary>
        <form
          className="space-y-3 pt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAdmin(
              {
                action: "directSwap",
                userEmail: directUserEmail,
                creditsAmount: directCredits,
                category: directCategory,
                offerTitle: directTitle,
                settlementReference: directRef || undefined,
                adminNote: directNote || undefined,
                activatePass:
                  passKindForSwapCategory(directCategory) ??
                  (directActivatePass ? "publishing" : undefined),
                ...(directCategory === "branding-pass" && directUniversityId
                  ? { universityId: directUniversityId }
                  : {}),
              },
              `Direct swap settled for ${directUserEmail}.`,
            );
            if (ok) {
              setDirectRef("");
              setDirectNote("");
            }
          }}
        >
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#506763]">
                User email
              </span>
              <input
                type="email"
                required
                value={directUserEmail}
                onChange={(e) => setDirectUserEmail(e.target.value)}
                placeholder="user@example.org"
                list="credit-user-emails"
              />
              <datalist id="credit-user-emails">
                {summaries.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.name} ({formatCreditNumber(u.availableCents)} available)
                  </option>
                ))}
              </datalist>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#506763]">
                Credits to swap (AU$1 = 1 credit)
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={directCredits}
                onChange={(e) => setDirectCredits(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#506763]">
                Category
              </span>
              <select
                value={directCategory}
                onChange={(e) =>
                  setDirectCategory(e.target.value as CreditSwapCategory)
                }
              >
                {CREDIT_SWAP_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              required
              value={directTitle}
              onChange={(e) => setDirectTitle(e.target.value)}
              placeholder="What is being swapped (e.g. AU$50 cash payout)"
            />
            <input
              type="text"
              value={directRef}
              onChange={(e) => setDirectRef(e.target.value)}
              placeholder="Settlement ref (e.g. PAYID-7712)"
            />
            <input
              type="text"
              value={directNote}
              onChange={(e) => setDirectNote(e.target.value)}
              placeholder="Note (optional)"
            />
          </div>
          {directCategory === "branding-pass" && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#506763]">
                University to receive Branding Pass
              </span>
              <select
                required
                value={directUniversityId}
                onChange={(e) => setDirectUniversityId(e.target.value)}
              >
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.ownerEmail})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={
                directActivatePass ||
                passKindForSwapCategory(directCategory) !== null
              }
              onChange={(e) => setDirectActivatePass(e.target.checked)}
            />
            Also activate pass for this user (selected pass category activates
            automatically)
          </label>
          <div>
            <button type="submit" className="btn compact" disabled={busy}>
              Settle direct swap
            </button>
          </div>
        </form>
      </details>

      {/* Swap offers management */}
      <div className="space-y-3 border-t border-[#d9ded6] pt-4">
        <h3 className="!mt-0">Published swap offers ({offers.length})</h3>
        <form
          className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAdmin(
              {
                action: "createOffer",
                title: offerTitle,
                description: offerDesc,
                category: offerCategory,
                creditsRequired: offerCredits,
                variableAmount: offerVariable,
                payoutDescription: offerPayoutDesc,
              },
              `Published swap offer "${offerTitle}".`,
            );
            if (ok) {
              setOfferTitle("");
              setOfferDesc("");
            }
          }}
        >
          <div className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
            <Plus size={13} className="inline" /> Create new swap offer
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              required
              value={offerTitle}
              onChange={(e) => setOfferTitle(e.target.value)}
              placeholder="Offer title (e.g. Hard cash payout in AUD)"
            />
            <select
              value={offerCategory}
              onChange={(e) =>
                setOfferCategory(e.target.value as CreditSwapCategory)
              }
            >
              {CREDIT_SWAP_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="1"
              min="1"
              required
              value={offerCredits}
              onChange={(e) => setOfferCredits(e.target.value)}
              placeholder="Credits required (or min)"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={offerDesc}
              onChange={(e) => setOfferDesc(e.target.value)}
              placeholder="Description & eligibility terms"
            />
            <input
              type="text"
              value={offerPayoutDesc}
              onChange={(e) => setOfferPayoutDesc(e.target.value)}
              placeholder="Payout / service delivered"
            />
          </div>
          <div className="row between flow">
            {directCategory === "branding-pass" && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#506763]">
                University to receive Branding Pass
              </span>
              <select
                required
                value={directUniversityId}
                onChange={(e) => setDirectUniversityId(e.target.value)}
              >
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.ownerEmail})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="inline-flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={offerVariable}
                onChange={(e) => setOfferVariable(e.target.checked)}
              />
              Allow user to choose any amount ≥ minimum credits
            </label>
            <button type="submit" className="btn compact" disabled={busy}>
              Publish swap offer
            </button>
          </div>
        </form>

        {offers.length > 0 && (
          <div className="space-y-2">
            {offers.map((offer) => (
              <div
                key={offer.id}
                className="row between flow rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 text-sm"
              >
                <div>
                  <strong>{offer.title}</strong> ·{" "}
                  {swapCategoryLabel(offer.category)} ·{" "}
                  {offer.variableAmount ? "Min " : ""}
                  {formatCreditsLabel(offer.creditsRequiredCents)} ·{" "}
                  <span className="text-xs text-[#506763]">
                    {offer.active ? "Active" : "Paused"}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn compact pale"
                  disabled={busy}
                  onClick={() =>
                    void callAdmin(
                      {
                        action: "updateOffer",
                        offerId: offer.id,
                        active: !offer.active,
                      },
                      offer.active
                        ? `Paused "${offer.title}".`
                        : `Reactivated "${offer.title}".`,
                    )
                  }
                >
                  {offer.active ? "Pause offer" : "Activate offer"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* FX Rates to AUD */}
      <details className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3">
        <summary className="font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <Globe2 size={15} aria-hidden="true" />
            Exchange rates to AUD (AU$1 = 1 University credit)
          </span>
        </summary>
        <form
          className="row flow pt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            await callAdmin(
              {
                action: "upsertFxRate",
                currency: fxCurrency,
                rateToAud: Number(fxRateVal),
              },
              `Updated ${fxCurrency.toUpperCase()} → AUD rate to ${fxRateVal}.`,
            );
          }}
        >
          <input
            type="text"
            maxLength={3}
            required
            value={fxCurrency}
            onChange={(e) => setFxCurrency(e.target.value.toUpperCase())}
            placeholder="USD"
            className="w-24"
          />
          <input
            type="number"
            step="0.0001"
            min="0.000001"
            required
            value={fxRateVal}
            onChange={(e) => setFxRateVal(e.target.value)}
            placeholder="AUD per 1 unit"
            className="w-40"
          />
          <button type="submit" className="btn compact pale" disabled={busy}>
            Save FX rate
          </button>
        </form>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          {Object.values(fxRates)
            .sort((a, b) => a.currency.localeCompare(b.currency))
            .map((r) => (
              <span
                key={r.currency}
                className="rounded border border-[#d9ded6] bg-white px-2 py-1"
              >
                1 <strong>{r.currency}</strong> = {r.rateToAud} AUD
              </span>
            ))}
        </div>
      </details>

      {/* User balances & recent monetary transactions */}
      <details className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3">
        <summary className="font-semibold">
          User credit balances ({summaries.length}) &amp; monetary transactions ({monetary.length})
        </summary>
        <div className="space-y-2 pt-2 text-xs">
          {summaries.map((u) => (
            <div
              key={u.email}
              className="row between flow border-b border-[#e5e9e2] pb-1.5"
            >
              <div>
                <strong>{u.name}</strong> ({u.email})
              </div>
              <div>
                <strong>{formatCreditsLabel(u.balanceCents)}</strong>{" "}
                <span className="text-[#506763]">
                  (avail: {formatCreditNumber(u.availableCents)} · eng:{" "}
                  {formatCreditNumber(u.engagementEarnedCents)} · paid:{" "}
                  {formatCreditNumber(u.monetaryEarnedCents)} · swapped:{" "}
                  {formatCreditNumber(u.swappedCents)})
                </span>
              </div>
            </div>
          ))}
        </div>
        {monetary.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[#d9ded6] text-xs">
            <div className="font-semibold text-[#39504d]">
              Monetary transactions
            </div>
            {monetary.slice(0, 20).map((tx) => (
              <div
                key={tx.id}
                className="row between flow border-b border-[#e5e9e2] pb-1"
              >
                <div>
                  <strong>{tx.universityName}</strong> · {providerLabel(tx.provider)}{" "}
                  <code>{tx.externalReference}</code> · Seller: {tx.sellerEmail} ·
                  Buyer: {tx.buyerEmail}
                </div>
                <div>
                  <strong>{formatCreditsLabel(tx.creditsCents)}</strong> (
                  {tx.status})
                </div>
              </div>
            ))}
          </div>
        )}
      </details>
    </section>
  );
}
