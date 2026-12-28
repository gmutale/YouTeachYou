import type { AiBuildLimits, AiProviderConfig } from "./types.ts";

export const DEFAULT_AI_PROVIDER = "openai-compatible";
export const DEFAULT_AI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_AI_MODEL = "gpt-4o-mini";

export const DEFAULT_DAILY_BUILD_LIMIT = 10;
export const DEFAULT_MAX_COURSES_PER_BUILD = 6;
export const DEFAULT_MAX_LESSONS_PER_BUILD = 30;
export const DEFAULT_MAX_QUIZZES_PER_BUILD = 12;
export const DEFAULT_MAX_STEPS_PER_BUILD = 60;

function readPositiveInt(
  raw: string | undefined,
  fallback: number,
  min = 1,
  max = 1000,
): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

export function getAiProviderConfig(
  env: Record<string, string | undefined> = process.env,
): AiProviderConfig {
  const provider =
    (env.YTY_AI_PROVIDER ?? "").trim().toLowerCase() || DEFAULT_AI_PROVIDER;
  const baseUrl =
    (env.YTY_AI_BASE_URL ?? "").trim().replace(/\/+$/, "") ||
    DEFAULT_AI_BASE_URL;
  const apiKey = (env.YTY_AI_API_KEY ?? "").trim();
  const model = (env.YTY_AI_MODEL ?? "").trim() || DEFAULT_AI_MODEL;
  return { provider, baseUrl, apiKey, model };
}

/**
 * Returns whether an AI provider is ready to accept live requests.
 * For `openai-compatible`, either an API key OR a custom base URL (such as a
 * self-hosted Ollama / vLLM server on localhost or a private host) must be set.
 * Custom registered providers (including test/custom adapters) are considered
 * configured whenever `YTY_AI_PROVIDER` selects them.
 */
export function isAiProviderConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const cfg = getAiProviderConfig(env);
  if (cfg.provider !== DEFAULT_AI_PROVIDER) {
    return Boolean(cfg.provider);
  }
  if (cfg.apiKey) return true;
  const customBase = (env.YTY_AI_BASE_URL ?? "").trim();
  return Boolean(customBase && customBase !== DEFAULT_AI_BASE_URL);
}

export function getAiBuildLimits(
  env: Record<string, string | undefined> = process.env,
): AiBuildLimits {
  return {
    dailyBuildsPerCreator: readPositiveInt(
      env.YTY_AI_DAILY_BUILD_LIMIT,
      DEFAULT_DAILY_BUILD_LIMIT,
      1,
      500,
    ),
    maxCoursesPerBuild: readPositiveInt(
      env.YTY_AI_MAX_COURSES_PER_BUILD,
      DEFAULT_MAX_COURSES_PER_BUILD,
      1,
      50,
    ),
    maxLessonsPerBuild: readPositiveInt(
      env.YTY_AI_MAX_LESSONS_PER_BUILD,
      DEFAULT_MAX_LESSONS_PER_BUILD,
      1,
      200,
    ),
    maxQuizzesPerBuild: readPositiveInt(
      env.YTY_AI_MAX_QUIZZES_PER_BUILD,
      DEFAULT_MAX_QUIZZES_PER_BUILD,
      1,
      100,
    ),
    maxStepsPerBuild: readPositiveInt(
      env.YTY_AI_MAX_STEPS_PER_BUILD,
      DEFAULT_MAX_STEPS_PER_BUILD,
      5,
      300,
    ),
  };
}
