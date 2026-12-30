"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { formatMediaSize } from "@/lib/mediaVariants";
import { formatLanguageName, normalizeLanguageTag } from "@/lib/readAloud";
import { formatTtsString, getTtsStrings } from "@/lib/tts/i18n";
import type { CourseTtsStatusSummary, LessonTtsStatus } from "@/lib/tts/service";
import type { TtsVoice } from "@/lib/tts/types";
import type { CourseView } from "@/lib/universities";
import type { Save } from "./UniversityBuilder";

export function CourseEnhancedAudioPanel({
  universityId,
  course,
  activeLanguageKey,
  activeLanguageTag,
  hasPass,
  passReason,
  voicePriceConfigured = false,
  isStudentAccount = false,
  preferredLanguage,
  save,
  onNotice,
}: {
  universityId: string;
  course: CourseView;
  activeLanguageKey: string;
  activeLanguageTag: string;
  hasPass: boolean;
  passReason?: string;
  voicePriceConfigured?: boolean;
  isStudentAccount?: boolean;
  preferredLanguage?: string;
  save: Save;
  onNotice?: (msg: string) => void;
}) {
  const strings = getTtsStrings(preferredLanguage);
  const langLabel = formatLanguageName(activeLanguageTag);
  const normTag = normalizeLanguageTag(activeLanguageTag).toLowerCase();

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusData, setStatusData] = useState<CourseTtsStatusSummary | null>(
    null,
  );
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [voiceSupported, setVoiceSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmEstimate, setConfirmEstimate] = useState<{
    scope: "course" | "lesson";
    itemId?: string;
    chars: number;
    lessons: number;
  } | null>(null);

  const selectedVoiceId =
    course.enhancedAudioVoices?.[normTag] ||
    course.enhancedAudioVoices?.[normTag.split("-")[0]] ||
    "";

  async function refresh() {
    if (!hasPass) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [courseRes, voicesRes] = await Promise.all([
        fetch(
          `/api/tts/course?universityId=${encodeURIComponent(universityId)}&courseId=${encodeURIComponent(course.id)}&language=${encodeURIComponent(activeLanguageKey)}`,
          { cache: "no-store" },
        ),
        fetch(
          `/api/tts/voices?language=${encodeURIComponent(activeLanguageTag)}`,
          { cache: "no-store" },
        ),
      ]);
      if (courseRes.ok) {
        const data = (await courseRes.json()) as {
          course?: CourseTtsStatusSummary;
        };
        if (data.course) setStatusData(data.course);
      } else {
        const err = (await courseRes.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorMsg(err.error || strings.enhancedVoiceFallbackNotice);
      }
      if (voicesRes.ok) {
        const vData = (await voicesRes.json()) as {
          supported?: boolean;
          voices?: TtsVoice[];
        };
        setVoiceSupported(vData.supported !== false);
        setVoices(vData.voices ?? []);
      }
    } catch {
      setErrorMsg(strings.enhancedVoiceFallbackNotice);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open || !hasPass) return;
    let active = true;
    const fallbackNotice = strings.enhancedVoiceFallbackNotice;
    void Promise.all([
      fetch(
        `/api/tts/course?universityId=${encodeURIComponent(universityId)}&courseId=${encodeURIComponent(course.id)}&language=${encodeURIComponent(activeLanguageKey)}`,
        { cache: "no-store" },
      ),
      fetch(
        `/api/tts/voices?language=${encodeURIComponent(activeLanguageTag)}`,
        { cache: "no-store" },
      ),
    ])
      .then(async ([courseRes, voicesRes]) => {
        if (!active) return;
        if (courseRes.ok) {
          const data = (await courseRes.json()) as {
            course?: CourseTtsStatusSummary;
          };
          if (active && data.course) {
            setStatusData(data.course);
            setErrorMsg(null);
          }
        } else {
          const err = (await courseRes.json().catch(() => ({}))) as {
            error?: string;
          };
          if (active) setErrorMsg(err.error || fallbackNotice);
        }
        if (voicesRes.ok) {
          const vData = (await voicesRes.json()) as {
            supported?: boolean;
            voices?: TtsVoice[];
          };
          if (active) {
            setVoiceSupported(vData.supported !== false);
            setVoices(vData.voices ?? []);
          }
        }
      })
      .catch(() => {
        if (active) setErrorMsg(fallbackNotice);
      });
    return () => {
      active = false;
    };
  }, [
    open,
    hasPass,
    universityId,
    course.id,
    activeLanguageKey,
    activeLanguageTag,
    strings.enhancedVoiceFallbackNotice,
  ]);

  async function requestCourseEstimate() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/tts/course", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId,
          courseId: course.id,
          languageKey: activeLanguageKey,
          estimateOnly: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        course?: CourseTtsStatusSummary;
        error?: string;
      };
      if (!res.ok || !data.course) {
        setErrorMsg(data.error || strings.enhancedVoiceFallbackNotice);
        return;
      }
      setStatusData(data.course);
      if (data.course.lessonsToGenerateCount === 0) {
        setStatusMsg(strings.authorEstimateNothingToMake);
        setConfirmEstimate(null);
        return;
      }
      setConfirmEstimate({
        scope: "course",
        chars: data.course.estimatedCharsToGenerate,
        lessons: data.course.lessonsToGenerateCount,
      });
    } catch {
      setErrorMsg(strings.enhancedVoiceFallbackNotice);
    } finally {
      setBusy(false);
    }
  }

  function requestLessonEstimate(lesson: LessonTtsStatus) {
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmEstimate({
      scope: "lesson",
      itemId: lesson.itemId,
      chars: lesson.charCount,
      lessons: 1,
    });
  }

  async function confirmGeneration() {
    if (!confirmEstimate) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (confirmEstimate.scope === "course") {
        const res = await fetch("/api/tts/course", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            universityId,
            courseId: course.id,
            languageKey: activeLanguageKey,
            estimateOnly: false,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          course?: CourseTtsStatusSummary;
          generatedCount?: number;
          cachedCount?: number;
          failures?: Array<{ message: string }>;
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(data.error || strings.enhancedVoiceFallbackNotice);
          return;
        }
        if (data.course) setStatusData(data.course);
        const msg = formatTtsString(strings.authorGeneratedSuccess, {
          generated: data.generatedCount ?? 0,
          cached: data.cachedCount ?? 0,
        });
        setStatusMsg(
          data.failures?.length
            ? `${msg} ${data.failures[0].message}`
            : msg,
        );
        onNotice?.(msg);
      } else if (confirmEstimate.itemId) {
        const res = await fetch("/api/tts/lesson", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            universityId,
            courseId: course.id,
            itemId: confirmEstimate.itemId,
            languageKey: activeLanguageKey,
            regenerate: true,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          cached?: boolean;
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(data.error || strings.enhancedVoiceFallbackNotice);
          return;
        }
        const msg = formatTtsString(strings.authorGeneratedSuccess, {
          generated: data.cached ? 0 : 1,
          cached: data.cached ? 1 : 0,
        });
        setStatusMsg(msg);
        onNotice?.(msg);
        await refresh();
      }
      setConfirmEstimate(null);
    } catch {
      setErrorMsg(strings.enhancedVoiceFallbackNotice);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      className="editor"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Sparkles size={16} aria-hidden="true" />
        {strings.authorPanelTitle} ({langLabel})
      </summary>

      <div className="space-y-3 pt-2 text-xs">
        <p className="m-0 opacity-85">{strings.authorPanelSubtitle}</p>

        {!hasPass ? (
          <div
            className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-1.5"
            role="status"
          >
            <p className="m-0">
              {passReason === "expired"
                ? strings.enhancedVoicePassExpiredNote
                : strings.enhancedVoicePassNote}
            </p>
            {!isStudentAccount && voicePriceConfigured && (
              <Link href="/passes?pass=voice" className="text-link text-xs">
                {strings.enhancedVoicePassLink} →
              </Link>
            )}
          </div>
        ) : (
          <>
            {!voiceSupported ? (
              <div
                className="rounded-lg border border-[#d6b2aa] bg-[#fdf6f4] p-2.5 text-[#8A1F11]"
                role="status"
              >
                {formatTtsString(strings.enhancedVoiceUnsupportedLanguage, {
                  language: langLabel,
                })}
              </div>
            ) : (
              <>
                <label className="block font-semibold">
                  {formatTtsString(strings.enhancedVoiceVoiceForLangLabel, {
                    language: langLabel,
                  })}
                  <select
                    aria-label={formatTtsString(
                      strings.enhancedVoiceVoiceForLangLabel,
                      { language: langLabel },
                    )}
                    value={selectedVoiceId}
                    onChange={(e) => {
                      const nextVoiceId = e.target.value;
                      save({
                        action: "setEnhancedAudioVoice",
                        courseId: course.id,
                        language: normTag,
                        voiceId: nextVoiceId,
                      });
                      setStatusMsg(
                        formatTtsString(strings.enhancedVoiceSavedNotice, {
                          language: langLabel,
                        }),
                      );
                    }}
                    className="mt-1 block w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-2 text-xs font-normal text-[#172f31]"
                  >
                    <option value="">{strings.enhancedVoiceDefaultOption}</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.description ? ` — ${v.description}` : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="row flow items-center gap-2">
                  <button
                    type="button"
                    className="btn compact"
                    disabled={busy || loading}
                    onClick={() => void requestCourseEstimate()}
                  >
                    {busy ? (
                      <Loader2
                        size={14}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles size={14} aria-hidden="true" />
                    )}
                    {strings.authorMakeCourseAudioButton}
                  </button>
                  <button
                    type="button"
                    className="btn compact pale"
                    disabled={busy || loading}
                    onClick={() => void refresh()}
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                {confirmEstimate && (
                  <div
                    className="rounded-lg border border-[#164a43] bg-[#f4f8f5] p-3 space-y-2"
                    role="region"
                    aria-label={strings.authorPanelTitle}
                  >
                    <p className="m-0 font-medium text-[#172f31]">
                      {formatTtsString(strings.authorEstimatePrompt, {
                        chars: confirmEstimate.chars.toLocaleString(),
                        lessons: confirmEstimate.lessons,
                      })}
                    </p>
                    <p className="m-0 opacity-80">
                      {strings.enhancedVoicePrivacyNote}
                    </p>
                    <div className="row flow gap-2">
                      <button
                        type="button"
                        className="btn compact"
                        disabled={busy}
                        onClick={() => void confirmGeneration()}
                      >
                        {busy
                          ? strings.authorMakingProgress
                          : strings.authorConfirmMakeButton}
                      </button>
                      <button
                        type="button"
                        className="btn compact pale"
                        disabled={busy}
                        onClick={() => setConfirmEstimate(null)}
                      >
                        {strings.authorCancelButton}
                      </button>
                    </div>
                  </div>
                )}

                {statusMsg && (
                  <p className="m-0 text-[#164a43] font-medium" role="status">
                    {statusMsg}
                  </p>
                )}
                {errorMsg && (
                  <p className="m-0 text-[#8A1F11] font-medium" role="alert">
                    {errorMsg}
                  </p>
                )}

                {statusData && statusData.items.length > 0 && (
                  <ul className="space-y-1.5 border-t border-[#d9ded6] pt-2">
                    {statusData.items.map((item) => (
                      <li
                        key={item.itemId}
                        className="row between flow gap-2 rounded border border-[#e0e5dc] bg-[#faf9f4] px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#172f31] truncate">
                            {item.itemTitle}
                          </div>
                          <div className="opacity-75">
                            {item.status === "ready" && (
                              <span className="inline-flex items-center gap-1 text-[#164a43]">
                                <CheckCircle2 size={12} aria-hidden="true" />
                                {strings.authorStatusReady}
                                {item.sizeBytes
                                  ? ` · ${formatMediaSize(item.sizeBytes)}`
                                  : ""}
                              </span>
                            )}
                            {item.status === "out-of-date" && (
                              <span className="inline-flex items-center gap-1 text-[#8A1F11] font-semibold">
                                <AlertCircle size={12} aria-hidden="true" />
                                {strings.authorStatusOutOfDate} ·{" "}
                                {item.charCount.toLocaleString()} chars
                              </span>
                            )}
                            {item.status === "none" && (
                              <span>
                                {strings.authorStatusNotMade} ·{" "}
                                {item.charCount.toLocaleString()} chars
                              </span>
                            )}
                            {item.status === "unsupported-language" && (
                              <span className="text-[#8A1F11]">
                                {strings.authorStatusUnsupported}
                              </span>
                            )}
                          </div>
                        </div>
                        {(item.status === "none" ||
                          item.status === "out-of-date") && (
                          <button
                            type="button"
                            className="btn compact pale"
                            disabled={busy}
                            onClick={() => requestLessonEstimate(item)}
                          >
                            {item.status === "out-of-date"
                              ? strings.authorRegenerateButton
                              : strings.authorMakeLessonAudioButton}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </div>
    </details>
  );
}
