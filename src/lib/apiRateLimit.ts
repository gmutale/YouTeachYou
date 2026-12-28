export const DEFAULT_API_TOKEN_RATE_LIMIT_MAX = 120;
export const DEFAULT_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS = 60;
export const DEFAULT_API_USER_RATE_LIMIT_MAX = 300;
export const DEFAULT_API_USER_RATE_LIMIT_WINDOW_SECONDS = 60;

const buckets = new Map<string, number[]>();

export interface ApiRateLimitConfig {
  tokenMax: number;
  tokenWindowMs: number;
  userMax: number;
  userWindowMs: number;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getApiRateLimitConfig(
  env: Record<string, string | undefined> = process.env,
): ApiRateLimitConfig {
  return {
    tokenMax: parsePositiveInt(
      env.YTY_API_TOKEN_RATE_LIMIT_MAX,
      DEFAULT_API_TOKEN_RATE_LIMIT_MAX,
    ),
    tokenWindowMs:
      parsePositiveInt(
        env.YTY_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS,
        DEFAULT_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS,
      ) * 1000,
    userMax: parsePositiveInt(
      env.YTY_API_USER_RATE_LIMIT_MAX,
      DEFAULT_API_USER_RATE_LIMIT_MAX,
    ),
    userWindowMs:
      parsePositiveInt(
        env.YTY_API_USER_RATE_LIMIT_WINDOW_SECONDS,
        DEFAULT_API_USER_RATE_LIMIT_WINDOW_SECONDS,
      ) * 1000,
  };
}

function pruneBucket(key: string, windowMs: number, nowMs: number): number[] {
  const cutoff = nowMs - windowMs;
  const recent = (buckets.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length > 0) {
    buckets.set(key, recent);
  } else {
    buckets.delete(key);
  }
  return recent;
}

export type ApiRateLimitDecision =
  | {
      allowed: true;
      limit: number;
      remaining: number;
      resetAtEpochSeconds: number;
    }
  | {
      allowed: false;
      scope: "token" | "user";
      limit: number;
      remaining: 0;
      retryAfterSeconds: number;
      resetAtEpochSeconds: number;
    };

export function consumeApiRateLimit(params: {
  tokenId: string;
  userEmail: string;
  env?: Record<string, string | undefined>;
  nowMs?: number;
}): ApiRateLimitDecision {
  const nowMs = params.nowMs ?? Date.now();
  const cfg = getApiRateLimitConfig(params.env);
  const tokenKey = `api-token:${params.tokenId}`;
  const userKey = `api-user:${params.userEmail.trim().toLowerCase()}`;

  const tokenRecent = pruneBucket(tokenKey, cfg.tokenWindowMs, nowMs);
  if (tokenRecent.length >= cfg.tokenMax) {
    const oldest = tokenRecent[0] ?? nowMs;
    const resetMs = oldest + cfg.tokenWindowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - nowMs) / 1000));
    return {
      allowed: false,
      scope: "token",
      limit: cfg.tokenMax,
      remaining: 0,
      retryAfterSeconds,
      resetAtEpochSeconds: Math.ceil(resetMs / 1000),
    };
  }

  const userRecent = pruneBucket(userKey, cfg.userWindowMs, nowMs);
  if (userRecent.length >= cfg.userMax) {
    const oldest = userRecent[0] ?? nowMs;
    const resetMs = oldest + cfg.userWindowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - nowMs) / 1000));
    return {
      allowed: false,
      scope: "user",
      limit: cfg.userMax,
      remaining: 0,
      retryAfterSeconds,
      resetAtEpochSeconds: Math.ceil(resetMs / 1000),
    };
  }

  tokenRecent.push(nowMs);
  userRecent.push(nowMs);
  buckets.set(tokenKey, tokenRecent);
  buckets.set(userKey, userRecent);

  const tokenRemaining = Math.max(0, cfg.tokenMax - tokenRecent.length);
  const userRemaining = Math.max(0, cfg.userMax - userRecent.length);
  const tokenResetMs = (tokenRecent[0] ?? nowMs) + cfg.tokenWindowMs;
  const userResetMs = (userRecent[0] ?? nowMs) + cfg.userWindowMs;

  if (tokenRemaining <= userRemaining) {
    return {
      allowed: true,
      limit: cfg.tokenMax,
      remaining: tokenRemaining,
      resetAtEpochSeconds: Math.ceil(tokenResetMs / 1000),
    };
  }
  return {
    allowed: true,
    limit: cfg.userMax,
    remaining: userRemaining,
    resetAtEpochSeconds: Math.ceil(userResetMs / 1000),
  };
}

export function clearApiRateLimitsForTest(): void {
  buckets.clear();
}
