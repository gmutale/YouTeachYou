import net from "node:net";

const attempts = new Map<string, number[]>();

type HeaderSource =
  | Headers
  | { get?: (name: string) => string | null | undefined }
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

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
  // the leftmost value can be freely spoofed by any client.
  const parts = xff.split(",");
  for (let i = parts.length - 1; i >= 0; i--) {
    const ip = parseIp(parts[i]);
    if (ip) return ip;
  }
  return null;
}

/**
 * Extracts the client IP set by the trusted reverse proxy (Cloudflare or Apache)
 * and ignores client-supplied leftmost X-Forwarded-For values.
 *
 * Configure YTY_TRUSTED_PROXY to "cloudflare", "apache", "none", or leave unset ("auto").
 */
export function getTrustedClientIp(
  headers: HeaderSource,
  trustedProxy = process.env.YTY_TRUSTED_PROXY,
): string {
  const mode = (trustedProxy || "auto").trim().toLowerCase();
  if (mode === "none") return "local";

  if (mode === "cloudflare") {
    return (
      parseIp(readHeader(headers, "cf-connecting-ip")) ||
      parseIp(readHeader(headers, "x-real-ip")) ||
      rightmostForwardedIp(headers) ||
      "local"
    );
  }

  if (mode === "apache") {
    return (
      parseIp(readHeader(headers, "x-real-ip")) ||
      rightmostForwardedIp(headers) ||
      "local"
    );
  }

  // Default "auto": prefer Cloudflare's CF-Connecting-IP when present, then
  // Apache's X-Real-IP, then the rightmost X-Forwarded-For address appended by the proxy.
  return (
    parseIp(readHeader(headers, "cf-connecting-ip")) ||
    parseIp(readHeader(headers, "x-real-ip")) ||
    rightmostForwardedIp(headers) ||
    "local"
  );
}

export function checkRateLimit(
  key: string,
  maxAttempts = 15,
  windowMs = 5 * 60 * 1000,
  nowMs = Date.now(),
): { allowed: boolean } {
  const cutoff = nowMs - windowMs;
  const recent = (attempts.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= maxAttempts) {
    attempts.set(key, recent);
    return { allowed: false };
  }
  recent.push(nowMs);
  attempts.set(key, recent);
  return { allowed: true };
}

export function clearRateLimitsForTest() {
  attempts.clear();
}
