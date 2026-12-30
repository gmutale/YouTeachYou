"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  RefreshCw,
  RotateCcw,
  Send,
  Upload,
} from "lucide-react";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
  MAX_OFFLINE_ATTACHMENT_BYTES,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import { getUnlockedOfflineKey } from "@/lib/offlineAuth";
import type { AssignmentSubmission } from "@/lib/types";
import { MarkdownContent } from "./MarkdownContent";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";

interface AssignmentPanelProps {
  ownerEmail: string;
  offlineKey?: CryptoKey | null;
  universityId: string;
  courseId: string;
  itemId: string;
  instructions?: string;
  languageTag?: string;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  isEditor: boolean;
  onNotice?: (msg: string) => void;
}

export function AssignmentPanel({
  ownerEmail,
  offlineKey = null,
  universityId,
  courseId,
  itemId,
  instructions,
  languageTag = "en",
  availableLanguages,
  onSelectLanguage,
  isEditor,
  onNotice,
}: AssignmentPanelProps) {
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [answerText, setAnswerText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [commentById, setCommentById] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (activeKey) {
      const report = await loadSubmissionQueueWithReport(ownerEmail, activeKey);
      setQueued(
        report.submissions.filter(
          (item) =>
            (item.kind ?? "assignment") === "assignment" &&
            item.universityId === universityId &&
            item.courseId === courseId &&
            item.itemId === itemId,
        ),
      );
      if (report.unreadableCount > 0) {
        setSyncError(
          `${report.unreadableCount} queued offline hand-in${report.unreadableCount === 1 ? "" : "s"} on this device could not be decrypted with your current offline PIN. Review or clean them up in /offline.`,
        );
      }
    } else {
      setQueued([]);
    }
    try {
      const res = await fetch(
        `/api/assignments?universityId=${encodeURIComponent(universityId)}&courseId=${encodeURIComponent(courseId)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          submissions: AssignmentSubmission[];
        };
        setSubmissions(data.submissions.filter((s) => s.itemId === itemId));
      }
    } catch {
      // Offline — keep queued items visible
    }
  }, [ownerEmail, offlineKey, universityId, courseId, itemId]);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
    const onOnline = async () => {
      if (!ownerEmail) return;
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) return;
      const result = await flushSubmissionQueue(ownerEmail, fetch, activeKey);
      if (result.sent > 0) {
        onNotice?.(
          `Uploaded ${result.sent} queued assignment hand-in${result.sent === 1 ? "" : "s"}.`,
        );
      }
      const warnings = [...result.droppedErrors];
      if (result.unreadableCount > 0) {
        warnings.push(
          `${result.unreadableCount} queued hand-in${result.unreadableCount === 1 ? "" : "s"} could not be decrypted with your current offline PIN.`,
        );
      }
      if (warnings.length > 0) {
        const msg = warnings.join(" ");
        setSyncError(msg);
        onNotice?.(msg);
      }
      void refresh();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ownerEmail, offlineKey, refresh, onNotice]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0] ?? null;
    setFileError(null);
    if (chosen && chosen.size > MAX_OFFLINE_ATTACHMENT_BYTES) {
      setFileError(
        `"${chosen.name}" is too large (${Math.round(chosen.size / (1024 * 1024))} MB). Maximum attachment size is 10 MB.`,
      );
      setFile(null);
      e.target.value = "";
      return;
    }
    setFile(chosen);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ownerEmail) {
      onNotice?.("Sign in before handing in work.");
      return;
    }
    if (!answerText.trim() && !file) return;
    setBusy(true);

    let attachmentName: string | undefined;
    let attachmentUrl: string | undefined;

    async function saveToEncryptedQueue(
      textVal: string | undefined,
      attName: string | undefined,
      attUrl: string | undefined,
      attFile: File | null,
      successMsg: string,
    ) {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        const msg =
          "Unlock your separate device offline PIN in /offline (or when downloading a course) before saving hand-ins offline so they can be encrypted on this device.";
        setSyncError(msg);
        onNotice?.(msg);
        return;
      }
      await enqueueSubmission(
        {
          ownerEmail,
          universityId,
          courseId,
          itemId,
          answerText: textVal,
          attachmentName: attName,
          attachmentUrl: attUrl,
          attachmentFile: !attUrl && attFile ? attFile : undefined,
        },
        activeKey,
      );
      setAnswerText("");
      setFile(null);
      setSyncError(null);
      await refresh();
      onNotice?.(successMsg);
    }

    try {
      if (file) {
        attachmentName = file.name;
        if (navigator.onLine) {
          try {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("scope", "submission");
            fd.append("universityId", universityId);
            fd.append("courseId", courseId);
            fd.append("itemId", itemId);
            const up = await fetch("/api/uploads", {
              method: "POST",
              body: fd,
            });
            if (up.ok) {
              const upData = (await up.json()) as { url: string };
              attachmentUrl = upData.url;
            } else if (up.status === 400 || up.status === 403) {
              const err = (await up.json().catch(() => ({}))) as {
                error?: string;
              };
              const msg = err.error || "Could not upload attachment.";
              setFileError(msg);
              onNotice?.(msg);
              return;
            }
          } catch {
            // Fall through to offline encrypted queue
          }
        }
      }

      if (!navigator.onLine) {
        await saveToEncryptedQueue(
          answerText.trim() || undefined,
          attachmentName,
          attachmentUrl,
          file,
          "Saved and encrypted offline — your hand-in will upload automatically when back online.",
        );
        return;
      }

      const res = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId,
          courseId,
          itemId,
          answerText: answerText.trim() || undefined,
          attachmentName,
          attachmentUrl,
        }),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await saveToEncryptedQueue(
            answerText.trim() || undefined,
            attachmentName,
            attachmentUrl,
            file,
            "Saved and encrypted in your offline queue — it will upload when you are signed in and online.",
          );
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        const msg = err.error || "Could not submit hand-in.";
        setSyncError(msg);
        onNotice?.(msg);
        return;
      }
      setSyncError(null);
      setAnswerText("");
      setFile(null);
      await refresh();
      onNotice?.("Assignment handed in.");
    } catch {
      await saveToEncryptedQueue(
        answerText.trim() || undefined,
        attachmentName,
        attachmentUrl,
        file,
        "Queued and encrypted offline — will upload automatically when connection returns.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(
    submissionId: string,
    status: "returned" | "reviewed" | "submitted",
  ) {
    const res = await fetch("/api/assignments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submissionId,
        teacherComment: commentById[submissionId],
        status,
      }),
    });
    if (res.ok) {
      await refresh();
    }
  }

  return (
    <details className="ml-9 mt-2">
      <summary className="text-xs font-semibold cursor-pointer">
        Assignment hand-ins ({submissions.length}
        {queued.length > 0 ? ` · ${queued.length} queued offline` : ""})
      </summary>

      <div className="mt-2 space-y-3 border-l pl-3">
        {instructions && (
          <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 text-xs space-y-1">
            <div className="kicker">Assignment instructions</div>
            <ReadAloudBlock
              contentType="assignment-instructions"
              text={instructions}
              languageTag={languageTag}
              label="Listen to instructions"
              compact
              isGuest={!ownerEmail}
              textClassName="whitespace-pre-wrap"
              availableLanguages={availableLanguages}
              onSelectLanguage={onSelectLanguage}
            />
          </div>
        )}
        {syncError && (
          <div className="panel text-xs text-[#8A1F11]" role="alert">
            {syncError}
          </div>
        )}
        <form onSubmit={handleSubmit} className="fields">
          <label>
            Your answer
            <textarea
              rows={2}
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="Write your response, or attach a file or photo..."
            />
          </label>
          {fileError && (
            <div className="text-xs text-[#8A1F11]" role="alert">
              {fileError}
            </div>
          )}
          <div className="row flow">
            <label className="btn compact pale cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {file ? file.name : "Attach file or photo"}
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx,.txt,.md,.csv,audio/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            <button type="submit" disabled={busy} className="btn compact">
              <Send className="h-3.5 w-3.5" />
              {busy ? "Sending..." : "Hand in"}
            </button>
          </div>
        </form>

        {queued.length > 0 && (
          <div className="space-y-1.5">
            <div className="row between text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D94E28]">
                <CloudOff className="h-3.5 w-3.5" />
                {queued.length} queued offline
              </span>
              <button
                type="button"
                className="text-link"
                onClick={async () => {
                  const activeKey =
                    offlineKey ?? getUnlockedOfflineKey(ownerEmail);
                  const res = await flushSubmissionQueue(
                    ownerEmail,
                    fetch,
                    activeKey ?? undefined,
                  );
                  if (res.locked) {
                    const msg =
                      "Unlock your separate device offline PIN in /offline to sync queued hand-ins.";
                    setSyncError(msg);
                    onNotice?.(msg);
                    return;
                  }
                  const warnings = [...res.droppedErrors];
                  if (res.unreadableCount > 0) {
                    warnings.push(
                      `${res.unreadableCount} queued hand-in${res.unreadableCount === 1 ? "" : "s"} could not be decrypted with your current offline PIN.`,
                    );
                  }
                  if (warnings.length) {
                    const msg = warnings.join(" ");
                    setSyncError(msg);
                    onNotice?.(msg);
                  } else if (res.sent > 0) {
                    setSyncError(null);
                    onNotice?.(
                      `Uploaded ${res.sent} queued assignment hand-in${res.sent === 1 ? "" : "s"}.`,
                    );
                  }
                  await refresh();
                }}
              >
                <RefreshCw className="h-3 w-3" /> Sync now
              </button>
            </div>
            {queued.map((q) => (
              <div key={q.localId} className="panel text-xs">
                <div className="kicker">Queued offline</div>
                {q.answerText && <p>{q.answerText}</p>}
                {q.attachmentName && (
                  <small>Attachment: {q.attachmentName}</small>
                )}
              </div>
            ))}
          </div>
        )}

        {submissions.map((s) => (
          <div key={s.id} className="panel space-y-2 text-xs">
            <div className="row between">
              <strong>{s.learnerName}</strong>
              <span className="inline-flex items-center gap-1 font-mono">
                {s.status === "reviewed" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#1F6F54]" />
                    Reviewed
                  </>
                ) : s.status === "returned" ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5 text-[#D94E28]" />
                    Returned for changes
                  </>
                ) : (
                  "Submitted"
                )}
              </span>
            </div>
            {s.answerText && <MarkdownContent text={s.answerText} />}
            {s.attachmentUrl && (
              <a
                href={s.attachmentUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={s.attachmentName}
                className="underline block"
              >
                {s.attachmentName || "View attachment"}
              </a>
            )}
            {s.teacherComment && (
              <div className="opacity-85 space-y-1">
                <strong>Teacher feedback:</strong>
                <ReadAloudBlock
                  contentType="discussion-post"
                  text={s.teacherComment}
                  languageTag={languageTag}
                  label="Listen"
                  ariaLabel="Listen to teacher feedback"
                  compact
                  isGuest={!ownerEmail}
                  textClassName="whitespace-pre-wrap"
                  availableLanguages={availableLanguages}
                  onSelectLanguage={onSelectLanguage}
                />
              </div>
            )}
            {!isEditor && s.status === "returned" && (
              <button
                type="button"
                className="btn compact pale"
                onClick={() => handleReview(s.id, "submitted")}
              >
                Mark resubmitted
              </button>
            )}
            {isEditor && (
              <div className="row flow pt-1">
                <input
                  type="text"
                  value={commentById[s.id] ?? s.teacherComment ?? ""}
                  onChange={(e) =>
                    setCommentById((prev) => ({
                      ...prev,
                      [s.id]: e.target.value,
                    }))
                  }
                  placeholder="Write feedback..."
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => handleReview(s.id, "returned")}
                  className="btn compact pale"
                >
                  Return for changes
                </button>
                <button
                  type="button"
                  onClick={() => handleReview(s.id, "reviewed")}
                  className="btn compact"
                >
                  Mark reviewed
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
