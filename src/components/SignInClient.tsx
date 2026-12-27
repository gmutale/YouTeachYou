"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { ArrowRight, Lock, ShieldCheck, Sparkles } from "lucide-react";

interface SignInClientProps {
  googleEnabled: boolean;
}

const DEMO_PERSONAS = [
  {
    name: "Sovereign Scholar",
    email: "scholar@youteachyou.edu",
    role: "Default seeded scholar (owns Atelier of Independent Thought)",
  },
  {
    name: "Dr. Elena Vance",
    email: "evance@youteachyou.edu",
    role: "Distributed Systems lecturer (owns Open Systems Guild)",
  },
  {
    name: "Independent Builder",
    email: "builder@youteachyou.edu",
    role: "Fresh blank-slate account to test creating a new University",
  },
];

export function SignInClient({ googleEnabled }: SignInClientProps) {
  const [customName, setCustomName] = useState("Sovereign Scholar");
  const [customEmail, setCustomEmail] = useState("scholar@youteachyou.edu");
  const [loading, setLoading] = useState(false);

  async function handleDemoSignIn(email: string, name: string) {
    setLoading(true);
    await signIn("demo-google", {
      email,
      name,
      callbackUrl: "/university",
    });
  }

  return (
    <div className="mx-auto max-w-xl py-8">
      <div className="rounded-2xl border border-[#E2DDD5] bg-white p-8 shadow-xs">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#E2DDD5] bg-[#F7F5F0] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#64615B]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#1F6F54]" />
          Sovereign Identity
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#121316]">
          Sign in to You Teach You
        </h1>
        <p className="mt-2 text-sm text-[#64615B]">
          Your universities, private vaults, tracked authors, and scaffolding preferences
          follow your Google identity.
        </p>

        <div className="mt-6 space-y-3">
          {googleEnabled ? (
            <button
              type="button"
              onClick={() => signIn("google", { callbackUrl: "/university" })}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#121316] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#2A2C32]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              Continue with Google
            </button>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D6CFC4] bg-[#FAF8F4] p-4 text-xs text-[#64615B]">
              <p className="font-semibold text-[#121316]">
                Google OAuth ready (no GCP keys detected in .env.local)
              </p>
              <p className="mt-1">
                Add <code className="font-mono">AUTH_GOOGLE_ID</code> and{" "}
                <code className="font-mono">AUTH_GOOGLE_SECRET</code> to{" "}
                <code className="font-mono">.env.local</code> anytime to enable live Google
                OAuth. Use the 1-click Demo Google Sign-In below right now.
              </p>
            </div>
          )}
        </div>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E2DDD5]" />
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#64615B]">
            1-Click Local Google Demo
          </span>
          <div className="h-px flex-1 bg-[#E2DDD5]" />
        </div>

        <div className="space-y-2.5">
          {DEMO_PERSONAS.map((persona) => (
            <button
              key={persona.email}
              type="button"
              disabled={loading}
              onClick={() => handleDemoSignIn(persona.email, persona.name)}
              className="flex w-full items-center justify-between rounded-xl border border-[#E2DDD5] bg-[#FAF8F4] px-4 py-3 text-left transition hover:border-[#121316] hover:bg-white disabled:opacity-60"
            >
              <div>
                <div className="text-sm font-semibold text-[#121316]">
                  {persona.name}{" "}
                  <span className="font-mono text-xs font-normal text-[#64615B]">
                    ({persona.email})
                  </span>
                </div>
                <div className="text-xs text-[#64615B]">{persona.role}</div>
              </div>
              <ArrowRight className="h-4 w-4 text-[#64615B]" />
            </button>
          ))}
        </div>

        <form
          className="mt-5 space-y-3 rounded-xl border border-[#E2DDD5] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleDemoSignIn(customEmail, customName);
          }}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#121316]">
            <Sparkles className="h-3.5 w-3.5 text-[#D94E28]" />
            Or sign in with any custom Google email
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Your name"
              className="rounded-lg border border-[#E2DDD5] bg-white px-3 py-2 text-sm outline-none focus:border-[#121316]"
            />
            <input
              type="email"
              value={customEmail}
              onChange={(e) => setCustomEmail(e.target.value)}
              placeholder="you@gmail.com"
              className="rounded-lg border border-[#E2DDD5] bg-white px-3 py-2 text-sm outline-none focus:border-[#121316]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#D94E28] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B83E1D] disabled:opacity-60"
          >
            <Lock className="h-3.5 w-3.5" />
            {loading ? "Signing in..." : "Sign in as Scholar"}
          </button>
        </form>
      </div>
    </div>
  );
}
