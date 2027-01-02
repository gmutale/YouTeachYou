"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Landmark, AlertTriangle } from "lucide-react";
import { formatMoneyFromCents } from "@/lib/creditsShared";
import type { StripeConnectPaymentRecord } from "@/lib/types";

interface ConnectStatus {
  connected: boolean;
  accountId?: string;
  cardPaymentsStatus: string;
  ready: boolean;
  requirementsCount: number;
  requirementsSummary?: string;
  payments: StripeConnectPaymentRecord[];
}

export function StripeConnectPanel({
  initialConnected,
  initialAccountId,
  initialCardPaymentsStatus,
  initialRequirementsCount,
  initialRequirementsSummary,
  initialPayments,
  stripeConfigured,
}: {
  initialConnected: boolean;
  initialAccountId?: string;
  initialCardPaymentsStatus: string;
  initialRequirementsCount: number;
  initialRequirementsSummary?: string;
  initialPayments: StripeConnectPaymentRecord[];
  stripeConfigured: boolean;
}) {
  const [status, setStatus] = useState<ConnectStatus>({
    connected: initialConnected,
    accountId: initialAccountId,
    cardPaymentsStatus: initialCardPaymentsStatus,
    ready: initialCardPaymentsStatus === "active",
    requirementsCount: initialRequirementsCount,
    requirementsSummary: initialRequirementsSummary,
    payments: initialPayments,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!stripeConfigured || !initialConnected) return;
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/connect/account");
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as ConnectStatus;
      if (!cancelled) setStatus(data);
    })();
    return () => {
      cancelled = true;
    };
  }, [stripeConfigured, initialConnected]);

  async function startOnboarding() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connect/onboarding-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error || "Could not start Stripe onboarding.");
        return;
      }
      window.location.href = data.url;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="kicker">
            <Landmark size={14} />
            Creator Payouts · Stripe Connect (Express v2)
          </div>
          <h2 className="mt-1">Direct-Charge Payout Account</h2>
        </div>
        {status.ready ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#b9d4c6] bg-[#edf6f1] px-3 py-1 text-xs font-semibold text-[#164a43]">
            <CheckCircle2 size={14} />
            Card payments active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ebd9b1] bg-[#fdf5f2] px-3 py-1 text-xs font-semibold text-[#8c3517]">
            <AlertTriangle size={14} />
            {status.connected
              ? `Status: ${status.cardPaymentsStatus}`
              : "Not connected"}
          </span>
        )}
      </div>

      <p className="text-sm text-[#506763]">
        Connect an Express payout account to accept direct card payments for
        your paid courses. You are the merchant of record; Stripe handles
        processing fees and eligible negative-balance protection, and the
        platform fee is deducted automatically.
      </p>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#e5c9bf] bg-[#fdf5f2] px-3 py-2 text-xs text-[#8c3517]"
        >
          {error}
        </div>
      )}

      {!stripeConfigured ? (
        <p className="text-xs text-[#506763]">
          Set sandbox <code>STRIPE_SECRET_KEY</code> (<code>sk_test_...</code>)
          and <code>NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY</code> in{" "}
          <code>.env.local</code> to enable Stripe Connect onboarding.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn compact"
            disabled={busy}
            onClick={() => void startOnboarding()}
          >
            <ExternalLink size={15} />
            {busy
              ? "Preparing Stripe…"
              : status.ready
                ? "Update Stripe onboarding"
                : status.connected
                  ? "Complete Stripe onboarding"
                  : "Connect with Stripe"}
          </button>
          {status.requirementsCount > 0 && (
            <span className="text-xs font-medium text-[#8c3517]">
              {status.requirementsCount} outstanding requirement(s)
              {status.requirementsSummary
                ? `: ${status.requirementsSummary}`
                : ""}
            </span>
          )}
        </div>
      )}

      {status.payments.length > 0 && (
        <div className="pt-3 border-t border-[#d9ded6] space-y-2">
          <div className="kicker">Recent Connect Payments</div>
          {status.payments.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#d9ded6] bg-[#faf9f4] px-3 py-2 text-xs"
            >
              <div>
                <strong>
                  {formatMoneyFromCents(p.amountCents, p.currency)}
                </strong>{" "}
                · {p.status} · Buyer: {p.buyerEmail}
                {p.lastError ? ` · Error: ${p.lastError}` : ""}
              </div>
              <div className="text-[#506763]">
                Platform fee:{" "}
                {formatMoneyFromCents(p.applicationFeeCents, p.currency)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
