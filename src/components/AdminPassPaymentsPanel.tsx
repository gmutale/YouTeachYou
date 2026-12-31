"use client";

import { useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { PassEmblem } from "./PassBadge";
import type { ManualPassPaymentRequest } from "@/lib/types";

interface AdminPassPaymentsPanelProps {
  initialRequests: ManualPassPaymentRequest[];
}

const METHOD_LABELS: Record<ManualPassPaymentRequest["method"], string> = {
  paypal: "PayPal",
  "bank-transfer": "Bank Transfer / Wise",
  "mobile-money": "Mobile Money",
};

function formatUsdCents(cents: number): string {
  const whole = cents % 100 === 0;
  return whole ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

export function AdminPassPaymentsPanel({
  initialRequests,
}: AdminPassPaymentsPanelProps) {
  const [requests, setRequests] =
    useState<ManualPassPaymentRequest[]>(initialRequests);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingCount = requests.filter((r) => r.status === "pending").length;

  async function decide(requestId: string, decision: "approve" | "reject") {
    setBusyId(requestId);
    setError(null);
    try {
      const res = await fetch("/api/admin/pass-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, decision }),
      });
      const data = (await res.json()) as {
        request?: ManualPassPaymentRequest;
        error?: string;
      };
      if (!res.ok || !data.request) {
        setError(data.error || "Could not update payment request.");
        return;
      }
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? data.request! : r)),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      className="space-y-4"
      aria-labelledby="admin-manual-payments-heading"
    >
      <div>
        <div className="kicker">
          Manual pass payments ({pendingCount} pending)
        </div>
        <h2 id="admin-manual-payments-heading">
          PayPal, Bank Transfer &amp; Mobile Money references
        </h2>
        <p className="text-sm opacity-85">
          Verify submitted transaction references and approve to activate the
          pass immediately, or reject if unconfirmed.
        </p>
      </div>

      {error && (
        <div className="panel text-sm text-[#8A1F11]" role="alert">
          {error}
        </div>
      )}

      {requests.length === 0 ? (
        <div className="panel text-sm">
          No manual pass payment references submitted yet.
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-1 md:grid-cols-2">
          {requests.map((req) => (
            <article key={req.id} className="panel space-y-2.5 text-xs">
              <div className="row between items-start gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <PassEmblem kind={req.pass} size="sm" />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm capitalize">
                      {req.pass} Pass · {req.plan} ({formatUsdCents(req.amountCents)})
                    </div>
                    <div className="opacity-75 truncate">
                      {req.buyerName} ({req.buyerEmail})
                    </div>
                    {req.universityName && (
                      <div className="opacity-85 font-medium">
                        University: {req.universityName}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold whitespace-nowrap ${
                    req.status === "approved"
                      ? "bg-[#edf6f1] text-[#1F6F54]"
                      : req.status === "rejected"
                        ? "bg-[#fdf3ef] text-[#8A1F11]"
                        : "bg-[#fff4e5] text-[#8c3517]"
                  }`}
                >
                  {req.status === "approved" ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : req.status === "rejected" ? (
                    <XCircle className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Clock className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{req.status}</span>
                </span>
              </div>

              <div className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-2.5 space-y-1">
                <div>
                  Method: <strong>{METHOD_LABELS[req.method]}</strong>
                </div>
                <div>
                  Reference: <code>{req.reference}</code>
                </div>
                {req.payerNote && (
                  <div className="opacity-80">Note: {req.payerNote}</div>
                )}
              </div>

              {req.status === "pending" && (
                <div className="row flow">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    className="btn compact"
                    onClick={() => void decide(req.id, "approve")}
                  >
                    Approve &amp; activate pass
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    className="btn compact pale"
                    onClick={() => void decide(req.id, "reject")}
                  >
                    Reject
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
