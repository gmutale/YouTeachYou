"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { ArrowRight, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { registerOfflineAccount } from "@/lib/offlineAuth";

interface SignInClientProps {
  googleEnabled: boolean;
  demoEnabled: boolean;
  destination: string;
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

export function SignInClient({
  googleEnabled,
  demoEnabled,
  destination,
}: SignInClientProps) {
  const [customName, setCustomName] = useState("Sovereign Scholar");
  const [customEmail, setCustomEmail] = useState("scholar@youteachyou.edu");
  const [studentId, setStudentId] = useState("");
  const [studentPin, setStudentPin] = useState("");
  const [studentError, setStudentError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleDemoSignIn(email: string, name: string) {
    setLoading(true);
    await signIn("demo-google", {
      email,
      name,
      redirectTo: destination,
    });
  }

  async function handleStudentSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!studentId.trim() || !studentPin.trim()) {
      setStudentError("Enter both your Student ID and your PIN or password.");
      return;
    }
    setLoading(true);
    setStudentError(null);
    const res = await signIn("student-pin", {
      studentId: studentId.trim(),
      pin: studentPin.trim(),
      redirect: false,
      callbackUrl: destination,
    });
    setLoading(false);
    if (res?.error) {
      setStudentError(
        res.error === "CredentialsSignin"
          ? "Invalid Student ID or PIN, or account temporarily locked."
          : res.error,
      );
      return;
    }
    try {
      const profileRes = await fetch("/api/account/offline-profile", {
        cache: "no-store",
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as {
          signedIn?: boolean;
          email?: string;
          displayName?: string;
          studentId?: string;
        };
        if (profile.signedIn && profile.email) {
          await registerOfflineAccount({
            email: profile.email,
            displayName: profile.displayName || profile.email,
            studentId: profile.studentId || studentId.trim().toUpperCase(),
            pin: studentPin.trim(),
          });
        }
      }
    } catch {
      // Do not block sign-in if browser storage is unavailable
    }
    window.location.href = destination || "/university";
  }

  return (
    <div className="mx-auto max-w-xl py-8">
      <div className="rounded-2xl border border-[#d9ded6] bg-white p-8 shadow-xs">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#d9ded6] bg-[#F7F5F0] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#506763]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#1F6F54]" />
          Your account
        </div>

        <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#173e38]">
          Sign in to You Teach You
        </h1>
        <p className="mt-2 text-sm text-[#506763]">
          Keep your courses, teaching and personal progress together.
        </p>

        <div className="mt-6 space-y-3">
          {googleEnabled ? (
            <button
              type="button"
              onClick={() => signIn("google", { redirectTo: destination })}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#173e38] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#2A2C32]"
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
            !demoEnabled && (
              <p>
                Sign-in is currently unavailable. You can still explore the
                public catalogue.
              </p>
            )
          )}
        </div>

        {/* Student ID & PIN Sign-In */}
        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#d9ded6]" />
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#506763]">
            Student ID &amp; PIN (Shared Device)
          </span>
          <div className="h-px flex-1 bg-[#d9ded6]" />
        </div>

        <form onSubmit={handleStudentSignIn} className="space-y-3">
          {studentError && (
            <div
              className="rounded-lg border border-[#D94E28] bg-[#FAF8F4] px-3 py-2 text-xs text-[#8A1F11]"
              role="alert"
            >
              {studentError}
            </div>
          )}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[#173e38]">
              Student ID
              <input
                type="text"
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. STU-1042"
                className="mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-sm outline-none focus:border-[#173e38]"
              />
            </label>
            <label className="block text-xs font-medium text-[#173e38]">
              PIN or password
              <input
                type="password"
                required
                value={studentPin}
                onChange={(e) => setStudentPin(e.target.value)}
                placeholder="••••"
                className="mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-sm outline-none focus:border-[#173e38]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#173e38] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#23544c] disabled:opacity-60"
          >
            <Lock className="h-3.5 w-3.5" />
            {loading ? "Signing in..." : "Sign in with Student ID & PIN"}
          </button>
        </form>
        {demoEnabled && (
          <>
            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#d9ded6]" />
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#506763]">
                Local demo accounts
              </span>
              <div className="h-px flex-1 bg-[#d9ded6]" />
            </div>

            <div className="space-y-2.5">
              {DEMO_PERSONAS.map((persona) => (
                <button
                  key={persona.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoSignIn(persona.email, persona.name)}
                  className="flex w-full items-center justify-between rounded-xl border border-[#d9ded6] bg-[#f4f5ef] px-4 py-3 text-left transition hover:border-[#173e38] hover:bg-white disabled:opacity-60"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#173e38]">
                      {persona.name}{" "}
                      <span className="font-mono text-xs font-normal text-[#506763]">
                        ({persona.email})
                      </span>
                    </div>
                    <div className="text-xs text-[#506763]">{persona.role}</div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#506763]" />
                </button>
              ))}
            </div>

            <form
              className="mt-5 space-y-3 rounded-xl border border-[#d9ded6] p-4"
              onSubmit={(e) => {
                e.preventDefault();
                handleDemoSignIn(customEmail, customName);
              }}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#173e38]">
                <Sparkles className="h-3.5 w-3.5 text-[#b6421e]" />
                Or try another local test account
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Your name"
                  className="rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-sm outline-none focus:border-[#173e38]"
                />
                <input
                  type="email"
                  value={customEmail}
                  onChange={(e) => setCustomEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-sm outline-none focus:border-[#173e38]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg bg-[#b6421e] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B83E1D] disabled:opacity-60"
              >
                <Lock className="h-3.5 w-3.5" />
                {loading ? "Signing in..." : "Use demo account"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
