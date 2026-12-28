"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  EyeOff,
  Flag,
  Lock,
  MessageSquare,
  Pin,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  Trash2,
  Unlock,
  UserX,
} from "lucide-react";
import { getUnlockedOfflineKey } from "@/lib/offlineAuth";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import type {
  DiscussionVisibility,
  OfflineDiscussionPost,
} from "@/lib/types";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";

interface PostView {
  id: string;
  itemId: string;
  parentPostId?: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  isOwnPost?: boolean;
  body: string;
  attachmentName?: string;
  attachmentUrl?: string;
  status: "visible" | "held" | "hidden" | "removed";
  heldReason?: string;
  pinned?: boolean;
  createdAt: string;
  authorIdentForModeration?: string;
  authorPaused?: boolean;
  reportCount?: number;
  reports?: Array<{ id: string; reason: string; createdAt: string }>;
}

interface ThreadData {
  visibility: DiscussionVisibility;
  hasChildAccounts: boolean;
  locked: boolean;
  isPaused: boolean;
  isModerator: boolean;
  canPost: boolean;
  allowStudentLinks: boolean;
  allowStudentImages: boolean;
  blockedWords?: string[];
  posts: PostView[];
}

interface DiscussionPanelProps {
  universityId: string;
  courseId: string;
  itemId: string;
  ownerEmail: string;
  isEditor: boolean;
  offlineKey?: CryptoKey | null;
  offlinePosts?: OfflineDiscussionPost[];
  languageTag?: string;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  onNotice?: (msg: string) => void;
}

const VISIBILITY_LABELS: Record<DiscussionVisibility, string> = {
  class: "Class only",
  university: "Whole university",
  public: "Public",
};

export function DiscussionPanel({
  universityId,
  courseId,
  itemId,
  ownerEmail,
  isEditor,
  offlineKey = null,
  offlinePosts,
  languageTag = "en",
  availableLanguages,
  onSelectLanguage,
  onNotice,
}: DiscussionPanelProps) {
  const isOfflineMode = offlinePosts !== undefined;
  const [thread, setThread] = useState<ThreadData | null>(
    isOfflineMode
      ? {
          visibility: "class",
          hasChildAccounts: false,
          locked: false,
          isPaused: false,
          isModerator: false,
          canPost: Boolean(ownerEmail),
          allowStudentLinks: false,
          allowStudentImages: false,
          posts: (offlinePosts ?? []).map((p) => ({
            ...p,
            status: "visible",
          })),
        }
      : null,
  );
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [bodyText, setBodyText] = useState("");
  const [replyTo, setReplyTo] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Moderator settings form
  const [showSettings, setShowSettings] = useState(false);
  const [visDraft, setVisDraft] = useState<DiscussionVisibility>("class");
  const [linksDraft, setLinksDraft] = useState(false);
  const [imagesDraft, setImagesDraft] = useState(false);
  const [wordsDraft, setWordsDraft] = useState("");

  const loadThread = useCallback(async () => {
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (activeKey && ownerEmail) {
      const report = await loadSubmissionQueueWithReport(ownerEmail, activeKey);
      setQueued(
        report.submissions.filter(
          (entry) =>
            entry.kind === "discussion" &&
            entry.universityId === universityId &&
            entry.courseId === courseId &&
            entry.itemId === itemId,
        ),
      );
    } else {
      setQueued([]);
    }

    if (isOfflineMode) return;

    try {
      const qs = new URLSearchParams({ universityId, courseId, itemId });
      const res = await fetch(`/api/discussions?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { thread: ThreadData };
        setThread(data.thread);
        setVisDraft(data.thread.visibility);
        setLinksDraft(data.thread.allowStudentLinks);
        setImagesDraft(data.thread.allowStudentImages);
        setWordsDraft((data.thread.blockedWords ?? []).join(", "));
      }
    } catch {
      // Offline — keep loaded posts visible
    }
  }, [
    universityId,
    courseId,
    itemId,
    ownerEmail,
    offlineKey,
    isOfflineMode,
  ]);

  useEffect(() => {
    void Promise.resolve().then(() => loadThread());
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
      void loadThread();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ownerEmail, offlineKey, loadThread, onNotice]);

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = bodyText.trim();
    if (!trimmed) return;
    if (!ownerEmail) {
      setErrorMsg("Sign in to post in this lesson discussion.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);

    const queueOfflinePost = async (msg: string) => {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        const lockMsg =
          "Unlock your separate device offline PIN in /offline to queue discussion posts offline.";
        setErrorMsg(lockMsg);
        onNotice?.(lockMsg);
        return;
      }
      await enqueueSubmission(
        {
          kind: "discussion",
          ownerEmail,
          universityId,
          courseId,
          itemId,
          postBody: trimmed,
          parentPostId: replyTo,
        },
        activeKey,
      );
      setBodyText("");
      setReplyTo(undefined);
      await loadThread();
      onNotice?.(msg);
    };

    try {
      if (isOfflineMode || !navigator.onLine) {
        await queueOfflinePost(
          "Discussion post saved encrypted offline — it will publish when you reconnect.",
        );
        return;
      }

      const res = await fetch("/api/discussions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId,
          courseId,
          itemId,
          body: trimmed,
          parentPostId: replyTo,
        }),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await queueOfflinePost(
            "Saved encrypted offline — your post will send when you are online.",
          );
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || "Could not post message.");
        return;
      }

      const data = (await res.json()) as {
        post?: { status?: string; heldReason?: string };
      };
      setBodyText("");
      setReplyTo(undefined);
      await loadThread();
      if (data.post?.status === "held") {
        onNotice?.(
          data.post.heldReason ||
            "Your post was held for teacher review before appearing to the class.",
        );
      } else {
        onNotice?.("Posted to lesson discussion.");
      }
    } catch {
      await queueOfflinePost(
        "Queued encrypted offline — will post when connection returns.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function patchDiscussion(
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setErrorMsg(null);
    const res = await fetch("/api/discussions", {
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
    await loadThread();
  }

  const posts = thread?.posts ?? [];
  const postCount = posts.length;

  return (
    <details className="ml-9 mt-2">
      <summary className="text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
        Lesson discussion ({postCount}
        {queued.length > 0 ? ` · ${queued.length} queued offline` : ""}
        {thread ? ` · ${VISIBILITY_LABELS[thread.visibility]}` : ""}
        {thread?.locked ? " · Locked" : ""})
      </summary>

      <div className="mt-2 space-y-3 border-l pl-3 text-xs">
        {errorMsg && (
          <div className="panel text-[#8A1F11]" role="alert">
            {errorMsg}
          </div>
        )}

        {(isEditor || thread?.isModerator) && !isOfflineMode && thread && (
          <div className="row flow items-center">
            <button
              type="button"
              className="btn compact pale"
              onClick={() =>
                void patchDiscussion(
                  {
                    action: "lockThread",
                    universityId,
                    courseId,
                    itemId,
                    locked: !thread.locked,
                  },
                  thread.locked
                    ? "Lesson discussion unlocked."
                    : "Lesson discussion locked.",
                )
              }
            >
              {thread.locked ? (
                <>
                  <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                  Unlock thread
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Lock thread
                </>
              )}
            </button>
            <button
              type="button"
              className="btn compact pale"
              onClick={() => setShowSettings((prev) => !prev)}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Discussion settings
            </button>
          </div>
        )}

        {showSettings && thread?.isModerator && !isOfflineMode && (
          <form
            className="panel fields space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              await patchDiscussion(
                {
                  action: "updateSettings",
                  universityId,
                  courseId,
                  visibility: visDraft,
                  allowStudentLinks: linksDraft,
                  allowStudentImages: imagesDraft,
                  blockedWords: wordsDraft,
                },
                "Updated course discussion settings.",
              );
              setShowSettings(false);
            }}
          >
            <div className="kicker">Course discussion settings</div>
            <label>
              Who can read and join lesson discussions
              <select
                value={visDraft}
                onChange={(e) =>
                  setVisDraft(e.target.value as DiscussionVisibility)
                }
              >
                <option value="class">Class only (enrolled learners)</option>
                <option value="university">Whole university</option>
                {!thread.hasChildAccounts && (
                  <option value="public">Public</option>
                )}
              </select>
            </label>
            {thread.hasChildAccounts && (
              <small className="block opacity-80">
                Public discussions are disabled because this course includes
                university-made student accounts.
              </small>
            )}
            <label className="row items-center gap-2">
              <input
                type="checkbox"
                checked={linksDraft}
                onChange={(e) => setLinksDraft(e.target.checked)}
              />
              <span>Allow student accounts to include links</span>
            </label>
            <label className="row items-center gap-2">
              <input
                type="checkbox"
                checked={imagesDraft}
                onChange={(e) => setImagesDraft(e.target.checked)}
              />
              <span>Allow student accounts to include images</span>
            </label>
            <label>
              Word filter (comma-separated — matching posts are held for teacher
              review)
              <input
                type="text"
                value={wordsDraft}
                onChange={(e) => setWordsDraft(e.target.value)}
                placeholder="e.g. spam, spoiler"
              />
            </label>
            <button type="submit" className="btn compact">
              Save discussion settings
            </button>
          </form>
        )}

        {thread?.locked && (
          <div className="panel inline-flex items-center gap-1.5" role="status">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            This lesson discussion is locked by a teacher.
          </div>
        )}

        {thread?.isPaused && (
          <div className="panel text-[#8A1F11]" role="status">
            Your posting is currently paused in this university.
          </div>
        )}

        {posts.length === 0 ? (
          <p className="opacity-80">
            No questions or replies yet. Ask a question or help a classmate.
          </p>
        ) : (
          <div className="space-y-2">
            {posts.map((post) => (
              <article key={post.id} className="panel space-y-1.5">
                <div className="row between flow">
                  <div className="row items-center gap-1.5 flex-wrap">
                    <strong>{post.authorDisplayName}</strong>
                    {post.isTeacherAnswer && (
                      <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Teacher answer
                      </span>
                    )}
                    {post.pinned && (
                      <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold">
                        <Pin className="h-3 w-3" aria-hidden="true" />
                        Pinned reply
                      </span>
                    )}
                    {post.status === "held" && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#d6b2aa] px-1.5 py-0.5 text-[#8A1F11] font-semibold">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        Held for review
                      </span>
                    )}
                    {post.status === "hidden" && (
                      <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 opacity-75">
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                        Hidden
                      </span>
                    )}
                  </div>
                  <span className="opacity-70">
                    {new Date(post.createdAt).toLocaleString()}
                  </span>
                </div>

                <ReadAloudBlock
                  contentType="discussion-post"
                  text={post.body}
                  languageTag={languageTag}
                  label="Listen"
                  ariaLabel={`Listen to post by ${post.authorDisplayName}`}
                  compact
                  isGuest={!ownerEmail || isOfflineMode}
                  textClassName="whitespace-pre-wrap"
                  availableLanguages={availableLanguages}
                  onSelectLanguage={onSelectLanguage}
                />

                {post.heldReason && (
                  <p className="text-[#8A1F11] opacity-90">{post.heldReason}</p>
                )}

                {!isOfflineMode && (
                  <div className="row flow pt-1 opacity-90">
                    {thread?.canPost && post.status === "visible" && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => setReplyTo(post.id)}
                      >
                        Reply
                      </button>
                    )}
                    {ownerEmail && post.status === "visible" && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => {
                          const reason =
                            prompt(
                              "Why are you reporting this post? (Sent to teachers and admins)",
                            ) ?? "";
                          if (!reason.trim()) return;
                          void patchDiscussion(
                            { action: "report", postId: post.id, reason },
                            "Post reported to teachers and university admins.",
                          );
                        }}
                      >
                        <Flag className="h-3 w-3" aria-hidden="true" /> Report
                      </button>
                    )}

                    {thread?.isModerator && (
                      <>
                        {post.status === "held" && (
                          <button
                            type="button"
                            className="text-link"
                            onClick={() =>
                              void patchDiscussion(
                                { action: "approve", postId: post.id },
                                "Post approved and published.",
                              )
                            }
                          >
                            Approve
                          </button>
                        )}
                        {post.status === "hidden" ? (
                          <button
                            type="button"
                            className="text-link"
                            onClick={() =>
                              void patchDiscussion(
                                { action: "restore", postId: post.id },
                                "Post restored.",
                              )
                            }
                          >
                            Restore
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="text-link"
                            onClick={() =>
                              void patchDiscussion(
                                { action: "hide", postId: post.id },
                                "Post hidden from learners.",
                              )
                            }
                          >
                            <EyeOff className="h-3 w-3" aria-hidden="true" />{" "}
                            Hide
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-link text-[#8A1F11]"
                          onClick={() => {
                            if (!confirm("Remove this post permanently?")) return;
                            void patchDiscussion(
                              { action: "remove", postId: post.id },
                              "Post removed.",
                            );
                          }}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />{" "}
                          Remove
                        </button>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            void patchDiscussion(
                              {
                                action: post.pinned ? "unpin" : "pin",
                                postId: post.id,
                              },
                              post.pinned ? "Unpinned reply." : "Pinned reply.",
                            )
                          }
                        >
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          {post.pinned ? "Unpin" : "Pin"}
                        </button>
                        {!post.isTeacherAnswer &&
                          post.authorIdentForModeration && (
                            <button
                              type="button"
                              className="text-link"
                              onClick={() =>
                                void patchDiscussion(
                                  {
                                    action: "pauseLearner",
                                    universityId,
                                    learnerEmail: post.authorIdentForModeration,
                                    paused: !post.authorPaused,
                                  },
                                  post.authorPaused
                                    ? `Resumed posting for ${post.authorDisplayName}.`
                                    : `Paused posting for ${post.authorDisplayName}.`,
                                )
                              }
                            >
                              <UserX className="h-3 w-3" aria-hidden="true" />
                              {post.authorPaused
                                ? "Resume learner"
                                : "Pause learner"}
                            </button>
                          )}
                      </>
                    )}
                  </div>
                )}

                {thread?.isModerator &&
                  post.reports &&
                  post.reports.length > 0 && (
                    <div className="rounded border border-[#d6b2aa] bg-[#fdf6f4] p-2 space-y-1 text-[#8A1F11]">
                      <strong>
                        Reports ({post.reports.length} — visible to teachers &amp;
                        admins only):
                      </strong>
                      <ul className="list-disc pl-4">
                        {post.reports.map((r) => (
                          <li key={r.id}>{r.reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </article>
            ))}
          </div>
        )}

        {queued.length > 0 && (
          <div className="space-y-1.5">
            <div className="row between">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D94E28]">
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                {queued.length} post{queued.length === 1 ? "" : "s"} queued
                offline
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
                  if (res.sent > 0) {
                    onNotice?.(
                      `Synced ${res.sent} queued offline item${res.sent === 1 ? "" : "s"}.`,
                    );
                  }
                  if (res.droppedErrors.length > 0) {
                    setErrorMsg(res.droppedErrors.join(" "));
                  }
                  await loadThread();
                }}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" /> Sync now
              </button>
            </div>
            {queued.map((q) => (
              <div key={q.localId} className="panel">
                <div className="kicker">Queued offline</div>
                <p className="whitespace-pre-wrap">{q.postBody}</p>
              </div>
            ))}
          </div>
        )}

        {(!thread || thread.canPost) && ownerEmail && (
          <form onSubmit={handlePost} className="fields">
            {replyTo && (
              <div className="row between opacity-80">
                <span>Replying to a post in this lesson</span>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setReplyTo(undefined)}
                >
                  Cancel reply
                </button>
              </div>
            )}
            <label>
              Ask a question or help a classmate (display name only shown)
              <textarea
                rows={2}
                required
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Write your question or reply..."
              />
            </label>
            <button type="submit" disabled={busy} className="btn compact">
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? "Sending..." : "Post reply"}
            </button>
          </form>
        )}
      </div>
    </details>
  );
}
