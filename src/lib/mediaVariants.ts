import type {
  DataModePreference,
  DerivedMediaVariantKind,
  MediaVariantKind,
  UploadRecord,
  VariantProcessingStatus,
} from "./types.ts";

export type MediaCategory = "video" | "audio" | "image" | "document";

export interface MediaVersionOption {
  variant: MediaVariantKind;
  label: string;
  shortLabel: string;
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  isLight: boolean;
}

export interface MediaItemVariantsInfo {
  originalFilename: string;
  mediaCategory: MediaCategory;
  processingStatus: VariantProcessingStatus;
  processingNote?: string;
  versions: MediaVersionOption[];
  transcriptText?: string;
  transcriptFilename?: string;
}

export interface NetworkConditions {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
}

export type VersionSelectionReason =
  | "override"
  | "learner-setting-light"
  | "learner-setting-full"
  | "university-default"
  | "slow-connection"
  | "default";

export interface VersionSelectionResult {
  selected: MediaVersionOption;
  effectiveMode: "light" | "full";
  reason: VersionSelectionReason;
  reasonLabel: string;
  fallbackToOriginal: boolean;
}

const VIDEO_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
]);

const AUDIO_MIMES = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
]);

const IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export function classifyMediaMime(mimeType?: string): MediaCategory {
  const m = (mimeType || "").toLowerCase();
  if (VIDEO_MIMES.has(m)) return "video";
  if (AUDIO_MIMES.has(m)) return "audio";
  if (IMAGE_MIMES.has(m)) return "image";
  return "document";
}

export function formatMediaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return kb < 10 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

export function variantDisplayLabel(
  variant: MediaVariantKind,
  mediaCategory: MediaCategory,
): string {
  switch (variant) {
    case "light-video":
      return "Light video";
    case "audio-only":
      return "Audio only";
    case "light-image":
      return "Light image";
    case "light-audio":
      return "Light audio";
    case "transcript":
      return "Transcript";
    case "original":
    default:
      if (mediaCategory === "video") return "Full video";
      if (mediaCategory === "audio") return "Full audio";
      if (mediaCategory === "image") return "Full image";
      return "Original file";
  }
}

export function formatVersionSummary(
  variant: MediaVariantKind,
  mediaCategory: MediaCategory,
  size: number,
): string {
  return `${variantDisplayLabel(variant, mediaCategory)}, ${formatMediaSize(size)}`;
}

/**
 * Determines whether the Network Information API reports a slow or metered
 * connection (Data Saver / Save-Data enabled, slow-2g/2g/3g, or low downlink).
 */
export function isSlowOrMeteredConnection(
  net?: NetworkConditions | null,
): boolean {
  if (!net) return false;
  if (net.saveData === true) return true;
  const eff = (net.effectiveType || "").toLowerCase();
  if (eff === "slow-2g" || eff === "2g" || eff === "3g") return true;
  if (typeof net.downlink === "number" && net.downlink > 0 && net.downlink <= 1.5) {
    return true;
  }
  return false;
}

export function normalizeDataMode(value: unknown): DataModePreference {
  if (value === "light" || value === "full" || value === "auto") {
    return value;
  }
  return "auto";
}

/**
 * Resolves whether light mode is active by default (before any per-item override).
 * Precedence:
 * 1. Explicit learner setting ("light" or "full")
 * 2. University light-mode default (when learner setting is "auto")
 * 3. Slow or metered connection via Network Information API (when learner setting is "auto")
 * 4. Standard full quality otherwise
 */
export function resolveDefaultDataMode(params: {
  learnerSetting?: DataModePreference;
  universityLowDataDefault?: boolean;
  connection?: NetworkConditions | null;
}): {
  mode: "light" | "full";
  reason: Exclude<VersionSelectionReason, "override">;
  reasonLabel: string;
} {
  const setting = normalizeDataMode(params.learnerSetting);
  if (setting === "light") {
    return {
      mode: "light",
      reason: "learner-setting-light",
      reasonLabel: "Your light-mode setting",
    };
  }
  if (setting === "full") {
    return {
      mode: "full",
      reason: "learner-setting-full",
      reasonLabel: "Your full-quality setting",
    };
  }
  if (params.universityLowDataDefault) {
    return {
      mode: "light",
      reason: "university-default",
      reasonLabel: "University light-mode default",
    };
  }
  if (isSlowOrMeteredConnection(params.connection)) {
    return {
      mode: "light",
      reason: "slow-connection",
      reasonLabel: "Slow or metered connection",
    };
  }
  return {
    mode: "full",
    reason: "default",
    reasonLabel: "Standard quality",
  };
}

/**
 * Picks the best light variant for a given media item.
 */
export function pickLightVariant(
  versions: MediaVersionOption[],
  mediaCategory: MediaCategory,
): MediaVersionOption | undefined {
  const byKind = (kind: MediaVariantKind) =>
    versions.find((v) => v.variant === kind);
  if (mediaCategory === "video") {
    return byKind("light-video") ?? byKind("audio-only") ?? byKind("transcript");
  }
  if (mediaCategory === "image") {
    return byKind("light-image");
  }
  if (mediaCategory === "audio") {
    return byKind("light-audio") ?? byKind("transcript");
  }
  return undefined;
}

/**
 * Selects which concrete version of a media item should be shown, given:
 * - available versions for the item
 * - learner setting ("auto" | "light" | "full")
 * - university default low-data setting
 * - Network Information API conditions
 * - optional per-item learner override
 */
export function resolveMediaVersion(params: {
  versions: MediaVersionOption[];
  mediaCategory: MediaCategory;
  learnerSetting?: DataModePreference;
  universityLowDataDefault?: boolean;
  connection?: NetworkConditions | null;
  overrideVariant?: MediaVariantKind;
}): VersionSelectionResult | null {
  const { versions, mediaCategory } = params;
  if (versions.length === 0) return null;

  const original =
    versions.find((v) => v.variant === "original") ?? versions[0];

  if (params.overrideVariant) {
    const overridden = versions.find(
      (v) => v.variant === params.overrideVariant,
    );
    if (overridden) {
      return {
        selected: overridden,
        effectiveMode: overridden.variant === "original" ? "full" : "light",
        reason: "override",
        reasonLabel: "Chosen for this item",
        fallbackToOriginal: false,
      };
    }
  }

  const defaultChoice = resolveDefaultDataMode({
    learnerSetting: params.learnerSetting,
    universityLowDataDefault: params.universityLowDataDefault,
    connection: params.connection,
  });

  if (defaultChoice.mode === "light") {
    const light = pickLightVariant(versions, mediaCategory);
    if (light) {
      return {
        selected: light,
        effectiveMode: "light",
        reason: defaultChoice.reason,
        reasonLabel: defaultChoice.reasonLabel,
        fallbackToOriginal: false,
      };
    }
    return {
      selected: original,
      effectiveMode: "full",
      reason: defaultChoice.reason,
      reasonLabel: defaultChoice.reasonLabel,
      fallbackToOriginal: true,
    };
  }

  return {
    selected: original,
    effectiveMode: "full",
    reason: defaultChoice.reason,
    reasonLabel: defaultChoice.reasonLabel,
    fallbackToOriginal: false,
  };
}

const VARIANT_ORDER: MediaVariantKind[] = [
  "original",
  "light-video",
  "audio-only",
  "light-audio",
  "light-image",
  "transcript",
];

/**
 * Builds structured MediaItemVariantsInfo from the uploads dictionary for an
 * original upload filename. Pure function (does not read disk).
 */
export function collectMediaVariantsFromRecords(
  uploads: Record<string, UploadRecord> | undefined,
  originalFilename: string,
  options: {
    transcriptText?: string;
    fallbackMimeType?: string;
    fallbackSize?: number;
  } = {},
): MediaItemVariantsInfo | undefined {
  const original = uploads?.[originalFilename];
  const mimeType = original?.mimeType || options.fallbackMimeType || "";
  const mediaCategory = classifyMediaMime(mimeType);
  const originalSize = original?.size ?? options.fallbackSize ?? 0;

  if (!original && !options.fallbackMimeType) {
    return undefined;
  }

  const versions: MediaVersionOption[] = [
    {
      variant: "original",
      label: variantDisplayLabel("original", mediaCategory),
      shortLabel: variantDisplayLabel("original", mediaCategory),
      url: `/api/uploads/${encodeURIComponent(originalFilename)}`,
      filename: originalFilename,
      mimeType: mimeType || "application/octet-stream",
      size: originalSize,
      isLight: false,
    },
  ];

  const derivedMap = new Map<DerivedMediaVariantKind, UploadRecord>();
  if (original?.variants) {
    for (const [kind, fname] of Object.entries(original.variants) as Array<
      [DerivedMediaVariantKind, string | undefined]
    >) {
      if (!fname) continue;
      const rec = uploads?.[fname];
      if (rec) derivedMap.set(kind, rec);
    }
  }
  // Also discover any upload record linked via originalFilename
  if (uploads) {
    for (const rec of Object.values(uploads)) {
      if (
        rec.originalFilename === originalFilename &&
        rec.variant &&
        rec.variant !== "original" &&
        !derivedMap.has(rec.variant)
      ) {
        derivedMap.set(rec.variant, rec);
      }
    }
  }

  for (const kind of VARIANT_ORDER) {
    if (kind === "original") continue;
    const rec = derivedMap.get(kind);
    if (!rec) continue;
    versions.push({
      variant: kind,
      label: variantDisplayLabel(kind, mediaCategory),
      shortLabel: variantDisplayLabel(kind, mediaCategory),
      url: `/api/uploads/${encodeURIComponent(rec.filename)}`,
      filename: rec.filename,
      mimeType: rec.mimeType,
      size: rec.size,
      isLight: true,
    });
  }

  const transcriptRecord = derivedMap.get("transcript");
  const processingStatus: VariantProcessingStatus =
    original?.processingStatus ??
    (mediaCategory === "document" ? "none" : "ready");

  return {
    originalFilename,
    mediaCategory,
    processingStatus,
    processingNote: original?.processingNote,
    versions,
    transcriptText: options.transcriptText,
    transcriptFilename: transcriptRecord?.filename,
  };
}
