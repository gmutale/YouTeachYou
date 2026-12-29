import {
  type EmailMessage,
  isEmailDeliveryConfigured,
  sendEmail,
} from "./email.ts";
import {
  createHashedOneTimeCode,
  DEFAULT_ONE_TIME_CODE_MAX_ATTEMPTS,
  normalizeOneTimeCode,
  verifyHashedOneTimeCode,
} from "./oneTimeCode.ts";
import {
  getEmailCodeRateLimitConfig,
  getTrustedClientIp,
  type HeaderSource,
  isRateLimited,
  recordRateLimitFailure,
} from "./rateLimit.ts";
import type { Database } from "./types";
import { ensureAccount } from "./vetting.ts";

export const EMAIL_SIGNIN_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const EMAIL_SIGNIN_MAX_ATTEMPTS = DEFAULT_ONE_TIME_CODE_MAX_ATTEMPTS;

export const EMAIL_SIGNIN_SENT_MESSAGE =
  "If that address can sign in, a code is on its way.";
export const GENERIC_EMAIL_CODE_AUTH_ERROR =
  "That sign-in code is invalid or has expired.";
export const EMAIL_SIGNIN_RATE_LIMIT_ERROR =
  "Too many sign-in code requests. Please wait before trying again.";
export const EMAIL_SIGNIN_UNAVAILABLE_ERROR =
  "Sign in with email is not configured on this server.";

let warnedUnconfigured = false;

export function resetEmailSignInWarningForTest(): void {
  warnedUnconfigured = false;
}

/**
 * Returns whether email code sign-in is available (Resend or SMTP + EMAIL_FROM).
 * Logs a clear one-time warning for the site administrator when disabled.
 */
export function isEmailSignInEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (isEmailDeliveryConfigured(env)) {
    return true;
  }
  if (!warnedUnconfigured) {
    warnedUnconfigured = true;
    console.warn(
      "[YouTeachYou] Email code sign-in is hidden because email delivery is not configured. Set EMAIL_FROM together with RESEND_API_KEY or SMTP_HOST to enable sign-in with email.",
    );
  }
  return false;
}

export function normalizeSignInEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidSignInEmail(email: string): boolean {
  return (
    email.length > 0 &&
    email.length <= 254 &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
  );
}

/**
 * Builds a short, plain sign-in email in You Teach You's visual identity
 * (warm ivory paper, dark ink, forest green, burnt orange accent) with the
 * 6-digit code in large type and no sign-in links.
 */
export function buildEmailSignInMessage(
  to: string,
  code: string,
): EmailMessage {
  const safeCode = code.replace(/[^0-9]/g, "");
  const text = [
    "You Teach You",
    "",
    "Your sign-in code is:",
    "",
    safeCode,
    "",
    "This code works for 10 minutes.",
    "If you didn't ask for this, you can ignore this email.",
  ].join("\n");

  const html = [
    "<!doctype html>",
    '<html lang="en"><body style="margin:0;padding:24px 16px;background-color:#FAF9F4;color:#172F31;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;margin:0 auto;background-color:#FFFFFF;border:1px solid #D9DED6;border-top:4px solid #DF6131;border-radius:12px;">',
    '<tr><td style="padding:28px 24px;">',
    '<div style="font-family:Georgia,serif;font-size:20px;font-weight:700;color:#174B41;letter-spacing:-0.02em;margin-bottom:16px;">You Teach You</div>',
    '<p style="margin:0 0 12px;font-size:15px;color:#172F31;">Your sign-in code is:</p>',
    `<div style="margin:16px 0 20px;padding:16px 12px;background-color:#FAF9F4;border:1px solid #D9DED6;border-radius:10px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:0.24em;color:#174B41;">${safeCode}</div>`,
    '<p style="margin:0 0 8px;font-size:14px;color:#172F31;font-weight:600;">This code works for 10 minutes.</p>',
    '<p style="margin:0;font-size:13px;color:#506763;">If you didn\'t ask for this, you can ignore this email.</p>',
    "</td></tr></table>",
    "</body></html>",
  ].join("");

  return {
    to,
    subject: "Your You Teach You sign-in code",
    text,
    html,
  };
}

function pruneExpiredEmailSignInCodes(db: Database, nowMs: number): void {
  if (!db.emailSignInCodes) return;
  for (const [key, entry] of Object.entries(db.emailSignInCodes)) {
    const exp = Date.parse(entry.expiresAt);
    if (Number.isNaN(exp) || exp <= nowMs) {
      delete db.emailSignInCodes[key];
    }
  }
}

export type RequestEmailCodeResult =
  | { ok: true; status: 200; message: string }
  | {
      ok: false;
      status: 400 | 429 | 502 | 503;
      error: string;
      rateLimited?: boolean;
    };

/**
 * Generates and emails a fresh 6-digit one-time sign-in code.
 * - Enforces per-email and per-IP rate limits using trusted proxy rules.
 * - Replaces any existing code for that address.
 * - Stores only a salted scrypt hash (never plaintext) and does NOT create an
 *   account until the code is verified.
 * - Always returns the same generic message whether or not an account exists.
 */
export async function requestEmailSignInCode(
  db: Database,
  params: {
    email: string;
    headers?: HeaderSource;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  },
): Promise<RequestEmailCodeResult> {
  const env = params.env ?? process.env;
  const nowMs = params.nowMs ?? Date.now();

  if (!isEmailSignInEnabled(env)) {
    return {
      ok: false,
      status: 503,
      error: EMAIL_SIGNIN_UNAVAILABLE_ERROR,
    };
  }

  const email = normalizeSignInEmail(params.email ?? "");
  if (!isValidSignInEmail(email)) {
    return {
      ok: false,
      status: 400,
      error: "Enter a valid email address.",
    };
  }

  const ip = getTrustedClientIp(params.headers, env.YTY_TRUSTED_PROXY);
  const limits = getEmailCodeRateLimitConfig(env);
  const emailRateKey = `email-code-req:email:${email}`;
  const ipRateKey = `email-code-req:ip:${ip}`;

  if (
    !isRateLimited(
      emailRateKey,
      limits.emailMaxRequests,
      limits.emailWindowMs,
      nowMs,
    ).allowed ||
    !isRateLimited(ipRateKey, limits.ipMaxRequests, limits.ipWindowMs, nowMs)
      .allowed
  ) {
    return {
      ok: false,
      status: 429,
      error: EMAIL_SIGNIN_RATE_LIMIT_ERROR,
      rateLimited: true,
    };
  }

  recordRateLimitFailure(
    emailRateKey,
    limits.emailMaxRequests,
    limits.emailWindowMs,
    nowMs,
  );
  recordRateLimitFailure(
    ipRateKey,
    limits.ipMaxRequests,
    limits.ipWindowMs,
    nowMs,
  );

  const generated = createHashedOneTimeCode(EMAIL_SIGNIN_CODE_TTL_MS, nowMs);
  const msg = buildEmailSignInMessage(email, generated.code);

  try {
    await sendEmail(msg, env);
  } catch {
    // Do not overwrite or save a code if email delivery failed.
    return {
      ok: false,
      status: 502,
      error:
        "Could not send your sign-in code right now. Please try again shortly.",
    };
  }

  db.emailSignInCodes ??= {};
  pruneExpiredEmailSignInCodes(db, nowMs);
  // Storing by normalized email automatically cancels any previous code.
  db.emailSignInCodes[email] = {
    email,
    codeHash: generated.codeHash,
    expiresAt: generated.expiresAt,
    attempts: generated.attempts,
    createdAt: new Date(nowMs).toISOString(),
  };

  return {
    ok: true,
    status: 200,
    message: EMAIL_SIGNIN_SENT_MESSAGE,
  };
}

export type AuthorizeEmailCodeResult =
  | {
      ok: true;
      user: {
        id: string;
        email: string;
        name: string;
        image: null;
      };
    }
  | {
      ok: false;
      error: string;
      reason?: "unconfigured" | "invalid-input" | "rate-limited" | "missing" | "expired" | "locked" | "invalid";
      rateLimited?: boolean;
    };

/**
 * Verifies a 6-digit email sign-in code and returns the matching account identity.
 * - Counts ONLY failed entries toward the per-IP rate limit.
 * - Enforces 10-minute expiry, single-use deletion, and 5-wrong-try lockout.
 * - Creates a new account on first successful code (just like Google sign-in),
 *   or matches the existing Google/student-upgraded/admin account in lowercase.
 */
export function authorizeEmailSignInCode(
  db: Database,
  params: {
    email: string;
    code: string;
    headers?: HeaderSource;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  },
): AuthorizeEmailCodeResult {
  const env = params.env ?? process.env;
  const nowMs = params.nowMs ?? Date.now();

  if (!isEmailDeliveryConfigured(env)) {
    return {
      ok: false,
      error: GENERIC_EMAIL_CODE_AUTH_ERROR,
      reason: "unconfigured",
    };
  }

  const email = normalizeSignInEmail(params.email ?? "");
  const code = normalizeOneTimeCode(params.code ?? "");
  if (!isValidSignInEmail(email) || !code) {
    return {
      ok: false,
      error: GENERIC_EMAIL_CODE_AUTH_ERROR,
      reason: "invalid-input",
    };
  }

  const ip = getTrustedClientIp(params.headers, env.YTY_TRUSTED_PROXY);
  const limits = getEmailCodeRateLimitConfig(env);
  const verifyRateKey = `email-code-verify:ip:${ip}`;

  if (
    !isRateLimited(
      verifyRateKey,
      limits.verifyMaxFailures,
      limits.verifyWindowMs,
      nowMs,
    ).allowed
  ) {
    return {
      ok: false,
      error: GENERIC_EMAIL_CODE_AUTH_ERROR,
      reason: "rate-limited",
      rateLimited: true,
    };
  }

  const record = db.emailSignInCodes?.[email];
  const check = verifyHashedOneTimeCode(record, code, {
    maxAttempts: EMAIL_SIGNIN_MAX_ATTEMPTS,
    nowMs,
  });

  if (!check.ok) {
    if (check.shouldDelete && db.emailSignInCodes) {
      delete db.emailSignInCodes[email];
    }
    recordRateLimitFailure(
      verifyRateKey,
      limits.verifyMaxFailures,
      limits.verifyWindowMs,
      nowMs,
    );
    return {
      ok: false,
      error: GENERIC_EMAIL_CODE_AUTH_ERROR,
      reason: check.reason,
    };
  }

  // Single-use: remove the code immediately upon successful verification.
  if (db.emailSignInCodes) {
    delete db.emailSignInCodes[email];
  }

  // Match existing account or upgraded student account in lowercase.
  const existingAccount = db.accounts?.[email];
  const upgradedStudent = Object.values(db.students ?? {}).find(
    (s) => s.email?.trim().toLowerCase() === email,
  );
  const displayName =
    existingAccount?.name ||
    upgradedStudent?.displayName ||
    email.split("@")[0] ||
    "Scholar";

  const { account } = ensureAccount(db, email, displayName);

  return {
    ok: true,
    user: {
      id: email,
      email,
      name: account.name,
      image: null,
    },
  };
}
