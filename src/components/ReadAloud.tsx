"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { parseMarkdown } from "@/lib/markdown";
import {
  buildMissingVoiceFallback,
  findWordBoundsInSentence,
  formatLanguageName,
  getPrimaryLanguageSubtag,
  getSavedVoiceForLanguage,
  listVoicesForLanguage,
  type MissingVoiceFallback,
  normalizeLanguageTag,
  pickVoiceForLanguage,
  READ_ALOUD_SPEEDS,
  type ReadAloudContentType,
  type SentenceSegment,
  shouldShowListenButton,
  splitIntoSentences,
  type TeacherAudioOption,
} from "@/lib/readAloud";
import {
  registerActiveReadAloud,
  unregisterActiveReadAloud,
} from "@/lib/readAloudController";
import {
  useReadAloudPreferences,
  useSpeechSynthesisVoices,
} from "@/lib/useReadAloudPrefs";
import { MarkdownContent } from "./MarkdownContent";

export interface ReadAloudLanguageOption {
  key: string;
  tag: string;
  label?: string;
  teacherAudio?: TeacherAudioOption;
}

export interface ReadAloudRenderState {
  sentences: SentenceSegment[];
  activeSentenceIndex: number | null;
  activeWordRange: { start: number; end: number } | null;
  isPlaying: boolean;
  isPaused: boolean;
}

interface ReadAloudBlockProps {
  text: string;
  contentType: ReadAloudContentType;
  languageTag?: string;
  label?: string;
  ariaLabel?: string;
  compact?: boolean;
  locked?: boolean;
  isGuest?: boolean;
  renderText?: boolean;
  /**
   * Controls how `text` is rendered and stripped for speech. Defaults to
   * `"markdown"` for standard blocks (so headings, bold, lists, code, tables,
   * etc. render as formatted HTML and speech doesn't read raw syntax), or
   * `"plain"` when a custom `children` render prop is supplied.
   */
  format?: "markdown" | "plain";
  textClassName?: string;
  controlsPlacement?: "top" | "bottom";
  teacherAudio?: TeacherAudioOption;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  onBeforePlay?: () => void;
  children?: (state: ReadAloudRenderState) => React.ReactNode;
}

type ReaderStatus = "idle" | "playing" | "paused" | "missing-voice";
type PlaybackSource = "device" | "teacher";

function renderSentenceWithWordHighlight(
  sentence: SentenceSegment,
  wordRange: { start: number; end: number } | null,
) {
  if (
    !wordRange ||
    wordRange.start < 0 ||
    wordRange.end <= wordRange.start ||
    wordRange.start >= sentence.text.length
  ) {
    return sentence.text;
  }
  const before = sentence.text.slice(0, wordRange.start);
  const word = sentence.text.slice(wordRange.start, wordRange.end);
  const after = sentence.text.slice(wordRange.end);
  return (
    <>
      {before}
      <mark className="read-aloud-word-active">{word}</mark>
      {after}
    </>
  );
}

export function HighlightedText({
  text,
  sentences,
  activeSentenceIndex,
  activeWordRange,
  className = "whitespace-pre-wrap",
  activeSentenceRef,
}: {
  text: string;
  sentences: SentenceSegment[];
  activeSentenceIndex: number | null;
  activeWordRange: { start: number; end: number } | null;
  className?: string;
  activeSentenceRef?: React.RefObject<HTMLSpanElement | null>;
}) {
  if (activeSentenceIndex === null || sentences.length === 0) {
    return <div className={className}>{text}</div>;
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (const seg of sentences) {
    if (seg.start > cursor) {
      parts.push(
        <span key={`gap-${seg.index}`}>{text.slice(cursor, seg.start)}</span>,
      );
    }
    const isActive = seg.index === activeSentenceIndex;
    parts.push(
      <span
        key={`seg-${seg.index}`}
        ref={isActive ? activeSentenceRef : undefined}
        className={isActive ? "read-aloud-sentence-active" : undefined}
        data-read-aloud-active={isActive ? "true" : undefined}
      >
        {isActive
          ? renderSentenceWithWordHighlight(seg, activeWordRange)
          : seg.text}
      </span>,
    );
    cursor = seg.end;
  }

  if (cursor < text.length) {
    parts.push(<span key="tail">{text.slice(cursor)}</span>);
  }

  return <div className={className}>{parts}</div>;
}

export function ReadAloudBlock({
  text,
  contentType,
  languageTag = "en",
  label = "Listen",
  ariaLabel,
  compact = false,
  locked = false,
  isGuest = true,
  renderText = true,
  format,
  textClassName = "whitespace-pre-wrap",
  controlsPlacement = "top",
  teacherAudio,
  availableLanguages,
  onSelectLanguage,
  onBeforePlay,
  children,
}: ReadAloudBlockProps) {
  const readerId = useId();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeSentenceRef = useRef<HTMLSpanElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const genRef = useRef(0);

  const { supported, voices } = useSpeechSynthesisVoices();
  const { speed, voicesByLang, setSpeed, setVoiceForLanguage } =
    useReadAloudPreferences({ isGuest });

  const effectiveFormat = format ?? (children ? "plain" : "markdown");
  const markdownDoc = useMemo(
    () => (effectiveFormat === "markdown" ? parseMarkdown(text) : null),
    [effectiveFormat, text],
  );
  const speechSourceText = markdownDoc ? markdownDoc.plainText : text;

  const normalizedLang = useMemo(
    () => normalizeLanguageTag(languageTag),
    [languageTag],
  );
  const languageLabel = useMemo(
    () => formatLanguageName(languageTag),
    [languageTag],
  );
  const sentences = useMemo(
    () => splitIntoSentences(speechSourceText),
    [speechSourceText],
  );
  const matchingVoices = useMemo(
    () => listVoicesForLanguage(voices, normalizedLang),
    [voices, normalizedLang],
  );

  const hasTeacherAudio = Boolean(teacherAudio?.url);
  const showButton = shouldShowListenButton({
    contentType,
    text: speechSourceText,
    speechSupported: supported,
    hasTeacherAudio,
    locked,
  });

  const [status, setStatus] = useState<ReaderStatus>("idle");
  const [source, setSource] = useState<PlaybackSource>(
    !supported && hasTeacherAudio ? "teacher" : "device",
  );
  const [activeSentenceIndex, setActiveSentenceIndex] = useState<number | null>(
    null,
  );
  const [activeWordRange, setActiveWordRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [missingVoice, setMissingVoice] = useState<MissingVoiceFallback | null>(
    null,
  );
  const [teacherAudioOpen, setTeacherAudioOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  // Track latest text/lang/speed in refs so callbacks stay fresh without stale closures
  const sentencesRef = useRef(sentences);
  const speedRef = useRef(speed);
  const voicesRef = useRef(voices);
  const voicesByLangRef = useRef(voicesByLang);
  const langRef = useRef(normalizedLang);

  useEffect(() => {
    sentencesRef.current = sentences;
  }, [sentences]);
  useEffect(() => {
    speedRef.current = speed;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);
  useEffect(() => {
    voicesRef.current = voices;
  }, [voices]);
  useEffect(() => {
    voicesByLangRef.current = voicesByLang;
  }, [voicesByLang]);
  useEffect(() => {
    langRef.current = normalizedLang;
  }, [normalizedLang]);

  const stopInternal = useCallback(
    (reason?: string) => {
      genRef.current += 1;
      unregisterActiveReadAloud(readerId);
      setStatus("idle");
      setActiveSentenceIndex(null);
      setActiveWordRange(null);
      setMissingVoice(null);
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      if (reason === "user" || reason === "escape") {
        setAnnouncement("Read aloud stopped.");
      } else if (reason === "screen-reader-focus") {
        setAnnouncement("Read aloud paused while you navigate.");
      }
    },
    [readerId],
  );

  // Stop speech when leaving the page or changing routes or unmounting
  useEffect(() => {
    return () => {
      genRef.current += 1;
      unregisterActiveReadAloud(readerId);
    };
  }, [readerId, pathname]);

  // Stop if content text or language changes while reading
  useEffect(() => {
    genRef.current += 1;
    unregisterActiveReadAloud(readerId);
    // Reset cleanly via microtask to avoid synchronous setState in effect
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setStatus("idle");
      setActiveSentenceIndex(null);
      setActiveWordRange(null);
      setMissingVoice(null);
    });
    return () => {
      cancelled = true;
    };
  }, [text, normalizedLang, readerId]);

  // Scroll highlighted sentence into view, respecting prefers-reduced-motion
  useEffect(() => {
    if (activeSentenceIndex === null) return;
    const el =
      activeSentenceRef.current ??
      containerRef.current?.querySelector<HTMLElement>(
        '[data-read-aloud-active="true"]',
      );
    if (!el || typeof el.scrollIntoView !== "function") return;
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [activeSentenceIndex]);

  const speakSentenceAtRef = useRef<
    ((index: number, overrideRate?: number, overrideVoiceUri?: string) => void) | null
  >(null);

  const speakSentenceAt = useCallback(
    (index: number, overrideRate?: number, overrideVoiceUri?: string) => {
      const list = sentencesRef.current;
      if (index < 0 || index >= list.length) {
        stopInternal("finished");
        setAnnouncement("Finished reading.");
        return;
      }

      if (!supported || typeof window === "undefined") {
        if (teacherAudio?.url) {
          setSource("teacher");
          setTeacherAudioOpen(true);
        }
        return;
      }

      const targetLang = langRef.current;
      const savedVoiceUri =
        overrideVoiceUri !== undefined
          ? overrideVoiceUri
          : getSavedVoiceForLanguage(voicesByLangRef.current, targetLang);
      const pick = pickVoiceForLanguage(
        voicesRef.current,
        targetLang,
        savedVoiceUri,
      );

      if (!pick.matched || !pick.voice) {
        genRef.current += 1;
        unregisterActiveReadAloud(readerId);
        const fallback = buildMissingVoiceFallback({
          languageTag,
          voices: voicesRef.current,
          availableLanguages,
          currentTeacherAudio: teacherAudio,
        });
        setMissingVoice(fallback);
        setStatus("missing-voice");
        setActiveSentenceIndex(null);
        setActiveWordRange(null);
        setAnnouncement(fallback.message);
        return;
      }

      const myGen = genRef.current + 1;
      genRef.current = myGen;

      registerActiveReadAloud({
        id: readerId,
        stop: (reason) => {
          genRef.current += 1;
          setStatus("idle");
          setActiveSentenceIndex(null);
          setActiveWordRange(null);
          if (reason === "screen-reader-focus") {
            setAnnouncement("Read aloud stopped while navigating.");
          } else if (reason === "escape") {
            setAnnouncement("Read aloud stopped.");
          }
        },
        containsElement: (el) =>
          Boolean(el && containerRef.current?.contains(el)),
      });

      const sentence = list[index];
      const rate = overrideRate ?? speedRef.current;

      setMissingVoice(null);
      setSource("device");
      setStatus("playing");
      setActiveSentenceIndex(index);
      setActiveWordRange(null);
      setAnnouncement(
        `Reading sentence ${index + 1} of ${list.length} in ${languageLabel}.`,
      );

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(sentence.text);
        utterance.voice = pick.voice;
        utterance.lang = pick.voice.lang || targetLang;
        utterance.rate = rate;

        utterance.onboundary = (event) => {
          if (genRef.current !== myGen) return;
          if (
            typeof event.charIndex === "number" &&
            (!event.name || event.name === "word")
          ) {
            const bounds = findWordBoundsInSentence(
              sentence.text,
              event.charIndex,
              event.charLength,
            );
            setActiveWordRange(bounds);
          }
        };

        utterance.onend = () => {
          if (genRef.current !== myGen) return;
          if (index + 1 < sentencesRef.current.length) {
            speakSentenceAtRef.current?.(index + 1);
          } else {
            unregisterActiveReadAloud(readerId);
            setStatus("idle");
            setActiveSentenceIndex(null);
            setActiveWordRange(null);
            setAnnouncement("Finished reading.");
          }
        };

        utterance.onerror = (event) => {
          if (genRef.current !== myGen) return;
          const errCode = event?.error || "";
          unregisterActiveReadAloud(readerId);
          setStatus("idle");
          setActiveSentenceIndex(null);
          setActiveWordRange(null);
          if (
            errCode === "interrupted" ||
            errCode === "canceled" ||
            errCode === "audio-busy"
          ) {
            setAnnouncement("Read aloud stopped.");
          } else {
            setAnnouncement("Could not read aloud on this device.");
          }
        };

        window.speechSynthesis.speak(utterance);
      } catch {
        unregisterActiveReadAloud(readerId);
        setStatus("idle");
        setActiveSentenceIndex(null);
        setActiveWordRange(null);
        setAnnouncement("Could not start speech on this device.");
      }
    },
    [
      supported,
      teacherAudio,
      readerId,
      languageTag,
      availableLanguages,
      languageLabel,
      stopInternal,
    ],
  );

  useEffect(() => {
    speakSentenceAtRef.current = speakSentenceAt;
  }, [speakSentenceAt]);

  const handleListenClick = useCallback(() => {
    onBeforePlay?.();
    if (!supported && hasTeacherAudio) {
      setSource("teacher");
      setTeacherAudioOpen(true);
      setAnnouncement("Teacher recording ready to play.");
      return;
    }
    if (status === "playing") {
      // Pause at current sentence
      genRef.current += 1;
      unregisterActiveReadAloud(readerId);
      setStatus("paused");
      setActiveWordRange(null);
      setAnnouncement(
        activeSentenceIndex !== null
          ? `Paused at sentence ${activeSentenceIndex + 1} of ${sentences.length}.`
          : "Paused.",
      );
      return;
    }
    if (status === "paused" && activeSentenceIndex !== null) {
      speakSentenceAt(activeSentenceIndex);
      return;
    }
    if (source === "teacher" && hasTeacherAudio) {
      setTeacherAudioOpen(true);
      if (audioRef.current) {
        audioRef.current.playbackRate = speed;
        void audioRef.current.play().catch(() => {});
      }
      return;
    }
    speakSentenceAt(0);
  }, [
    onBeforePlay,
    supported,
    hasTeacherAudio,
    status,
    readerId,
    activeSentenceIndex,
    sentences.length,
    speakSentenceAt,
    source,
    speed,
  ]);

  const handleStepSentence = useCallback(
    (delta: number) => {
      if (sentences.length === 0) return;
      const current = activeSentenceIndex ?? 0;
      const next = Math.min(sentences.length - 1, Math.max(0, current + delta));
      if (status === "playing") {
        speakSentenceAt(next);
      } else {
        setActiveSentenceIndex(next);
        setActiveWordRange(null);
        setStatus("paused");
        setAnnouncement(`Sentence ${next + 1} of ${sentences.length}.`);
      }
    },
    [sentences.length, activeSentenceIndex, status, speakSentenceAt],
  );

  const handleSpeedChange = useCallback(
    (nextRate: number) => {
      void setSpeed(nextRate);
      setAnnouncement(`Speed set to ${nextRate}x.`);
      if (audioRef.current) {
        audioRef.current.playbackRate = nextRate;
      }
      if (status === "playing" && activeSentenceIndex !== null) {
        speakSentenceAt(activeSentenceIndex, nextRate);
      }
    },
    [setSpeed, status, activeSentenceIndex, speakSentenceAt],
  );

  const handleVoiceChange = useCallback(
    (nextVoiceUri: string) => {
      void setVoiceForLanguage(normalizedLang, nextVoiceUri);
      setAnnouncement("Voice updated.");
      if (status === "playing" && activeSentenceIndex !== null) {
        speakSentenceAt(activeSentenceIndex, undefined, nextVoiceUri);
      }
    },
    [
      setVoiceForLanguage,
      normalizedLang,
      status,
      activeSentenceIndex,
      speakSentenceAt,
    ],
  );

  const openTeacherAudio = useCallback(() => {
    genRef.current += 1;
    unregisterActiveReadAloud(readerId);
    setStatus("idle");
    setMissingVoice(null);
    setActiveSentenceIndex(null);
    setActiveWordRange(null);
    setSource("teacher");
    setTeacherAudioOpen(true);
    setAnnouncement("Switched to teacher recording.");
  }, [readerId]);

  const savedVoiceForCurrent = getSavedVoiceForLanguage(
    voicesByLang,
    normalizedLang,
  );
  const currentVoicePick = useMemo(
    () => pickVoiceForLanguage(voices, normalizedLang, savedVoiceForCurrent),
    [voices, normalizedLang, savedVoiceForCurrent],
  );

  const isExpandedControls =
    status === "playing" || status === "paused" || teacherAudioOpen;

  const controlsElement = showButton ? (
    <div className="read-aloud-controls space-y-2">
      <div
        className="row flow items-center gap-2"
        role="group"
        aria-label={ariaLabel || `${label} controls`}
      >
        {!isExpandedControls ? (
          <>
            <button
              type="button"
              className={
                compact
                  ? "read-aloud-trigger compact"
                  : "read-aloud-trigger"
              }
              onClick={handleListenClick}
              aria-label={
                ariaLabel ||
                (!supported && hasTeacherAudio
                  ? `Play teacher recording (${languageLabel})`
                  : `${label} (${languageLabel})`)
              }
            >
              {!supported && hasTeacherAudio ? (
                <Headphones size={14} aria-hidden="true" />
              ) : (
                <Volume2 size={14} aria-hidden="true" />
              )}
              <span>
                {!supported && hasTeacherAudio
                  ? "Teacher audio"
                  : label}
              </span>
            </button>
            {supported && hasTeacherAudio && (
              <button
                type="button"
                className="text-link text-xs"
                onClick={openTeacherAudio}
              >
                <Headphones size={13} aria-hidden="true" />
                Teacher recording
              </button>
            )}
          </>
        ) : (
          <div className="read-aloud-bar">
            {supported && hasTeacherAudio && (
              <div
                className="inline-flex rounded-md border border-[#b6c5bd] bg-white p-0.5 text-xs"
                role="group"
                aria-label="Audio source"
              >
                <button
                  type="button"
                  aria-pressed={source === "device"}
                  className={`rounded px-2 py-0.5 font-medium ${
                    source === "device"
                      ? "bg-[#164a43] text-white"
                      : "text-[#164a43]"
                  }`}
                  onClick={() => {
                    if (audioRef.current && !audioRef.current.paused) {
                      audioRef.current.pause();
                    }
                    setTeacherAudioOpen(false);
                    setSource("device");
                    speakSentenceAt(activeSentenceIndex ?? 0);
                  }}
                >
                  Device voice
                </button>
                <button
                  type="button"
                  aria-pressed={source === "teacher"}
                  className={`rounded px-2 py-0.5 font-medium ${
                    source === "teacher"
                      ? "bg-[#164a43] text-white"
                      : "text-[#164a43]"
                  }`}
                  onClick={openTeacherAudio}
                >
                  Teacher recording
                </button>
              </div>
            )}

            {source === "device" && supported && (
              <>
                <button
                  type="button"
                  className="btn compact"
                  aria-pressed={status === "playing"}
                  aria-label={status === "playing" ? "Pause read aloud" : "Play read aloud"}
                  onClick={handleListenClick}
                >
                  {status === "playing" ? (
                    <>
                      <Pause size={14} aria-hidden="true" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play size={14} aria-hidden="true" />
                      {status === "paused" ? "Resume" : "Play"}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  className="btn compact pale"
                  aria-label="Previous sentence"
                  disabled={(activeSentenceIndex ?? 0) <= 0}
                  onClick={() => handleStepSentence(-1)}
                >
                  <SkipBack size={14} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Back</span>
                </button>

                <button
                  type="button"
                  className="btn compact pale"
                  aria-label="Next sentence"
                  disabled={
                    sentences.length === 0 ||
                    (activeSentenceIndex ?? 0) >= sentences.length - 1
                  }
                  onClick={() => handleStepSentence(1)}
                >
                  <SkipForward size={14} aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Next</span>
                </button>

                <label className="inline-flex items-center gap-1 text-xs font-medium text-[#164a43]">
                  <span className="sr-only">Reading speed</span>
                  <select
                    aria-label="Reading speed"
                    value={String(speed)}
                    onChange={(e) => handleSpeedChange(Number(e.target.value))}
                    className="rounded border border-[#b6c5bd] bg-white px-2 py-1 text-xs font-medium text-[#172f31]"
                  >
                    {READ_ALOUD_SPEEDS.map((r) => (
                      <option key={r} value={String(r)}>
                        {r}x
                      </option>
                    ))}
                  </select>
                </label>

                {matchingVoices.length > 1 && (
                  <label className="inline-flex items-center gap-1 text-xs font-medium text-[#164a43]">
                    <span className="sr-only">
                      Voice for {languageLabel}
                    </span>
                    <select
                      aria-label={`Voice for ${languageLabel}`}
                      value={
                        savedVoiceForCurrent ||
                        currentVoicePick.voice?.voiceURI ||
                        ""
                      }
                      onChange={(e) => handleVoiceChange(e.target.value)}
                      className="max-w-[160px] rounded border border-[#b6c5bd] bg-white px-2 py-1 text-xs font-medium text-[#172f31]"
                    >
                      {matchingVoices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {activeSentenceIndex !== null && sentences.length > 0 && (
                  <span className="text-xs font-mono text-[#506763]">
                    {activeSentenceIndex + 1}/{sentences.length}
                  </span>
                )}

                <button
                  type="button"
                  className="text-link text-xs"
                  aria-label="Stop read aloud"
                  onClick={() => stopInternal("user")}
                >
                  <Square size={12} aria-hidden="true" />
                  Stop
                </button>
              </>
            )}

            {source === "teacher" && teacherAudio?.url && (
              <div className="w-full space-y-1.5">
                <div className="row between flow text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#164a43]">
                    <Headphones size={13} aria-hidden="true" />
                    Teacher recording ({teacherAudio.languageLabel})
                  </span>
                  <div className="row flow gap-2">
                    <label className="inline-flex items-center gap-1 text-xs font-medium text-[#164a43]">
                      <span>Speed</span>
                      <select
                        aria-label="Teacher recording speed"
                        value={String(speed)}
                        onChange={(e) =>
                          handleSpeedChange(Number(e.target.value))
                        }
                        className="rounded border border-[#b6c5bd] bg-white px-1.5 py-0.5 text-xs text-[#172f31]"
                      >
                        {READ_ALOUD_SPEEDS.map((r) => (
                          <option key={r} value={String(r)}>
                            {r}x
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="text-link text-xs"
                      onClick={() => {
                        if (audioRef.current && !audioRef.current.paused) {
                          audioRef.current.pause();
                        }
                        setTeacherAudioOpen(false);
                        setAnnouncement("Closed teacher recording.");
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
                <audio
                  ref={audioRef}
                  controls
                  preload="metadata"
                  src={teacherAudio.url}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = speed;
                  }}
                  className="w-full"
                  aria-label={`Teacher recording in ${teacherAudio.languageLabel}`}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {status === "missing-voice" && missingVoice && (
        <div
          className="rounded-lg border border-[#d6b2aa] bg-[#fdf6f4] p-2.5 text-xs text-[#172f31] space-y-2"
          role="status"
        >
          <div className="row between items-start gap-2">
            <div className="font-semibold text-[#8A1F11] inline-flex items-center gap-1.5">
              <VolumeX size={14} aria-hidden="true" />
              <span>{missingVoice.message}</span>
            </div>
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => stopInternal("user")}
            >
              Dismiss
            </button>
          </div>

          <div className="row flow gap-2">
            {missingVoice.teacherAudioForCurrentLanguage && (
              <button
                type="button"
                className="btn compact"
                onClick={openTeacherAudio}
              >
                <Headphones size={13} aria-hidden="true" />
                Play teacher&apos;s recording ({missingVoice.languageLabel})
              </button>
            )}

            {missingVoice.alternatives.map((alt) => (
              <div key={alt.languageKey} className="inline-flex gap-1.5">
                {onSelectLanguage && (
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() => {
                      stopInternal("switch-language");
                      onSelectLanguage(alt.languageKey);
                    }}
                  >
                    Switch to {alt.languageLabel}
                    {alt.hasTeacherAudio && !alt.hasDeviceVoice
                      ? " (teacher audio)"
                      : ""}
                  </button>
                )}
              </div>
            ))}
          </div>

          {!missingVoice.teacherAudioForCurrentLanguage &&
            missingVoice.alternatives.length === 0 && (
              <p className="m-0 opacity-85">
                No other language voice or teacher recording is available for
                this lesson on this device. You can install a voice in your
                device&apos;s text-to-speech settings.
              </p>
            )}
        </div>
      )}

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
    </div>
  ) : null;

  const activeSentence =
    activeSentenceIndex !== null ? (sentences[activeSentenceIndex] ?? null) : null;
  const activeSentenceRange = activeSentence
    ? { start: activeSentence.start, end: activeSentence.end }
    : null;
  const globalActiveWordRange =
    activeSentence && activeWordRange
      ? {
          start: activeSentence.start + activeWordRange.start,
          end: activeSentence.start + activeWordRange.end,
        }
      : null;

  const renderedBody = children ? (
    children({
      sentences,
      activeSentenceIndex,
      activeWordRange,
      isPlaying: status === "playing",
      isPaused: status === "paused",
    })
  ) : renderText ? (
    markdownDoc ? (
      <MarkdownContent
        document={markdownDoc}
        className={textClassName}
        activeSentenceRange={activeSentenceRange}
        activeWordRange={globalActiveWordRange}
        activeSentenceRef={activeSentenceRef}
      />
    ) : (
      <HighlightedText
        text={text}
        sentences={sentences}
        activeSentenceIndex={activeSentenceIndex}
        activeWordRange={activeWordRange}
        className={textClassName}
        activeSentenceRef={activeSentenceRef}
      />
    )
  ) : null;

  return (
    <div ref={containerRef} className="space-y-1.5">
      {controlsPlacement === "top" && controlsElement}
      {renderedBody}
      {controlsPlacement === "bottom" && controlsElement}
    </div>
  );
}

/**
 * Learner settings panel for read-aloud speed and per-language on-device voice
 * selection. Works both online (syncs to account) and offline (localStorage).
 */
export function ReadAloudSettings({
  preferredLanguage,
  isGuest = true,
  initialSpeed,
  initialVoices,
}: {
  preferredLanguage?: string;
  isGuest?: boolean;
  initialSpeed?: number;
  initialVoices?: Record<string, string>;
}) {
  const { supported, voices } = useSpeechSynthesisVoices();
  const { speed, voicesByLang, setSpeed, setVoiceForLanguage } =
    useReadAloudPreferences({
      initialSpeed,
      initialVoices,
      isGuest,
    });

  // Group available on-device voices by primary language subtag
  const languageOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (preferredLanguage && preferredLanguage !== "default") {
      const tag = getPrimaryLanguageSubtag(preferredLanguage);
      map.set(tag, formatLanguageName(preferredLanguage));
    }
    for (const v of voices) {
      if (!v.lang) continue;
      const tag = getPrimaryLanguageSubtag(v.lang);
      if (!map.has(tag)) {
        map.set(tag, formatLanguageName(tag));
      }
    }
    if (map.size === 0) {
      map.set("en", "English");
    }
    return [...map.entries()]
      .map(([tag, name]) => ({ tag, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [voices, preferredLanguage]);

  const [selectedLang, setSelectedLang] = useState<string>(
    preferredLanguage && preferredLanguage !== "default"
      ? getPrimaryLanguageSubtag(preferredLanguage)
      : "en",
  );
  const [statusMsg, setStatusMsg] = useState("");

  const activeLang = languageOptions.some((o) => o.tag === selectedLang)
    ? selectedLang
    : (languageOptions[0]?.tag ?? "en");

  const voicesForActiveLang = useMemo(
    () => listVoicesForLanguage(voices, activeLang),
    [voices, activeLang],
  );
  const savedVoiceUri = getSavedVoiceForLanguage(voicesByLang, activeLang) ?? "";

  if (!supported) {
    return null;
  }

  return (
    <div className="panel space-y-2.5">
      <div className="kicker">
        <Volume2 size={14} aria-hidden="true" />
        Read aloud
      </div>
      <p className="text-xs opacity-85">
        Lessons are read aloud using your device&apos;s own voices — no lesson
        text is sent anywhere and it uses zero mobile data.
      </p>

      <label className="block text-xs font-semibold">
        Reading speed
        <select
          aria-label="Default reading speed"
          value={String(speed)}
          onChange={(e) => {
            const next = Number(e.target.value);
            void setSpeed(next);
            setStatusMsg(`Reading speed saved as ${next}x.`);
          }}
          className="mt-1 block w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-2 text-sm font-normal text-[#172f31]"
        >
          {READ_ALOUD_SPEEDS.map((r) => (
            <option key={r} value={String(r)}>
              {r === 1 ? "1x (normal)" : `${r}x`}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs font-semibold">
        Language
        <select
          aria-label="Read aloud voice language"
          value={activeLang}
          onChange={(e) => setSelectedLang(e.target.value)}
          className="mt-1 block w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-2 text-sm font-normal text-[#172f31]"
        >
          {languageOptions.map((opt) => (
            <option key={opt.tag} value={opt.tag}>
              {opt.name} ({opt.tag})
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs font-semibold">
        Voice for {formatLanguageName(activeLang)}
        {voicesForActiveLang.length > 0 ? (
          <select
            aria-label={`Preferred voice for ${formatLanguageName(activeLang)}`}
            value={savedVoiceUri}
            onChange={(e) => {
              void setVoiceForLanguage(activeLang, e.target.value);
              setStatusMsg(
                e.target.value
                  ? `Saved voice for ${formatLanguageName(activeLang)}.`
                  : `Using automatic voice for ${formatLanguageName(activeLang)}.`,
              );
            }}
            className="mt-1 block w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-2 text-sm font-normal text-[#172f31]"
          >
            <option value="">Automatic (best match on this device)</option>
            {voicesForActiveLang.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        ) : (
          <small className="mt-1 block font-normal text-[#8A1F11]">
            This device has no voice for {formatLanguageName(activeLang)}.
          </small>
        )}
      </label>

      {statusMsg && (
        <small className="block text-[#164a43]" role="status">
          {statusMsg}
        </small>
      )}
    </div>
  );
}
