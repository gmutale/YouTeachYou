import { createOpenAiCompatibleAdapter } from "./adapters/openaiCompatible.ts";
import { getAiProviderConfig } from "./config.ts";
import {
  AiProviderError,
  type AiAdapterFactory,
  type AiProviderAdapter,
  type AiProviderConfig,
} from "./types.ts";

const registry = new Map<string, AiAdapterFactory>([
  ["openai-compatible", createOpenAiCompatibleAdapter],
]);

/**
 * Register a new AI provider adapter under a unique provider key.
 * To add a new provider or self-hosted server later:
 *   1. Create an adapter file in `src/lib/ai/adapters/` implementing `AiProviderAdapter`.
 *   2. Register it here with `registerAiAdapter("my-provider", createMyAdapter)`.
 *   3. Set `YTY_AI_PROVIDER=my-provider` (plus `YTY_AI_BASE_URL`, `YTY_AI_API_KEY`, `YTY_AI_MODEL`).
 */
export function registerAiAdapter(
  providerName: string,
  factory: AiAdapterFactory,
): void {
  const key = providerName.trim().toLowerCase();
  if (!key) {
    throw new Error("Provider name cannot be empty.");
  }
  registry.set(key, factory);
}

export function unregisterAiAdapter(providerName: string): void {
  registry.delete(providerName.trim().toLowerCase());
}

export function listAiAdapters(): string[] {
  return [...registry.keys()];
}

export function getAiAdapter(
  overrideConfig?: Partial<AiProviderConfig>,
  env: Record<string, string | undefined> = process.env,
): AiProviderAdapter {
  const base = getAiProviderConfig(env);
  const config: AiProviderConfig = {
    provider: (overrideConfig?.provider ?? base.provider).trim().toLowerCase(),
    baseUrl: (overrideConfig?.baseUrl ?? base.baseUrl).trim(),
    apiKey: overrideConfig?.apiKey ?? base.apiKey,
    model: (overrideConfig?.model ?? base.model).trim(),
  };

  const factory = registry.get(config.provider);
  if (!factory) {
    throw new AiProviderError(
      `Unknown AI provider "${config.provider}". Registered providers: ${listAiAdapters().join(", ")}.`,
      500,
      "AI_UNKNOWN_PROVIDER",
    );
  }
  return factory(config);
}
