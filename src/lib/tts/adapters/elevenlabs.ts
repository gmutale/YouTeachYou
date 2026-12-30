import {
  formatLanguageName,
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "../../readAloud.ts";
import {
  buildSentenceTimingsFromAlignment,
  estimateDurationFromAlignment,
} from "../alignment.ts";
import { sanitizeTtsLogMessage } from "../config.ts";
import {
  type TtsCharacterAlignment,
  type TtsProviderAdapter,
  type TtsProviderConfig,
  TtsProviderError,
  type TtsSynthesizeInput,
  type TtsSynthesizeOutput,
  type TtsVoice,
} from "../types.ts";

/**
 * ISO 639-1 primary language subtags supported by ElevenLabs Multilingual v2.
 * Languages not in this list (for example Bemba `bem`, Nyanja/Chichewa `ny`,
 * Shona `sn`, etc.) are explicitly rejected so text is never spoken in the
 * wrong language's voice.
 */
export const ELEVENLABS_SUPPORTED_LANGUAGES: readonly string[] = [
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "fi",
  "fil",
  "fr",
  "hi",
  "hr",
  "id",
  "it",
  "ja",
  "ko",
  "ms",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sv",
  "ta",
  "tl",
  "tr",
  "uk",
  "zh",
];

const SUPPORTED_SET = new Set<string>(ELEVENLABS_SUPPORTED_LANGUAGES);

/**
 * Standard built-in ElevenLabs premade voices used as sensible defaults and
 * fallback metadata if the live `/v1/voices` catalog cannot be fetched.
 */
export const ELEVENLABS_DEFAULT_VOICES: readonly TtsVoice[] = [
  {
    id: "21m00Tcm4TlvDq8ikWAM",
    name: "Rachel",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Clear, calm narration",
    category: "premade",
  },
  {
    id: "pNInz6obpgDQGcFmaJgB",
    name: "Adam",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Warm, steady narration",
    category: "premade",
  },
  {
    id: "EXAVITQu4vr4xnSDxMaL",
    name: "Sarah",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Friendly, conversational voice",
    category: "premade",
  },
  {
    id: "ErXwobaYiN019PkySvjV",
    name: "Antoni",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Well-paced instructional voice",
    category: "premade",
  },
  {
    id: "MF3mGyEYCl7XYWbV9V6O",
    name: "Elli",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Clear, approachable voice",
    category: "premade",
  },
  {
    id: "TxGEqnHWrfWFTfGW9XjX",
    name: "Josh",
    provider: "elevenlabs",
    languageTags: [...ELEVENLABS_SUPPORTED_LANGUAGES],
    description: "Deep, clear narration",
    category: "premade",
  },
];

const VOICE_CACHE_TTL_MS = 5 * 60 * 1000;
const voiceCache = new Map<string, { expiresAt: number; voices: TtsVoice[] }>();

export function clearElevenLabsVoiceCacheForTest(): void {
  voiceCache.clear();
}

interface RawElevenLabsVoice {
  voice_id?: string;
  name?: string;
  category?: string;
  description?: string;
  preview_url?: string;
  labels?: Record<string, string>;
  verified_languages?: Array<{ language?: string; locale?: string }>;
}

interface RawElevenLabsTimestampResponse {
  audio_base64?: string;
  alignment?: {
    characters?: string[];
    character_start_times_seconds?: number[];
    character_end_times_seconds?: number[];
  } | null;
  normalized_alignment?: {
    characters?: string[];
    character_start_times_seconds?: number[];
    character_end_times_seconds?: number[];
  } | null;
}

function mapRawAlignment(
  raw: RawElevenLabsTimestampResponse["alignment"],
): TtsCharacterAlignment | undefined {
  if (
    !raw ||
    !Array.isArray(raw.characters) ||
    !Array.isArray(raw.character_start_times_seconds) ||
    !Array.isArray(raw.character_end_times_seconds)
  ) {
    return undefined;
  }
  return {
    characters: raw.characters,
    characterStartTimesSeconds: raw.character_start_times_seconds,
    characterEndTimesSeconds: raw.character_end_times_seconds,
  };
}

function mapElevenLabsLanguageCode(languageTag: string): string {
  const primary = getPrimaryLanguageSubtag(languageTag);
  // ElevenLabs uses "fil" for Tagalog/Filipino
  if (primary === "tl") return "fil";
  return primary;
}

export function createElevenLabsAdapter(
  config: TtsProviderConfig,
): TtsProviderAdapter {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;

  const isConfigured = () => Boolean(config.apiKey.trim());

  const supportsLanguage = (languageTag: string) => {
    const primary = getPrimaryLanguageSubtag(normalizeLanguageTag(languageTag));
    return SUPPORTED_SET.has(primary);
  };

  const getDefaultVoiceId = (languageTag: string): string | null => {
    if (!supportsLanguage(languageTag)) return null;
    return ELEVENLABS_DEFAULT_VOICES[0]?.id ?? null;
  };

  const listVoices = async (languageTag?: string): Promise<TtsVoice[]> => {
    if (!isConfigured()) {
      throw new TtsProviderError(
        "Enhanced voice is not configured on this server.",
        503,
        "TTS_NOT_CONFIGURED",
        true,
      );
    }

    if (languageTag && !supportsLanguage(languageTag)) {
      return [];
    }

    const cacheKey = `${config.baseUrl}|${config.modelId}`;
    const cached = voiceCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.voices;
    }

    try {
      const res = await fetchFn(`${config.baseUrl}/voices`, {
        method: "GET",
        headers: {
          "xi-api-key": config.apiKey,
          Accept: "application/json",
        },
      });

      if (res.status === 401 || res.status === 403) {
        throw new TtsProviderError(
          "The enhanced voice provider rejected the server API key.",
          502,
          "TTS_AUTH_ERROR",
          true,
        );
      }

      if (!res.ok) {
        // Fall back to curated premade voices when catalog endpoint has a transient issue
        return [...ELEVENLABS_DEFAULT_VOICES];
      }

      const data = (await res.json()) as { voices?: RawElevenLabsVoice[] };
      const parsed: TtsVoice[] = [];
      for (const v of data.voices ?? []) {
        if (!v.voice_id || !v.name) continue;
        const verifiedLangs = (v.verified_languages ?? [])
          .map((item) => item.language || item.locale)
          .filter((x): x is string => Boolean(x))
          .map((x) => getPrimaryLanguageSubtag(x));
        const languageTags =
          verifiedLangs.length > 0
            ? [...new Set([...ELEVENLABS_SUPPORTED_LANGUAGES, ...verifiedLangs])]
            : [...ELEVENLABS_SUPPORTED_LANGUAGES];
        parsed.push({
          id: v.voice_id,
          name: v.name,
          provider: "elevenlabs",
          languageTags,
          description:
            v.description ||
            (v.labels
              ? Object.values(v.labels).filter(Boolean).slice(0, 3).join(", ")
              : undefined),
          category: v.category,
          previewUrl: v.preview_url,
        });
      }

      const list = parsed.length > 0 ? parsed : [...ELEVENLABS_DEFAULT_VOICES];
      voiceCache.set(cacheKey, {
        expiresAt: Date.now() + VOICE_CACHE_TTL_MS,
        voices: list,
      });
      return list;
    } catch (err) {
      if (err instanceof TtsProviderError) throw err;
      const safeMsg = sanitizeTtsLogMessage(
        err instanceof Error ? err.message : String(err),
        { ELEVENLABS_API_KEY: config.apiKey },
      );
      console.error("[tts:elevenlabs] Failed to fetch voices:", safeMsg);
      return [...ELEVENLABS_DEFAULT_VOICES];
    }
  };

  const synthesize = async (
    input: TtsSynthesizeInput,
  ): Promise<TtsSynthesizeOutput> => {
    if (!isConfigured()) {
      throw new TtsProviderError(
        "Enhanced voice is not configured on this server.",
        503,
        "TTS_NOT_CONFIGURED",
        true,
      );
    }

    const cleanText = input.text.trim();
    if (!cleanText) {
      throw new TtsProviderError(
        "There is no text to read aloud.",
        400,
        "TTS_INVALID_REQUEST",
        true,
      );
    }

    const normalizedLang = normalizeLanguageTag(input.languageTag);
    if (!supportsLanguage(normalizedLang)) {
      const langName = formatLanguageName(normalizedLang);
      throw new TtsProviderError(
        `ElevenLabs does not support ${langName}. Using device voice or teacher audio instead.`,
        422,
        "TTS_UNSUPPORTED_LANGUAGE",
        true,
      );
    }

    const voiceId =
      input.voiceId?.trim() ||
      getDefaultVoiceId(normalizedLang) ||
      ELEVENLABS_DEFAULT_VOICES[0].id;
    const knownVoice = ELEVENLABS_DEFAULT_VOICES.find((v) => v.id === voiceId);
    const languageCode = mapElevenLabsLanguageCode(normalizedLang);

    const endpoint = `${config.baseUrl}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps`;

    let res: Response;
    try {
      res = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          "xi-api-key": config.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          text: cleanText,
          model_id: config.modelId,
          language_code: languageCode,
          output_format: "mp3_44100_128",
        }),
        signal: input.signal,
      });
    } catch (err) {
      const safeMsg = sanitizeTtsLogMessage(
        err instanceof Error ? err.message : String(err),
        { ELEVENLABS_API_KEY: config.apiKey },
      );
      console.error("[tts:elevenlabs] Network error:", safeMsg);
      throw new TtsProviderError(
        "Could not reach ElevenLabs right now. Falling back to your device voice.",
        503,
        "TTS_PROVIDER_UNAVAILABLE",
        true,
      );
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      const safeDetail = sanitizeTtsLogMessage(errBody.slice(0, 300), {
        ELEVENLABS_API_KEY: config.apiKey,
      });
      console.error(
        `[tts:elevenlabs] HTTP ${res.status} from ElevenLabs:`,
        safeDetail,
      );

      if (res.status === 401 || res.status === 403) {
        throw new TtsProviderError(
          "Enhanced voice could not authenticate with ElevenLabs. Falling back to your device voice.",
          502,
          "TTS_AUTH_ERROR",
          true,
        );
      }
      if (res.status === 429) {
        throw new TtsProviderError(
          "ElevenLabs is temporarily busy or at its quota limit. Falling back to your device voice.",
          429,
          "TTS_RATE_LIMITED",
          true,
        );
      }
      throw new TtsProviderError(
        "ElevenLabs is temporarily unavailable. Falling back to your device voice.",
        502,
        "TTS_PROVIDER_UNAVAILABLE",
        true,
      );
    }

    const payload = (await res
      .json()
      .catch(() => null)) as RawElevenLabsTimestampResponse | null;
    if (!payload?.audio_base64) {
      throw new TtsProviderError(
        "ElevenLabs returned an empty audio response. Falling back to your device voice.",
        502,
        "TTS_PROVIDER_ERROR",
        true,
      );
    }

    const audioBuffer = Buffer.from(payload.audio_base64, "base64");
    if (audioBuffer.length === 0) {
      throw new TtsProviderError(
        "ElevenLabs returned empty audio bytes. Falling back to your device voice.",
        502,
        "TTS_PROVIDER_ERROR",
        true,
      );
    }

    const alignment =
      mapRawAlignment(payload.alignment) ??
      mapRawAlignment(payload.normalized_alignment);
    const sentenceTimings = buildSentenceTimingsFromAlignment(
      cleanText,
      alignment,
    );
    const durationSeconds = estimateDurationFromAlignment(alignment);

    return {
      audioBuffer,
      mimeType: "audio/mpeg",
      voiceId,
      voiceName: knownVoice?.name,
      durationSeconds,
      alignment,
      sentenceTimings,
      charCount: cleanText.length,
    };
  };

  return {
    id: "elevenlabs",
    displayName: "ElevenLabs",
    isCloud: true,
    isConfigured,
    supportsLanguage,
    getSupportedLanguages() {
      return [...ELEVENLABS_SUPPORTED_LANGUAGES];
    },
    listVoices,
    getDefaultVoiceId,
    synthesize,
  };
}
