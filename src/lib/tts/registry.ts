import { createDeviceTtsAdapter } from "./adapters/device.ts";
import { createElevenLabsAdapter } from "./adapters/elevenlabs.ts";
import { getTtsProviderConfig } from "./config.ts";
import {
  type TtsAdapterFactory,
  type TtsProviderAdapter,
  type TtsProviderConfig,
  TtsProviderError,
} from "./types.ts";

const registry = new Map<string, TtsAdapterFactory>([
  ["device", () => createDeviceTtsAdapter()],
  ["elevenlabs", createElevenLabsAdapter],
]);

/**
 * Register a new text-to-speech provider adapter under a unique provider ID.
 * Adding another TTS provider later only requires creating an adapter in
 * `src/lib/tts/adapters/` and registering it here — no lesson screen changes.
 */
export function registerTtsAdapter(
  providerId: string,
  factory: TtsAdapterFactory,
): void {
  const key = providerId.trim().toLowerCase();
  if (!key) {
    throw new Error("TTS provider ID cannot be empty.");
  }
  registry.set(key, factory);
}

export function unregisterTtsAdapter(providerId: string): void {
  registry.delete(providerId.trim().toLowerCase());
}

export function listTtsAdapters(): string[] {
  return [...registry.keys()];
}

export function getTtsAdapter(
  overrideConfig?: Partial<TtsProviderConfig>,
  env: Record<string, string | undefined> = process.env,
): TtsProviderAdapter {
  const base = getTtsProviderConfig(env);
  const config: TtsProviderConfig = {
    provider: (overrideConfig?.provider ?? base.provider).trim().toLowerCase(),
    apiKey: overrideConfig?.apiKey ?? base.apiKey,
    baseUrl: (overrideConfig?.baseUrl ?? base.baseUrl).trim(),
    modelId: (overrideConfig?.modelId ?? base.modelId).trim(),
    fetchImpl: overrideConfig?.fetchImpl,
  };

  const factory = registry.get(config.provider);
  if (!factory) {
    throw new TtsProviderError(
      `Unknown TTS provider "${config.provider}". Registered providers: ${listTtsAdapters().join(", ")}.`,
      500,
      "TTS_UNKNOWN_PROVIDER",
      true,
    );
  }
  return factory(config);
}
