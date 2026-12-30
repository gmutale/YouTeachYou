import {
  classifyMediaMime,
  collectMediaVariantsFromRecords,
  type MediaCategory,
  type MediaItemVariantsInfo,
  type MediaVersionOption,
  pickLightVariant,
} from "./mediaVariants.ts";
import type {
  CuratedItem,
  MediaVariantKind,
  TtsAudioRecord,
  UploadRecord,
  VariantProcessingStatus,
} from "./types.ts";

export type PackageMode = "light" | "full" | "custom";
export type ItemVariantChoice = MediaVariantKind | "none";

export interface CourseDownloadItemSummary {
  itemId: string;
  title: string;
  type: CuratedItem["type"];
  hasFile: boolean;
  fileName?: string;
  mediaCategory: MediaCategory;
  processingStatus: VariantProcessingStatus;
  versions: MediaVersionOption[];
  defaultFullVariant: ItemVariantChoice;
  defaultLightVariant: ItemVariantChoice;
  fullBytes: number;
  lightBytes: number;
}

export interface CoursePackageSizeSummary {
  baseBytes: number;
  fullMediaBytes: number;
  lightMediaBytes: number;
  fullTotalBytes: number;
  lightTotalBytes: number;
  hasLightSavings: boolean;
  hasPendingVariants: boolean;
  enhancedAudioBytes: number;
  enhancedAudioCount: number;
  hasEnhancedAudio: boolean;
  items: CourseDownloadItemSummary[];
}

export function extractFilenameFromFileUrl(url?: string): string | null {
  if (!url || !url.startsWith("/api/uploads/")) return null;
  const raw = url.slice("/api/uploads/".length);
  if (!raw || raw.includes("?") || raw.includes("#") || raw.includes("/")) {
    return null;
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function pickPackageVariantForItem(
  versions: MediaVersionOption[],
  mediaCategory: MediaCategory,
  mode: PackageMode,
  customChoice?: ItemVariantChoice,
): {
  choice: ItemVariantChoice;
  option?: MediaVersionOption;
  bytes: number;
} {
  if (versions.length === 0) {
    return { choice: "none", option: undefined, bytes: 0 };
  }

  const original =
    versions.find((v) => v.variant === "original") ?? versions[0];

  if (mode === "custom" && customChoice) {
    if (customChoice === "none") {
      return { choice: "none", option: undefined, bytes: 0 };
    }
    const chosen = versions.find((v) => v.variant === customChoice);
    if (chosen) {
      return { choice: chosen.variant, option: chosen, bytes: chosen.size };
    }
  }

  if (mode === "light") {
    const light = pickLightVariant(versions, mediaCategory);
    if (light) {
      return { choice: light.variant, option: light, bytes: light.size };
    }
    return { choice: original.variant, option: original, bytes: original.size };
  }

  return { choice: original.variant, option: original, bytes: original.size };
}

export type PackageSizeItemInput = Pick<
  CuratedItem,
  "id" | "title" | "type" | "notes" | "transcript" | "fileUrl" | "fileName" | "fileSize" | "mimeType"
> & {
  locked?: boolean;
  media?: MediaItemVariantsInfo;
};

/**
 * Calculates full and light package sizes up front for a course's unlocked items.
 * Pure and safe to run on both server and client.
 */
export function calculateCoursePackageSizes(
  items: PackageSizeItemInput[],
  uploads?: Record<string, UploadRecord>,
  options: {
    baseMetadataBytes?: number;
    enhancedAudioRecords?: ReadonlyArray<Pick<TtsAudioRecord, "itemId" | "sizeBytes" | "stale">>;
  } = {},
): CoursePackageSizeSummary {
  const unlocked = items.filter((i) => !i.locked);
  const unlockedIds = new Set(unlocked.map((i) => i.id));
  let textBytes = 0;
  let fullMediaBytes = 0;
  let lightMediaBytes = 0;
  let hasPendingVariants = false;

  const summaries: CourseDownloadItemSummary[] = unlocked.map((item) => {
    textBytes +=
      (item.title?.length ?? 0) +
      (item.notes?.length ?? 0) +
      (item.transcript?.length ?? 0) +
      160;

    let media = item.media;
    if (!media && item.fileUrl) {
      const fname = extractFilenameFromFileUrl(item.fileUrl);
      if (fname) {
        media = collectMediaVariantsFromRecords(uploads, fname, {
          transcriptText: item.transcript,
          fallbackMimeType: item.mimeType,
          fallbackSize: item.fileSize,
        });
      }
    }

    if (!media || media.versions.length === 0) {
      return {
        itemId: item.id,
        title: item.title,
        type: item.type,
        hasFile: false,
        fileName: item.fileName,
        mediaCategory: classifyMediaMime(item.mimeType),
        processingStatus: "none",
        versions: [],
        defaultFullVariant: "none",
        defaultLightVariant: "none",
        fullBytes: 0,
        lightBytes: 0,
      };
    }

    if (
      media.processingStatus === "pending" ||
      media.processingStatus === "processing"
    ) {
      hasPendingVariants = true;
    }

    const fullPick = pickPackageVariantForItem(
      media.versions,
      media.mediaCategory,
      "full",
    );
    const lightPick = pickPackageVariantForItem(
      media.versions,
      media.mediaCategory,
      "light",
    );

    fullMediaBytes += fullPick.bytes;
    lightMediaBytes += lightPick.bytes;

    return {
      itemId: item.id,
      title: item.title,
      type: item.type,
      hasFile: true,
      fileName: item.fileName,
      mediaCategory: media.mediaCategory,
      processingStatus: media.processingStatus,
      versions: media.versions,
      defaultFullVariant: fullPick.choice,
      defaultLightVariant: lightPick.choice,
      fullBytes: fullPick.bytes,
      lightBytes: lightPick.bytes,
    };
  });

  const baseBytes =
    typeof options.baseMetadataBytes === "number"
      ? options.baseMetadataBytes
      : Math.max(1024, textBytes + 512);

  let enhancedAudioBytes = 0;
  let enhancedAudioCount = 0;
  for (const rec of options.enhancedAudioRecords ?? []) {
    if (rec.stale) continue;
    if (!unlockedIds.has(rec.itemId)) continue;
    if (rec.sizeBytes > 0) {
      enhancedAudioBytes += rec.sizeBytes;
      enhancedAudioCount += 1;
    }
  }

  return {
    baseBytes,
    fullMediaBytes,
    lightMediaBytes,
    fullTotalBytes: baseBytes + fullMediaBytes,
    lightTotalBytes: baseBytes + lightMediaBytes,
    hasLightSavings: lightMediaBytes < fullMediaBytes,
    hasPendingVariants,
    enhancedAudioBytes,
    enhancedAudioCount,
    hasEnhancedAudio: enhancedAudioCount > 0,
    items: summaries,
  };
}

export function calculateCustomPackageBytes(
  summary: CoursePackageSizeSummary,
  choices: Record<string, ItemVariantChoice>,
): { mediaBytes: number; totalBytes: number } {
  let mediaBytes = 0;
  for (const item of summary.items) {
    if (!item.hasFile) continue;
    const pick = pickPackageVariantForItem(
      item.versions,
      item.mediaCategory,
      "custom",
      choices[item.itemId] ?? item.defaultLightVariant,
    );
    mediaBytes += pick.bytes;
  }
  return {
    mediaBytes,
    totalBytes: summary.baseBytes + mediaBytes,
  };
}
