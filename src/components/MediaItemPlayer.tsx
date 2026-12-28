"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Image from "next/image";
import { Download, FileText, Loader2, Upload } from "lucide-react";
import {
  classifyMediaMime,
  formatMediaSize,
  formatVersionSummary,
  type MediaItemVariantsInfo,
  resolveMediaVersion,
} from "@/lib/mediaVariants";
import type { DataModePreference, MediaVariantKind } from "@/lib/types";
import { useLearnerDataMode, useNetworkInfo } from "@/lib/useNetworkInfo";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";
import type { Save } from "./UniversityBuilder";

export function MediaItemPlayer({
  courseId,
  itemId,
  itemTitle,
  fileUrl,
  fileName,
  mimeType,
  fileSize,
  initialMedia,
  transcript,
  translatedTranscript,
  selectedLanguage,
  courseLanguage = "en",
  availableLanguages,
  onSelectLanguage,
  learnerDataMode = "auto",
  universityLowDataDefault = false,
  isEditor = false,
  isGuest = false,
  save,
}: {
  courseId: string;
  itemId: string;
  itemTitle: string;
  fileUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  initialMedia?: MediaItemVariantsInfo;
  transcript?: string;
  translatedTranscript?: string;
  selectedLanguage?: string;
  courseLanguage?: string;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  learnerDataMode?: DataModePreference;
  universityLowDataDefault?: boolean;
  isEditor?: boolean;
  isGuest?: boolean;
  save: Save;
}) {
  const transcriptRegionId = useId();
  const connection = useNetworkInfo();
  const { dataMode } = useLearnerDataMode(learnerDataMode, isGuest);
  const [polledMedia, setPolledMedia] = useState<
    MediaItemVariantsInfo | undefined
  >(undefined);
  const [overrideVariant, setOverrideVariant] = useState<
    MediaVariantKind | undefined
  >(undefined);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [showOriginalTranscript, setShowOriginalTranscript] = useState(false);
  const [editedTranscript, setEditedTranscript] = useState<string | null>(null);

  const media =
    polledMedia && polledMedia.originalFilename === initialMedia?.originalFilename
      ? polledMedia
      : initialMedia;
  const draftTranscript =
    editedTranscript ?? (transcript || media?.transcriptText || "");

  // Poll lightly while server-side FFmpeg versions are still being generated
  const processingStatus = media?.processingStatus;
  const originalFilename = media?.originalFilename;
  useEffect(() => {
    if (
      !originalFilename ||
      (processingStatus !== "pending" && processingStatus !== "processing")
    ) {
      return;
    }
    let active = true;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      if (attempts > 40) {
        clearInterval(timer);
        return;
      }
      try {
        const res = await fetch(
          `/api/uploads/${encodeURIComponent(originalFilename)}/variants`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { media?: MediaItemVariantsInfo };
        if (active && data.media) {
          setPolledMedia(data.media);
          if (
            data.media.processingStatus !== "pending" &&
            data.media.processingStatus !== "processing"
          ) {
            clearInterval(timer);
          }
        }
      } catch {
        // Ignore transient network errors while polling
      }
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [originalFilename, processingStatus]);

  const effectiveMedia = useMemo<MediaItemVariantsInfo | undefined>(() => {
    if (media) return media;
    if (!fileUrl) return undefined;
    const cat = classifyMediaMime(mimeType);
    return {
      originalFilename: fileName || "file",
      mediaCategory: cat,
      processingStatus: "none",
      versions: [
        {
          variant: "original",
          label:
            cat === "video"
              ? "Full video"
              : cat === "audio"
                ? "Full audio"
                : cat === "image"
                  ? "Full image"
                  : "Original file",
          shortLabel: "Original",
          url: fileUrl,
          filename: fileName || "file",
          mimeType: mimeType || "application/octet-stream",
          size: fileSize ?? 0,
          isLight: false,
        },
      ],
      transcriptText: transcript,
    };
  }, [media, fileUrl, fileName, mimeType, fileSize, transcript]);

  const selection = useMemo(() => {
    if (!effectiveMedia) return null;
    return resolveMediaVersion({
      versions: effectiveMedia.versions,
      mediaCategory: effectiveMedia.mediaCategory,
      learnerSetting: dataMode,
      universityLowDataDefault,
      connection,
      overrideVariant,
    });
  }, [
    effectiveMedia,
    dataMode,
    universityLowDataDefault,
    connection,
    overrideVariant,
  ]);

  const activeOriginalTranscript =
    transcript?.trim() || effectiveMedia?.transcriptText?.trim() || "";
  const hasTranslatedTranscript = Boolean(
    translatedTranscript?.trim() &&
      selectedLanguage &&
      selectedLanguage !== "default",
  );
  const displayedTranscript =
    hasTranslatedTranscript && !showOriginalTranscript
      ? translatedTranscript!.trim()
      : activeOriginalTranscript;

  const isVideoOrAudio =
    effectiveMedia?.mediaCategory === "video" ||
    effectiveMedia?.mediaCategory === "audio";

  async function handleTranscriptFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setEditedTranscript(text.trim());
    e.target.value = "";
  }

  if (!effectiveMedia && !displayedTranscript && !isEditor) {
    return null;
  }

  const selected = selection?.selected;
  const otherVersions = (effectiveMedia?.versions ?? []).filter(
    (v) => v.variant !== selected?.variant,
  );
  const isProcessing =
    effectiveMedia?.processingStatus === "pending" ||
    effectiveMedia?.processingStatus === "processing";

  return (
    <div className="mt-3 space-y-2.5 rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
      {selected && effectiveMedia && (
        <>
          <div className="row between flow text-xs">
            <div className="row flow gap-2">
              <span
                className="inline-flex items-center rounded-full bg-[#e2e9df] px-2.5 py-0.5 font-semibold text-[#164a43]"
                role="status"
              >
                {formatVersionSummary(
                  selected.variant,
                  effectiveMedia.mediaCategory,
                  selected.size,
                )}
              </span>
              {selection && (
                <span className="text-[#506763]">{selection.reasonLabel}</span>
              )}
            </div>
            <a
              className="text-link text-xs"
              href={selected.url}
              download={fileName || selected.filename}
            >
              <Download size={13} />
              Download ({formatMediaSize(selected.size)})
            </a>
          </div>

          {isProcessing && (
            <div
              className="flex items-center gap-2 rounded border border-[#d9ded6] bg-white px-2.5 py-1.5 text-xs text-[#506763]"
              role="status"
            >
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              <span>
                Preparing lighter versions on the server — showing{" "}
                {formatVersionSummary(
                  selected.variant,
                  effectiveMedia.mediaCategory,
                  selected.size,
                )}{" "}
                for now.
              </span>
            </div>
          )}

          {effectiveMedia.processingStatus === "failed" &&
            effectiveMedia.processingNote &&
            isEditor && (
              <div className="text-xs text-[#8c3517]" role="status">
                {effectiveMedia.processingNote}
              </div>
            )}

          {selected.variant !== "transcript" && (
            <div>
              {selected.mimeType.startsWith("video/") ? (
                <video
                  key={selected.url}
                  controls
                  preload="metadata"
                  className="w-full max-h-[420px] rounded-lg bg-black"
                  aria-label={`${itemTitle} (${selected.label})`}
                  aria-describedby={
                    displayedTranscript ? transcriptRegionId : undefined
                  }
                >
                  <source src={selected.url} type={selected.mimeType} />
                  Your browser cannot play this video. Use the download link
                  above.
                </video>
              ) : selected.mimeType.startsWith("audio/") ? (
                <audio
                  key={selected.url}
                  controls
                  preload="metadata"
                  className="w-full"
                  aria-label={`${itemTitle} (${selected.label})`}
                  aria-describedby={
                    displayedTranscript ? transcriptRegionId : undefined
                  }
                >
                  <source src={selected.url} type={selected.mimeType} />
                  Your browser cannot play this audio. Use the download link
                  above.
                </audio>
              ) : selected.mimeType.startsWith("image/") ? (
                <Image
                  key={selected.url}
                  src={selected.url}
                  alt={itemTitle}
                  width={800}
                  height={600}
                  unoptimized
                  className="h-auto w-auto max-w-full max-h-[420px] rounded-lg border border-[#d9ded6]"
                />
              ) : null}
            </div>
          )}

          {otherVersions.length > 0 && (
            <div
              className="row flow text-xs pt-1"
              aria-label="Other available versions"
            >
              <span className="text-[#506763] font-medium">
                Other versions:
              </span>
              {otherVersions.map((v) => (
                <button
                  key={v.variant}
                  type="button"
                  className="btn compact pale text-xs"
                  onClick={() => {
                    setOverrideVariant(v.variant);
                    if (v.variant === "transcript") {
                      setTranscriptOpen(true);
                    }
                  }}
                >
                  {formatVersionSummary(
                    v.variant,
                    effectiveMedia.mediaCategory,
                    v.size,
                  )}
                </button>
              ))}
              {overrideVariant && (
                <button
                  type="button"
                  className="text-link text-xs"
                  onClick={() => setOverrideVariant(undefined)}
                >
                  Use default
                </button>
              )}
            </div>
          )}
        </>
      )}

      {(displayedTranscript || isVideoOrAudio) && (
        <section
          id={transcriptRegionId}
          aria-label={`Transcript for ${itemTitle}`}
          className="rounded-lg border border-[#d9ded6] bg-white p-3 space-y-2"
        >
          <div className="row between flow">
            <div className="row gap-1.5 text-xs font-semibold text-[#164a43]">
              <FileText size={14} aria-hidden="true" />
              <span>Transcript</span>
              {hasTranslatedTranscript && !showOriginalTranscript && (
                <span className="rounded bg-[#e2e9df] px-1.5 py-0.5 text-[11px]">
                  {selectedLanguage}
                </span>
              )}
            </div>
            <div className="row flow gap-2 text-xs">
              {hasTranslatedTranscript && activeOriginalTranscript && (
                <button
                  type="button"
                  className="text-link text-xs"
                  onClick={() => setShowOriginalTranscript((prev) => !prev)}
                >
                  {showOriginalTranscript
                    ? `Show ${selectedLanguage} translation`
                    : "Show original transcript"}
                </button>
              )}
              {displayedTranscript && selected?.variant !== "transcript" && (
                <button
                  type="button"
                  className="text-link text-xs"
                  aria-expanded={transcriptOpen}
                  onClick={() => setTranscriptOpen((prev) => !prev)}
                >
                  {transcriptOpen ? "Hide transcript" : "Read transcript"}
                </button>
              )}
            </div>
          </div>

          {displayedTranscript ? (
            <ReadAloudBlock
              contentType="transcript"
              text={displayedTranscript}
              languageTag={
                hasTranslatedTranscript && !showOriginalTranscript
                  ? selectedLanguage
                  : courseLanguage
              }
              label="Listen to transcript"
              ariaLabel={`Listen to transcript for ${itemTitle}`}
              compact
              isGuest={isGuest}
              renderText={transcriptOpen || selected?.variant === "transcript"}
              textClassName="whitespace-pre-wrap text-sm leading-relaxed text-[#172f31]"
              availableLanguages={availableLanguages}
              onSelectLanguage={onSelectLanguage}
              onBeforePlay={() => setTranscriptOpen(true)}
            >
              {transcriptOpen || selected?.variant === "transcript"
                ? undefined
                : () => (
                    <p className="text-xs opacity-80 m-0">
                      Accessible text transcript available (
                      {formatMediaSize(
                        new TextEncoder().encode(displayedTranscript).length,
                      )}
                      ).
                    </p>
                  )}
            </ReadAloudBlock>
          ) : (
            <p className="text-xs opacity-75 m-0">
              No transcript added yet.
            </p>
          )}

          {isEditor && (
            <details className="pt-1">
              <summary className="text-xs">
                {activeOriginalTranscript
                  ? "Edit or replace transcript"
                  : "Add or upload transcript"}
              </summary>
              <form
                className="fields"
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditedTranscript(null);
                  void save(
                    {
                      action: "setItemTranscript",
                      courseId,
                      itemId,
                      transcript: draftTranscript,
                    },
                    e.currentTarget,
                  );
                }}
              >
                <div className="row flow">
                  <label className="btn compact pale cursor-pointer text-xs">
                    <Upload size={14} />
                    Load transcript file (.txt, .vtt, .srt, .md)
                    <input
                      type="file"
                      accept=".txt,.vtt,.srt,.md,text/plain"
                      onChange={handleTranscriptFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                <label className="text-xs">
                  Transcript text
                  <textarea
                    rows={5}
                    maxLength={50000}
                    value={draftTranscript}
                    onChange={(e) => setEditedTranscript(e.target.value)}
                    placeholder="Type or paste the transcript for this recording..."
                  />
                </label>
                <button type="submit" className="btn compact">
                  Save transcript
                </button>
              </form>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
