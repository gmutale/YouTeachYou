const attempts = new Map<string, number[]>();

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
