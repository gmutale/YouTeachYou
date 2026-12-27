"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CloudOff, RefreshCw, Send, Upload } from "lucide-react";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueue,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import type { AssignmentSubmission } from "@/lib/types";

interface AssignmentPanelProps {
  universityId: string;
  courseId: string;
  itemId: string;
  isEditor: boolean;
  onNotice?: (msg: string) => void;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function AssignmentPanel({
  universityId,
  courseId,
  itemId,
  isEditor,
  onNotice,
}: AssignmentPanelProps) {
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [answerText, setAnswerText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [commentById, setCommentById] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const queuedItems = loadSubmissionQueue().filter(
      (q) =>
        q.universityId === universityId &&
        q.courseId === courseId &&
        q.itemId === itemId,
    );
    await Promise.resolve();
    setQueued(queuedItems);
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
  }, [universityId, courseId, itemId]);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
    const onOnline = async () => {
      const result = await flushSubmissionQueue();
      if (result.sent > 0) {
        onNotice?.(
          `Uploaded ${result.sent} queued assignment hand-in${result.sent === 1 ? "" : "s"}.`,
        );
        void refresh();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [refresh, onNotice]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!answerText.trim() && !file) return;
    setBusy(true);

    let attachmentName: string | undefined;
    let attachmentUrl: string | undefined;
    let attachmentDataUrl: string | undefined;

    try {
      if (file) {
        attachmentName = file.name;
        if (navigator.onLine) {
          try {
            const fd = new FormData();
            fd.append("file", file);
            const up = await fetch("/api/uploads", {
              method: "POST",
              body: fd,
            });
            if (up.ok) {
              const upData = (await up.json()) as { url: string };
              attachmentUrl = upData.url;
            }
          } catch {
            // Fall through to offline data URL
          }
        }
        if (!attachmentUrl && file.size <= 1.5 * 1024 * 1024) {
          attachmentDataUrl = await readAsDataUrl(file);
        }
      }

      if (!navigator.onLine) {
        enqueueSubmission({
          universityId,
          courseId,
          itemId,
          answerText: answerText.trim() || undefined,
          attachmentName,
          attachmentDataUrl,
        });
        setAnswerText("");
        setFile(null);
        await refresh();
        onNotice?.(
          "Saved offline — your hand-in will upload automatically when back online.",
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
          attachmentDataUrl,
        }),
      });
      if (!res.ok) {
        throw new Error("Upload failed");
      }
      setAnswerText("");
      setFile(null);
      await refresh();
      onNotice?.("Assignment handed in.");
    } catch {
      enqueueSubmission({
        universityId,
        courseId,
        itemId,
        answerText: answerText.trim() || undefined,
        attachmentName,
        attachmentDataUrl,
      });
      setAnswerText("");
      setFile(null);
      await refresh();
      onNotice?.(
        "Queued offline — will upload automatically when connection returns.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(submissionId: string) {
    const res = await fetch("/api/assignments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submissionId,
        teacherComment: commentById[submissionId] ?? "",
        markReviewed: true,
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
        {/* Learner Hand-In Form */}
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
          <div className="row flow">
            <label className="btn compact pale cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {file ? file.name : "Attach file or photo"}
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx,.txt"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
            <button type="submit" disabled={busy} className="btn compact">
              <Send className="h-3.5 w-3.5" />
              {busy ? "Sending..." : "Hand in"}
            </button>
          </div>
        </form>

        {/* Queued Offline Hand-Ins */}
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
                  await flushSubmissionQueue();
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
                {q.attachmentName && <small>Attachment: {q.attachmentName}</small>}
              </div>
            ))}
          </div>
        )}

        {/* Submitted & Reviewed Hand-Ins */}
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
                ) : (
                  "Submitted"
                )}
              </span>
            </div>
            {s.answerText && <p className="whitespace-pre-wrap">{s.answerText}</p>}
            {(s.attachmentUrl || s.attachmentDataUrl) && (
              <a
                href={s.attachmentUrl || s.attachmentDataUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={s.attachmentName}
                className="underline block"
              >
                {s.attachmentName || "View attachment"}
              </a>
            )}
            {s.teacherComment && (
              <p className="opacity-85">
                <strong>Teacher feedback:</strong> {s.teacherComment}
              </p>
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
                  onClick={() => handleReview(s.id)}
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
