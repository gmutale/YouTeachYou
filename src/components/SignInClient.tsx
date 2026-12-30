"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import {
  ArrowRight,
  Globe,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { BrandedSignInUniversity } from "@/lib/brandedSignIn";
import { universityBrandStyle } from "@/lib/branding";
import { formatBrandingString, getBrandingUiStrings } from "@/lib/brandingI18n";
import {
  createSignInTranslator,
  SUPPORTED_SIGNIN_LANGUAGES,
} from "@/lib/signInI18n";
import { UniversityFooterBar } from "./UniversityFooterBar";

interface SignInClientProps {
  googleEnabled: boolean;
  emailSignInEnabled: boolean;
  demoEnabled: boolean;
  destination: string;
  initialLanguage?: string;
  brandedUniversity?: BrandedSignInUniversity | null;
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
  emailSignInEnabled,
  demoEnabled,
  destination,
  initialLanguage = "en",
  brandedUniversity = null,
}: SignInClientProps) {
  const [language, setLanguage] = useState(initialLanguage);
  const { t } = createSignInTranslator(language);
  const b = getBrandingUiStrings(language);
  const brandStyle = brandedUniversity
    ? universityBrandStyle(brandedUniversity)
    : undefined;

  const [emailPanelOpen, setEmailPanelOpen] = useState(
    emailSignInEnabled && !googleEnabled,
  );
  const [emailStep, setEmailStep] = useState<"email" | "code">("email");
  const [emailAddress, setEmailAddress] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [customName, setCustomName] = useState("Sovereign Scholar");
  const [customEmail, setCustomEmail] = useState("scholar@youteachyou.edu");
  const [studentId, setStudentId] = useState("");
  const [studentPin, setStudentPin] = useState("");
  const [studentError, setStudentError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (emailPanelOpen && emailStep === "code") {
      codeInputRef.current?.focus();
    }
  }, [emailPanelOpen, emailStep]);

  async function handleDemoSignIn(email: string, name: string) {
    setLoading(true);
    await signIn("demo-google", {
      email,
      name,
      redirectTo: destination,
    });
  }

  async function requestCodeForEmail(rawEmail: string) {
    const normalized = rawEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
      setEmailError(t("invalidEmailError"));
      return;
    }

    setEmailBusy(true);
    setEmailError(null);
    setEmailStatus(null);
    try {
      const res = await fetch("/api/signin/email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalized }),
      });
      if (res.status === 429) {
        setEmailError(t("rateLimitedError"));
        return;
      }
      if (res.status === 400) {
        setEmailError(t("invalidEmailError"));
        return;
      }
      if (!res.ok) {
        setEmailError(t("sendCodeFailedError"));
        return;
      }
      setEmailAddress(normalized);
      setEmailCode("");
      setEmailStep("code");
      setEmailStatus(t("emailCodeSentMessage"));
    } catch {
      setEmailError(t("sendCodeFailedError"));
    } finally {
      setEmailBusy(false);
    }
  }

  async function handleRequestEmailCode(e: React.FormEvent) {
    e.preventDefault();
    await requestCodeForEmail(emailAddress);
  }

  async function handleVerifyEmailCode(e: React.FormEvent) {
    e.preventDefault();
    const digits = emailCode.replace(/\D/g, "");
    if (digits.length !== 6) {
      setEmailError(t("enterSixDigitCodeError"));
      codeInputRef.current?.focus();
      return;
    }

    setEmailBusy(true);
    setEmailError(null);
    try {
      const res = await signIn("email-code", {
        email: emailAddress.trim().toLowerCase(),
        code: digits,
        redirect: false,
        callbackUrl: destination,
      });
      if (res?.error) {
        setEmailError(t("invalidOrExpiredCodeError"));
        codeInputRef.current?.focus();
        return;
      }
      window.location.assign(destination || "/");
    } catch {
      setEmailError(t("invalidOrExpiredCodeError"));
    } finally {
      setEmailBusy(false);
    }
  }

  async function handleStudentSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!studentId.trim() || !studentPin.trim()) {
      setStudentError(t("studentMissingFieldsError"));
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
          ? t("studentInvalidError")
          : res.error,
      );
      return;
    }
    window.location.assign(destination || "/university");
  }

  const anyAdultMethod = googleEnabled || emailSignInEnabled;

  return (
    <div
      className={
        brandedUniversity
          ? "mx-auto max-w-xl py-4 sm:py-8 uni-branded"
          : "mx-auto max-w-xl py-4 sm:py-8"
      }
      style={brandStyle}
    >
      <div
        className="rounded-2xl border border-[#d9ded6] bg-white p-5 shadow-xs sm:p-8"
        style={
          brandedUniversity
            ? {
                borderTop: "4px solid var(--uni-primary, #164a43)",
              }
            : undefined
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#d9ded6] bg-[#F7F5F0] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#506763]">
            {brandedUniversity?.logoUrl ? (
              <Image
                src={brandedUniversity.logoUrl}
                alt=""
                width={18}
                height={18}
                unoptimized
                className="uni-logo h-[18px] w-[18px]"
              />
            ) : (
              <ShieldCheck
                className="h-3.5 w-3.5"
                style={{ color: "var(--uni-primary, #1F6F54)" }}
                aria-hidden="true"
              />
            )}
            {brandedUniversity ? brandedUniversity.name : t("accountKicker")}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#506763]">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">{t("languageLabel")}</span>
            <select
              aria-label={t("languageLabel")}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-[#d9ded6] bg-[#FAF9F4] px-2 py-1 text-xs font-medium text-[#173e38]"
            >
              {SUPPORTED_SIGNIN_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {brandedUniversity ? (
          <div className="mt-4 flex items-start gap-3">
            {brandedUniversity.logoUrl && (
              <Image
                src={brandedUniversity.logoUrl}
                alt={`${brandedUniversity.name} logo`}
                width={48}
                height={48}
                unoptimized
                className="uni-logo h-12 w-12 border border-[#d9ded6]"
              />
            )}
            <div className="min-w-0">
              <h1
                className="text-2xl font-bold tracking-tight sm:text-3xl"
                style={{ color: "var(--uni-primary, #173e38)" }}
              >
                {formatBrandingString(b.signedInUniversityHeading, {
                  university: brandedUniversity.name,
                })}
              </h1>
              <p className="mt-1.5 text-sm text-[#506763]">
                {formatBrandingString(b.signedInUniversitySubtitle, {
                  university: brandedUniversity.name,
                })}
              </p>
            </div>
          </div>
        ) : (
          <>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#173e38] sm:text-3xl">
              {t("pageHeading")}
            </h1>
            <p className="mt-2 text-sm text-[#506763]">{t("pageSubtitle")}</p>
          </>
        )}

        <div className="mt-6 space-y-4">
          {anyAdultMethod ? (
            <div
              className={
                googleEnabled && emailSignInEnabled
                  ? "grid gap-3 sm:grid-cols-2"
                  : "space-y-3"
              }
            >
              {googleEnabled && (
                <button
                  type="button"
                  onClick={() => signIn("google", { redirectTo: destination })}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#173e38] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#2A2C32]"
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  <span>{t("continueWithGoogle")}</span>
                </button>
              )}

              {emailSignInEnabled && (
                <button
                  type="button"
                  aria-expanded={emailPanelOpen}
                  aria-controls="email-code-panel"
                  onClick={() => {
                    const nextOpen = !emailPanelOpen;
                    setEmailPanelOpen(nextOpen);
                    if (nextOpen) {
                      setTimeout(() => {
                        if (emailStep === "code") {
                          codeInputRef.current?.focus();
                        } else {
                          emailInputRef.current?.focus();
                        }
                      }, 0);
                    }
                  }}
                  className={
                    emailPanelOpen
                      ? "flex w-full items-center justify-center gap-2.5 rounded-xl border-2 border-[#173e38] bg-[#FAF9F4] px-4 py-3 text-sm font-semibold text-[#173e38] transition hover:bg-[#f0f2ea]"
                      : "flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#173e38] bg-white px-4 py-3 text-sm font-semibold text-[#173e38] transition hover:bg-[#FAF9F4]"
                  }
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>{t("signInWithEmail")}</span>
                </button>
              )}
            </div>
          ) : (
            !demoEnabled && (
              <p className="text-sm text-[#506763]">{t("signInUnavailable")}</p>
            )
          )}

          {emailSignInEnabled && emailPanelOpen && (
            <section
              id="email-code-panel"
              aria-labelledby="email-code-heading"
              className="rounded-xl border border-[#d9ded6] bg-[#FAF9F4] p-4 sm:p-5"
            >
              <h2
                id="email-code-heading"
                className="text-base font-semibold text-[#173e38]"
              >
                {t("emailSectionHeading")}
              </h2>

              {emailStatus && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-lg border border-[#1F6F54] bg-white px-3 py-2.5 text-sm text-[#173e38]"
                >
                  <p className="font-semibold">{emailStatus}</p>
                  {emailStep === "code" && emailAddress && (
                    <p className="mt-1 text-xs text-[#506763]">
                      {t("emailCodeSentDetail", { email: emailAddress })}
                    </p>
                  )}
                </div>
              )}

              {emailError && (
                <div
                  role="alert"
                  className="mt-3 rounded-lg border border-[#D94E28] bg-white px-3 py-2 text-xs text-[#8A1F11]"
                >
                  {emailError}
                </div>
              )}

              {emailStep === "email" ? (
                <form
                  onSubmit={handleRequestEmailCode}
                  className="mt-3 space-y-3"
                  noValidate
                >
                  <p className="text-xs text-[#506763]">
                    {t("emailSectionHint")}
                  </p>
                  <div>
                    <label
                      htmlFor="signin-email"
                      className="block text-xs font-medium text-[#173e38]"
                    >
                      {t("emailAddressLabel")}
                    </label>
                    <input
                      ref={emailInputRef}
                      id="signin-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      disabled={emailBusy}
                      value={emailAddress}
                      onChange={(e) => setEmailAddress(e.target.value)}
                      placeholder={t("emailAddressPlaceholder")}
                      className="mt-1 w-full rounded-lg border border-[#b6c5bd] bg-white px-3 py-2.5 text-base text-[#172f31] outline-none focus:border-[#173e38]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#173e38] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c352e] disabled:opacity-60 sm:w-auto"
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    {emailBusy ? t("sendingCodeLabel") : t("sendCodeButton")}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleVerifyEmailCode}
                  className="mt-3 space-y-3"
                  noValidate
                >
                  <div>
                    <label
                      htmlFor="signin-email-code"
                      className="block text-xs font-medium text-[#173e38]"
                    >
                      {t("codeInputLabel")}
                    </label>
                    <input
                      ref={codeInputRef}
                      id="signin-email-code"
                      name="one-time-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]*"
                      maxLength={12}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      aria-describedby="signin-email-code-hint"
                      required
                      disabled={emailBusy}
                      value={emailCode}
                      onChange={(e) =>
                        setEmailCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData("text");
                        const digits = pasted.replace(/\D/g, "").slice(0, 6);
                        if (digits) {
                          e.preventDefault();
                          setEmailCode(digits);
                        }
                      }}
                      placeholder={t("codeInputPlaceholder")}
                      className="mt-1 w-full rounded-lg border border-[#b6c5bd] bg-white px-3 py-2.5 text-center font-mono text-2xl font-semibold tracking-[0.28em] text-[#173e38] outline-none focus:border-[#173e38]"
                    />
                    <p
                      id="signin-email-code-hint"
                      className="mt-1.5 text-xs text-[#506763]"
                    >
                      {t("codeInputHint")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={emailBusy}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#173e38] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c352e] disabled:opacity-60 sm:w-auto"
                    >
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      {emailBusy
                        ? t("signingInLabel")
                        : t("verifyCodeButton")}
                    </button>

                    <button
                      type="button"
                      disabled={emailBusy}
                      onClick={() => void requestCodeForEmail(emailAddress)}
                      className="text-xs font-semibold text-[#173e38] underline underline-offset-2 hover:text-[#b6421e] disabled:opacity-50"
                    >
                      {t("resendCodeButton")}
                    </button>

                    <button
                      type="button"
                      disabled={emailBusy}
                      onClick={() => {
                        setEmailStep("email");
                        setEmailCode("");
                        setEmailError(null);
                        setEmailStatus(null);
                        setTimeout(() => emailInputRef.current?.focus(), 0);
                      }}
                      className="text-xs font-medium text-[#506763] underline underline-offset-2 hover:text-[#173e38] disabled:opacity-50"
                    >
                      {t("changeEmailButton")}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>

        {/* Student ID & PIN Sign-In */}
        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#d9ded6]" />
          <span className="font-mono text-[11px] uppercase tracking-wider text-[#506763]">
            {t("studentDivider")}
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
              {t("studentIdLabel")}
              <input
                type="text"
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder={t("studentIdPlaceholder")}
                className="mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-base sm:text-sm outline-none focus:border-[#173e38]"
              />
            </label>
            <label className="block text-xs font-medium text-[#173e38]">
              {t("studentPinLabel")}
              <input
                type="password"
                required
                value={studentPin}
                onChange={(e) => setStudentPin(e.target.value)}
                placeholder="••••"
                className="mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-base sm:text-sm outline-none focus:border-[#173e38]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-60"
            style={{ backgroundColor: "var(--uni-primary, #173e38)" }}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {loading ? t("signingInLabel") : t("studentSignInButton")}
          </button>
        </form>

        {demoEnabled && (
          <>
            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#d9ded6]" />
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#506763]">
                {t("demoDivider")}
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
                  <ArrowRight
                    className="h-4 w-4 text-[#506763]"
                    aria-hidden="true"
                  />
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
                <Sparkles
                  className="h-3.5 w-3.5 text-[#b6421e]"
                  aria-hidden="true"
                />
                {t("demoCustomHeading")}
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
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {loading ? t("signingInLabel") : t("demoUseAccountButton")}
              </button>
            </form>
          </>
        )}
      </div>
      {brandedUniversity && (
        <UniversityFooterBar
          universityName={brandedUniversity.name}
          footerText={brandedUniversity.footerText}
          footerLinks={brandedUniversity.footerLinks}
        />
      )}
    </div>
  );
}
