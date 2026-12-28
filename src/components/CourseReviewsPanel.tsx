"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  EyeOff,
  Flag,
  Lock,
  MessageSquare,
  MessageSquareText,
  WifiOff,
} from "lucide-react";
import {
  createReviewTranslator,
  reviewFlagReasonKey,
  reviewQuestionKey,
  reviewScaleKey,
} from "@/lib/reviewI18n";
import {
  type CourseReviewQuestionSummary,
  type CourseReviewsView,
  type CourseReviewView,
  MAX_FLAG_DETAIL_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_TEACHER_REPLY_LENGTH,
  REVIEW_FLAG_REASONS,
  REVIEW_QUESTION_IDS,
  REVIEW_SCALE_VALUES,
} from "@/lib/reviewsShared";
import type {
  ReviewAnswers,
  ReviewFlagReason,
  ReviewScaleValue,
} from "@/lib/types";

interface CourseReviewsPanelProps {
  universityId: string;
  courseId: string;
  languageTag?: string;
  completedCountSignal?: number;
  onNotice?: (msg: string) => void;
}

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function emptyAnswers(): Partial<ReviewAnswers> {
  return {};
}

function formatDateShort(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function CourseReviewsPanel({
  universityId,
  courseId,
  languageTag,
  completedCountSignal,
  onNotice,
}: CourseReviewsPanelProps) {
  const { t } = useMemo(
    () => createReviewTranslator(languageTag),
    [languageTag],
  );
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    () => navigator.onLine,
    () => true,
  );

  const [data, setData] = useState<CourseReviewsView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [networkOfflineError, setNetworkOfflineError] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create / edit form state
  const [editing, setEditing] = useState(false);
  const [answers, setAnswers] = useState<Partial<ReviewAnswers>>(emptyAnswers);
  const [comment, setComment] = useState("");

  // Teacher reply form state
  const [replyingReviewId, setReplyingReviewId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");

  // Flag form state
  const [flaggingReviewId, setFlaggingReviewId] = useState<string | null>(null);
  const [flagReason, setFlagReason] =
    useState<ReviewFlagReason>("personal-attack");
  const [flagDetail, setFlagDetail] = useState("");

  const loadReviews = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ universityId, courseId });
      const res = await fetch(`/api/reviews?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const payload = (await res.json()) as { data?: CourseReviewsView };
        if (payload.data) {
          setData(payload.data);
          setNetworkOfflineError(false);
        }
      }
    } catch {
      setNetworkOfflineError(true);
    } finally {
      setLoaded(true);
    }
  }, [universityId, courseId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadReviews());
  }, [loadReviews, completedCountSignal]);

  const effectivelyOffline = !isOnline || networkOfflineError;

  const allQuestionsAnswered = REVIEW_QUESTION_IDS.every(
    (qid) =>
      answers[qid] === "yes" ||
      answers[qid] === "partly" ||
      answers[qid] === "no",
  );

  function startEditing(review: CourseReviewView) {
    setAnswers({ ...review.answers });
    setComment(review.comment ?? "");
    setEditing(true);
    setErrorMsg(null);
    setStatusMsg(null);
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline) {
      setErrorMsg(t("offlineNotice"));
      return;
    }
    if (!allQuestionsAnswered) {
      setErrorMsg("Choose an answer for every question before posting.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const isEdit = editing && data?.myReview;
      const res = await fetch("/api/reviews", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEdit
            ? {
                action: "editReview",
                reviewId: data.myReview!.id,
                answers,
                comment,
              }
            : {
                universityId,
                courseId,
                answers,
                comment,
              },
        ),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        data?: CourseReviewsView;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Could not save review.");
        return;
      }
      if (payload.data) setData(payload.data);
      setEditing(false);
      setAnswers(emptyAnswers());
      setComment("");
      const msg = isEdit ? t("reviewUpdatedNotice") : t("reviewSavedNotice");
      setStatusMsg(msg);
      onNotice?.(msg);
    } catch {
      setNetworkOfflineError(true);
      setErrorMsg(t("offlineNotice"));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTeacherReply(reviewId: string) {
    if (!isOnline) {
      setErrorMsg(t("offlineNotice"));
      return;
    }
    if (!replyDraft.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "teacherReply",
          reviewId,
          body: replyDraft.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        data?: CourseReviewsView;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Could not save teacher reply.");
        return;
      }
      if (payload.data) setData(payload.data);
      setReplyingReviewId(null);
      setReplyDraft("");
      const msg = t("teacherReplySavedNotice");
      setStatusMsg(msg);
      onNotice?.(msg);
    } catch {
      setNetworkOfflineError(true);
      setErrorMsg(t("offlineNotice"));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitFlag(reviewId: string) {
    if (!isOnline) {
      setErrorMsg(t("offlineNotice"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "flag",
          reviewId,
          reason: flagReason,
          detail: flagDetail.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(payload.error || "Could not flag review.");
        return;
      }
      setFlaggingReviewId(null);
      setFlagDetail("");
      const msg = t("flagSubmittedNotice");
      setStatusMsg(msg);
      onNotice?.(msg);
      await loadReviews();
    } catch {
      setNetworkOfflineError(true);
      setErrorMsg(t("offlineNotice"));
    } finally {
      setBusy(false);
    }
  }

  const totalCount = data?.totalVisibleReviews ?? 0;
  const threshold = data?.thresholdPercent ?? 50;
  const countLabel =
    totalCount === 1
      ? t("reviewCountSingle", { count: totalCount })
      : t("reviewCountPlural", { count: totalCount });

  return (
    <details className="editor mt-3">
      <summary>
        <MessageSquareText size={16} aria-hidden="true" />
        <span>
          {t("sectionHeading")}
          {loaded ? ` (${countLabel})` : ""}
        </span>
      </summary>

      <div className="mt-3 space-y-4 text-sm">
        <p className="text-xs text-[#506763] !my-0">
          {t("sectionSubtitle", { threshold })}
        </p>

        {effectivelyOffline && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[#d9c8b4] bg-[#fdfaf5] px-3 py-2 text-xs text-[#8c3517]"
          >
            <WifiOff size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{t("offlineNotice")}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#e3b5ad] bg-[#fff5f3] px-3 py-2 text-xs text-[#8A1F11]"
          >
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 rounded-lg border border-[#bfd5cc] bg-[#f2f8f5] px-3 py-2 text-xs text-[#164a43]"
          >
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Per-question summaries (never a single overall number or teacher star rating) */}
        {data && totalCount > 0 ? (
          <section
            aria-label={t("summaryHeading")}
            className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-3"
          >
            <h4 className="text-sm font-semibold text-[#172f31] m-0">
              {t("summaryHeading")} ({countLabel})
            </h4>
            <div className="space-y-3">
              {data.summaries.map((item: CourseReviewQuestionSummary) => {
                const total = item.totalResponses || 1;
                const yesPct = Math.round((item.counts.yes / total) * 100);
                const partlyPct = Math.round((item.counts.partly / total) * 100);
                const noPct = Math.max(0, 100 - yesPct - partlyPct);
                const qText = t(reviewQuestionKey(item.questionId));
                return (
                  <div key={item.questionId} className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-[#172f31]">{qText}</span>
                      <span className="text-[#506763]">
                        {t("summaryResponsesCount", {
                          count: item.totalResponses,
                        })}
                      </span>
                    </div>
                    <div
                      className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#e6ebe5]"
                      role="img"
                      aria-label={`${qText}: ${item.counts.yes} ${t("scale_yes")}, ${item.counts.partly} ${t("scale_partly")}, ${item.counts.no} ${t("scale_no")}`}
                    >
                      {item.counts.yes > 0 && (
                        <div
                          className="bg-[#164a43]"
                          style={{ width: `${yesPct}%` }}
                        />
                      )}
                      {item.counts.partly > 0 && (
                        <div
                          className="bg-[#c8682f]"
                          style={{ width: `${partlyPct}%` }}
                        />
                      )}
                      {item.counts.no > 0 && (
                        <div
                          className="bg-[#7b8f8b]"
                          style={{ width: `${noPct}%` }}
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#506763]">
                      <span>
                        <strong className="text-[#164a43]">
                          {item.counts.yes}
                        </strong>{" "}
                        {t("scale_yes")}
                      </span>
                      <span>
                        <strong className="text-[#8c3517]">
                          {item.counts.partly}
                        </strong>{" "}
                        {t("scale_partly")}
                      </span>
                      <span>
                        <strong className="text-[#172f31]">
                          {item.counts.no}
                        </strong>{" "}
                        {t("scale_no")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          loaded && (
            <p className="text-xs text-[#506763] !my-0">
              {t("noReviewsYet", { threshold })}
            </p>
          )
        )}

        {/* Hidden review notice shown directly to the reviewer */}
        {data?.myReview && data.myReview.status === "hidden" && (
          <section
            role="status"
            aria-label={t("hiddenByAdminBadge")}
            className="rounded-lg border border-[#e3b5ad] bg-[#fff5f3] p-3 space-y-1.5 text-xs"
          >
            <div className="flex items-center gap-1.5 font-semibold text-[#8A1F11]">
              <EyeOff size={15} aria-hidden="true" />
              <span>{t("hiddenByAdminBadge")}</span>
            </div>
            <p className="!my-0 text-[#506763]">{t("hiddenNoticeForReviewer")}</p>
            {data.myReview.hiddenReason && (
              <p className="!my-0 text-[#172f31]">
                <strong>{t("hiddenReasonLabel")}</strong>{" "}
                {data.myReview.hiddenReason}
              </p>
            )}
          </section>
        )}

        {/* Eligibility status or Create/Edit review form */}
        {data && (
          <section className="rounded-lg border border-[#d9ded6] bg-white p-3 space-y-3">
            {data.myReview && data.myReview.status === "visible" && !editing ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#172f31]">
                    {t("yourReviewHeading")}
                    {data.myReview.isUniversityOnly && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#edf3f0] px-2 py-0.5 text-[11px] font-medium text-[#164a43]">
                        <Lock size={11} aria-hidden="true" />
                        {t("universityOnlyBadge")}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn compact pale"
                    disabled={busy || !isOnline}
                    onClick={() => startEditing(data.myReview!)}
                  >
                    <Edit3 size={14} aria-hidden="true" />
                    {t("editReviewButton")}
                  </button>
                </div>
                {data.myReview.isUniversityOnly && (
                  <p className="text-xs text-[#506763] !my-0">
                    {t("universityOnlyHint")}
                  </p>
                )}
              </div>
            ) : data.eligibility.eligible || editing ? (
              <form className="space-y-3" onSubmit={handleSubmitReview}>
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-[#172f31] m-0">
                    {editing ? t("editReviewHeading") : t("writeReviewHeading")}
                  </h4>
                  <p className="text-xs text-[#506763] !my-0">
                    {t("courseFocusReminder")}
                  </p>
                  {!editing && (
                    <p className="text-xs text-[#164a43] !my-0">
                      {t("thresholdMetHint", {
                        completed: data.eligibility.completedCount,
                        total: data.eligibility.totalItems,
                      })}
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  {REVIEW_QUESTION_IDS.map((qid) => {
                    const legendText = t(reviewQuestionKey(qid));
                    const groupName = `review-${courseId}-${qid}`;
                    return (
                      <fieldset
                        key={qid}
                        className="rounded-md border border-[#e3e7e0] bg-[#faf9f4] p-2.5"
                      >
                        <legend className="px-1 text-xs font-semibold text-[#172f31]">
                          {legendText}
                        </legend>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {REVIEW_SCALE_VALUES.map((val: ReviewScaleValue) => {
                            const checked = answers[qid] === val;
                            return (
                              <label
                                key={val}
                                className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                                  checked
                                    ? "border-[#164a43] bg-[#e9f2ee] text-[#164a43]"
                                    : "border-[#d9ded6] bg-white text-[#172f31]"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={groupName}
                                  value={val}
                                  checked={checked}
                                  disabled={busy || !isOnline}
                                  onChange={() =>
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [qid]: val,
                                    }))
                                  }
                                />
                                <span>{t(reviewScaleKey(val))}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}
                </div>

                <label className="block space-y-1 text-xs font-medium text-[#172f31]">
                  <span>{t("commentLabel")}</span>
                  <textarea
                    rows={3}
                    maxLength={MAX_REVIEW_COMMENT_LENGTH}
                    value={comment}
                    disabled={busy || !isOnline}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("commentPlaceholder")}
                    className="w-full"
                  />
                </label>

                <p className="text-xs text-[#506763] !my-0">
                  {t("displayNamePrivacyNote")}
                </p>

                <div className="row flow">
                  <button
                    type="submit"
                    className="btn compact"
                    disabled={busy || !isOnline || !allQuestionsAnswered}
                  >
                    {busy
                      ? t("savingLabel")
                      : editing
                        ? t("saveChangesButton")
                        : t("submitReviewButton")}
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className="btn compact pale"
                      disabled={busy}
                      onClick={() => {
                        setEditing(false);
                        setErrorMsg(null);
                      }}
                    >
                      {t("cancelButton")}
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <p className="text-xs text-[#506763] !my-0">
                {data.eligibility.reason === "guest"
                  ? t("signInToReview")
                  : data.eligibility.reason === "teacher"
                    ? t("teacherCannotReview")
                    : data.eligibility.reason === "not-enrolled"
                      ? t("enrolToReview", { threshold })
                      : data.eligibility.reason === "no-items"
                        ? t("noItemsYetToReview")
                        : data.eligibility.reason === "below-threshold"
                          ? t("thresholdNotMet", {
                              required: data.eligibility.requiredCount,
                              total: data.eligibility.totalItems,
                              threshold: data.eligibility.thresholdPercent,
                              completed: data.eligibility.completedCount,
                            })
                          : null}
              </p>
            )}
          </section>
        )}

        {/* List of visible reviews */}
        {data && data.reviews.length > 0 && (
          <div className="space-y-3" aria-label={t("sectionHeading")}>
            {data.reviews.map((review) => {
              const wasEdited = review.updatedAt !== review.createdAt;
              const isReplying = replyingReviewId === review.id;
              const isFlagging = flaggingReviewId === review.id;
              return (
                <article
                  key={review.id}
                  className="rounded-lg border border-[#d9ded6] bg-white p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <strong className="text-[#172f31]">
                        {review.reviewerDisplayName}
                      </strong>
                      {review.isUniversityOnly && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#edf3f0] px-2 py-0.5 text-[11px] font-medium text-[#164a43]">
                          <Lock size={11} aria-hidden="true" />
                          {t("universityOnlyBadge")}
                        </span>
                      )}
                      {review.openFlagCount !== undefined &&
                        review.openFlagCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#fff3ed] px-2 py-0.5 text-[11px] font-medium text-[#b6421e]">
                            <AlertTriangle size={11} aria-hidden="true" />
                            {t("openFlagsCount", {
                              count: review.openFlagCount,
                            })}
                          </span>
                        )}
                    </div>
                    <small className="text-xs text-[#506763]">
                      {formatDateShort(review.createdAt)}
                      {wasEdited ? ` · ${t("editedLabel")}` : ""}
                    </small>
                  </div>

                  {/* Per-question answers */}
                  <dl className="grid gap-1.5 sm:grid-cols-2 text-xs">
                    {REVIEW_QUESTION_IDS.map((qid) => (
                      <div
                        key={qid}
                        className="rounded bg-[#faf9f4] px-2.5 py-1.5"
                      >
                        <dt className="text-[#506763]">
                          {t(reviewQuestionKey(qid))}
                        </dt>
                        <dd className="m-0 font-semibold text-[#172f31]">
                          {t(reviewScaleKey(review.answers[qid]))}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {review.comment && (
                    <p className="whitespace-pre-wrap text-sm text-[#172f31] !my-0">
                      {review.comment}
                    </p>
                  )}

                  {/* Teacher public reply */}
                  {review.teacherReply && !isReplying && (
                    <div className="rounded-md border-l-4 border-[#164a43] bg-[#f4f7f5] px-3 py-2 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#164a43]">
                          {t("teacherReplyHeading")} ·{" "}
                          {review.teacherReply.authorDisplayName}
                        </span>
                        <small className="text-[#506763]">
                          {formatDateShort(review.teacherReply.updatedAt)}
                        </small>
                      </div>
                      <p className="whitespace-pre-wrap text-[#172f31] !my-0">
                        {review.teacherReply.body}
                      </p>
                    </div>
                  )}

                  {/* Teacher reply editor */}
                  {data.canReplyAsTeacher && isReplying && (
                    <div className="rounded-md border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-2">
                      <label className="block space-y-1 text-xs font-medium text-[#172f31]">
                        <span>{t("teacherReplyHeading")}</span>
                        <textarea
                          rows={3}
                          maxLength={MAX_TEACHER_REPLY_LENGTH}
                          value={replyDraft}
                          disabled={busy || !isOnline}
                          onChange={(e) => setReplyDraft(e.target.value)}
                          placeholder={t("teacherReplyPlaceholder")}
                          className="w-full"
                        />
                      </label>
                      <div className="row flow">
                        <button
                          type="button"
                          className="btn compact"
                          disabled={busy || !isOnline || !replyDraft.trim()}
                          onClick={() => void handleSaveTeacherReply(review.id)}
                        >
                          {t("saveReplyButton")}
                        </button>
                        <button
                          type="button"
                          className="btn compact pale"
                          disabled={busy}
                          onClick={() => {
                            setReplyingReviewId(null);
                            setReplyDraft("");
                          }}
                        >
                          {t("cancelButton")}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Actions row: teacher reply & flag */}
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                    {data.canReplyAsTeacher && !isReplying && (
                      <button
                        type="button"
                        className="text-link inline-flex items-center gap-1"
                        disabled={busy || !isOnline}
                        onClick={() => {
                          setReplyingReviewId(review.id);
                          setReplyDraft(review.teacherReply?.body ?? "");
                          setErrorMsg(null);
                        }}
                      >
                        <MessageSquare size={13} aria-hidden="true" />
                        {review.teacherReply
                          ? t("editTeacherReplyButton")
                          : t("replyAsTeacherButton")}
                      </button>
                    )}

                    {data.canFlagReviews && !review.isOwnReview && (
                      review.viewerHasFlagged ? (
                        <span className="inline-flex items-center gap-1 text-[#8c3517]">
                          <Flag size={13} aria-hidden="true" />
                          {t("flaggedAlreadyLabel")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="text-link inline-flex items-center gap-1"
                          disabled={busy || !isOnline}
                          onClick={() => {
                            setFlaggingReviewId(
                              isFlagging ? null : review.id,
                            );
                            setFlagReason("personal-attack");
                            setFlagDetail("");
                            setErrorMsg(null);
                          }}
                        >
                          <Flag size={13} aria-hidden="true" />
                          {t("flagReviewButton")}
                        </button>
                      )
                    )}
                  </div>

                  {/* Flag form */}
                  {isFlagging && (
                    <div className="rounded-md border border-[#d9c8b4] bg-[#fdfaf5] p-2.5 space-y-2 text-xs">
                      <label className="block space-y-1 font-medium text-[#172f31]">
                        <span>{t("flagReasonLabel")}</span>
                        <select
                          value={flagReason}
                          disabled={busy || !isOnline}
                          onChange={(e) =>
                            setFlagReason(e.target.value as ReviewFlagReason)
                          }
                          className="w-full"
                        >
                          {REVIEW_FLAG_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {t(reviewFlagReasonKey(r))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1 font-medium text-[#172f31]">
                        <span>{t("flagDetailLabel")}</span>
                        <textarea
                          rows={2}
                          maxLength={MAX_FLAG_DETAIL_LENGTH}
                          value={flagDetail}
                          disabled={busy || !isOnline}
                          onChange={(e) => setFlagDetail(e.target.value)}
                          placeholder={t("flagDetailPlaceholder")}
                          className="w-full"
                        />
                      </label>
                      <div className="row flow">
                        <button
                          type="button"
                          className="btn compact"
                          disabled={busy || !isOnline}
                          onClick={() => void handleSubmitFlag(review.id)}
                        >
                          {t("submitFlagButton")}
                        </button>
                        <button
                          type="button"
                          className="btn compact pale"
                          disabled={busy}
                          onClick={() => setFlaggingReviewId(null)}
                        >
                          {t("cancelButton")}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
