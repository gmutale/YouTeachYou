"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  Lock,
  ShieldAlert,
} from "lucide-react";
import {
  createReviewTranslator,
  reviewFlagReasonKey,
  reviewQuestionKey,
  reviewScaleKey,
} from "@/lib/reviewI18n";
import {
  type FlaggedReviewQueueItem,
  MAX_HIDE_REASON_LENGTH,
  REVIEW_QUESTION_IDS,
} from "@/lib/reviewsShared";

interface ReviewFlagQueuePanelProps {
  /** When set, scopes queue to one university (university admin view). Omit for platform admin view. */
  universityId?: string;
  languageTag?: string;
  collapsible?: boolean;
  onNotice?: (msg: string) => void;
}

export function ReviewFlagQueuePanel({
  universityId,
  languageTag,
  collapsible = false,
  onNotice,
}: ReviewFlagQueuePanelProps) {
  const { t } = useMemo(
    () => createReviewTranslator(languageTag),
    [languageTag],
  );
  const [items, setItems] = useState<FlaggedReviewQueueItem[]>([]);
  const [filter, setFilter] = useState<"flagged" | "hidden" | "all">("flagged");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ queue: "1" });
      if (universityId) qs.set("universityId", universityId);
      const res = await fetch(`/api/reviews?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const payload = (await res.json()) as {
          items?: FlaggedReviewQueueItem[];
        };
        setItems(payload.items ?? []);
      }
    } catch {
      // ignore offline
    }
  }, [universityId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadQueue());
  }, [loadQueue]);

  const flaggedItems = items.filter((i) => i.openFlags.length > 0);
  const hiddenItems = items.filter((i) => i.status === "hidden");
  const visible =
    filter === "flagged"
      ? flaggedItems
      : filter === "hidden"
        ? hiddenItems
        : items;

  async function moderate(
    reviewId: string,
    action: "hide" | "restore" | "dismissFlags",
  ) {
    setBusyId(reviewId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reviewId,
          ...(action === "hide" ? { reason: reasons[reviewId] ?? "" } : {}),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Moderation action failed.");
        return;
      }
      const msg =
        action === "hide"
          ? t("reviewHiddenNotice")
          : action === "restore"
            ? t("reviewRestoredNotice")
            : t("flagsDismissedNotice");
      setStatusMsg(msg);
      onNotice?.(msg);
      await loadQueue();
    } catch {
      setErrorMsg(t("offlineNotice"));
    } finally {
      setBusyId(null);
    }
  }

  const content = (
    <div className="space-y-3 text-xs">
      <p className="text-[#506763] !my-0">{t("queueSubtitle")}</p>

      <div className="row flow">
        <button
          type="button"
          className={`btn compact ${filter === "flagged" ? "" : "pale"}`}
          onClick={() => setFilter("flagged")}
        >
          {t("queueFilterFlagged", { count: flaggedItems.length })}
        </button>
        <button
          type="button"
          className={`btn compact ${filter === "hidden" ? "" : "pale"}`}
          onClick={() => setFilter("hidden")}
        >
          {t("queueFilterHidden", { count: hiddenItems.length })}
        </button>
        <button
          type="button"
          className={`btn compact ${filter === "all" ? "" : "pale"}`}
          onClick={() => setFilter("all")}
        >
          {t("queueFilterAll", { count: items.length })}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-[#e3b5ad] bg-[#fff5f3] px-3 py-2 text-[#8A1F11]"
        >
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-1.5 rounded-md border border-[#bfd5cc] bg-[#f2f8f5] px-3 py-2 text-[#164a43]"
        >
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="text-[#506763] !my-0">{t("queueEmpty")}</p>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#172f31]">
                      {item.courseTitle}{" "}
                      {!universityId && (
                        <span className="font-normal text-[#506763]">
                          · {item.universityName}
                        </span>
                      )}
                    </div>
                    <div className="text-[#506763]">
                      {item.reviewerDisplayName}
                      {item.isUniversityOnly && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#edf3f0] px-1.5 py-0.5 text-[11px] text-[#164a43]">
                          <Lock size={10} aria-hidden="true" />
                          {t("universityOnlyBadge")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.status === "hidden" && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#fff5f3] px-2 py-0.5 font-semibold text-[#8A1F11]">
                        <EyeOff size={12} aria-hidden="true" />
                        {t("hiddenByAdminBadge")}
                      </span>
                    )}
                    {item.openFlags.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#fff3ed] px-2 py-0.5 font-semibold text-[#b6421e]">
                        <Flag size={12} aria-hidden="true" />
                        {t("openFlagsCount", { count: item.openFlags.length })}
                      </span>
                    )}
                  </div>
                </div>

                <dl className="grid gap-1 sm:grid-cols-2">
                  {REVIEW_QUESTION_IDS.map((qid) => (
                    <div key={qid} className="rounded bg-white px-2 py-1">
                      <dt className="text-[#506763]">
                        {t(reviewQuestionKey(qid))}
                      </dt>
                      <dd className="m-0 font-semibold text-[#172f31]">
                        {t(reviewScaleKey(item.answers[qid]))}
                      </dd>
                    </div>
                  ))}
                </dl>

                {item.comment && (
                  <p className="rounded bg-white px-2.5 py-2 whitespace-pre-wrap text-[#172f31] !my-0">
                    {item.comment}
                  </p>
                )}

                {item.openFlags.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-[#8c3517]">
                    {item.openFlags.map((fl) => (
                      <li key={fl.id}>
                        <strong>{t(reviewFlagReasonKey(fl.reason))}</strong>
                        {fl.detail ? ` — ${fl.detail}` : ""}
                      </li>
                    ))}
                  </ul>
                )}

                {item.status === "hidden" && item.hiddenReason && (
                  <p className="text-[#8A1F11] !my-0">
                    <strong>{t("hiddenReasonLabel")}</strong>{" "}
                    {item.hiddenReason}
                  </p>
                )}

                {item.status === "visible" ? (
                  <div className="space-y-2 pt-1">
                    <label className="block space-y-1 font-medium text-[#172f31]">
                      <span>{t("hideReasonLabel")}</span>
                      <input
                        type="text"
                        maxLength={MAX_HIDE_REASON_LENGTH}
                        value={reasons[item.id] ?? ""}
                        onChange={(e) =>
                          setReasons((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder={t("hideReasonPlaceholder")}
                        className="w-full"
                      />
                    </label>
                    <div className="row flow">
                      <button
                        type="button"
                        className="btn compact"
                        disabled={isBusy || !(reasons[item.id] ?? "").trim()}
                        onClick={() => void moderate(item.id, "hide")}
                      >
                        <EyeOff size={13} aria-hidden="true" />
                        {t("hideReviewButton")}
                      </button>
                      {item.openFlags.length > 0 && (
                        <button
                          type="button"
                          className="btn compact pale"
                          disabled={isBusy}
                          onClick={() => void moderate(item.id, "dismissFlags")}
                        >
                          {t("dismissFlagsButton")}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="row flow pt-1">
                    <button
                      type="button"
                      className="btn compact pale"
                      disabled={isBusy}
                      onClick={() => void moderate(item.id, "restore")}
                    >
                      <Eye size={13} aria-hidden="true" />
                      {t("restoreReviewButton")}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  if (collapsible) {
    return (
      <details className="panel">
        <summary>
          <ShieldAlert size={16} aria-hidden="true" />
          {t("queueHeading")} ({flaggedItems.length}
          {hiddenItems.length > 0 ? ` · ${hiddenItems.length} hidden` : ""})
        </summary>
        <div className="mt-3">{content}</div>
      </details>
    );
  }

  return (
    <section className="panel space-y-3">
      <div className="kicker">Moderation queue</div>
      <h2 className="!mt-0">{t("queueHeading")}</h2>
      {content}
    </section>
  );
}
