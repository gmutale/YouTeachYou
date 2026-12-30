"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CreditCard,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
} from "lucide-react";
import { BUILDER_PLANS } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PaymentMethod } from "@/lib/types";

interface BuilderPassCheckoutProps {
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

export function BuilderPassCheckout({
  user,
  stripeLive,
  justPaid,
  canceled,
}: BuilderPassCheckoutProps) {
  const [plan, setPlan] = useState<"monthly" | "annual">("monthly");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [paid, setPaid] = useState(user.builderPaid || justPaid);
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
        body: JSON.stringify({ plan, method, pass: "builder" }),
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
            ? "Sandbox Builder Pass activated (configure STRIPE_SECRET_KEY in .env.local for live charges)."
            : "Builder Pass activated.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="panel space-y-2">
        <div className="kicker">Builder Pass</div>
        <h1>Unlock Prompt to Build</h1>
        <p className="text-sm opacity-85">
          Manual university and course creation is free for private study. Using
          the AI <strong>Prompt to Build</strong> assistant requires a separate{" "}
          <strong>Builder Pass</strong> to cover AI model and drafting usage.
        </p>
        <p className="text-xs opacity-75">
          Note: A Builder Pass is separate from a{" "}
          <Link href="/publish" className="underline">
            Publisher Pass
          </Link>
          . Publishing a university or course for others still requires
          administrator vetting and a Publisher Pass.
        </p>

        <div className="flex flex-wrap gap-3 pt-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${
              paid
                ? "bg-[#edf6f1] text-[#1F6F54]"
                : "bg-[#f8eee9] text-[#8A1F11]"
            }`}
          >
            {paid ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Builder Pass active</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Builder Pass required for Prompt to Build</span>
              </>
            )}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f2ea] px-3 py-1 font-semibold text-[#172f31]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              Publisher Pass:{" "}
              {user.publishingPaid ? "active" : "not active (separate)"}
            </span>
          </span>
        </div>
      </section>

      {message && (
        <div className="panel" role="status">
          {message}
        </div>
      )}

      {paid ? (
        <section className="panel space-y-3">
          <h2>Your Builder Pass is active</h2>
          <p className="text-sm opacity-85">
            You can now plan, revise, and execute AI-drafted universities,
            courses, lessons, quizzes, and learning paths with Prompt to Build.
          </p>
          <div className="row flow">
            <Link className="btn compact" href="/university">
              Open Prompt to Build
            </Link>
            {!user.publishingPaid && (
              <Link className="btn compact pale" href="/publish">
                Get a Publisher Pass to publish
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section className="panel space-y-4">
          <h2>Choose a Builder Pass plan</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {(["monthly", "annual"] as const).map((key) => {
              const item = BUILDER_PLANS[key];
              const selected = plan === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPlan(key)}
                  className={`text-left rounded-xl border p-4 transition ${
                    selected
                      ? "border-[#172f31] bg-[#f4f2ea]"
                      : "border-[#d9ded6] bg-white"
                  }`}
                >
                  <div className="text-xs font-bold uppercase tracking-wider text-[#D94E28]">
                    {item.label}
                  </div>
                  <div className="mt-1 text-2xl font-bold">{item.priceLabel}</div>
                  <p className="mt-1 text-xs opacity-80">{item.interval}</p>
                </button>
              );
            })}
          </div>

          <h3 className="text-sm font-semibold pt-2">Payment method</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            {METHODS.map((m) => {
              const Icon = m.icon;
              const selected = method === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={`text-left rounded-xl border p-3 transition ${
                    selected
                      ? "border-[#172f31] bg-[#f4f2ea]"
                      : "border-[#d9ded6] bg-white"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Icon className="h-4 w-4 text-[#D94E28]" />
                    <span>{m.label}</span>
                  </div>
                  <div className="mt-0.5 text-xs opacity-75">{m.detail}</div>
                </button>
              );
            })}
          </div>

          {!stripeLive && (
            <p className="text-xs opacity-75">
              Stripe live keys are not set in <code>.env.local</code>.
              Completing checkout will activate a local sandbox Builder Pass for
              testing.
            </p>
          )}

          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleCheckout}
          >
            {busy
              ? "Processing…"
              : `Activate ${BUILDER_PLANS[plan].label} (${BUILDER_PLANS[plan].priceLabel})`}
          </button>
        </section>
      )}
    </div>
  );
}
