"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Share2, WifiOff } from "lucide-react";
import {
  calculateCustomPackageBytes,
  type CoursePackageSizeSummary,
  type ItemVariantChoice,
  type PackageMode,
} from "@/lib/coursePackageSizes";
import {
  formatMediaSize,
  resolveDefaultDataMode,
} from "@/lib/mediaVariants";
import {
  type OfflineCoursePackage,
  saveOfflineCourse,
  shareOrDownloadCoursePackage,
} from "@/lib/offline";
import {
  getUnlockedOfflineKey,
  hasOfflineAccount,
  OFFLINE_MIN_PIN_LENGTH,
  OFFLINE_RECOMMENDED_PIN_LENGTH,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { formatTtsString, getTtsStrings } from "@/lib/tts/i18n";
import type { DataModePreference } from "@/lib/types";
import { useLearnerDataMode, useNetworkInfo } from "@/lib/useNetworkInfo";

export function CourseDownloadClient({
  universityId,
  universityName,
  courseId,
  courseTitle,
  courseDepartment,
  ownerEmail,
  initialDataMode,
  universityLowDataDefault,
  hasPass = false,
  preferredLanguage,
  summary,
}: {
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  courseDepartment: string;
  ownerEmail: string;
  initialDataMode: DataModePreference;
  universityLowDataDefault: boolean;
  hasPass?: boolean;
  preferredLanguage?: string;
  summary: CoursePackageSizeSummary;
}) {
  const ttsStrings = useMemo(
    () => getTtsStrings(preferredLanguage),
    [preferredLanguage],
  );
  const connection = useNetworkInfo();
  const { dataMode } = useLearnerDataMode(initialDataMode, !ownerEmail);
  const recommendation = useMemo(
    () =>
      resolveDefaultDataMode({
        learnerSetting: dataMode,
        universityLowDataDefault,
        connection,
      }),
    [dataMode, universityLowDataDefault, connection],
  );

  const [pickedMode, setPickedMode] = useState<PackageMode | null>(null);
  const mode: PackageMode = pickedMode ?? recommendation.mode;
  // Enhanced audio is ALWAYS unchecked by default (especially in low-data mode)
  const [includeEnhancedAudio, setIncludeEnhancedAudio] = useState(false);

  const [customChoices, setCustomChoices] = useState<
    Record<string, ItemVariantChoice>
  >(() => {
    const initial: Record<string, ItemVariantChoice> = {};
    for (const item of summary.items) {
      if (item.hasFile) {
        initial[item.itemId] = item.defaultLightVariant;
      }
    }
    return initial;
  });

  const [downloading, setDownloading] = useState(false);
  const [downloadedPkg, setDownloadedPkg] =
    useState<OfflineCoursePackage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pinPromptMode, setPinPromptMode] = useState<"setup" | "unlock" | null>(
    null,
  );
  const [offlinePin, setOfflinePin] = useState("");
  const [offlinePinConfirm, setOfflinePinConfirm] = useState("");
  const [offlinePinError, setOfflinePinError] = useState<string | null>(null);

  const customSize = useMemo(
    () => calculateCustomPackageBytes(summary, customChoices),
    [summary, customChoices],
  );

  const enhancedAudioExtraBytes =
    hasPass && includeEnhancedAudio && summary.hasEnhancedAudio
      ? summary.enhancedAudioBytes
      : 0;

  const selectedBytes =
    (mode === "light"
      ? summary.lightTotalBytes
      : mode === "full"
        ? summary.fullTotalBytes
        : customSize.totalBytes) + enhancedAudioExtraBytes;

  const fullLabel = formatMediaSize(summary.fullTotalBytes);
  const lightLabel = formatMediaSize(summary.lightTotalBytes);
  const selectedLabel = formatMediaSize(selectedBytes);

  function buildPackageUrl(): string {
    const base = `/api/universities/${encodeURIComponent(universityId)}/courses/${encodeURIComponent(courseId)}/package`;
    const params = new URLSearchParams();
    params.set("mode", mode);
    if (mode === "custom") {
      params.set("variants", JSON.stringify(customChoices));
    }
    if (hasPass && includeEnhancedAudio && summary.hasEnhancedAudio) {
      params.set("includeEnhancedAudio", "1");
    }
    return `${base}?${params.toString()}`;
  }

  async function fetchSelectedPackage(): Promise<OfflineCoursePackage | null> {
    const res = await fetch(buildPackageUrl());
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(err.error || "Could not build course package.");
      return null;
    }
    return (await res.json()) as OfflineCoursePackage;
  }

  async function saveToOfflineLibrary(key: CryptoKey) {
    setDownloading(true);
    setNotice(null);
    try {
      const pkg = await fetchSelectedPackage();
      if (!pkg) return;
      await saveOfflineCourse(pkg, ownerEmail, key);
      setDownloadedPkg(pkg);
      setPinPromptMode(null);
      setOfflinePin("");
      setOfflinePinConfirm("");
      setOfflinePinError(null);
      const modeName =
        pkg.packageMode === "light"
          ? "light"
          : pkg.packageMode === "custom"
            ? "custom"
            : "full";
      const omittedMsg = pkg.omittedFiles?.length
        ? ` Note: ${pkg.omittedFiles.length} file(s) were left out (${pkg.omittedFiles.map((f) => f.fileName).join(", ")}).`
        : "";
      setNotice(
        `Saved encrypted ${modeName} package for “${pkg.title}” (${selectedLabel}). Open it anytime without internet at /offline.${omittedMsg}`,
      );
    } finally {
      setDownloading(false);
    }
  }

  async function handleSaveOfflineClick() {
    if (!ownerEmail) {
      setNotice("Sign in to save courses for offline study.");
      return;
    }
    const cachedKey = getUnlockedOfflineKey(ownerEmail);
    if (cachedKey) {
      await saveToOfflineLibrary(cachedKey);
      return;
    }
    const exists = await hasOfflineAccount(ownerEmail);
    setOfflinePinError(null);
    setOfflinePin("");
    setOfflinePinConfirm("");
    setPinPromptMode(exists ? "unlock" : "setup");
  }

  async function handleDownloadFileOnly() {
    setDownloading(true);
    setNotice(null);
    try {
      const pkg = await fetchSelectedPackage();
      if (!pkg) return;
      setDownloadedPkg(pkg);
      await shareOrDownloadCoursePackage(pkg);
      setNotice(
        `Downloaded ${pkg.packageMode || mode} package file for “${pkg.title}”. You can import it on any device at /offline.`,
      );
    } finally {
      setDownloading(false);
    }
  }

  async function handleOfflinePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ownerEmail || !pinPromptMode) return;
    setOfflinePinError(null);
    if (pinPromptMode === "setup") {
      if (offlinePin.trim() !== offlinePinConfirm.trim()) {
        setOfflinePinError("The two offline PIN entries do not match.");
        return;
      }
      try {
        const profileRes = await fetch("/api/account/offline-profile", {
          cache: "no-store",
        });
        const profile = profileRes.ok
          ? ((await profileRes.json()) as {
              displayName?: string;
              studentId?: string;
            })
          : {};
        const { key } = await registerOfflineAccount({
          email: ownerEmail,
          displayName: profile.displayName || ownerEmail,
          studentId: profile.studentId,
          offlinePin,
        });
        await saveToOfflineLibrary(key);
      } catch (err) {
        setOfflinePinError(
          err instanceof Error ? err.message : "Could not save offline PIN.",
        );
      }
      return;
    }

    const res = await unlockOfflineAccount(ownerEmail, offlinePin);
    if (!res.ok) {
      setOfflinePinError(res.error);
      setOfflinePin("");
      return;
    }
    await saveToOfflineLibrary(res.key);
  }

  const mediaItems = summary.items.filter((i) => i.hasFile);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <Link
          href={`/university?id=${encodeURIComponent(universityId)}&course=${encodeURIComponent(courseId)}#${encodeURIComponent(courseId)}`}
          className="text-link text-sm"
        >
          <ArrowLeft size={15} />
          Back to {courseTitle}
        </Link>
      </div>

      <section className="panel space-y-3">
        <div className="kicker">
          <WifiOff size={15} />
          Download for offline study · {universityName} · {courseDepartment}
        </div>
        <h1>{courseTitle}</h1>
        <p className="text-base font-medium text-[#172f31]" role="status">
          {summary.hasLightSavings
            ? `This course is ${fullLabel}, or ${lightLabel} in light mode.`
            : `This course is ${fullLabel} to download.`}
        </p>
        {recommendation.mode === "light" && (
          <p className="text-xs">
            Light mode is pre-selected ({recommendation.reasonLabel.toLowerCase()}
            ). You can switch to full quality or choose item by item below.
          </p>
        )}
        {summary.hasPendingVariants && (
          <p className="text-xs text-[#8c3517]" role="status">
            Some lighter media versions are still being prepared on the server.
            Items still processing will use their original file until ready.
          </p>
        )}
      </section>

      {notice && (
        <div className="panel text-sm" role="status">
          {notice}{" "}
          {downloadedPkg && (
            <Link href="/offline" className="underline font-semibold ml-1">
              Open offline library →
            </Link>
          )}
        </div>
      )}

      <section className="panel space-y-4">
        <div className="kicker">Choose package size</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label
            className={`block rounded-lg border p-3 cursor-pointer ${
              mode === "light"
                ? "border-[#164a43] bg-white"
                : "border-[#d9ded6] bg-[#faf9f4]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <input
                type="radio"
                name="packageMode"
                value="light"
                checked={mode === "light"}
                onChange={() => setPickedMode("light")}
              />
              Light mode
            </div>
            <div className="mt-1 text-lg font-bold text-[#164a43]">
              {lightLabel}
            </div>
            <div className="text-xs opacity-80">
              Light video, compressed images, low-bitrate audio, and full
              transcripts.
            </div>
          </label>

          <label
            className={`block rounded-lg border p-3 cursor-pointer ${
              mode === "full"
                ? "border-[#164a43] bg-white"
                : "border-[#d9ded6] bg-[#faf9f4]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <input
                type="radio"
                name="packageMode"
                value="full"
                checked={mode === "full"}
                onChange={() => setPickedMode("full")}
              />
              Full quality
            </div>
            <div className="mt-1 text-lg font-bold text-[#164a43]">
              {fullLabel}
            </div>
            <div className="text-xs opacity-80">
              Original uploaded video, audio, images, documents, and
              transcripts.
            </div>
          </label>

          <label
            className={`block rounded-lg border p-3 cursor-pointer ${
              mode === "custom"
                ? "border-[#164a43] bg-white"
                : "border-[#d9ded6] bg-[#faf9f4]"
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <input
                type="radio"
                name="packageMode"
                value="custom"
                checked={mode === "custom"}
                onChange={() => setPickedMode("custom")}
              />
              Choose per item
            </div>
            <div className="mt-1 text-lg font-bold text-[#164a43]">
              {formatMediaSize(customSize.totalBytes)}
            </div>
            <div className="text-xs opacity-80">
              Pick light, audio-only, transcript, full, or skip for each file.
            </div>
          </label>
        </div>

        {mediaItems.length > 0 && (
          <div className="space-y-3 border-t pt-4">
            <div className="kicker">
              Files in this course ({mediaItems.length})
            </div>
            {mediaItems.map((item) => {
              const currentChoice: ItemVariantChoice =
                mode === "light"
                  ? item.defaultLightVariant
                  : mode === "full"
                    ? item.defaultFullVariant
                    : (customChoices[item.itemId] ?? item.defaultLightVariant);
              return (
                <div
                  key={item.itemId}
                  className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-2"
                >
                  <div className="row between flow">
                    <div>
                      <div className="font-semibold text-sm">{item.title}</div>
                      <div className="text-xs opacity-75">
                        {item.fileName || item.mediaCategory} · Full{" "}
                        {formatMediaSize(item.fullBytes)}
                        {item.lightBytes < item.fullBytes
                          ? ` · Light ${formatMediaSize(item.lightBytes)}`
                          : ""}
                      </div>
                    </div>
                    {mode === "custom" ? (
                      <select
                        aria-label={`Version for ${item.title}`}
                        value={currentChoice}
                        onChange={(e) =>
                          setCustomChoices((prev) => ({
                            ...prev,
                            [item.itemId]: e.target.value as ItemVariantChoice,
                          }))
                        }
                        className="rounded border border-[#b6c5bd] bg-white px-2.5 py-1.5 text-xs"
                      >
                        {item.versions.map((v) => (
                          <option key={v.variant} value={v.variant}>
                            {v.label}, {formatMediaSize(v.size)}
                          </option>
                        ))}
                        <option value="none">
                          Notes &amp; transcript only (0 B media)
                        </option>
                      </select>
                    ) : (
                      <span className="text-xs font-semibold text-[#164a43]">
                        {(() => {
                          const v = item.versions.find(
                            (opt) => opt.variant === currentChoice,
                          );
                          return v
                            ? `${v.label}, ${formatMediaSize(v.size)}`
                            : "Notes only";
                        })()}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {hasPass && summary.hasEnhancedAudio && (
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-1.5">
            <label className="inline-flex items-start gap-2 cursor-pointer text-sm font-semibold text-[#172f31]">
              <input
                type="checkbox"
                checked={includeEnhancedAudio}
                onChange={(e) => setIncludeEnhancedAudio(e.target.checked)}
              />
              <span>
                {formatTtsString(ttsStrings.offlineCheckboxLabel, {
                  size: formatMediaSize(summary.enhancedAudioBytes),
                })}
              </span>
            </label>
            <p className="m-0 text-xs opacity-80">
              {recommendation.mode === "light" || mode === "light"
                ? ttsStrings.offlineLowDataHint
                : ttsStrings.offlineStandardHint}
            </p>
          </div>
        )}

        <div className="row flow border-t pt-4">
          <button
            type="button"
            className="btn"
            disabled={downloading}
            onClick={handleSaveOfflineClick}
          >
            <Download size={16} />
            {downloading
              ? "Preparing package..."
              : `Save for offline (${selectedLabel})`}
          </button>
          <button
            type="button"
            className="btn pale"
            disabled={downloading}
            onClick={handleDownloadFileOnly}
          >
            <Share2 size={16} />
            Download file ({selectedLabel})
          </button>
          {downloadedPkg && (
            <Link className="text-link" href="/offline">
              Open offline library
            </Link>
          )}
        </div>

        {pinPromptMode && (
          <form
            onSubmit={handleOfflinePinSubmit}
            className="panel fields text-xs my-2"
          >
            <div className="kicker">
              {pinPromptMode === "setup"
                ? "Set a separate offline PIN for this device"
                : "Enter your device offline PIN"}
            </div>
            <p>
              {pinPromptMode === "setup"
                ? `Choose a separate offline PIN or passphrase (at least ${OFFLINE_MIN_PIN_LENGTH} characters; ${OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended) to encrypt this course on this device. Do not reuse your online sign-in PIN.`
                : "Enter your separate device offline PIN to encrypt and save this course to your offline library."}
            </p>
            <label>
              Device offline PIN
              <input
                type="password"
                required
                autoComplete="new-password"
                minLength={
                  pinPromptMode === "setup" ? OFFLINE_MIN_PIN_LENGTH : 1
                }
                value={offlinePin}
                onChange={(e) => setOfflinePin(e.target.value)}
                placeholder={
                  pinPromptMode === "setup"
                    ? "Different from your online sign-in PIN"
                    : "Your device offline PIN"
                }
              />
            </label>
            {pinPromptMode === "setup" && (
              <label>
                Confirm device offline PIN
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  minLength={OFFLINE_MIN_PIN_LENGTH}
                  value={offlinePinConfirm}
                  onChange={(e) => setOfflinePinConfirm(e.target.value)}
                  placeholder="Re-enter your device offline PIN"
                />
              </label>
            )}
            {offlinePinError && (
              <div className="text-xs text-[#8A1F11]" role="alert">
                {offlinePinError}
              </div>
            )}
            <div className="row flow">
              <button
                type="submit"
                disabled={downloading}
                className="btn compact"
              >
                {downloading ? "Encrypting..." : "Encrypt & save offline"}
              </button>
              <button
                type="button"
                className="text-link"
                onClick={() => setPinPromptMode(null)}
              >
                Cancel
              </button>
              {pinPromptMode === "unlock" && (
                <Link className="text-link" href="/offline">
                  Forgot offline PIN?
                </Link>
              )}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
