export const READ_ALOUD_SPEEDS = [0.75, 1, 1.25, 1.5] as const;
export const DEFAULT_READ_ALOUD_SPEED = 1;
export const MIN_READ_ALOUD_SPEED = 0.5;
export const MAX_READ_ALOUD_SPEED = 2;

export const READ_ALOUD_SPEED_STORAGE_KEY = "yty-read-aloud-speed";
export const READ_ALOUD_VOICES_STORAGE_KEY = "yty-read-aloud-voices";
export const READ_ALOUD_PREFS_EVENT = "yty-read-aloud-prefs-change";

export type ReadAloudContentType =
  | "lesson"
  | "quiz-question"
  | "assignment-instructions"
  | "discussion-post"
  | "circle-post"
  | "transcript";

export const READABLE_CONTENT_TYPES: ReadonlySet<ReadAloudContentType> = new Set([
  "lesson",
  "quiz-question",
  "assignment-instructions",
  "discussion-post",
  "circle-post",
  "transcript",
]);

export interface SentenceSegment {
  index: number;
  text: string;
  start: number;
  end: number;
}

export interface VoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

export interface VoicePickResult<V extends VoiceLike = VoiceLike> {
  matched: boolean;
  voice: V | null;
  matchKind: "saved" | "exact" | "language" | "none";
  requestedTag: string;
  requestedName: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface TeacherAudioOption {
  url: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  languageTag: string;
  languageLabel: string;
}

export interface MissingVoiceAlternative {
  languageKey: string;
  languageTag: string;
  languageLabel: string;
  hasDeviceVoice: boolean;
  hasTeacherAudio: boolean;
  teacherAudio?: TeacherAudioOption;
}

export interface MissingVoiceFallback {
  languageTag: string;
  languageLabel: string;
  message: string;
  teacherAudioForCurrentLanguage?: TeacherAudioOption;
  alternatives: MissingVoiceAlternative[];
}

/**
 * Common language names mapped to BCP-47 primary tags so courses whose
 * translations are keyed by name (e.g. "Bemba", "Chichewa", "French") resolve
 * to standard tags for Web Speech API voice matching.
 */
const LANGUAGE_NAME_TO_TAG: Record<string, string> = {
  afrikaans: "af",
  amharic: "am",
  arabic: "ar",
  bemba: "bem",
  bengali: "bn",
  bangla: "bn",
  chichewa: "ny",
  chewa: "ny",
  nyanja: "ny",
  chinyanja: "ny",
  chinese: "zh",
  mandarin: "zh",
  cantonese: "yue",
  dutch: "nl",
  english: "en",
  french: "fr",
  francais: "fr",
  "français": "fr",
  german: "de",
  deutsch: "de",
  hausa: "ha",
  hindi: "hi",
  igbo: "ig",
  indonesian: "id",
  italian: "it",
  italiano: "it",
  japanese: "ja",
  kinyarwanda: "rw",
  kirundi: "rn",
  kiswahili: "sw",
  swahili: "sw",
  korean: "ko",
  lingala: "ln",
  lozi: "loz",
  luganda: "lg",
  ganda: "lg",
  malay: "ms",
  ndebele: "nd",
  nepali: "ne",
  oromo: "om",
  persian: "fa",
  farsi: "fa",
  polish: "pl",
  portuguese: "pt",
  "português": "pt",
  punjabi: "pa",
  russian: "ru",
  sesotho: "st",
  sotho: "st",
  setswana: "tn",
  tswana: "tn",
  shona: "sn",
  somali: "so",
  spanish: "es",
  espanol: "es",
  "español": "es",
  tagalog: "tl",
  filipino: "fil",
  tamil: "ta",
  telugu: "te",
  thai: "th",
  tigrinya: "ti",
  tonga: "toi",
  chitonga: "toi",
  tumbuka: "tum",
  turkish: "tr",
  ukrainian: "uk",
  urdu: "ur",
  vietnamese: "vi",
  wolof: "wo",
  xhosa: "xh",
  isixhosa: "xh",
  yoruba: "yo",
  zulu: "zu",
  isizulu: "zu",
};

const TAG_DISPLAY_NAMES: Record<string, string> = {
  af: "Afrikaans",
  am: "Amharic",
  ar: "Arabic",
  bem: "Bemba",
  bn: "Bengali",
  de: "German",
  en: "English",
  es: "Spanish",
  fa: "Persian",
  fil: "Filipino",
  fr: "French",
  ha: "Hausa",
  hi: "Hindi",
  id: "Indonesian",
  ig: "Igbo",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
  lg: "Luganda",
  ln: "Lingala",
  loz: "Lozi",
  ms: "Malay",
  nd: "Ndebele",
  ne: "Nepali",
  nl: "Dutch",
  ny: "Chichewa",
  om: "Oromo",
  pa: "Punjabi",
  pl: "Polish",
  pt: "Portuguese",
  rn: "Kirundi",
  ru: "Russian",
  rw: "Kinyarwanda",
  sn: "Shona",
  so: "Somali",
  st: "Sesotho",
  sw: "Swahili",
  ta: "Tamil",
  te: "Telugu",
  th: "Thai",
  ti: "Tigrinya",
  tl: "Tagalog",
  tn: "Setswana",
  toi: "Tonga",
  tr: "Turkish",
  tum: "Tumbuka",
  uk: "Ukrainian",
  ur: "Urdu",
  vi: "Vietnamese",
  wo: "Wolof",
  xh: "Xhosa",
  yo: "Yoruba",
  yue: "Cantonese",
  zh: "Chinese",
  zu: "Zulu",
};

export const COMMON_LANGUAGE_OPTIONS: ReadonlyArray<{
  tag: string;
  label: string;
}> = [
  { tag: "en", label: "English (en)" },
  { tag: "es", label: "Spanish (es)" },
  { tag: "fr", label: "French (fr)" },
  { tag: "pt", label: "Portuguese (pt)" },
  { tag: "sw", label: "Swahili (sw)" },
  { tag: "ny", label: "Chichewa (ny)" },
  { tag: "bem", label: "Bemba (bem)" },
  { tag: "ar", label: "Arabic (ar)" },
  { tag: "hi", label: "Hindi (hi)" },
  { tag: "zh", label: "Chinese (zh)" },
  { tag: "sn", label: "Shona (sn)" },
  { tag: "zu", label: "Zulu (zu)" },
  { tag: "rw", label: "Kinyarwanda (rw)" },
  { tag: "ha", label: "Hausa (ha)" },
  { tag: "yo", label: "Yoruba (yo)" },
  { tag: "am", label: "Amharic (am)" },
];

/**
 * Normalizes a BCP-47 language tag or common language name into a canonical
 * BCP-47 tag (e.g. "en_GB" -> "en-GB", "Bemba" -> "bem", "fr" -> "fr").
 */
export function normalizeLanguageTag(
  raw?: string | null,
  fallback = "en",
): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned.toLowerCase() === "default") {
    return fallback;
  }

  const lower = cleaned.toLowerCase();
  if (LANGUAGE_NAME_TO_TAG[lower]) {
    return LANGUAGE_NAME_TO_TAG[lower];
  }

  // Handle labels like "French (fr)" or "Bemba (bem)"
  const parenMatch = cleaned.match(/\(([a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*)\)\s*$/);
  if (parenMatch) {
    return canonicalizeBcp47(parenMatch[1]);
  }

  // Standard BCP-47 shape: primary subtag (2-3 letters) with optional script/region subtags
  if (/^[a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*$/.test(cleaned)) {
    return canonicalizeBcp47(cleaned);
  }

  return lower;
}

function canonicalizeBcp47(tag: string): string {
  const parts = tag.replace(/_/g, "-").split("-").filter(Boolean);
  if (parts.length === 0) return "en";
  return parts
    .map((part, idx) => {
      if (idx === 0) return part.toLowerCase();
      if (part.length === 4) {
        return part[0].toUpperCase() + part.slice(1).toLowerCase();
      }
      if (part.length === 2) return part.toUpperCase();
      return part.toLowerCase();
    })
    .join("-");
}

export function getPrimaryLanguageSubtag(tag: string): string {
  const normalized = normalizeLanguageTag(tag);
  return normalized.split("-")[0].toLowerCase();
}

/**
 * Formats a language tag or name into a plain human-readable name
 * (e.g. "bem" -> "Bemba", "es-MX" -> "Spanish", "fr" -> "French").
 */
export function formatLanguageName(raw?: string | null): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned || cleaned.toLowerCase() === "default") return "English";

  const tag = normalizeLanguageTag(cleaned);
  const primary = getPrimaryLanguageSubtag(tag);

  if (TAG_DISPLAY_NAMES[tag.toLowerCase()]) {
    return TAG_DISPLAY_NAMES[tag.toLowerCase()];
  }
  if (TAG_DISPLAY_NAMES[primary]) {
    return TAG_DISPLAY_NAMES[primary];
  }

  if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
    try {
      const dn = new Intl.DisplayNames(["en"], { type: "language" });
      const resolved = dn.of(primary);
      if (resolved && resolved.toLowerCase() !== primary) {
        return resolved[0].toUpperCase() + resolved.slice(1);
      }
    } catch {
      // Ignore invalid tag for Intl.DisplayNames
    }
  }

  // If the caller already passed a readable name (like "Chitonga"), preserve its casing
  if (/^[A-Za-z\u00C0-\u024F\s'-]{4,}$/.test(cleaned)) {
    return cleaned;
  }
  return tag;
}

const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "fig",
  "no",
  "nos",
  "vol",
  "ch",
  "sec",
  "eg",
  "ie",
  "e.g",
  "i.e",
  "p",
  "pp",
  "est",
  "approx",
  "inc",
  "ltd",
  "jan",
  "feb",
  "mar",
  "apr",
  "jun",
  "jul",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
]);

function isAbbreviationBeforePeriod(text: string, periodIdx: number): boolean {
  // Check multi-part abbreviations like "e.g." or "i.e."
  if (periodIdx >= 3) {
    const four = text.slice(periodIdx - 3, periodIdx).toLowerCase();
    if (four === "e.g" || four === "i.e") {
      const before = periodIdx - 4 >= 0 ? text[periodIdx - 4] : " ";
      if (!/[A-Za-z]/.test(before)) return true;
    }
  }

  // Walk backwards over ASCII letters immediately before the period
  let start = periodIdx - 1;
  while (start >= 0 && /[A-Za-z]/.test(text[start])) {
    start -= 1;
  }
  const word = text.slice(start + 1, periodIdx);
  if (!word) return false;

  // Single capital letter initial (e.g. "J. K. Rowling" or "A. Einstein")
  if (word.length === 1 && /[A-Z]/.test(word)) {
    const prevChar = start >= 0 ? text[start] : " ";
    if (!/[A-Za-z0-9]/.test(prevChar)) return true;
  }

  // Known abbreviation list
  if (ABBREVIATIONS.has(word.toLowerCase())) {
    return true;
  }

  return false;
}

function isDecimalOrVersionPeriod(text: string, periodIdx: number): boolean {
  const prev = periodIdx > 0 ? text[periodIdx - 1] : "";
  const next = periodIdx + 1 < text.length ? text[periodIdx + 1] : "";
  return /\d/.test(prev) && /\d/.test(next);
}

function isSentenceTerminator(ch: string): boolean {
  return (
    ch === "." ||
    ch === "!" ||
    ch === "?" ||
    ch === "。" ||
    ch === "！" ||
    ch === "？" ||
    ch === "؟" ||
    ch === "।"
  );
}

function isClosingWrapper(ch: string): boolean {
  return (
    ch === '"' ||
    ch === "'" ||
    ch === ")" ||
    ch === "]" ||
    ch === "}" ||
    ch === "”" ||
    ch === "’" ||
    ch === "»" ||
    ch === "」" ||
    ch === "』"
  );
}

/**
 * Splits text into sentence segments while preserving exact character offsets
 * (`start`, `end`) in the original string so the UI can highlight the active
 * sentence (and word inside it) without altering the displayed text.
 */
export function splitIntoSentences(input: string): SentenceSegment[] {
  if (!input || !input.trim()) return [];

  const segments: SentenceSegment[] = [];
  const len = input.length;
  let segStart = 0;

  const pushSlice = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(input[s])) s += 1;
    while (e > s && /\s/.test(input[e - 1])) e -= 1;
    if (e > s) {
      segments.push({
        index: segments.length,
        text: input.slice(s, e),
        start: s,
        end: e,
      });
    }
  };

  let i = 0;
  while (i < len) {
    const ch = input[i];

    // Treat explicit line breaks as sentence boundaries so bullet lists,
    // headings, and transcripts step line-by-line cleanly.
    if (ch === "\n") {
      pushSlice(segStart, i);
      while (i < len && (input[i] === "\n" || input[i] === "\r")) {
        i += 1;
      }
      segStart = i;
      continue;
    }

    if (isSentenceTerminator(ch)) {
      if (ch === ".") {
        // Decimal numbers like 3.14 or version numbers like 2.0
        if (isDecimalOrVersionPeriod(input, i)) {
          i += 1;
          continue;
        }
        // Ellipsis "..." — consume all consecutive dots
        if (input[i + 1] === ".") {
          while (i + 1 < len && input[i + 1] === ".") {
            i += 1;
          }
          // Only split after ellipsis if followed by whitespace + uppercase/newline/end
          let lookahead = i + 1;
          while (lookahead < len && isClosingWrapper(input[lookahead])) {
            lookahead += 1;
          }
          if (lookahead >= len) {
            pushSlice(segStart, lookahead);
            segStart = lookahead;
            i = lookahead;
            continue;
          }
          if (/\s/.test(input[lookahead])) {
            let nextWord = lookahead;
            while (nextWord < len && /[ \t]/.test(input[nextWord])) {
              nextWord += 1;
            }
            if (
              nextWord >= len ||
              input[nextWord] === "\n" ||
              /[A-Z\u00C0-\u00DE]/.test(input[nextWord])
            ) {
              pushSlice(segStart, lookahead);
              segStart = lookahead;
              i = lookahead;
              continue;
            }
          }
          i += 1;
          continue;
        }
        // Abbreviations like "Dr. Vance", "e.g. sound", "Fig. 2"
        if (isAbbreviationBeforePeriod(input, i)) {
          i += 1;
          continue;
        }
        // Numbered list prefix like "1. First item" at the start of a segment
        const beforeDot = input.slice(segStart, i).trim();
        if (/^\d{1,3}$/.test(beforeDot)) {
          i += 1;
          continue;
        }
      }

      // Consume repeated terminators like "?!" or "!!" and closing quotes/brackets
      let end = i + 1;
      while (end < len && isSentenceTerminator(input[end])) {
        end += 1;
      }
      while (end < len && isClosingWrapper(input[end])) {
        end += 1;
      }

      const isCjkOrFullWidth =
        ch === "。" || ch === "！" || ch === "？" || ch === "।";

      // Split if at end of string, CJK full-width terminator, or followed by whitespace
      if (end >= len || isCjkOrFullWidth || /\s/.test(input[end])) {
        pushSlice(segStart, end);
        segStart = end;
        i = end;
        continue;
      }
    }

    i += 1;
  }

  if (segStart < len) {
    pushSlice(segStart, len);
  }

  return segments;
}

/**
 * Resolves the active word range inside a sentence from a Web Speech API
 * `boundary` event. Some browsers omit `charLength`, so we derive the word end
 * safely from the sentence text when needed.
 */
export function findWordBoundsInSentence(
  sentenceText: string,
  charIndex: number,
  charLength?: number,
): { start: number; end: number } | null {
  if (!sentenceText || charIndex < 0 || charIndex >= sentenceText.length) {
    return null;
  }
  let start = charIndex;
  while (start < sentenceText.length && /\s/.test(sentenceText[start])) {
    start += 1;
  }
  if (start >= sentenceText.length) return null;

  if (typeof charLength === "number" && charLength > 0) {
    const end = Math.min(sentenceText.length, start + charLength);
    if (end > start) return { start, end };
  }

  let end = start;
  while (end < sentenceText.length && !/[\s]/.test(sentenceText[end])) {
    end += 1;
  }
  return end > start ? { start, end } : null;
}

/**
 * Keeps speech strictly on-device: excludes browser voices explicitly marked
 * `localService === false` (cloud/network voices that transmit text off-device
 * and fail offline).
 */
export function isOnDeviceVoice(voice: VoiceLike): boolean {
  return voice.localService !== false;
}

/**
 * Lists all on-device voices matching a language tag, ordered by exact match
 * first, then primary-language match, with default voices prioritized.
 */
export function listVoicesForLanguage<V extends VoiceLike>(
  voices: readonly V[],
  languageTag: string,
): V[] {
  const target = normalizeLanguageTag(languageTag);
  const targetLower = target.toLowerCase();
  const targetPrimary = getPrimaryLanguageSubtag(target);

  const exact: V[] = [];
  const primaryMatches: V[] = [];

  for (const voice of voices) {
    if (!voice || !voice.lang || !isOnDeviceVoice(voice)) continue;
    const vNorm = normalizeLanguageTag(voice.lang, "").toLowerCase();
    if (!vNorm) continue;
    const vPrimary = vNorm.split("-")[0];

    if (vNorm === targetLower) {
      exact.push(voice);
    } else if (vPrimary === targetPrimary) {
      primaryMatches.push(voice);
    }
  }

  const sortVoices = (list: V[]) =>
    list.sort((a, b) => {
      if (Boolean(a.default) !== Boolean(b.default)) {
        return a.default ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

  return [...sortVoices(exact), ...sortVoices(primaryMatches)];
}

/**
 * Picks an on-device voice for `languageTag`, respecting a learner's saved
 * voice preference if that voice is present AND matches `languageTag`.
 * Never falls back to a voice for a different language.
 */
export function pickVoiceForLanguage<V extends VoiceLike>(
  voices: readonly V[],
  languageTag: string,
  preferredVoiceUri?: string | null,
): VoicePickResult<V> {
  const requestedTag = normalizeLanguageTag(languageTag);
  const requestedName = formatLanguageName(languageTag);
  const matching = listVoicesForLanguage(voices, requestedTag);

  if (matching.length === 0) {
    return {
      matched: false,
      voice: null,
      matchKind: "none",
      requestedTag,
      requestedName,
    };
  }

  if (preferredVoiceUri) {
    const saved = matching.find(
      (v) => v.voiceURI === preferredVoiceUri || v.name === preferredVoiceUri,
    );
    if (saved) {
      return {
        matched: true,
        voice: saved,
        matchKind: "saved",
        requestedTag,
        requestedName,
      };
    }
  }

  const first = matching[0];
  const firstNorm = normalizeLanguageTag(first.lang, "").toLowerCase();
  const matchKind =
    firstNorm === requestedTag.toLowerCase() ? "exact" : "language";

  return {
    matched: true,
    voice: first,
    matchKind,
    requestedTag,
    requestedName,
  };
}

/**
 * Builds the plain-language missing-voice explanation and concrete alternatives
 * (teacher recording and/or other languages available for this lesson).
 */
export function buildMissingVoiceFallback(params: {
  languageTag: string;
  voices: readonly VoiceLike[];
  availableLanguages?: ReadonlyArray<{
    key: string;
    tag: string;
    label?: string;
    teacherAudio?: TeacherAudioOption;
  }>;
  currentTeacherAudio?: TeacherAudioOption;
}): MissingVoiceFallback {
  const languageTag = normalizeLanguageTag(params.languageTag);
  const languageLabel = formatLanguageName(params.languageTag);
  const currentPrimary = getPrimaryLanguageSubtag(languageTag);

  const alternatives: MissingVoiceAlternative[] = [];
  const seenKeys = new Set<string>();

  for (const lang of params.availableLanguages ?? []) {
    const altTag = normalizeLanguageTag(lang.tag);
    const altPrimary = getPrimaryLanguageSubtag(altTag);
    if (altPrimary === currentPrimary) continue;
    if (seenKeys.has(lang.key)) continue;

    const hasDeviceVoice =
      listVoicesForLanguage(params.voices, altTag).length > 0;
    const hasTeacherAudio = Boolean(lang.teacherAudio?.url);
    if (!hasDeviceVoice && !hasTeacherAudio) continue;

    seenKeys.add(lang.key);
    alternatives.push({
      languageKey: lang.key,
      languageTag: altTag,
      languageLabel: lang.label || formatLanguageName(lang.tag),
      hasDeviceVoice,
      hasTeacherAudio,
      teacherAudio: lang.teacherAudio,
    });
  }

  return {
    languageTag,
    languageLabel,
    message: `This device has no voice for ${languageLabel}.`,
    teacherAudioForCurrentLanguage: params.currentTeacherAudio,
    alternatives,
  };
}

export function normalizeReadAloudSpeed(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_READ_ALOUD_SPEED;
  const clamped = Math.min(
    MAX_READ_ALOUD_SPEED,
    Math.max(MIN_READ_ALOUD_SPEED, num),
  );
  return Math.round(clamped * 100) / 100;
}

export function readSavedReadAloudSpeed(
  storage?: StorageLike | null,
): number {
  const store = storage ?? defaultBrowserStorage();
  if (!store) return DEFAULT_READ_ALOUD_SPEED;
  try {
    const raw = store.getItem(READ_ALOUD_SPEED_STORAGE_KEY);
    if (!raw) return DEFAULT_READ_ALOUD_SPEED;
    return normalizeReadAloudSpeed(Number(raw));
  } catch {
    return DEFAULT_READ_ALOUD_SPEED;
  }
}

export function saveReadAloudSpeed(
  speed: number,
  storage?: StorageLike | null,
): number {
  const normalized = normalizeReadAloudSpeed(speed);
  const store = storage ?? defaultBrowserStorage();
  if (store) {
    try {
      store.setItem(READ_ALOUD_SPEED_STORAGE_KEY, String(normalized));
    } catch {
      // Ignore storage quota / private-browsing errors
    }
  }
  return normalized;
}

export function readSavedVoicesByLanguage(
  storage?: StorageLike | null,
): Record<string, string> {
  const store = storage ?? defaultBrowserStorage();
  if (!store) return {};
  try {
    const raw = store.getItem(READ_ALOUD_VOICES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) {
        clean[normalizeLanguageTag(k).toLowerCase()] = v.trim();
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function getSavedVoiceForLanguage(
  voicesByLang: Record<string, string>,
  languageTag: string,
): string | undefined {
  const normalized = normalizeLanguageTag(languageTag).toLowerCase();
  if (voicesByLang[normalized]) return voicesByLang[normalized];
  const primary = getPrimaryLanguageSubtag(normalized);
  return voicesByLang[primary];
}

export function saveVoiceForLanguage(
  languageTag: string,
  voiceUri: string,
  storage?: StorageLike | null,
): Record<string, string> {
  const key = normalizeLanguageTag(languageTag).toLowerCase();
  const next = { ...readSavedVoicesByLanguage(storage) };
  if (voiceUri.trim()) {
    next[key] = voiceUri.trim();
  } else {
    delete next[key];
  }
  const store = storage ?? defaultBrowserStorage();
  if (store) {
    try {
      store.setItem(READ_ALOUD_VOICES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

function defaultBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Feature-detects browser Web Speech API synthesis support without touching
 * any remote service.
 */
export function isSpeechSynthesisSupported(
  win: {
    speechSynthesis?: unknown;
    SpeechSynthesisUtterance?: unknown;
  } | null = typeof window !== "undefined" ? window : null,
): boolean {
  if (!win) return false;
  const synth = win.speechSynthesis as
    | { speak?: unknown; cancel?: unknown; getVoices?: unknown }
    | undefined;
  return Boolean(
    synth &&
      typeof synth.speak === "function" &&
      typeof synth.cancel === "function" &&
      typeof win.SpeechSynthesisUtterance === "function",
  );
}

/**
 * Determines whether a Listen button should be rendered for a given content
 * block. Hides the button whenever speech synthesis is unsupported (unless a
 * teacher recording is attached), the content is locked, or there is no
 * readable text.
 */
export function shouldShowListenButton(params: {
  contentType: string;
  text?: string | null;
  speechSupported: boolean;
  hasTeacherAudio?: boolean;
  locked?: boolean;
}): boolean {
  if (params.locked) return false;
  if (!READABLE_CONTENT_TYPES.has(params.contentType as ReadAloudContentType)) {
    return false;
  }
  const hasText = Boolean(params.text && params.text.trim().length > 0);
  if (params.hasTeacherAudio) {
    return true;
  }
  if (!params.speechSupported) return false;
  return hasText;
}

/**
 * Formats a quiz question and its multiple-choice options into clean readable
 * text so learners can hear both the question and every answer option.
 */
export function formatQuizQuestionForSpeech(params: {
  index: number;
  prompt: string;
  options?: readonly string[];
}): string {
  const parts: string[] = [];
  const prompt = params.prompt.trim();
  if (prompt) {
    const ended = /[.!?。！？؟।]$/.test(prompt) ? prompt : `${prompt}.`;
    parts.push(`Question ${params.index + 1}. ${ended}`);
  }
  const options = (params.options ?? []).map((o) => o.trim()).filter(Boolean);
  if (options.length > 0) {
    options.forEach((opt, i) => {
      const ended = /[.!?。！？؟।]$/.test(opt) ? opt : `${opt}.`;
      parts.push(`Option ${i + 1}: ${ended}`);
    });
  }
  return parts.join("\n");
}
