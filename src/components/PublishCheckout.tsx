"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { PUBLISHER_PLANS } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PaymentMethod, PublisherPlan } from "@/lib/types";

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
  const [plan, setPlan] = useState<PublisherPlan>("monthly");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [paid, setPaid] = useState(user.publishingPaid || justPaid);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    canceled ? "Checkout canceled. No charge was made." : null,
  );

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
        <section className="panel space-y-3">
          <h2>Your Publisher Pass is active</h2>
          <p className="text-sm opacity-85">
            {user.creatorStatus === "approved"
              ? "You are vetted and paid — you can publish universities, invite learners, and collaborate openly."
              : "Your payment is recorded. Once an administrator approves your account, you can publish your university for others."}
          </p>
          <Link className="btn compact" href="/university">
            Go to My university
          </Link>
        </section>
      ) : (
        <section className="panel space-y-5">
          <div>
            <div className="kicker mb-2">Choose a plan</div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["monthly", "annual"] as PublisherPlan[]).map((id) => {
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
      )}
    </div>
  );
}
