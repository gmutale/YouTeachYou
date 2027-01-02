"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  RotateCcw,
  Settings2,
  XCircle,
} from "lucide-react";
import { ALL_PASS_KINDS, PASS_PRICE_CONFIG } from "@/lib/payments";
import type {
  AnyPassKind,
  PassPaymentRecord,
  PassPaymentStatus,
  PaymentGatewayId,
  PaymentGatewaySettings,
} from "@/lib/types";

export interface AdminGatewayStatusSummary {
  stripe: {
    configured: boolean;
    enabled: boolean;
    environment: "test" | "live";
    merchantAccountId: string;
  };
  flutterwave: {
    configured: boolean;
    enabled: boolean;
    environment: "test" | "live";
    webhookSecretConfigured: boolean;
    merchantAccountId: string;
  };
}

interface AdminPaymentGatewaysPanelProps {
  initialSettings: PaymentGatewaySettings;
  initialStatus: AdminGatewayStatusSummary;
  initialPayments: PassPaymentRecord[];
}

function formatPaymentAmount(payment: PassPaymentRecord): string {
  const code = (payment.currency || "USD").toUpperCase();
  const value =
    payment.amountMinor % 100 === 0
      ? String(payment.amountMinor / 100)
      : (payment.amountMinor / 100).toFixed(2);
  if (code === "USD") return `$${value}`;
  if (code === "AUD") return `AU$${value}`;
  return `${code} ${value}`;
}

export function AdminPaymentGatewaysPanel({
  initialSettings,
  initialStatus,
  initialPayments,
}: AdminPaymentGatewaysPanelProps) {
  const [settings, setSettings] =
    useState<PaymentGatewaySettings>(initialSettings);
  const [payments, setPayments] =
    useState<PassPaymentRecord[]>(initialPayments);
  const [stripeMerchant, setStripeMerchant] = useState(
    initialSettings.merchantAccounts?.stripe ||
      initialStatus.stripe.merchantAccountId ||
      "default",
  );
  const [flwMerchant, setFlwMerchant] = useState(
    initialSettings.merchantAccounts?.flutterwave ||
      initialStatus.flutterwave.merchantAccountId ||
      "default",
  );
  const [passOverrides, setPassOverrides] = useState<
    Partial<Record<AnyPassKind, PaymentGatewayId | "">>
  >(() => {
    const out: Partial<Record<AnyPassKind, PaymentGatewayId | "">> = {};
    for (const kind of ALL_PASS_KINDS) {
      out[kind] = initialSettings.passGatewayOverrides?.[kind] ?? "";
    }
    return out;
  });
  const [gatewayFilter, setGatewayFilter] = useState<"all" | PaymentGatewayId>(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<"all" | PassPaymentStatus>(
    "all",
  );
  const [busy, setBusy] = useState(false);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveGatewaySettings(nextPatch?: {
    stripeEnabled?: boolean;
    flutterwaveEnabled?: boolean;
  }) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const overridesPayload: Partial<
        Record<AnyPassKind, PaymentGatewayId | null>
      > = {};
      for (const kind of ALL_PASS_KINDS) {
        const val = passOverrides[kind];
        overridesPayload[kind] =
          val === "stripe" || val === "flutterwave" ? val : null;
      }

      const res = await fetch("/api/admin/payment-gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          stripeEnabled: nextPatch?.stripeEnabled ?? settings.stripeEnabled,
          flutterwaveEnabled:
            nextPatch?.flutterwaveEnabled ?? settings.flutterwaveEnabled,
          passGatewayOverrides: overridesPayload,
          merchantAccounts: {
            stripe: stripeMerchant.trim() || "default",
            flutterwave: flwMerchant.trim() || "default",
          },
        }),
      });
      const data = (await res.json()) as {
        settings?: PaymentGatewaySettings;
        payments?: PassPaymentRecord[];
        error?: string;
      };
      if (!res.ok || !data.settings) {
        setError(data.error || "Could not update payment gateway settings.");
        return;
      }
      setSettings(data.settings);
      if (data.payments) setPayments(data.payments);
      setNotice("Payment gateway settings saved.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRefund(paymentId: string) {
    setRefundingId(paymentId);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/payment-gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "refund",
          paymentId,
          reason: "Administrator refund",
        }),
      });
      const data = (await res.json()) as {
        payment?: PassPaymentRecord;
        error?: string;
      };
      if (!res.ok || !data.payment) {
        setError(data.error || "Refund failed.");
        return;
      }
      setPayments((prev) =>
        prev.map((p) => (p.id === paymentId ? data.payment! : p)),
      );
      setNotice(`Refund recorded for payment ${paymentId}.`);
    } finally {
      setRefundingId(null);
    }
  }

  async function handleSendReminders() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/payment-gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_renewal_reminders" }),
      });
      const data = (await res.json()) as {
        sent?: number;
        due?: unknown[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not run renewal reminders.");
        return;
      }
      setNotice(
        `Checked prepaid passes: ${data.due?.length ?? 0} due, ${data.sent ?? 0} reminder email(s) sent.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const visiblePayments = payments.filter((p) => {
    if (gatewayFilter !== "all" && p.gateway !== gatewayFilter) return false;
    if (statusFilter !== "all" && p.status !== statusFilter) return false;
    return true;
  });

  const succeededCount = payments.filter((p) => p.status === "succeeded").length;

  return (
    <section
      className="space-y-4"
      aria-labelledby="admin-payment-gateways-heading"
    >
      <div className="row between flow items-end">
        <div>
          <div className="kicker">Payment gateways &amp; unified ledger</div>
          <h2 id="admin-payment-gateways-heading">
            Stripe &amp; Flutterwave Settings
          </h2>
          <p className="text-sm opacity-85 !mb-0">
            Turn each gateway on or off, assign merchant account profiles or
            per-pass routing, and audit all pass payments in one table.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          className="btn compact pale"
          onClick={() => void handleSendReminders()}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Send due prepaid reminders
        </button>
      </div>

      {notice && (
        <div className="panel text-sm text-[#1F6F54]" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="panel text-sm text-[#8A1F11]" role="alert">
          {error}
        </div>
      )}

      {/* Gateway toggles & merchant accounts */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="panel space-y-3">
          <div className="row between items-start">
            <div className="row font-semibold">
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              <span>Stripe</span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                initialStatus.stripe.configured
                  ? "bg-[#edf6f1] text-[#1F6F54]"
                  : "bg-[#f0eee6] text-[#506763]"
              }`}
            >
              {initialStatus.stripe.configured
                ? `Configured (${initialStatus.stripe.environment})`
                : "Not configured"}
            </span>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={settings.stripeEnabled}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.checked;
                setSettings((prev) => ({ ...prev, stripeEnabled: next }));
                void saveGatewaySettings({ stripeEnabled: next });
              }}
            />
            <span>Enable Stripe at pass checkout</span>
          </label>
          <label className="block text-xs space-y-1">
            <span className="font-semibold">Merchant account profile</span>
            <input
              value={stripeMerchant}
              onChange={(e) => setStripeMerchant(e.target.value)}
              placeholder="default"
              className="w-full"
            />
          </label>
        </div>

        <div className="panel space-y-3">
          <div className="row between items-start">
            <div className="row font-semibold">
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              <span>Flutterwave (Cards &amp; Zambia Mobile Money)</span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                initialStatus.flutterwave.configured
                  ? "bg-[#edf6f1] text-[#1F6F54]"
                  : "bg-[#f0eee6] text-[#506763]"
              }`}
            >
              {initialStatus.flutterwave.configured
                ? `Configured (${initialStatus.flutterwave.environment})`
                : "Not configured"}
            </span>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={settings.flutterwaveEnabled}
              disabled={busy}
              onChange={(e) => {
                const next = e.target.checked;
                setSettings((prev) => ({ ...prev, flutterwaveEnabled: next }));
                void saveGatewaySettings({ flutterwaveEnabled: next });
              }}
            />
            <span>
              Enable Flutterwave at pass checkout (MTN MoMo, Airtel Money,
              Zamtel Kwacha, ZMW/USD/AUD cards)
            </span>
          </label>
          <div className="text-xs opacity-80">
            Webhook secret (<code>FLW_SECRET_HASH</code>):{" "}
            <strong>
              {initialStatus.flutterwave.webhookSecretConfigured
                ? "Configured"
                : "Not set"}
            </strong>
          </div>
          <label className="block text-xs space-y-1">
            <span className="font-semibold">
              Merchant account profile (e.g. default or zm-company)
            </span>
            <input
              value={flwMerchant}
              onChange={(e) => setFlwMerchant(e.target.value)}
              placeholder="default"
              className="w-full"
            />
          </label>
        </div>
      </div>

      {/* Per-pass gateway routing */}
      <div className="panel space-y-3">
        <div className="row between flow">
          <div>
            <div className="kicker">Per-pass gateway routing</div>
            <p className="text-xs opacity-80 !mb-0">
              Leave on Automatic to let buyers pick from all enabled gateways,
              or pin a pass to a specific gateway for gradual migration.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className="btn compact"
            onClick={() => void saveGatewaySettings()}
          >
            Save routing &amp; merchant profiles
          </button>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {ALL_PASS_KINDS.map((kind) => (
            <label key={kind} className="text-xs space-y-1 block">
              <span className="font-semibold block">
                {PASS_PRICE_CONFIG[kind].name}
              </span>
              <select
                value={passOverrides[kind] ?? ""}
                onChange={(e) =>
                  setPassOverrides((prev) => ({
                    ...prev,
                    [kind]: e.target.value as PaymentGatewayId | "",
                  }))
                }
                className="w-full"
              >
                <option value="">Automatic (buyer choice)</option>
                <option value="stripe">Prefer Stripe</option>
                <option value="flutterwave">Prefer Flutterwave</option>
              </select>
            </label>
          ))}
        </div>
      </div>

      {/* Unified pass payments table */}
      <div className="panel space-y-3">
        <div className="row between flow items-center">
          <div>
            <div className="kicker">
              Unified pass payment records ({payments.length} total ·{" "}
              {succeededCount} succeeded)
            </div>
            <p className="text-xs opacity-80 !mb-0">
              Every Stripe and Flutterwave payment stored in one table for
              reconciliation and entity migration reporting.
            </p>
          </div>
          <div className="row flow text-xs">
            <select
              aria-label="Filter payments by gateway"
              value={gatewayFilter}
              onChange={(e) =>
                setGatewayFilter(e.target.value as "all" | PaymentGatewayId)
              }
            >
              <option value="all">All gateways</option>
              <option value="stripe">Stripe</option>
              <option value="flutterwave">Flutterwave</option>
            </select>
            <select
              aria-label="Filter payments by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | PassPaymentStatus)
              }
            >
              <option value="all">All statuses</option>
              <option value="succeeded">Succeeded</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>

        {visiblePayments.length === 0 ? (
          <p className="text-xs opacity-80 !mb-0">
            No gateway pass payments recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-left opacity-75">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Account</th>
                  <th className="py-2 pr-3">Pass</th>
                  <th className="py-2 pr-3">Gateway / Merchant</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {visiblePayments.slice(0, 50).map((p) => (
                  <tr
                    key={p.id}
                    className="border-b border-[var(--line)]/60 align-top"
                  >
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {p.createdAt.slice(0, 10)}
                    </td>
                    <td className="py-2 pr-3">{p.accountEmail}</td>
                    <td className="py-2 pr-3 capitalize">
                      {p.pass} ({p.plan})
                      <div className="opacity-70">{p.billingMode}</div>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="capitalize font-semibold">
                        {p.gateway}
                      </span>{" "}
                      · <code>{p.merchantAccountId}</code>
                      <div className="opacity-70">{p.paymentMethod}</div>
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap font-semibold">
                      {formatPaymentAmount(p)}
                    </td>
                    <td className="py-2 pr-3">
                      <code className="break-all">{p.gatewayRef}</code>
                      {p.gatewayTransactionId &&
                        p.gatewayTransactionId !== p.gatewayRef && (
                          <div className="opacity-70">
                            tx: <code>{p.gatewayTransactionId}</code>
                          </div>
                        )}
                      {p.failureReason && (
                        <div className="text-[#8A1F11]">{p.failureReason}</div>
                      )}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                          p.status === "succeeded"
                            ? "bg-[#edf6f1] text-[#1F6F54]"
                            : p.status === "failed"
                              ? "bg-[#fdf3ef] text-[#8A1F11]"
                              : p.status === "refunded"
                                ? "bg-[#eef1f8] text-[#2c4678]"
                                : "bg-[#fff4e5] text-[#8c3517]"
                        }`}
                      >
                        {p.status === "succeeded" ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : p.status === "failed" ? (
                          <XCircle className="h-3 w-3" aria-hidden="true" />
                        ) : p.status === "refunded" ? (
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Clock className="h-3 w-3" aria-hidden="true" />
                        )}
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {p.status === "succeeded" && (
                        <button
                          type="button"
                          disabled={refundingId === p.id}
                          className="btn compact pale"
                          onClick={() => void handleRefund(p.id)}
                        >
                          {refundingId === p.id ? "Refunding…" : "Refund"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
