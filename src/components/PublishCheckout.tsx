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
import { PUBLISHER_PLANS } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PaymentMethod } from "@/lib/types";

interface PublishCheckoutProps {
  user: SessionUser;
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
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

export function PublishCheckout({
  user,
  stripeLive,
  justPaid,
  canceled,
}: PublishCheckoutProps) {
  const [plan, setPlan] = useState<"monthly" | "annual">("monthly");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [paid, setPaid] = useState(user.publishingPaid || justPaid);
  const [ngoStatus, setNgoStatus] = useState(user.ngoStatus ?? "none");
  const [orgName, setOrgName] = useState("");
  const [proof, setProof] = useState<{ url: string; name: string } | null>(null);
  const [donationDismissed, setDonationDismissed] = useState(() => {
    if (!user.donationPromptDismissedAt) return false;
    const ms = Date.parse(user.donationPromptDismissedAt);
    // Re-show occasionally (after 30 days)
    return !Number.isNaN(ms) && Date.now() - ms < 30 * 24 * 60 * 60 * 1000;
  });
  const [donationDollars, setDonationDollars] = useState(10);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    canceled ? "Checkout canceled. No charge was made." : null,
  );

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
      setMessage(
        "Submitted your not-for-profit proof. An administrator will review it alongside your creator vetting.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckout() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, method }),
      });
      const data = (await res.json()) as {
        url?: string;
        paid?: boolean;
        sandbox?: boolean;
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
        setPaid(true);
        setMessage(
          data.sandbox
            ? "Sandbox Publisher Pass activated (configure STRIPE_SECRET_KEY in .env.local for live charges)."
            : "Publisher Pass activated.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="space-y-2">
        <div className="kicker">Publisher Pass</div>
        <h1>Pay to publish your university</h1>
        <p className="text-sm opacity-85">
          Private universities and personal study are free forever. Publishing a
          university for others requires a Publisher Pass to fund active
          administration, vetting, and oversight. See our{" "}
          <Link href="/guidelines" className="underline">
            platform guidelines
          </Link>
          .
        </p>
      </section>

      {/* Status Checklist */}
      <section className="panel grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <div className="kicker">Step 1 · Administration</div>
          <div className="row font-semibold">
            {user.creatorStatus === "approved" ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#1F6F54]" />
                <span>Approved by administrator</span>
              </>
            ) : (
              <>
                <Clock className="h-4 w-4 text-[#D94E28]" />
                <span>
                  {user.creatorStatus === "suspended"
                    ? "Account suspended"
                    : "Pending administrator vetting"}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="kicker">Step 2 · Oversight Fee</div>
          <div className="row font-semibold">
            {paid ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#1F6F54]" />
                <span>Publisher Pass active</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4 text-[#D94E28]" />
                <span>Payment required to publish</span>
              </>
            )}
          </div>
        </div>
      </section>

      {message && (
        <div className="panel" role="status">
          {message}
        </div>
      )}

      {paid ? (
        <div className="space-y-4">
          <section className="panel space-y-3">
            <h2>
              {user.publisherPlan === "ngo-free"
                ? "Your free NGO Publisher Pass is active"
                : "Your Publisher Pass is active"}
            </h2>
            <p className="text-sm opacity-85">
              {user.creatorStatus === "approved"
                ? "You are vetted and approved — you can publish universities, invite learners, and collaborate openly with no ongoing fees."
                : "Your pass is recorded. Once an administrator approves your account, you can publish your university for others."}
            </p>
            <Link className="btn compact" href="/university">
              Go to My university
            </Link>
          </section>

          {user.publisherPlan === "ngo-free" &&
            stripeLive &&
            !donationDismissed && (
              <section className="panel space-y-2">
                <div className="row between">
                  <div className="row text-sm font-semibold">
                    <Heart className="h-4 w-4 text-[#D94E28]" />
                    Optional community support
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
                    Dismiss
                  </button>
                </div>
                <p className="text-xs opacity-85">
                  Your not-for-profit Publisher Pass is free with no ongoing
                  fees. If You Teach You helps your mission, you can optionally
                  make a one-time contribution to help cover hosting and
                  moderation.
                </p>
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
                    Make a one-time donation
                  </button>
                </div>
              </section>
            )}
        </div>
      ) : (
        <div className="space-y-6">
          <section className="panel space-y-5">
            <div>
              <div className="kicker mb-2">Choose a plan</div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["monthly", "annual"] as const).map((id) => {
                const p = PUBLISHER_PLANS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPlan(id)}
                    className={`panel text-left transition ${
                      plan === id ? "ring-2 ring-current" : "opacity-80"
                    }`}
                  >
                    <div className="font-semibold">{p.label}</div>
                    <div className="text-lg font-bold mt-1">{p.priceLabel}</div>
                    <div className="text-xs opacity-75 mt-1">{p.interval}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="kicker mb-2">Payment method</div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {METHODS.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`panel text-left transition ${
                      method === m.id ? "ring-2 ring-current" : "opacity-80"
                    }`}
                  >
                    <div className="row font-semibold text-sm">
                      <Icon className="h-4 w-4" />
                      <span>{m.label}</span>
                    </div>
                    <div className="text-xs opacity-75 mt-1">{m.detail}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="row between pt-2 border-t">
            <span className="text-xs opacity-75">
              {stripeLive
                ? "Processed securely via Stripe Checkout."
                : "Sandbox checkout active (add STRIPE_SECRET_KEY in .env.local for live Stripe)."}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckout}
              className="btn"
            >
              {busy
                ? "Processing..."
                : `Pay ${PUBLISHER_PLANS[plan].priceLabel}`}
            </button>
          </div>
        </section>

          {/* Free Publisher Pass for Not-for-Profits & NGOs */}
          <section className="panel space-y-4">
            <div>
              <div className="kicker">Not-for-profit or NGO?</div>
              <h2>Apply for a free Publisher Pass</h2>
              <p className="text-xs opacity-85 mt-1">
                Registered charities, community schools, and NGOs pay no ongoing
                fees. Upload proof of not-for-profit status for administrator
                approval.
              </p>
            </div>
            {ngoStatus === "pending" ? (
              <p className="text-sm font-semibold">
                Your NGO application is pending administrator review.
              </p>
            ) : (
              <>
                {ngoStatus === "rejected" && (
                  <p className="text-xs text-[#8A1F11]">
                    <strong>Previous NGO application not approved:</strong>{" "}
                    {user.ngoRejectionReason ||
                      "Please upload clearer proof of not-for-profit status."}
                  </p>
                )}
                <form onSubmit={handleNgoApply} className="fields">
                <label>
                  Organization name *
                  <input
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g. Lusaka Open Learning Trust"
                  />
                </label>
                <div className="row flow">
                  <label className="btn compact pale cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {proof
                      ? `Uploaded: ${proof.name}`
                      : "Upload proof of NGO status (PDF/image)"}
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
                    Submit NGO application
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
