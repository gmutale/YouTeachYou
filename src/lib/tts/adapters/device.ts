import {
  type TtsProviderAdapter,
  TtsProviderError,
  type TtsSynthesizeOutput,
  type TtsVoice,
} from "../types.ts";

/**
 * Built-in on-device TTS provider representing browser `speechSynthesis`.
 * Synthesis happens directly on the learner's device (free, offline, private).
 */
export function createDeviceTtsAdapter(): TtsProviderAdapter {
  return {
    id: "device",
    displayName: "Device voice",
    isCloud: false,
    isConfigured() {
      return true;
    },
    supportsLanguage() {
      // Actual device voice availability depends on the learner's browser/OS.
      return true;
    },
    getSupportedLanguages() {
      return [];
    },
    async listVoices(): Promise<TtsVoice[]> {
      return [];
    },
    getDefaultVoiceId() {
      return null;
    },
    async synthesize(): Promise<TtsSynthesizeOutput> {
      throw new TtsProviderError(
        "The device voice runs directly in the browser and does not generate server audio.",
        400,
        "TTS_INVALID_REQUEST",
        true,
      );
    },
  };
}
