import type { TtsLimitsConfig, TtsProviderConfig } from "./types.ts";

export const DEFAULT_TTS_PROVIDER = "elevenlabs";
export const DEFAULT_ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1";
export const DEFAULT_ELEVENLABS_MODEL = "eleven_multilingual_v2";

export const DEFAULT_TTS_MONTHLY_CHAR_LIMIT_PER_PASS = 50_000;
export const DEFAULT_TTS_PLATFORM_MONTHLY_CHAR_LIMIT = 500_000;
export const DEFAULT_TTS_RATE_LIMIT_MAX = 20;
export const DEFAULT_TTS_RATE_LIMIT_WINDOW_SECONDS = 300;

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  min = 1,
  max = 100_000_000,
): number {
  if (!raw?.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function getTtsProviderConfig(
  env: Record<string, string | undefined> = process.env,
): TtsProviderConfig {
  const provider =
    (env.YTY_TTS_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_TTS_PROVIDER;
  const apiKey = (env.ELEVENLABS_API_KEY ?? "").trim();
  const baseUrl =
    (env.YTY_TTS_ELEVENLABS_BASE_URL ?? "").trim().replace(/\/+$/, "") ||
    DEFAULT_ELEVENLABS_BASE_URL;
  const modelId =
    (env.YTY_TTS_ELEVENLABS_MODEL ?? "").trim() || DEFAULT_ELEVENLABS_MODEL;
  return {
    provider,
    apiKey,
    baseUrl,
    modelId,
  };
}

/**
 * Returns whether the platform has an enhanced (cloud) TTS provider configured.
 * Without `ELEVENLABS_API_KEY` set (for the default ElevenLabs provider),
 * enhanced voice options are hidden everywhere in the UI.
 */
export function isEnhancedTtsConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const cfg = getTtsProviderConfig(env);
  if (cfg.provider === "device") return false;
  if (cfg.provider === "elevenlabs") {
    return Boolean(cfg.apiKey);
  }
  // Custom registered cloud providers may use ELEVENLABS_API_KEY or run locally.
  return Boolean(cfg.provider);
}

export function getTtsLimitsConfig(
  env: Record<string, string | undefined> = process.env,
): TtsLimitsConfig {
  const windowSeconds = parsePositiveInt(
    env.YTY_TTS_RATE_LIMIT_WINDOW_SECONDS,
    DEFAULT_TTS_RATE_LIMIT_WINDOW_SECONDS,
    10,
    86_400,
  );
  return {
    monthlyCharLimitPerPass: parsePositiveInt(
      env.YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS,
      DEFAULT_TTS_MONTHLY_CHAR_LIMIT_PER_PASS,
      100,
      50_000_000,
    ),
    platformMonthlyCharLimit: parsePositiveInt(
      env.YTY_TTS_PLATFORM_MONTHLY_CHAR_LIMIT,
      DEFAULT_TTS_PLATFORM_MONTHLY_CHAR_LIMIT,
      100,
      100_000_000,
    ),
    rateLimitMax: parsePositiveInt(
      env.YTY_TTS_RATE_LIMIT_MAX,
      DEFAULT_TTS_RATE_LIMIT_MAX,
      1,
      1_000,
    ),
    rateLimitWindowMs: windowSeconds * 1000,
  };
}

/**
 * Strips any trace of `ELEVENLABS_API_KEY` (or xi-api-key values) from log
 * output or error strings so secrets are never written to logs or sent to clients.
 */
export function sanitizeTtsLogMessage(
  message: string,
  env: Record<string, string | undefined> = process.env,
): string {
  let clean = String(message ?? "");
  const key = (env.ELEVENLABS_API_KEY ?? "").trim();
  if (key && key.length >= 4) {
    clean = clean.split(key).join("[REDACTED]");
  }
  clean = clean.replace(/(xi-api-key\s*[:=]\s*)[^\s,;'"}\]]+/gi, "$1[REDACTED]");
  clean = clean.replace(/(sk_[a-zA-Z0-9_-]{8,})/g, "[REDACTED]");
  return clean;
}
