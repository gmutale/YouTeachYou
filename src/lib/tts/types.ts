import type { TtsSentenceTiming } from "../types.ts";

export type TtsErrorCode =
  | "TTS_NOT_CONFIGURED"
  | "TTS_PASS_REQUIRED"
  | "TTS_PASS_EXPIRED"
  | "TTS_UNSUPPORTED_LANGUAGE"
  | "TTS_OUT_OF_DATE"
  | "TTS_AUTH_ERROR"
  | "TTS_PROVIDER_UNAVAILABLE"
  | "TTS_RATE_LIMITED"
  | "TTS_LIMIT_REACHED"
  | "TTS_UNKNOWN_PROVIDER"
  | "TTS_INVALID_REQUEST"
  | "TTS_PROVIDER_ERROR";

export interface TtsProviderConfig {
  provider: string;
  apiKey: string;
  baseUrl: string;
  modelId: string;
  fetchImpl?: typeof fetch;
}

export interface TtsLimitsConfig {
  monthlyCharLimitPerPass: number;
  platformMonthlyCharLimit: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

export interface TtsVoice {
  id: string;
  name: string;
  provider: string;
  languageTags: string[];
  description?: string;
  category?: string;
  previewUrl?: string;
}

export interface TtsCharacterAlignment {
  characters: string[];
  characterStartTimesSeconds: number[];
  characterEndTimesSeconds: number[];
}

export interface TtsSynthesizeInput {
  text: string;
  languageTag: string;
  voiceId?: string;
  signal?: AbortSignal;
}

export interface TtsSynthesizeOutput {
  audioBuffer: Buffer;
  mimeType: string;
  voiceId: string;
  voiceName?: string;
  durationSeconds?: number;
  alignment?: TtsCharacterAlignment;
  sentenceTimings: TtsSentenceTiming[];
  charCount: number;
}

export interface TtsProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly isCloud: boolean;
  isConfigured(): boolean;
  supportsLanguage(languageTag: string): boolean;
  getSupportedLanguages(): string[];
  listVoices(languageTag?: string): Promise<TtsVoice[]>;
  getDefaultVoiceId(languageTag: string): string | null;
  synthesize(input: TtsSynthesizeInput): Promise<TtsSynthesizeOutput>;
}

export type TtsAdapterFactory = (
  config: TtsProviderConfig,
) => TtsProviderAdapter;

export class TtsProviderError extends Error {
  status: number;
  code: TtsErrorCode;
  fallbackToDevice: boolean;

  constructor(
    message: string,
    status = 502,
    code: TtsErrorCode = "TTS_PROVIDER_ERROR",
    fallbackToDevice = true,
  ) {
    super(message);
    this.name = "TtsProviderError";
    this.status = status;
    this.code = code;
    this.fallbackToDevice = fallbackToDevice;
  }
}

export type { TtsSentenceTiming };
