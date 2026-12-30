"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  BookOpenCheck,
  CheckCircle2,
  CloudOff,
  Edit3,
  EyeOff,
  FileAudio,
  Flag,
  ImagePlus,
  Languages,
  Mic,
  Pin,
  RefreshCw,
  RotateCcw,
  Save as SaveIcon,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  UserX,
} from "lucide-react";
import { getUnlockedOfflineKey } from "@/lib/offlineAuth";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import {
  deleteOfflineTeachBackDraft,
  loadOfflineTeachBackDrafts,
  type OfflineTeachBackDraft,
  queueOfflineTeachBackDraftForSend,
  saveOfflineTeachBackDraft,
} from "@/lib/offlineTeachBacks";
import { formatLanguageName, normalizeLanguageTag } from "@/lib/readAloud";
import { createTeachBackTranslator } from "@/lib/teachBackI18n";
import {
  type LessonTeachBacksView,
  MAX_TEACHBACK_AUDIO_SECONDS,
  MAX_TEACHBACK_PHOTOS,
  resolveTeachBackContent,
  type TeachBackCommentView,
  type TeachBackView,
} from "@/lib/teachBacksShared";
import type {
  OfflineTeachBack,
  TeachBackVisibility,
} from "@/lib/types";
import { MarkdownContent } from "./MarkdownContent";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";

interface TeachBackPanelProps {
  universityId: string;
  courseId: string;
  itemId: string;
  ownerEmail: string;
  isEditor: boolean;
  taskEnabled?: boolean;
  taskPrompt?: string;
  offlineKey?: CryptoKey | null;
  offlineTeachBacks?: OfflineTeachBack[];
  languageTag?: string;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  onNotice?: (msg: string) => void;
}

interface DraftPhotoItem {
  id: string;
  fileName: string;
  altText: string;
  fileUrl?: string;
  file?: Blob;
  previewUrl?: string;
}

interface DraftAudioItem {
  fileName: string;
  fileUrl?: string;
  file?: Blob;
  previewUrl?: string;
  durationSeconds?: number;
}

function makeLocalId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function TeachBackPanel({
  universityId,
  courseId,
  itemId,
  ownerEmail,
  isEditor,
  taskEnabled = false,
  taskPrompt,
  offlineKey = null,
  offlineTeachBacks,
  languageTag = "en",
  availableLanguages,
  onSelectLanguage,
  onNotice,
}: TeachBackPanelProps) {
  const isOfflineMode = offlineTeachBacks !== undefined;
  const { t } = createTeachBackTranslator(languageTag);

  const [view, setView] = useState<LessonTeachBacksView | null>(
    isOfflineMode
      ? {
          universityId,
          courseId,
          itemId,
          taskEnabled,
          taskPrompt,
          isModerator: false,
          isEnrolled: Boolean(ownerEmail),
          isChildAccount: false,
          isPaused: false,
          threadLocked: false,
          canCreate: Boolean(ownerEmail),
          canComment: Boolean(ownerEmail),
          teachBacks: (offlineTeachBacks ?? []).map((tb) => ({
            id: tb.id,
            universityId,
            courseId,
            itemId: tb.itemId,
            authorDisplayName: tb.authorDisplayName,
            isOwnTeachBack: false,
            title: tb.title,
            body: tb.body,
            language: tb.language,
            photos: tb.photos.map((p) => ({
              fileUrl: p.dataUrl,
              fileName: p.fileName,
              altText: p.altText,
              fileSize: p.size,
              mimeType: p.mimeType,
            })),
            audio: tb.audio
              ? {
                  fileUrl: tb.audio.dataUrl,
                  fileName: tb.audio.fileName,
                  fileSize: tb.audio.size,
                  mimeType: tb.audio.mimeType,
                  durationSeconds: tb.audio.durationSeconds,
                }
              : undefined,
            audioTranscript: tb.audioTranscript,
            translations: tb.translations,
            visibility: tb.visibility,
            requiresTeacherApproval: false,
            status: "published",
            submittedForReview: false,
            creditOnCertificate: false,
            creditOnLearningPath: false,
            createdAt: tb.createdAt,
            updatedAt: tb.createdAt,
            comments: tb.comments.map((c) => ({
              id: c.id,
              teachBackId: tb.id,
              parentCommentId: c.parentCommentId,
              authorDisplayName: c.authorDisplayName,
              isTeacherAnswer: c.isTeacherAnswer,
              isOwnComment: false,
              body: c.body,
              status: "visible",
              pinned: c.pinned,
              createdAt: c.createdAt,
            })),
          })),
        }
      : null,
  );

  const [drafts, setDrafts] = useState<OfflineTeachBackDraft[]>([]);
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Composer state (create, edit returned/existing, or edit offline draft)
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingTeachBackId, setEditingTeachBackId] = useState<string | null>(
    null,
  );
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [bodyDraft, setBodyDraft] = useState("");
  const [langDraft, setLangDraft] = useState(languageTag || "en");
  const [photosDraft, setPhotosDraft] = useState<DraftPhotoItem[]>([]);
  const [audioDraft, setAudioDraft] = useState<DraftAudioItem | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [visibilityDraft, setVisibilityDraft] =
    useState<TeachBackVisibility>("class");
  const [submitForReviewDraft, setSubmitForReviewDraft] =
    useState<boolean>(taskEnabled);
  const [creditCertDraft, setCreditCertDraft] = useState(false);
  const [creditPathDraft, setCreditPathDraft] = useState(false);

  // Microphone recording state
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingSecondsRef = useRef(0);

  // Per-teach-back interactive UI state
  const [commentDraftById, setCommentDraftById] = useState<
    Record<string, string>
  >({});
  const [reviewCommentById, setReviewCommentById] = useState<
    Record<string, string>
  >({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [trLang, setTrLang] = useState("es");
  const [trTitle, setTrTitle] = useState("");
  const [trBody, setTrBody] = useState("");
  const [trTranscript, setTrTranscript] = useState("");
  const [selectedLangByTb, setSelectedLangByTb] = useState<
    Record<string, string>
  >({});

  const loadAll = useCallback(async () => {
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (activeKey && ownerEmail) {
      const [allDrafts, qReport] = await Promise.all([
        loadOfflineTeachBackDrafts(ownerEmail, activeKey),
        loadSubmissionQueueWithReport(ownerEmail, activeKey),
      ]);
      setDrafts(
        allDrafts.filter(
          (d) =>
            d.universityId === universityId &&
            d.courseId === courseId &&
            d.itemId === itemId,
        ),
      );
      setQueued(
        qReport.submissions.filter(
          (q) =>
            (q.kind === "teach-back" || q.kind === "teach-back-comment") &&
            q.universityId === universityId &&
            q.courseId === courseId &&
            q.itemId === itemId,
        ),
      );
    } else {
      setDrafts([]);
      setQueued([]);
    }

    if (isOfflineMode) return;
    try {
      const qs = new URLSearchParams({ universityId, courseId, itemId });
      const res = await fetch(`/api/teach-backs?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          teachBacksView: LessonTeachBacksView;
        };
        setView(data.teachBacksView);
      }
    } catch {
      // Offline — keep loaded state
    }
  }, [universityId, courseId, itemId, ownerEmail, offlineKey, isOfflineMode]);

  useEffect(() => {
    void Promise.resolve().then(() => loadAll());
    const onOnline = async () => {
      if (!ownerEmail) return;
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) return;
      const res = await flushSubmissionQueue(ownerEmail, fetch, activeKey);
      if (res.sent > 0) {
        onNotice?.(
          `Synced ${res.sent} queued offline item${res.sent === 1 ? "" : "s"}.`,
        );
      }
      if (res.droppedErrors.length > 0) {
        setErrorMsg(res.droppedErrors.join(" "));
      }
      void loadAll();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ownerEmail, offlineKey, loadAll, onNotice]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  function resetComposer() {
    setComposerOpen(false);
    setEditingTeachBackId(null);
    setEditingDraftId(null);
    setTitleDraft("");
    setBodyDraft("");
    setLangDraft(languageTag || "en");
    setPhotosDraft([]);
    setAudioDraft(null);
    setTranscriptDraft("");
    setVisibilityDraft("class");
    setSubmitForReviewDraft(Boolean(view?.taskEnabled ?? taskEnabled));
    setCreditCertDraft(false);
    setCreditPathDraft(false);
    setErrorMsg(null);
  }

  function openEditTeachBack(tb: TeachBackView) {
    setEditingTeachBackId(tb.id);
    setEditingDraftId(null);
    setTitleDraft(tb.title);
    setBodyDraft(tb.body);
    setLangDraft(tb.language || languageTag || "en");
    setPhotosDraft(
      tb.photos.map((p) => ({
        id: makeLocalId(),
        fileName: p.fileName || "photo.jpg",
        altText: p.altText || "",
        fileUrl: p.fileUrl,
        previewUrl: p.fileUrl,
      })),
    );
    setAudioDraft(
      tb.audio
        ? {
            fileName: tb.audio.fileName || "audio",
            fileUrl: tb.audio.fileUrl,
            previewUrl: tb.audio.fileUrl,
            durationSeconds: tb.audio.durationSeconds,
          }
        : null,
    );
    setTranscriptDraft(tb.audioTranscript || "");
    setVisibilityDraft(tb.visibility);
    setSubmitForReviewDraft(tb.submittedForReview);
    setCreditCertDraft(tb.creditOnCertificate);
    setCreditPathDraft(tb.creditOnLearningPath);
    setComposerOpen(true);
    setErrorMsg(null);
  }

  function openOfflineDraft(draft: OfflineTeachBackDraft) {
    setEditingTeachBackId(null);
    setEditingDraftId(draft.draftId);
    setTitleDraft(draft.title);
    setBodyDraft(draft.body);
    setLangDraft(draft.language || languageTag || "en");
    setPhotosDraft(
      draft.photos.map((p) => ({
        id: makeLocalId(),
        fileName: p.fileName,
        altText: p.altText || "",
        fileUrl: p.fileUrl,
        file: p.file,
        previewUrl: p.fileUrl || (p.file ? URL.createObjectURL(p.file) : undefined),
      })),
    );
    setAudioDraft(
      draft.audio
        ? {
            fileName: draft.audio.fileName,
            fileUrl: draft.audio.fileUrl,
            file: draft.audio.file,
            previewUrl:
              draft.audio.fileUrl ||
              (draft.audio.file
                ? URL.createObjectURL(draft.audio.file)
                : undefined),
            durationSeconds: draft.audio.durationSeconds,
          }
        : null,
    );
    setTranscriptDraft(draft.audioTranscript || "");
    setVisibilityDraft(draft.visibility);
    setSubmitForReviewDraft(draft.submitForReview);
    setCreditCertDraft(draft.creditOnCertificate);
    setCreditPathDraft(draft.creditOnLearningPath);
    setComposerOpen(true);
    setErrorMsg(null);
  }

  async function handleAddPhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setErrorMsg(null);

    const remainingSlots = MAX_TEACHBACK_PHOTOS - photosDraft.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`You can attach up to ${MAX_TEACHBACK_PHOTOS} photos.`);
      return;
    }

    const picked = files.slice(0, remainingSlots);
    const next: DraftPhotoItem[] = [];
    for (const file of picked) {
      if (!file.type.startsWith("image/")) {
        setErrorMsg("Choose PNG, JPEG, WebP, or GIF photos.");
        continue;
      }
      next.push({
        id: makeLocalId(),
        fileName: file.name,
        altText: "",
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    setPhotosDraft((prev) => [...prev, ...next]);
  }

  function handleSelectAudioFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    if (!file.type.startsWith("audio/")) {
      setErrorMsg("Choose an audio file (MP3, M4A, WAV, OGG, or WebM).");
      return;
    }
    setAudioDraft({
      fileName: file.name,
      file,
      previewUrl: URL.createObjectURL(file),
    });
  }

  async function startRecording() {
    setErrorMsg(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMsg(
        "Microphone recording is not available in this browser — use Upload audio clip instead.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
          ? "audio/ogg"
          : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recordingChunksRef.current = [];
      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordingChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        const mime = recorder.mimeType || preferredMime || "audio/webm";
        const ext = mime.includes("ogg")
          ? "ogg"
          : mime.includes("mp4")
            ? "m4a"
            : "webm";
        const blob = new Blob(recordingChunksRef.current, { type: mime });
        if (blob.size > 0) {
          setAudioDraft({
            fileName: `teach-back-recording.${ext}`,
            file: blob,
            previewUrl: URL.createObjectURL(blob),
            durationSeconds: Math.min(
              recordingSecondsRef.current,
              MAX_TEACHBACK_AUDIO_SECONDS,
            ),
          });
        }
        setRecording(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recordingTimerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
        if (recordingSecondsRef.current >= MAX_TEACHBACK_AUDIO_SECONDS) {
          recorder.stop();
        }
      }, 1000);
    } catch {
      setErrorMsg(
        "Could not access microphone. Check browser permissions or upload an audio clip instead.",
      );
    }
  }

  function stopRecording() {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
  }

  async function uploadMediaFile(
    file: Blob,
    fileName: string,
  ): Promise<{ ok: true; url: string } | { ok: false; error: string; transient?: boolean }> {
    const fd = new FormData();
    fd.append("file", file, fileName);
    fd.append("scope", "teachback");
    fd.append("universityId", universityId);
    fd.append("courseId", courseId);
    fd.append("itemId", itemId);
    const res = await fetch("/api/uploads", { method: "POST", body: fd });
    if (res.status === 401 || res.status >= 500) {
      return { ok: false, error: "Temporary upload error.", transient: true };
    }
    const data = (await res.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
    };
    if (!res.ok || !data.url) {
      return { ok: false, error: data.error || "Upload failed." };
    }
    return { ok: true, url: data.url };
  }

  async function handleSaveDraftOffline() {
    setErrorMsg(null);
    if (!ownerEmail) {
      setErrorMsg("Sign in to save a teach-back draft.");
      return;
    }
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (!activeKey) {
      const msg =
        "Unlock your separate device offline PIN in /offline to save encrypted teach-back drafts.";
      setErrorMsg(msg);
      onNotice?.(msg);
      return;
    }
    setBusy(true);
    try {
      await saveOfflineTeachBackDraft(
        {
          draftId: editingDraftId || undefined,
          ownerEmail,
          universityId,
          courseId,
          itemId,
          title: titleDraft.trim() || "Untitled draft",
          body: bodyDraft,
          language: langDraft.trim() || undefined,
          photos: photosDraft.map((p) => ({
            fileName: p.fileName,
            altText: p.altText || undefined,
            file: p.file,
            fileUrl: p.fileUrl,
          })),
          audio: audioDraft
            ? {
                fileName: audioDraft.fileName,
                file: audioDraft.file,
                fileUrl: audioDraft.fileUrl,
                durationSeconds: audioDraft.durationSeconds,
              }
            : undefined,
          audioTranscript: transcriptDraft.trim() || undefined,
          visibility: view?.isChildAccount && visibilityDraft === "public"
            ? "class"
            : visibilityDraft,
          submitForReview: submitForReviewDraft,
          creditOnCertificate: creditCertDraft,
          creditOnLearningPath: creditPathDraft,
        },
        activeKey,
      );
      resetComposer();
      await loadAll();
      onNotice?.("Teach-back draft saved encrypted on this device.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not save offline draft.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitTeachBack(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const cleanTitle = titleDraft.trim();
    const cleanBody = bodyDraft.trim();
    const cleanTranscript = transcriptDraft.trim();

    if (!cleanTitle || !cleanBody) {
      setErrorMsg("Enter a lesson title and your explanation.");
      return;
    }
    if (audioDraft && !cleanTranscript) {
      setErrorMsg(
        "Add a short text summary or transcript for your audio recording so everyone can follow along.",
      );
      return;
    }
    if (!ownerEmail) {
      setErrorMsg("Sign in to create a teach-back.");
      return;
    }

    const safeVisibility: TeachBackVisibility =
      view?.isChildAccount && visibilityDraft === "public"
        ? "class"
        : visibilityDraft;

    const queueOffline = async (noticeMsg: string) => {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        const msg =
          "Unlock your separate device offline PIN in /offline to queue teach-backs offline.";
        setErrorMsg(msg);
        onNotice?.(msg);
        return;
      }
      await enqueueSubmission(
        {
          kind: "teach-back",
          ownerEmail,
          universityId,
          courseId,
          itemId,
          teachBackTitle: cleanTitle,
          teachBackBody: cleanBody,
          teachBackLanguage: langDraft.trim() || undefined,
          teachBackPhotos: photosDraft.map((p) => ({
            fileName: p.fileName,
            altText: p.altText.trim() || undefined,
            file: p.file,
            fileUrl: p.fileUrl,
          })),
          teachBackAudio: audioDraft
            ? {
                fileName: audioDraft.fileName,
                file: audioDraft.file,
                fileUrl: audioDraft.fileUrl,
                durationSeconds: audioDraft.durationSeconds,
              }
            : undefined,
          teachBackAudioTranscript: cleanTranscript || undefined,
          teachBackVisibility: safeVisibility,
          teachBackSubmitForReview: submitForReviewDraft,
          teachBackCreditOnCertificate: creditCertDraft,
          teachBackCreditOnLearningPath: creditPathDraft,
        },
        activeKey,
      );
      if (editingDraftId) {
        await deleteOfflineTeachBackDraft(ownerEmail, editingDraftId);
      }
      resetComposer();
      await loadAll();
      onNotice?.(noticeMsg);
    };

    setBusy(true);
    try {
      if (isOfflineMode || !navigator.onLine) {
        await queueOffline(
          "Teach-back saved encrypted offline — it will send automatically when you reconnect.",
        );
        return;
      }

      // Upload new photo Blobs online
      const readyPhotos: Array<{
        fileUrl: string;
        fileName: string;
        altText?: string;
      }> = [];
      for (const p of photosDraft) {
        let url = p.fileUrl;
        if (!url && p.file) {
          const up = await uploadMediaFile(p.file, p.fileName);
          if (!up.ok) {
            if (up.transient && !editingTeachBackId) {
              await queueOffline(
                "Saved encrypted offline — will send when connection returns.",
              );
              return;
            }
            setErrorMsg(up.error);
            return;
          }
          url = up.url;
        }
        if (url) {
          readyPhotos.push({
            fileUrl: url,
            fileName: p.fileName,
            altText: p.altText.trim() || undefined,
          });
        }
      }

      // Upload new audio Blob online
      let readyAudio:
        | { fileUrl: string; fileName: string; durationSeconds?: number }
        | null = null;
      if (audioDraft) {
        let url = audioDraft.fileUrl;
        if (!url && audioDraft.file) {
          const up = await uploadMediaFile(
            audioDraft.file,
            audioDraft.fileName,
          );
          if (!up.ok) {
            if (up.transient && !editingTeachBackId) {
              await queueOffline(
                "Saved encrypted offline — will send when connection returns.",
              );
              return;
            }
            setErrorMsg(up.error);
            return;
          }
          url = up.url;
        }
        if (url) {
          readyAudio = {
            fileUrl: url,
            fileName: audioDraft.fileName,
            durationSeconds: audioDraft.durationSeconds,
          };
        }
      }

      if (editingTeachBackId) {
        const res = await fetch("/api/teach-backs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "edit",
            teachBackId: editingTeachBackId,
            title: cleanTitle,
            body: cleanBody,
            language: langDraft.trim() || undefined,
            photos: readyPhotos,
            audio: readyAudio,
            audioTranscript: cleanTranscript || undefined,
            visibility: safeVisibility,
            submitForReview: submitForReviewDraft,
            resubmit: submitForReviewDraft,
            creditOnCertificate: creditCertDraft,
            creditOnLearningPath: creditPathDraft,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          status?: string;
        };
        if (!res.ok) {
          setErrorMsg(data.error || "Could not update teach-back.");
          return;
        }
        resetComposer();
        await loadAll();
        onNotice?.(
          data.status === "pending-approval"
            ? "Updated teach-back sent for teacher approval."
            : "Updated teach-back.",
        );
        return;
      }

      const res = await fetch("/api/teach-backs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId,
          courseId,
          itemId,
          title: cleanTitle,
          body: cleanBody,
          language: langDraft.trim() || undefined,
          photos: readyPhotos,
          audio: readyAudio,
          audioTranscript: cleanTranscript || undefined,
          visibility: safeVisibility,
          submitForReview: submitForReviewDraft,
          creditOnCertificate: creditCertDraft,
          creditOnLearningPath: creditPathDraft,
        }),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await queueOffline(
            "Saved encrypted offline — your teach-back will send when online.",
          );
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || "Could not create teach-back.");
        return;
      }
      const data = (await res.json()) as {
        teachBack?: { status?: string; heldReason?: string };
      };
      if (editingDraftId) {
        await deleteOfflineTeachBackDraft(ownerEmail, editingDraftId);
      }
      resetComposer();
      await loadAll();
      if (data.teachBack?.status === "pending-approval") {
        onNotice?.(
          "Teach-back saved! A teacher must approve it before classmates can see it.",
        );
      } else if (data.teachBack?.status === "held") {
        onNotice?.(
          data.teachBack.heldReason ||
            "Your teach-back was held for teacher review.",
        );
      } else {
        onNotice?.("Teach-back published.");
      }
    } catch {
      if (!editingTeachBackId) {
        await queueOffline(
          "Queued encrypted offline — will send when connection returns.",
        );
      } else {
        setErrorMsg("Could not reach server. Try again when online.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function patchTeachBack(
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setErrorMsg(null);
    const res = await fetch("/api/teach-backs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || "Action failed.");
      return;
    }
    onNotice?.(successMsg);
    await loadAll();
  }

  async function handlePostComment(e: React.FormEvent, tbId: string) {
    e.preventDefault();
    const text = (commentDraftById[tbId] ?? "").trim();
    if (!text) return;
    if (!ownerEmail) {
      setErrorMsg("Sign in to post feedback.");
      return;
    }
    setErrorMsg(null);

    const queueOfflineComment = async (msg: string) => {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        setErrorMsg(
          "Unlock your separate device offline PIN in /offline to queue comments offline.",
        );
        return;
      }
      await enqueueSubmission(
        {
          kind: "teach-back-comment",
          ownerEmail,
          universityId,
          courseId,
          itemId,
          teachBackId: tbId,
          postBody: text,
        },
        activeKey,
      );
      setCommentDraftById((prev) => ({ ...prev, [tbId]: "" }));
      await loadAll();
      onNotice?.(msg);
    };

    try {
      if (isOfflineMode || !navigator.onLine) {
        await queueOfflineComment(
          "Comment saved encrypted offline — it will publish when online.",
        );
        return;
      }
      const res = await fetch(
        `/api/teach-backs/${encodeURIComponent(tbId)}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: text }),
        },
      );
      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await queueOfflineComment(
            "Saved encrypted offline — your comment will send when online.",
          );
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || "Could not post comment.");
        return;
      }
      const data = (await res.json()) as {
        comment?: { status?: string; heldReason?: string };
      };
      setCommentDraftById((prev) => ({ ...prev, [tbId]: "" }));
      await loadAll();
      onNotice?.(
        data.comment?.status === "held"
          ? data.comment.heldReason || "Comment held for teacher review."
          : "Posted feedback comment.",
      );
    } catch {
      await queueOfflineComment(
        "Queued encrypted offline — will post when connection returns.",
      );
    }
  }

  async function patchComment(
    tbId: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setErrorMsg(null);
    const res = await fetch(
      `/api/teach-backs/${encodeURIComponent(tbId)}/comments`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || "Comment action failed.");
      return;
    }
    onNotice?.(successMsg);
    await loadAll();
  }

  const effectiveTaskEnabled = Boolean(view?.taskEnabled ?? taskEnabled);
  const effectiveTaskPrompt = view?.taskPrompt ?? taskPrompt;
  const teachBacks = view?.teachBacks ?? [];
  const isMod = Boolean(isEditor || view?.isModerator);
  const queuedTeachBacks = queued.filter((q) => q.kind === "teach-back");
  const queuedComments = queued.filter((q) => q.kind === "teach-back-comment");

  const visLabel = (v: TeachBackVisibility) =>
    v === "class"
      ? t("visClass")
      : v === "university"
        ? t("visUniversity")
        : t("visPublic");

  return (
    <details className="ml-9 mt-2" open={effectiveTaskEnabled && teachBacks.length === 0}>
      <summary className="text-xs font-semibold cursor-pointer inline-flex flex-wrap items-center gap-1.5">
        <BookOpenCheck className="h-3.5 w-3.5 text-[#174b41]" aria-hidden="true" />
        <span>
          {t("panelTitle")} ({teachBacks.length}
          {drafts.length > 0 ? ` · ${drafts.length} draft${drafts.length === 1 ? "" : "s"}` : ""}
          {queued.length > 0 ? ` · ${queued.length} queued offline` : ""})
        </span>
        {effectiveTaskEnabled && (
          <span className="rounded-full bg-[#fff1e8] border border-[#df6131]/40 px-2 py-0.5 text-[11px] font-semibold text-[#8c3517]">
            {t("optionalTaskBadge")}
          </span>
        )}
      </summary>

      <div className="mt-2 space-y-3 border-l pl-3 text-xs">
        {effectiveTaskEnabled && effectiveTaskPrompt && (
          <div className="rounded-lg border border-[#d9ded6] bg-[#fffaf5] p-2.5 text-xs">
            <div className="font-semibold text-[#8c3517]">
              {t("optionalTaskBadge")}
            </div>
            <MarkdownContent text={effectiveTaskPrompt} className="mt-1" />
          </div>
        )}

        {errorMsg && (
          <div className="panel text-[#8A1F11]" role="alert">
            {errorMsg}
          </div>
        )}

        {view?.isPaused && !isMod && (
          <div className="panel text-[#8A1F11]" role="status">
            {t("pausedNotice")}
          </div>
        )}

        {/* Create button */}
        {(view?.canCreate || (isOfflineMode && Boolean(ownerEmail))) &&
          !composerOpen && (
            <div className="row flow">
              <button
                type="button"
                className="btn compact"
                onClick={() => {
                  setSubmitForReviewDraft(effectiveTaskEnabled);
                  setComposerOpen(true);
                }}
              >
                <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {t("createButton")}
              </button>
            </div>
          )}

        {/* Composer form */}
        {composerOpen && (
          <form
            onSubmit={handleSubmitTeachBack}
            className="panel fields space-y-3"
            aria-label={t("createButton")}
          >
            <div className="row between flow">
              <strong className="text-sm">
                {editingTeachBackId
                  ? "Edit teach-back"
                  : editingDraftId
                    ? "Edit offline draft"
                    : t("createButton")}
              </strong>
              <button
                type="button"
                className="text-link"
                onClick={resetComposer}
              >
                {t("cancel")}
              </button>
            </div>

            {view?.isChildAccount && (
              <div
                className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2 text-xs text-[#173e38]"
                role="note"
              >
                <ShieldAlert
                  className="inline h-3.5 w-3.5 mr-1 text-[#b6421e]"
                  aria-hidden="true"
                />
                {t("childApprovalNotice")}
              </div>
            )}

            <label>
              {t("titleLabel")}
              <input
                type="text"
                required
                maxLength={200}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder={t("titlePlaceholder")}
              />
            </label>

            <label>
              {t("bodyLabel")}
              <textarea
                required
                rows={4}
                maxLength={8000}
                value={bodyDraft}
                onChange={(e) => setBodyDraft(e.target.value)}
                placeholder={t("bodyPlaceholder")}
              />
            </label>

            <label>
              {t("languageLabel")}
              <input
                type="text"
                maxLength={40}
                value={langDraft}
                onChange={(e) => setLangDraft(e.target.value)}
                placeholder="en"
              />
            </label>

            {/* Photos (up to 4) */}
            <fieldset className="space-y-2 border rounded-lg p-2.5">
              <legend className="px-1 font-semibold">
                {t("photosLabel", { max: MAX_TEACHBACK_PHOTOS })} (
                {photosDraft.length}/{MAX_TEACHBACK_PHOTOS})
              </legend>
              {photosDraft.length < MAX_TEACHBACK_PHOTOS && (
                <label className="btn compact pale cursor-pointer inline-flex">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("addPhotoButton")}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    onChange={handleAddPhotos}
                    className="sr-only"
                  />
                </label>
              )}
              {photosDraft.length > 0 && (
                <div className="space-y-2">
                  {photosDraft.map((p, idx) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-start gap-2 rounded border p-2 bg-[#faf9f4]"
                    >
                      {p.previewUrl && (
                        <Image
                          src={p.previewUrl}
                          alt={p.altText || `Photo ${idx + 1}`}
                          width={72}
                          height={54}
                          unoptimized
                          className="h-14 w-18 rounded object-cover border"
                        />
                      )}
                      <div className="flex-1 min-w-[160px] space-y-1">
                        <div className="font-medium truncate">{p.fileName}</div>
                        <label className="block">
                          <span className="text-[11px] opacity-80">
                            {t("photoAltLabel")}
                          </span>
                          <input
                            type="text"
                            maxLength={300}
                            value={p.altText}
                            onChange={(e) =>
                              setPhotosDraft((prev) =>
                                prev.map((entry) =>
                                  entry.id === p.id
                                    ? { ...entry, altText: e.target.value }
                                    : entry,
                                ),
                              )
                            }
                            placeholder={`Describe photo ${idx + 1} for screen readers`}
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        className="text-link text-[#8A1F11]"
                        aria-label={`${t("removePhoto")} ${idx + 1}`}
                        onClick={() =>
                          setPhotosDraft((prev) =>
                            prev.filter((entry) => entry.id !== p.id),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>

            {/* Optional short audio recording + REQUIRED text summary/transcript */}
            <fieldset className="space-y-2 border rounded-lg p-2.5">
              <legend className="px-1 font-semibold">{t("audioLabel")}</legend>
              <div className="row flow items-center">
                {!recording ? (
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() => void startRecording()}
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("recordAudio")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn compact"
                    onClick={stopRecording}
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("stopRecording")} ({recordingSeconds}s /{" "}
                    {MAX_TEACHBACK_AUDIO_SECONDS}s)
                  </button>
                )}
                <label className="btn compact pale cursor-pointer inline-flex">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("uploadAudio")}
                  <input
                    type="file"
                    accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,audio/*"
                    onChange={handleSelectAudioFile}
                    className="sr-only"
                  />
                </label>
                {audioDraft && (
                  <button
                    type="button"
                    className="text-link text-[#8A1F11]"
                    onClick={() => setAudioDraft(null)}
                  >
                    {t("discardAudio")}
                  </button>
                )}
              </div>
              {recording && (
                <div className="text-[#8c3517] font-semibold" role="status" aria-live="polite">
                  Recording audio… {recordingSeconds}s
                </div>
              )}
              {audioDraft && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#174b41]">
                    <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {audioDraft.fileName}
                      {audioDraft.durationSeconds
                        ? ` (${audioDraft.durationSeconds}s)`
                        : ""}
                    </span>
                  </div>
                  {audioDraft.previewUrl && (
                    <audio
                      controls
                      src={audioDraft.previewUrl}
                      className="w-full"
                      aria-label="Preview your teach-back audio recording"
                    />
                  )}
                  <label>
                    {t("audioTranscriptLabel")}
                    <textarea
                      required
                      rows={3}
                      maxLength={4000}
                      value={transcriptDraft}
                      onChange={(e) => setTranscriptDraft(e.target.value)}
                      placeholder="Write a short summary or full transcript of what you say in the audio…"
                    />
                  </label>
                  <small className="block opacity-80">
                    {t("audioTranscriptRequiredHint")}
                  </small>
                </div>
              )}
            </fieldset>

            {/* Visibility */}
            <label>
              {t("visibilityLabel")}
              <select
                value={
                  view?.isChildAccount && visibilityDraft === "public"
                    ? "class"
                    : visibilityDraft
                }
                onChange={(e) =>
                  setVisibilityDraft(e.target.value as TeachBackVisibility)
                }
              >
                <option value="class">{t("visClass")}</option>
                <option value="university">{t("visUniversity")}</option>
                {!view?.isChildAccount && (
                  <option value="public">{t("visPublic")}</option>
                )}
              </select>
            </label>

            {/* Optional task review + opt-in credit (OFF by default) */}
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={submitForReviewDraft}
                  onChange={(e) => setSubmitForReviewDraft(e.target.checked)}
                />
                <span>{t("submitForReviewLabel")}</span>
              </label>
              <label className="block cursor-pointer">
                <span className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={creditCertDraft}
                    onChange={(e) => setCreditCertDraft(e.target.checked)}
                  />
                  <span>{t("creditCertificateLabel")}</span>
                </span>
              </label>
              <label className="block cursor-pointer">
                <span className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={creditPathDraft}
                    onChange={(e) => setCreditPathDraft(e.target.checked)}
                  />
                  <span>{t("creditLearningPathLabel")}</span>
                </span>
              </label>
            </div>

            <div className="row flow">
              <button type="submit" disabled={busy || recording} className="btn compact">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {busy
                  ? "Saving…"
                  : editingTeachBackId
                    ? t("resubmitButton")
                    : isOfflineMode
                      ? t("sendWhenOnline")
                      : submitForReviewDraft
                        ? t("submitButton")
                        : t("publishButton")}
              </button>
              {!editingTeachBackId && (
                <button
                  type="button"
                  disabled={busy || recording}
                  className="btn compact pale"
                  onClick={() => void handleSaveDraftOffline()}
                >
                  <SaveIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("saveDraftOffline")}
                </button>
              )}
            </div>
          </form>
        )}

        {/* Saved encrypted offline drafts */}
        {drafts.length > 0 && (
          <section
            aria-label={t("savedDraftsHeading")}
            className="space-y-2 rounded-lg border border-dashed border-[#9eb0a9] bg-[#faf9f4] p-2.5"
          >
            <div className="font-semibold text-[#174b41] inline-flex items-center gap-1.5">
              <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
              {t("savedDraftsHeading")} ({drafts.length})
            </div>
            {drafts.map((d) => (
              <div
                key={d.draftId}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{d.title}</div>
                  <div className="opacity-75">
                    {d.photos.length > 0
                      ? `${d.photos.length} photo(s) · `
                      : ""}
                    {d.audio ? "Audio attached · " : ""}
                    Updated {new Date(d.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div className="row flow">
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() => openOfflineDraft(d)}
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    {t("editButton")}
                  </button>
                  <button
                    type="button"
                    className="btn compact"
                    onClick={async () => {
                      if (d.audio && !d.audioTranscript?.trim()) {
                        openOfflineDraft(d);
                        setErrorMsg(
                          "Add a short text summary or transcript for your audio recording before sending.",
                        );
                        return;
                      }
                      const activeKey =
                        offlineKey ?? getUnlockedOfflineKey(ownerEmail);
                      if (!activeKey) return;
                      await queueOfflineTeachBackDraftForSend(d, activeKey);
                      await loadAll();
                      if (navigator.onLine && !isOfflineMode) {
                        const res = await flushSubmissionQueue(
                          ownerEmail,
                          fetch,
                          activeKey,
                        );
                        if (res.sent > 0) {
                          onNotice?.("Draft sent!");
                          await loadAll();
                          return;
                        }
                      }
                      onNotice?.(
                        "Draft queued encrypted — it will send automatically when online.",
                      );
                    }}
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    {t("sendWhenOnline")}
                  </button>
                  <button
                    type="button"
                    className="text-link text-[#8A1F11]"
                    onClick={async () => {
                      await deleteOfflineTeachBackDraft(ownerEmail, d.draftId);
                      await loadAll();
                    }}
                  >
                    {t("removeButton")}
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Queued offline teach-backs waiting to sync */}
        {queuedTeachBacks.length > 0 && (
          <section
            aria-label={t("queuedOfflineHeading")}
            className="space-y-1.5 rounded-lg border border-[#d9ded6] bg-[#fffaf5] p-2.5"
          >
            <div className="row between flow">
              <span className="font-semibold text-[#8c3517] inline-flex items-center gap-1.5">
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                {t("queuedOfflineHeading")} ({queuedTeachBacks.length})
              </span>
              {!isOfflineMode && (
                <button
                  type="button"
                  className="text-link"
                  onClick={async () => {
                    const activeKey =
                      offlineKey ?? getUnlockedOfflineKey(ownerEmail);
                    if (!activeKey) return;
                    const res = await flushSubmissionQueue(
                      ownerEmail,
                      fetch,
                      activeKey,
                    );
                    if (res.sent > 0) {
                      onNotice?.(`Synced ${res.sent} queued item(s).`);
                    }
                    if (res.droppedErrors.length > 0) {
                      setErrorMsg(res.droppedErrors.join(" "));
                    }
                    await loadAll();
                  }}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Sync now
                </button>
              )}
            </div>
            {queuedTeachBacks.map((q) => (
              <div key={q.localId} className="border-t pt-1.5">
                <div className="font-semibold">{q.teachBackTitle}</div>
                <div className="opacity-75">
                  {q.teachBackPhotos?.length
                    ? `${q.teachBackPhotos.length} photo(s) · `
                    : ""}
                  {q.teachBackAudio ? "Audio attached · " : ""}
                  Queued {new Date(q.queuedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Teach-backs list */}
        {teachBacks.length === 0 ? (
          <p className="opacity-75">{t("emptyState")}</p>
        ) : (
          <div className="space-y-3">
            {teachBacks.map((tb) => {
              const chosenLang =
                selectedLangByTb[tb.id] ?? languageTag ?? "default";
              const resolved = resolveTeachBackContent(tb, chosenLang);
              const availableTrLangs = Object.keys(tb.translations ?? {});
              const activeSpeechTag = normalizeLanguageTag(
                resolved.activeLanguage === "default"
                  ? tb.language || languageTag
                  : resolved.activeLanguage,
              );
              const tbQueuedComments = queuedComments.filter(
                (q) => q.teachBackId === tb.id,
              );

              return (
                <article
                  key={tb.id}
                  className="panel space-y-2.5"
                  aria-label={`Teach-back: ${resolved.title}`}
                >
                  {/* Header: display name ONLY (never email or student ID) + status & visibility */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <h4 className="font-serif text-sm font-semibold">
                        {resolved.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] opacity-80">
                        <span>
                          By <strong>{tb.authorDisplayName}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{visLabel(tb.visibility)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(tb.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {tb.status === "published" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f0ec] px-2 py-0.5 text-[11px] font-semibold text-[#174b41]">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {t("statusPublished")}
                        </span>
                      )}
                      {tb.status === "pending-approval" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fff1e8] px-2 py-0.5 text-[11px] font-semibold text-[#8c3517]">
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          {t("statusPendingApproval")}
                        </span>
                      )}
                      {tb.status === "held" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fff1e8] px-2 py-0.5 text-[11px] font-semibold text-[#8c3517]">
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          {t("statusHeld")}
                        </span>
                      )}
                      {tb.status === "hidden" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#fdeceb] px-2 py-0.5 text-[11px] font-semibold text-[#8A1F11]">
                          <EyeOff className="h-3 w-3" aria-hidden="true" />
                          {t("statusHidden")}
                        </span>
                      )}
                      {tb.submittedForReview && tb.reviewStatus && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#d9ded6] bg-[#faf9f4] px-2 py-0.5 text-[11px] font-semibold">
                          {tb.reviewStatus === "reviewed"
                            ? t("reviewReviewed")
                            : tb.reviewStatus === "returned"
                              ? t("reviewReturned")
                              : t("reviewSubmitted")}
                        </span>
                      )}
                    </div>
                  </div>

                  {tb.heldReason && (
                    <div className="rounded bg-[#fff7f0] p-2 text-[11px] text-[#8c3517]" role="status">
                      {tb.heldReason}
                    </div>
                  )}

                  {/* Translation switcher */}
                  {availableTrLangs.length > 0 && (
                    <div className="row flow items-center text-[11px]">
                      <Languages className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                      <button
                        type="button"
                        className={`rounded px-1.5 py-0.5 ${
                          chosenLang === "default"
                            ? "bg-[#174b41] text-white font-semibold"
                            : "bg-[#eeefe6]"
                        }`}
                        onClick={() =>
                          setSelectedLangByTb((prev) => ({
                            ...prev,
                            [tb.id]: "default",
                          }))
                        }
                      >
                        {t("originalLanguage")}
                        {tb.language ? ` (${formatLanguageName(tb.language)})` : ""}
                      </button>
                      {availableTrLangs.map((langCode) => (
                        <button
                          key={langCode}
                          type="button"
                          className={`rounded px-1.5 py-0.5 ${
                            chosenLang === langCode
                              ? "bg-[#174b41] text-white font-semibold"
                              : "bg-[#eeefe6]"
                          }`}
                          onClick={() =>
                            setSelectedLangByTb((prev) => ({
                              ...prev,
                              [tb.id]: langCode,
                            }))
                          }
                        >
                          {formatLanguageName(langCode)}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Body text with on-device read-aloud */}
                  <ReadAloudBlock
                    contentType="lesson"
                    text={resolved.body}
                    languageTag={activeSpeechTag}
                    label={t("listenText")}
                    ariaLabel={`${t("listenText")} to ${resolved.title}`}
                    compact
                    isGuest={!ownerEmail || isOfflineMode}
                    renderText
                    textClassName="whitespace-pre-wrap leading-relaxed"
                    availableLanguages={availableLanguages}
                    onSelectLanguage={onSelectLanguage}
                  />

                  {/* Photos */}
                  {tb.photos.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {tb.photos.map((photo, idx) => (
                        <figure
                          key={`${tb.id}-photo-${idx}`}
                          className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-1.5 space-y-1"
                        >
                          <Image
                            src={photo.fileUrl}
                            alt={
                              photo.altText ||
                              `Photo ${idx + 1} for ${resolved.title}`
                            }
                            width={640}
                            height={420}
                            unoptimized
                            className="h-auto w-full max-h-[260px] rounded object-contain"
                          />
                          {photo.altText && (
                            <figcaption className="text-[11px] opacity-80">
                              {photo.altText}
                            </figcaption>
                          )}
                        </figure>
                      ))}
                    </div>
                  )}

                  {/* Audio + REQUIRED text summary/transcript */}
                  {tb.audio && (
                    <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-2">
                      <audio
                        controls
                        src={tb.audio.fileUrl}
                        className="w-full"
                        aria-label={`Audio teach-back for ${resolved.title}`}
                      />
                      {resolved.audioTranscript && (
                        <section
                          aria-label={`Audio summary and transcript for ${resolved.title}`}
                          className="rounded border border-[#d9ded6] bg-white p-2 space-y-1"
                        >
                          <div className="font-semibold text-[11px] text-[#174b41]">
                            Audio summary / transcript
                          </div>
                          <ReadAloudBlock
                            contentType="transcript"
                            text={resolved.audioTranscript}
                            languageTag={activeSpeechTag}
                            label={t("listenTranscript")}
                            ariaLabel={`Listen to transcript for ${resolved.title}`}
                            compact
                            isGuest={!ownerEmail || isOfflineMode}
                            renderText
                            textClassName="whitespace-pre-wrap text-xs"
                            availableLanguages={availableLanguages}
                            onSelectLanguage={onSelectLanguage}
                          />
                        </section>
                      )}
                    </div>
                  )}

                  {/* Teacher review note (visible to author & teachers) */}
                  {tb.teacherComment && (
                    <div className="rounded border border-[#d9ded6] bg-[#fffaf5] p-2">
                      <div className="font-semibold text-[#8c3517]">
                        {t("teacherFeedbackLabel")}
                      </div>
                      <p className="whitespace-pre-wrap mt-0.5">
                        {tb.teacherComment}
                      </p>
                    </div>
                  )}

                  {/* Learner opt-in credit controls (OFF by default) */}
                  {tb.isOwnTeachBack && !isOfflineMode && (
                    <div className="flex flex-wrap items-center gap-3 border-t pt-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tb.creditOnCertificate}
                          onChange={(e) =>
                            void patchTeachBack(
                              {
                                action: "updateCredit",
                                teachBackId: tb.id,
                                creditOnCertificate: e.target.checked,
                              },
                              e.target.checked
                                ? "Added this published teach-back to your certificate credit."
                                : "Removed from certificate credit.",
                            )
                          }
                        />
                        <span>Show on my certificate</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tb.creditOnLearningPath}
                          onChange={(e) =>
                            void patchTeachBack(
                              {
                                action: "updateCredit",
                                teachBackId: tb.id,
                                creditOnLearningPath: e.target.checked,
                              },
                              e.target.checked
                                ? "Added this published teach-back to your learning path."
                                : "Removed from learning path credit.",
                            )
                          }
                        />
                        <span>Show on my learning path</span>
                      </label>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => openEditTeachBack(tb)}
                      >
                        <Edit3 className="h-3 w-3" aria-hidden="true" />
                        {tb.reviewStatus === "returned"
                          ? "Edit & resubmit"
                          : t("editButton")}
                      </button>
                    </div>
                  )}

                  {/* Translation authoring + report + moderation actions */}
                  {!isOfflineMode && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                      {(tb.isOwnTeachBack || isMod) && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => {
                            if (translatingId === tb.id) {
                              setTranslatingId(null);
                            } else {
                              setTranslatingId(tb.id);
                              setTrLang("es");
                              setTrTitle(tb.translations?.es?.title ?? "");
                              setTrBody(tb.translations?.es?.body ?? "");
                              setTrTranscript(
                                tb.translations?.es?.audioTranscript ?? "",
                              );
                            }
                          }}
                        >
                          <Languages className="h-3 w-3" aria-hidden="true" />
                          {t("translateButton")}
                        </button>
                      )}

                      {ownerEmail && !isMod && !tb.isOwnTeachBack && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => {
                            const reason = prompt(
                              "Why are you reporting this teach-back to teachers?",
                            );
                            if (reason === null) return;
                            void patchTeachBack(
                              {
                                action: "report",
                                teachBackId: tb.id,
                                reason,
                              },
                              "Reported teach-back to teachers.",
                            );
                          }}
                        >
                          <Flag className="h-3 w-3" aria-hidden="true" />
                          {t("reportButton")}
                        </button>
                      )}

                      {isMod && (
                        <>
                          {(tb.status === "pending-approval" ||
                            tb.status === "held") && (
                            <button
                              type="button"
                              className="btn compact"
                              onClick={() =>
                                void patchTeachBack(
                                  { action: "approve", teachBackId: tb.id },
                                  "Teach-back approved and published.",
                                )
                              }
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              {t("approveButton")}
                            </button>
                          )}
                          {tb.status === "hidden" ? (
                            <button
                              type="button"
                              className="btn compact pale"
                              onClick={() =>
                                void patchTeachBack(
                                  { action: "restore", teachBackId: tb.id },
                                  "Teach-back restored.",
                                )
                              }
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              {t("restoreButton")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn compact pale"
                              onClick={() =>
                                void patchTeachBack(
                                  { action: "hide", teachBackId: tb.id },
                                  "Teach-back hidden.",
                                )
                              }
                            >
                              <EyeOff className="h-3 w-3" aria-hidden="true" />
                              {t("hideButton")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-link text-[#8A1F11]"
                            onClick={() => {
                              if (!confirm("Remove this teach-back?")) return;
                              void patchTeachBack(
                                { action: "remove", teachBackId: tb.id },
                                "Teach-back removed.",
                              );
                            }}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            {t("removeButton")}
                          </button>
                          {tb.authorIdentForModeration && (
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                void patchTeachBack(
                                  {
                                    action: "pauseLearner",
                                    universityId,
                                    learnerEmail: tb.authorIdentForModeration,
                                    paused: !tb.authorPaused,
                                  },
                                  tb.authorPaused
                                    ? "Unpaused learner."
                                    : "Paused learner posting.",
                                )
                              }
                            >
                              <UserX className="h-3 w-3" aria-hidden="true" />
                              {tb.authorPaused
                                ? t("unpauseLearner")
                                : t("pauseLearner")}
                            </button>
                          )}
                          {(tb.reportCount ?? 0) > 0 && (
                            <span className="text-[#8A1F11] font-semibold">
                              {tb.reportCount} report
                              {tb.reportCount === 1 ? "" : "s"}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Teacher review form (for optional teach-back tasks) */}
                  {isMod && !isOfflineMode && tb.submittedForReview && (
                    <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-2">
                      <label className="block">
                        <span className="font-semibold">
                          Review submitted teach-back
                        </span>
                        <input
                          type="text"
                          value={
                            reviewCommentById[tb.id] ?? tb.teacherComment ?? ""
                          }
                          onChange={(e) =>
                            setReviewCommentById((prev) => ({
                              ...prev,
                              [tb.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional encouraging feedback or suggested edits…"
                        />
                      </label>
                      <div className="row flow">
                        <button
                          type="button"
                          className="btn compact"
                          onClick={() =>
                            void patchTeachBack(
                              {
                                action: "review",
                                teachBackId: tb.id,
                                reviewStatus: "reviewed",
                                teacherComment:
                                  reviewCommentById[tb.id] ??
                                  tb.teacherComment ??
                                  "",
                              },
                              "Marked teach-back reviewed.",
                            )
                          }
                        >
                          {t("markReviewed")}
                        </button>
                        <button
                          type="button"
                          className="btn compact pale"
                          onClick={() =>
                            void patchTeachBack(
                              {
                                action: "review",
                                teachBackId: tb.id,
                                reviewStatus: "returned",
                                teacherComment:
                                  reviewCommentById[tb.id] ??
                                  tb.teacherComment ??
                                  "",
                              },
                              "Returned teach-back for changes.",
                            )
                          }
                        >
                          {t("returnForChanges")}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline translation editor */}
                  {translatingId === tb.id && !isOfflineMode && (
                    <form
                      className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 fields space-y-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await patchTeachBack(
                          {
                            action: "updateTranslation",
                            teachBackId: tb.id,
                            language: trLang,
                            title: trTitle,
                            body: trBody,
                            audioTranscript: trTranscript,
                          },
                          `Saved ${trLang} translation.`,
                        );
                        setTranslatingId(null);
                      }}
                    >
                      <label>
                        Language code (e.g. es, fr, sw, ny, bem)
                        <input
                          type="text"
                          required
                          maxLength={40}
                          value={trLang}
                          onChange={(e) => {
                            const nextL = e.target.value;
                            setTrLang(nextL);
                            const existing = tb.translations?.[nextL];
                            setTrTitle(existing?.title ?? "");
                            setTrBody(existing?.body ?? "");
                            setTrTranscript(existing?.audioTranscript ?? "");
                          }}
                        />
                      </label>
                      <label>
                        Translated title
                        <input
                          type="text"
                          maxLength={200}
                          value={trTitle}
                          onChange={(e) => setTrTitle(e.target.value)}
                        />
                      </label>
                      <label>
                        Translated explanation
                        <textarea
                          rows={3}
                          maxLength={8000}
                          value={trBody}
                          onChange={(e) => setTrBody(e.target.value)}
                        />
                      </label>
                      {tb.audio && (
                        <label>
                          Translated audio summary / transcript
                          <textarea
                            rows={2}
                            maxLength={4000}
                            value={trTranscript}
                            onChange={(e) => setTrTranscript(e.target.value)}
                          />
                        </label>
                      )}
                      <div className="row flow">
                        <button type="submit" className="btn compact">
                          {t("saveTranslation")}
                        </button>
                        <button
                          type="button"
                          className="btn compact pale"
                          onClick={() => setTranslatingId(null)}
                        >
                          {t("cancel")}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Peer feedback comments */}
                  <section
                    aria-label={`${t("commentsHeading")} for ${resolved.title}`}
                    className="border-t pt-2 space-y-2"
                  >
                    <div className="font-semibold text-[11px] opacity-80">
                      {t("commentsHeading")} ({tb.comments.length}
                      {tbQueuedComments.length > 0
                        ? ` · ${tbQueuedComments.length} queued offline`
                        : ""}
                      )
                    </div>

                    {tb.comments.map((c: TeachBackCommentView) => (
                      <div
                        key={c.id}
                        className="rounded border border-[#e5e8df] bg-[#faf9f4] p-2 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <strong>{c.authorDisplayName}</strong>
                            {c.isTeacherAnswer && (
                              <span className="rounded bg-[#174b41] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                {t("teacherBadge")}
                              </span>
                            )}
                            {c.pinned && (
                              <span className="rounded bg-[#fff1e8] px-1.5 py-0.5 text-[10px] font-semibold text-[#8c3517]">
                                {t("pinnedBadge")}
                              </span>
                            )}
                            {c.status !== "visible" && (
                              <span className="rounded bg-[#fdeceb] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A1F11]">
                                {c.status}
                              </span>
                            )}
                          </div>
                          <span className="opacity-70">
                            {new Date(c.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap">{c.body}</p>
                        {c.heldReason && (
                          <div className="text-[11px] text-[#8c3517]">
                            {c.heldReason}
                          </div>
                        )}
                        {!isOfflineMode && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            {ownerEmail && !isMod && !c.isOwnComment && (
                              <button
                                type="button"
                                className="text-link"
                                onClick={() => {
                                  const reason = prompt(
                                    "Why are you reporting this comment?",
                                  );
                                  if (reason === null) return;
                                  void patchComment(
                                    tb.id,
                                    {
                                      action: "report",
                                      commentId: c.id,
                                      reason,
                                    },
                                    "Comment reported to teachers.",
                                  );
                                }}
                              >
                                <Flag className="h-3 w-3" aria-hidden="true" />
                                {t("reportButton")}
                              </button>
                            )}
                            {isMod && (
                              <>
                                {c.status === "held" && (
                                  <button
                                    type="button"
                                    className="text-link"
                                    onClick={() =>
                                      void patchComment(
                                        tb.id,
                                        { action: "approve", commentId: c.id },
                                        "Comment approved.",
                                      )
                                    }
                                  >
                                    {t("approveButton")}
                                  </button>
                                )}
                                {c.status === "hidden" ? (
                                  <button
                                    type="button"
                                    className="text-link"
                                    onClick={() =>
                                      void patchComment(
                                        tb.id,
                                        { action: "restore", commentId: c.id },
                                        "Comment restored.",
                                      )
                                    }
                                  >
                                    {t("restoreButton")}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="text-link"
                                    onClick={() =>
                                      void patchComment(
                                        tb.id,
                                        { action: "hide", commentId: c.id },
                                        "Comment hidden.",
                                      )
                                    }
                                  >
                                    {t("hideButton")}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="text-link"
                                  onClick={() =>
                                    void patchComment(
                                      tb.id,
                                      {
                                        action: c.pinned ? "unpin" : "pin",
                                        commentId: c.id,
                                      },
                                      c.pinned
                                        ? "Unpinned comment."
                                        : "Pinned comment.",
                                    )
                                  }
                                >
                                  <Pin className="h-3 w-3" aria-hidden="true" />
                                  {c.pinned ? t("unpinButton") : t("pinButton")}
                                </button>
                                <button
                                  type="button"
                                  className="text-link text-[#8A1F11]"
                                  onClick={() =>
                                    void patchComment(
                                      tb.id,
                                      { action: "remove", commentId: c.id },
                                      "Comment removed.",
                                    )
                                  }
                                >
                                  {t("removeButton")}
                                </button>
                                {(c.reportCount ?? 0) > 0 && (
                                  <span className="text-[#8A1F11] font-semibold">
                                    {c.reportCount} report
                                    {c.reportCount === 1 ? "" : "s"}
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    ))}

                    {tbQueuedComments.map((qc) => (
                      <div
                        key={qc.localId}
                        className="rounded border border-dashed border-[#9eb0a9] bg-[#fffaf5] p-2 text-[11px]"
                      >
                        <div className="font-semibold text-[#8c3517]">
                          Queued offline
                        </div>
                        <p className="whitespace-pre-wrap">{qc.postBody}</p>
                      </div>
                    ))}

                    {tb.status === "published" &&
                      (view?.canComment || (isOfflineMode && Boolean(ownerEmail))) && (
                        <form
                          onSubmit={(e) => void handlePostComment(e, tb.id)}
                          className="flex flex-wrap gap-2 items-end"
                        >
                          <label className="flex-1 min-w-[180px]">
                            <span className="sr-only">{t("commentPlaceholder")}</span>
                            <input
                              type="text"
                              maxLength={4000}
                              value={commentDraftById[tb.id] ?? ""}
                              onChange={(e) =>
                                setCommentDraftById((prev) => ({
                                  ...prev,
                                  [tb.id]: e.target.value,
                                }))
                              }
                              placeholder={t("commentPlaceholder")}
                            />
                          </label>
                          <button type="submit" className="btn compact pale">
                            <Send className="h-3 w-3" aria-hidden="true" />
                            {t("postComment")}
                          </button>
                        </form>
                      )}
                  </section>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
