import net from "node:net";

const attempts = new Map<string, number[]>();

export type HeaderSource =
  | Headers
  | { get?: (name: string) => string | null | undefined }
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

export const DEFAULT_SIGNIN_RATE_LIMIT_MAX = 60;
export const DEFAULT_SIGNIN_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

export function getSignInRateLimitConfig(
  env: Record<string, string | undefined> = process.env,
): { maxAttempts: number; windowMs: number } {
  const parsedMax = Number.parseInt(env.YTY_SIGNIN_RATE_LIMIT_MAX ?? "", 10);
  const maxAttempts =
    Number.isFinite(parsedMax) && parsedMax > 0
      ? parsedMax
      : DEFAULT_SIGNIN_RATE_LIMIT_MAX;

  const parsedWindowSec = Number.parseInt(
    env.YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS ?? "",
    10,
  );
  const windowMs =
    Number.isFinite(parsedWindowSec) && parsedWindowSec > 0
      ? parsedWindowSec * 1000
      : DEFAULT_SIGNIN_RATE_LIMIT_WINDOW_MS;

  return { maxAttempts, windowMs };
}

function readHeader(headers: HeaderSource, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? null;
  }
  const rec = headers as Record<string, string | string[] | undefined>;
  const val = rec[name] ?? rec[name.toLowerCase()];
  if (Array.isArray(val)) return val[val.length - 1] ?? null;
  return typeof val === "string" ? val : null;
}

function parseIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  // Strip IPv6 brackets and optional port: [::1]:1234 or 1.2.3.4:1234
  if (candidate.startsWith("[")) {
    const end = candidate.indexOf("]");
    if (end !== -1) candidate = candidate.slice(1, end);
  } else if (
    candidate.includes(".") &&
    candidate.includes(":") &&
    candidate.indexOf(":") === candidate.lastIndexOf(":")
  ) {
    candidate = candidate.slice(0, candidate.indexOf(":"));
  }
  return net.isIP(candidate) !== 0 ? candidate : null;
}

function rightmostForwardedIp(headers: HeaderSource): string | null {
  const xff = readHeader(headers, "x-forwarded-for");
  if (!xff) return null;
  // Trusted reverse proxies (like Apache) append the real peer IP to the right;
  // leftmost entries can be freely spoofed by any client.
  const parts = xff.split(",");
  for (let i = parts.length - 1; i >= 0; i--) {
    const ip = parseIp(parts[i]);
    if (ip) return ip;
  }
  return null;
}

/**
 * Extracts the client IP set by the configured reverse proxy and ignores
 * untrusted client-supplied headers.
 *
 * - Default ("apache" or unset): uses only the rightmost X-Forwarded-For entry
 *   appended by Apache; ignores CF-Connecting-IP, X-Real-IP, and leftmost XFF.
 * - "cloudflare": uses CF-Connecting-IP (only safe when the origin accepts
 *   traffic exclusively from Cloudflare), falling back to rightmost XFF.
 * - "none": ignores all proxy headers and returns "local".
 */
export function getTrustedClientIp(
  headers: HeaderSource,
  trustedProxy = process.env.YTY_TRUSTED_PROXY,
): string {
  const mode = (trustedProxy || "apache").trim().toLowerCase();
  if (mode === "none") return "local";

  if (mode === "cloudflare") {
    return (
      parseIp(readHeader(headers, "cf-connecting-ip")) ||
      rightmostForwardedIp(headers) ||
      "local"
    );
  }

  // Safe default ("apache" or any unrecognised value): trust ONLY the rightmost
  // X-Forwarded-For address set by the local reverse proxy. Never trust
  // CF-Connecting-IP or X-Real-IP unless explicitly configured.
  return rightmostForwardedIp(headers) || "local";
}

/**
 * Checks whether `key` is within its failed-attempt limit WITHOUT recording an
 * attempt. Pair with `recordRateLimitFailure` on failed sign-ins so successful
 * sign-ins from a shared connection never consume the per-address budget.
 */
export function isRateLimited(
  key: string,
  maxAttempts = getSignInRateLimitConfig().maxAttempts,
  windowMs = getSignInRateLimitConfig().windowMs,
  nowMs = Date.now(),
): { allowed: boolean; remaining: number } {
  const cutoff = nowMs - windowMs;
  const recent = (attempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length > 0) {
    attempts.set(key, recent);
  } else {
    attempts.delete(key);
  }
  return {
    allowed: recent.length < maxAttempts,
    remaining: Math.max(0, maxAttempts - recent.length),
  };
}

export function recordRateLimitFailure(
  key: string,
  maxAttempts = getSignInRateLimitConfig().maxAttempts,
  windowMs = getSignInRateLimitConfig().windowMs,
  nowMs = Date.now(),
): { allowed: boolean; remaining: number } {
  const cutoff = nowMs - windowMs;
  const recent = (attempts.get(key) ?? []).filter((t) => t > cutoff);
  recent.push(nowMs);
  attempts.set(key, recent);
  return {
    allowed: recent.length < maxAttempts,
    remaining: Math.max(0, maxAttempts - recent.length),
  };
}

export function checkRateLimit(
  key: string,
  maxAttempts = getSignInRateLimitConfig().maxAttempts,
  windowMs = getSignInRateLimitConfig().windowMs,
  nowMs = Date.now(),
): { allowed: boolean } {
  const status = isRateLimited(key, maxAttempts, windowMs, nowMs);
  if (!status.allowed) {
    return { allowed: false };
  }
  recordRateLimitFailure(key, maxAttempts, windowMs, nowMs);
  return { allowed: true };
}

export function clearRateLimitsForTest() {
  attempts.clear();
}
