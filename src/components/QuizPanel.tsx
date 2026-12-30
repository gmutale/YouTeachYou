"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  HelpCircle,
  Lightbulb,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
  MAX_OFFLINE_ATTACHMENT_BYTES,
  type QueuedQuizResponseInput,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import { getUnlockedOfflineKey } from "@/lib/offlineAuth";
import {
  detectRecallQuestion,
  evaluateQuizResponses,
  type QuizEvaluationResult,
  THINKING_PROMPT_STYLES,
  type VisibleQuizAttemptView,
} from "@/lib/quizShared";
import { markdownToPlainText } from "@/lib/markdown";
import {
  formatQuizQuestionForSpeech,
  splitIntoSentences,
} from "@/lib/readAloud";
import type {
  CourseTranslation,
  Quiz,
  QuizQuestionType,
  ThinkingPromptStyle,
} from "@/lib/types";
import { MarkdownInline } from "./MarkdownContent";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";

interface DraftQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  acceptedAnswers: string;
  allowPhoto: boolean;
  explanation: string;
  thinkingStyle?: ThinkingPromptStyle;
  nudgeDismissed?: boolean;
}

function emptyQuestion(): DraftQuestion {
  return {
    id: `q-${Math.random().toString(36).slice(2, 8)}`,
    type: "open",
    prompt: "",
    options: ["", ""],
    correctOptionIndex: 0,
    acceptedAnswers: "",
    allowPhoto: true,
    explanation: "",
  };
}

interface QuizPanelProps {
  universityId: string;
  courseId: string;
  itemId?: string;
  ownerEmail: string;
  isEditor: boolean;
  offlineKey?: CryptoKey | null;
  offlineQuizzes?: Quiz[];
  translation?: CourseTranslation;
  languageTag?: string;
  availableLanguages?: ReadAloudLanguageOption[];
  onSelectLanguage?: (languageKey: string) => void;
  onNotice?: (msg: string) => void;
}

export function QuizPanel({
  universityId,
  courseId,
  itemId,
  ownerEmail,
  isEditor,
  offlineKey = null,
  offlineQuizzes,
  translation,
  languageTag = "en",
  availableLanguages,
  onSelectLanguage,
  onNotice,
}: QuizPanelProps) {
  const isOfflineMode = offlineQuizzes !== undefined;
  const [quizzes, setQuizzes] = useState<Quiz[]>(offlineQuizzes ?? []);
  const [attempts, setAttempts] = useState<VisibleQuizAttemptView[]>([]);
  const [myProgressShared, setMyProgressShared] = useState(false);
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Per-quiz learner answers & immediate feedback (works offline & online)
  const [mcqByKey, setMcqByKey] = useState<Record<string, number>>({});
  const [shortByKey, setShortByKey] = useState<Record<string, string>>({});
  const [openByKey, setOpenByKey] = useState<Record<string, string>>({});
  const [photoByKey, setPhotoByKey] = useState<Record<string, File | null>>({});
  const [evalByQuiz, setEvalByQuiz] = useState<
    Record<string, QuizEvaluationResult>
  >({});
  const [submittingQuizId, setSubmittingQuizId] = useState<string | null>(null);

  // Teacher review comments
  const [commentByKey, setCommentByKey] = useState<Record<string, string>>({});

  // Quiz authoring state (teachers/editors)
  const [showEditor, setShowEditor] = useState(false);
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftInstructions, setDraftInstructions] = useState("");
  const [draftShowScore, setDraftShowScore] = useState(false);
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([
    emptyQuestion(),
  ]);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (activeKey && ownerEmail) {
      const report = await loadSubmissionQueueWithReport(ownerEmail, activeKey);
      setQueued(
        report.submissions.filter(
          (entry) =>
            entry.kind === "quiz" &&
            entry.universityId === universityId &&
            entry.courseId === courseId &&
            (entry.itemId || "") === (itemId || ""),
        ),
      );
      if (report.unreadableCount > 0) {
        setSyncError(
          `${report.unreadableCount} queued offline record${report.unreadableCount === 1 ? "" : "s"} could not be decrypted with your current offline PIN.`,
        );
      }
    } else {
      setQueued([]);
    }

    if (isOfflineMode) {
      setQuizzes(
        (offlineQuizzes ?? []).filter((q) => (q.itemId || "") === (itemId || "")),
      );
      return;
    }

    try {
      const qs = new URLSearchParams({
        universityId,
        courseId,
        ...(itemId !== undefined ? { itemId } : { itemId: "" }),
      });
      const res = await fetch(`/api/quizzes?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          quizzes: Quiz[];
          attempts: VisibleQuizAttemptView[];
          myProgressShared: boolean;
        };
        setQuizzes(data.quizzes ?? []);
        setAttempts(data.attempts ?? []);
        setMyProgressShared(Boolean(data.myProgressShared));
      }
    } catch {
      // Offline fallback — keep currently loaded quizzes visible
    }
  }, [
    universityId,
    courseId,
    itemId,
    ownerEmail,
    offlineKey,
    isOfflineMode,
    offlineQuizzes,
  ]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
    const onOnline = async () => {
      if (!ownerEmail) return;
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) return;
      const result = await flushSubmissionQueue(ownerEmail, fetch, activeKey);
      if (result.sent > 0) {
        onNotice?.(
          `Synced ${result.sent} queued offline item${result.sent === 1 ? "" : "s"}.`,
        );
      }
      if (result.droppedErrors.length > 0) {
        const msg = result.droppedErrors.join(" ");
        setSyncError(msg);
        onNotice?.(msg);
      }
      void loadData();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ownerEmail, offlineKey, loadData, onNotice]);

  function openNewQuiz() {
    setEditingQuizId(null);
    setDraftTitle("");
    setDraftInstructions("");
    setDraftShowScore(false);
    setDraftQuestions([emptyQuestion()]);
    setEditorError(null);
    setShowEditor(true);
  }

  function openEditQuiz(quiz: Quiz) {
    setEditingQuizId(quiz.id);
    setDraftTitle(quiz.title);
    setDraftInstructions(quiz.instructions ?? "");
    setDraftShowScore(Boolean(quiz.showScoreToTeacher));
    setDraftQuestions(
      quiz.questions.map((q) => ({
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        options: q.options?.length ? [...q.options] : ["", ""],
        correctOptionIndex: q.correctOptionIndex ?? 0,
        acceptedAnswers: (q.acceptedAnswers ?? []).join(", "),
        allowPhoto: q.allowPhoto !== false,
        explanation: q.explanation ?? "",
        thinkingStyle: q.thinkingStyle,
      })),
    );
    setEditorError(null);
    setShowEditor(true);
  }

  async function handleSaveQuiz(e: React.FormEvent) {
    e.preventDefault();
    setSavingQuiz(true);
    setEditorError(null);
    try {
      const payload = {
        ...(editingQuizId
          ? { quizId: editingQuizId }
          : { universityId, courseId, itemId }),
        title: draftTitle,
        instructions: draftInstructions,
        showScoreToTeacher: draftShowScore,
        questions: draftQuestions.map((q) => ({
          id: q.id,
          type: q.type,
          prompt: q.prompt,
          options: q.type === "mcq" ? q.options : undefined,
          correctOptionIndex: q.type === "mcq" ? q.correctOptionIndex : undefined,
          acceptedAnswers: q.type === "short" ? q.acceptedAnswers : undefined,
          allowPhoto: q.type === "open" ? q.allowPhoto : undefined,
          explanation: q.explanation,
          thinkingStyle: q.thinkingStyle,
        })),
      };
      const res = await fetch("/api/quizzes", {
        method: editingQuizId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setEditorError(data.error || "Could not save quiz.");
        return;
      }
      setShowEditor(false);
      onNotice?.(editingQuizId ? "Quiz updated." : "Quiz added.");
      await loadData();
    } finally {
      setSavingQuiz(false);
    }
  }

  async function handleDeleteQuiz(quizId: string) {
    if (!confirm("Delete this quiz?")) return;
    const res = await fetch(
      `/api/quizzes?quizId=${encodeURIComponent(quizId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      onNotice?.("Quiz removed.");
      await loadData();
    }
  }

  async function handleSubmitQuiz(e: React.FormEvent, quiz: Quiz) {
    e.preventDefault();
    if (!ownerEmail) {
      onNotice?.("Sign in before answering a quiz.");
      return;
    }
    setSubmittingQuizId(quiz.id);
    setSyncError(null);

    try {
      const rawForEval: Array<{
        questionId: string;
        selectedOptionIndex?: number;
        shortAnswer?: string;
        openText?: string;
        attachmentName?: string;
        attachmentUrl?: string;
      }> = [];
      const queueInputs: QueuedQuizResponseInput[] = [];

      for (const q of quiz.questions) {
        const key = `${quiz.id}::${q.id}`;
        if (q.type === "mcq") {
          const idx = mcqByKey[key];
          if (idx !== undefined) {
            rawForEval.push({ questionId: q.id, selectedOptionIndex: idx });
            queueInputs.push({ questionId: q.id, selectedOptionIndex: idx });
          }
        } else if (q.type === "short") {
          const ans = (shortByKey[key] ?? "").trim();
          if (ans) {
            rawForEval.push({ questionId: q.id, shortAnswer: ans });
            queueInputs.push({ questionId: q.id, shortAnswer: ans });
          }
        } else {
          const openText = (openByKey[key] ?? "").trim();
          const file = photoByKey[key] ?? null;
          if (!openText && !file) continue;

          let attachmentUrl: string | undefined;
          const attachmentName = file?.name;

          if (file && !isOfflineMode && navigator.onLine) {
            try {
              const fd = new FormData();
              fd.append("file", file);
              fd.append("scope", "submission");
              fd.append("universityId", universityId);
              fd.append("courseId", courseId);
              if (itemId) fd.append("itemId", itemId);
              const upRes = await fetch("/api/uploads", {
                method: "POST",
                body: fd,
              });
              if (upRes.ok) {
                const upData = (await upRes.json()) as { url: string };
                attachmentUrl = upData.url;
              }
            } catch {
              // Fall back to encrypted offline queue
            }
          }

          rawForEval.push({
            questionId: q.id,
            openText: openText || undefined,
            attachmentName,
            attachmentUrl: attachmentUrl || (file ? "offline-pending" : undefined),
          });
          queueInputs.push({
            questionId: q.id,
            openText: openText || undefined,
            attachmentName,
            attachmentUrl,
            attachmentFile: !attachmentUrl && file ? file : undefined,
          });
        }
      }

      if (rawForEval.length === 0) {
        onNotice?.("Answer at least one question first.");
        return;
      }

      // Compute instant auto-marked feedback & worked explanations locally so
      // learners see feedback straight away both online and offline!
      const localEval = evaluateQuizResponses(quiz, rawForEval);
      setEvalByQuiz((prev) => ({ ...prev, [quiz.id]: localEval }));

      const queueOffline = async (msg: string) => {
        const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
        if (!activeKey) {
          const lockMsg =
            "Auto-marked feedback is shown below. Unlock your device offline PIN in /offline to queue answers for later upload.";
          setSyncError(lockMsg);
          onNotice?.(lockMsg);
          return;
        }
        await enqueueSubmission(
          {
            kind: "quiz",
            ownerEmail,
            universityId,
            courseId,
            itemId: itemId ?? "",
            quizId: quiz.id,
            quizTitle: quiz.title,
            quizResponses: queueInputs,
          },
          activeKey,
        );
        await loadData();
        onNotice?.(msg);
      };

      if (isOfflineMode || !navigator.onLine) {
        await queueOffline(
          "Explanations shown below. Your quiz answers are encrypted offline and will send when you reconnect.",
        );
        return;
      }

      const res = await fetch("/api/quizzes/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quizId: quiz.id,
          responses: queueInputs.map((r) => ({
            questionId: r.questionId,
            selectedOptionIndex: r.selectedOptionIndex,
            shortAnswer: r.shortAnswer,
            openText: r.openText,
            attachmentName: r.attachmentName,
            attachmentUrl: r.attachmentUrl,
          })),
        }),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await queueOffline(
            "Explanations shown below. Your quiz answers were queued offline and will send when online.",
          );
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        const msg = err.error || "Could not save quiz answers.";
        setSyncError(msg);
        onNotice?.(msg);
        return;
      }

      const data = (await res.json()) as { evaluation: QuizEvaluationResult };
      setEvalByQuiz((prev) => ({ ...prev, [quiz.id]: data.evaluation }));
      onNotice?.("Answers checked. See explanations below.");
      await loadData();
    } finally {
      setSubmittingQuizId(null);
    }
  }

  async function handleReviewOpen(
    attemptId: string,
    questionId: string,
    status: "submitted" | "returned" | "reviewed",
  ) {
    const key = `${attemptId}::${questionId}`;
    const res = await fetch("/api/quizzes/attempts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attemptId,
        questionId,
        status,
        teacherComment: commentByKey[key],
      }),
    });
    if (res.ok) {
      onNotice?.("Feedback updated.");
      await loadData();
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      onNotice?.(err.error || "Could not update feedback.");
    }
  }

  if (quizzes.length === 0 && !isEditor) return null;

  return (
    <details className={itemId ? "ml-9 mt-2" : "mt-3"} open={showEditor}>
      <summary className="text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {itemId ? "Lesson quiz" : "Course quizzes"} ({quizzes.length}
        {queued.length > 0 ? ` · ${queued.length} queued offline` : ""})
      </summary>

      <div className="mt-2 space-y-3 border-l pl-3">
        {syncError && (
          <div className="panel text-xs text-[#8A1F11]" role="alert">
            {syncError}
          </div>
        )}

        {isEditor && !isOfflineMode && (
          <div className="row flow">
            <button
              type="button"
              className="btn compact pale"
              onClick={openNewQuiz}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {itemId ? "Add lesson quiz" : "Add course quiz"}
            </button>
          </div>
        )}

        {showEditor && isEditor && (
          <form onSubmit={handleSaveQuiz} className="panel fields space-y-3 text-xs">
            <div className="kicker">
              {editingQuizId ? "Edit quiz" : "New thinking quiz"}
            </div>
            <label>
              Quiz title
              <input
                required
                maxLength={200}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="e.g. Check your understanding"
              />
            </label>
            <label>
              Instructions (optional)
              <textarea
                rows={2}
                maxLength={2000}
                value={draftInstructions}
                onChange={(e) => setDraftInstructions(e.target.value)}
                placeholder="Explain your reasoning in your own words."
              />
            </label>
            <label className="row items-center gap-2">
              <input
                type="checkbox"
                checked={draftShowScore}
                onChange={(e) => setDraftShowScore(e.target.checked)}
              />
              <span>
                Show auto-marked count to me (teachers only — learners always see
                “what clicked” and “worth another look”, never percentages)
              </span>
            </label>

            {draftQuestions.map((q, qIndex) => {
              const nudge = q.nudgeDismissed
                ? null
                : detectRecallQuestion(q.prompt);
              return (
                <fieldset
                  key={q.id}
                  className="rounded-lg border p-3 space-y-2"
                >
                  <legend className="text-xs font-semibold px-1">
                    Question {qIndex + 1}
                  </legend>
                  <div className="row between flow">
                    <label>
                      Question type
                      <select
                        value={q.type}
                        onChange={(e) => {
                          const nextType = e.target.value as QuizQuestionType;
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIndex ? { ...item, type: nextType } : item,
                            ),
                          );
                        }}
                      >
                        <option value="open">
                          Open “why / how” (teacher review)
                        </option>
                        <option value="mcq">Multiple choice (auto-marked)</option>
                        <option value="short">Short answer (auto-marked)</option>
                      </select>
                    </label>
                    {draftQuestions.length > 1 && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() =>
                          setDraftQuestions((prev) =>
                            prev.filter((_, i) => i !== qIndex),
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                        Remove
                      </button>
                    )}
                  </div>

                  <label>
                    Question prompt
                    <textarea
                      required
                      rows={2}
                      value={q.prompt}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIndex
                              ? {
                                  ...item,
                                  prompt: e.target.value,
                                  nudgeDismissed: false,
                                }
                              : item,
                          ),
                        )
                      }
                      placeholder="Ask why something works, what happens next, or how to apply it..."
                    />
                  </label>

                  {nudge && (
                    <div
                      className="rounded-lg border border-[#d6c99e] bg-[#fdfaf0] p-2.5 space-y-2"
                      role="status"
                    >
                      <div className="row between items-start gap-2">
                        <div className="font-semibold inline-flex items-center gap-1.5">
                          <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Suggestion: turn this into a thinking question
                        </div>
                        <button
                          type="button"
                          className="text-link text-xs"
                          onClick={() =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIndex
                                  ? { ...item, nudgeDismissed: true }
                                  : item,
                              ),
                            )
                          }
                        >
                          Dismiss
                        </button>
                      </div>
                      <p className="opacity-85">{nudge.reason}</p>
                      <div className="row flow">
                        {nudge.styles.map((s) => (
                          <button
                            key={s.style}
                            type="button"
                            className="btn compact pale"
                            title={s.description}
                            onClick={() =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIndex
                                    ? {
                                        ...item,
                                        prompt: s.example,
                                        thinkingStyle: s.style,
                                        nudgeDismissed: true,
                                      }
                                    : item,
                                ),
                              )
                            }
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {q.type === "open" && (
                    <label className="row items-center gap-2">
                      <input
                        type="checkbox"
                        checked={q.allowPhoto}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIndex
                                ? { ...item, allowPhoto: e.target.checked }
                                : item,
                            ),
                          )
                        }
                      />
                      <span>Allow learner to attach a photo or sketch</span>
                    </label>
                  )}

                  {q.type === "mcq" && (
                    <div className="space-y-2">
                      <div className="font-semibold">
                        Options (choose the one that clicks)
                      </div>
                      {q.options.map((opt, optIdx) => (
                        <div key={optIdx} className="row items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${q.id}`}
                            aria-label={`Mark option ${optIdx + 1} as the answer`}
                            checked={q.correctOptionIndex === optIdx}
                            onChange={() =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIndex
                                    ? { ...item, correctOptionIndex: optIdx }
                                    : item,
                                ),
                              )
                            }
                          />
                          <input
                            required
                            value={opt}
                            onChange={(e) =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIndex
                                    ? {
                                        ...item,
                                        options: item.options.map((o, oi) =>
                                          oi === optIdx ? e.target.value : o,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                            placeholder={`Option ${optIdx + 1}`}
                            className="flex-1"
                          />
                        </div>
                      ))}
                      {q.options.length < 6 && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIndex
                                  ? { ...item, options: [...item.options, ""] }
                                  : item,
                              ),
                            )
                          }
                        >
                          + Add option
                        </button>
                      )}
                    </div>
                  )}

                  {q.type === "short" && (
                    <label>
                      Accepted answers (comma-separated, case-insensitive)
                      <input
                        required
                        value={q.acceptedAnswers}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIndex
                                ? { ...item, acceptedAnswers: e.target.value }
                                : item,
                            ),
                          )
                        }
                        placeholder="e.g. quorum, majority"
                      />
                    </label>
                  )}

                  <label>
                    Worked explanation (shown straight after answering)
                    <textarea
                      rows={2}
                      value={q.explanation}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIndex
                              ? { ...item, explanation: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="Walk through why the idea works or common pitfalls..."
                    />
                  </label>
                </fieldset>
              );
            })}

            <div className="row flow">
              <button
                type="button"
                className="btn compact pale"
                onClick={() =>
                  setDraftQuestions((prev) => [...prev, emptyQuestion()])
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add question
              </button>
              <button type="submit" disabled={savingQuiz} className="btn compact">
                {savingQuiz ? "Saving..." : "Save quiz"}
              </button>
              <button
                type="button"
                className="text-link"
                onClick={() => setShowEditor(false)}
              >
                Cancel
              </button>
            </div>
            {editorError && (
              <div className="text-[#8A1F11]" role="alert">
                {editorError}
              </div>
            )}
            <small className="opacity-75 block">
              Thinking styles:{" "}
              {THINKING_PROMPT_STYLES.map((s) => s.label).join(" · ")}.
            </small>
          </form>
        )}

        {quizzes.map((quiz) => {
          const qTr = translation?.quizzes?.[quiz.id];
          const quizTitle = qTr?.title || quiz.title;
          const quizInstructions = qTr?.instructions || quiz.instructions;
          const evaluation = evalByQuiz[quiz.id];
          const feedbackByQ = new Map(
            evaluation?.feedback.map((f) => [f.questionId, f]) ?? [],
          );
          const quizAttempts = attempts.filter((a) => a.quizId === quiz.id);
          const myAttempts = quizAttempts.filter(
            (a) => a.learnerEmail.toLowerCase() === ownerEmail.toLowerCase(),
          );
          const learnerAttemptsForTeacher = isEditor
            ? quizAttempts.filter(
                (a) => a.learnerEmail.toLowerCase() !== ownerEmail.toLowerCase(),
              )
            : [];
          const hasOpen = quiz.questions.some((q) => q.type === "open");

          return (
            <section key={quiz.id} className="panel space-y-3 text-xs">
              <div className="row between flow">
                <div>
                  <div className="kicker">Thinking quiz</div>
                  <h3 className="text-sm font-semibold">{quizTitle}</h3>
                  {quizInstructions && (
                    <div className="mt-1">
                      <ReadAloudBlock
                        contentType="assignment-instructions"
                        text={quizInstructions}
                        languageTag={languageTag}
                        label="Listen to instructions"
                        ariaLabel={`Listen to instructions for ${quizTitle}`}
                        compact
                        isGuest={!ownerEmail || isOfflineMode}
                        textClassName="opacity-85 whitespace-pre-wrap"
                        availableLanguages={availableLanguages}
                        onSelectLanguage={onSelectLanguage}
                      />
                    </div>
                  )}
                </div>
                {isEditor && !isOfflineMode && (
                  <div className="row flow">
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => openEditQuiz(quiz)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => void handleDeleteQuiz(quiz.id)}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => void handleSubmitQuiz(e, quiz)}
                className="space-y-3"
              >
                {quiz.questions.map((q, idx) => {
                  const key = `${quiz.id}::${q.id}`;
                  const trQ = qTr?.questions?.[q.id];
                  const promptText = trQ?.prompt || q.prompt;
                  const options =
                    q.options?.map((opt, oi) => trQ?.options?.[oi] || opt) ?? [];
                  const explanationText = trQ?.explanation || q.explanation;
                  const fb = feedbackByQ.get(q.id);
                  const plainPrompt = markdownToPlainText(promptText);
                  const plainOptions = options.map((opt) =>
                    markdownToPlainText(opt),
                  );
                  const speechText = formatQuizQuestionForSpeech({
                    index: idx,
                    prompt: plainPrompt,
                    options: q.type === "mcq" ? plainOptions : undefined,
                  });
                  const promptHeader = formatQuizQuestionForSpeech({
                    index: idx,
                    prompt: plainPrompt,
                  });
                  const promptSentenceCount =
                    splitIntoSentences(promptHeader).length;
                  const optionSentenceRanges: Array<{
                    start: number;
                    end: number;
                  }> = [];
                  if (q.type === "mcq") {
                    let cursor = promptSentenceCount;
                    plainOptions.forEach((opt, oi) => {
                      const trimmed = opt.trim();
                      const ended = /[.!?。！？؟।]$/.test(trimmed)
                        ? trimmed
                        : `${trimmed}.`;
                      const count = splitIntoSentences(
                        `Option ${oi + 1}: ${ended}`,
                      ).length;
                      optionSentenceRanges.push({
                        start: cursor,
                        end: cursor + count,
                      });
                      cursor += count;
                    });
                  }

                  return (
                    <ReadAloudBlock
                      key={q.id}
                      contentType="quiz-question"
                      text={speechText}
                      languageTag={languageTag}
                      label={`Listen to question ${idx + 1}`}
                      ariaLabel={`Listen to question ${idx + 1}${q.type === "mcq" ? " and answer options" : ""}`}
                      compact
                      isGuest={!ownerEmail || isOfflineMode}
                      availableLanguages={availableLanguages}
                      onSelectLanguage={onSelectLanguage}
                    >
                      {({ activeSentenceIndex }) => {
                        const promptActive =
                          activeSentenceIndex !== null &&
                          activeSentenceIndex < promptSentenceCount;
                        return (
                          <fieldset className="rounded-lg border p-3 space-y-2">
                            <legend className="font-semibold px-1">
                              <span
                                className={
                                  promptActive
                                    ? "read-aloud-sentence-active"
                                    : undefined
                                }
                                data-read-aloud-active={
                                  promptActive ? "true" : undefined
                                }
                              >
                                {idx + 1}. <MarkdownInline text={promptText} />
                              </span>
                            </legend>

                            {q.type === "mcq" && (
                              <div
                                className="space-y-1.5"
                                role="radiogroup"
                                aria-label={plainPrompt}
                              >
                                {options.map((opt, oi) => {
                                  const range = optionSentenceRanges[oi];
                                  const optActive =
                                    activeSentenceIndex !== null &&
                                    Boolean(range) &&
                                    activeSentenceIndex >= range.start &&
                                    activeSentenceIndex < range.end;
                                  return (
                                    <label
                                      key={oi}
                                      className="flex items-start gap-2 cursor-pointer"
                                    >
                                      <input
                                        type="radio"
                                        name={key}
                                        checked={mcqByKey[key] === oi}
                                        onChange={() =>
                                          setMcqByKey((prev) => ({
                                            ...prev,
                                            [key]: oi,
                                          }))
                                        }
                                      />
                                      <span
                                        className={
                                          optActive
                                            ? "read-aloud-sentence-active"
                                            : undefined
                                        }
                                        data-read-aloud-active={
                                          optActive ? "true" : undefined
                                        }
                                      >
                                        <MarkdownInline text={opt} />
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}

                            {q.type === "short" && (
                              <label>
                                Your answer
                                <input
                                  type="text"
                                  value={shortByKey[key] ?? ""}
                                  onChange={(e) =>
                                    setShortByKey((prev) => ({
                                      ...prev,
                                      [key]: e.target.value,
                                    }))
                                  }
                                  placeholder="Type a short answer..."
                                />
                              </label>
                            )}

                            {q.type === "open" && (
                              <div className="space-y-2">
                                <label>
                                  Your thinking
                                  <textarea
                                    rows={3}
                                    value={openByKey[key] ?? ""}
                                    onChange={(e) =>
                                      setOpenByKey((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder="Explain your reasoning..."
                                  />
                                </label>
                                {q.allowPhoto !== false && (
                                  <label className="btn compact pale cursor-pointer inline-flex">
                                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                    {photoByKey[key]?.name || "Attach photo (optional)"}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0] ?? null;
                                        if (f && f.size > MAX_OFFLINE_ATTACHMENT_BYTES) {
                                          onNotice?.("Photo must be 10 MB or smaller.");
                                          e.target.value = "";
                                          return;
                                        }
                                        setPhotoByKey((prev) => ({
                                          ...prev,
                                          [key]: f,
                                        }));
                                      }}
                                    />
                                  </label>
                                )}
                              </div>
                            )}

                            {fb && (
                              <div
                                className="rounded-lg border bg-[#faf9f4] p-2.5 space-y-1"
                                role="status"
                              >
                                <div className="font-semibold inline-flex items-center gap-1.5">
                                  {fb.outcome === "clicked" ? (
                                    <>
                                      <CheckCircle2
                                        className="h-3.5 w-3.5 text-[#1F6F54]"
                                        aria-hidden="true"
                                      />
                                      What clicked
                                    </>
                                  ) : fb.outcome === "revisit" ? (
                                    <>
                                      <RotateCcw
                                        className="h-3.5 w-3.5 text-[#8A1F11]"
                                        aria-hidden="true"
                                      />
                                      Worth another look
                                    </>
                                  ) : (
                                    <>
                                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                      Saved for teacher feedback
                                    </>
                                  )}
                                </div>
                                {explanationText && (
                                  <div className="opacity-90 space-y-1">
                                    <strong>Explanation:</strong>
                                    <ReadAloudBlock
                                      contentType="lesson"
                                      text={explanationText}
                                      languageTag={languageTag}
                                      label="Listen to explanation"
                                      compact
                                      isGuest={!ownerEmail || isOfflineMode}
                                      textClassName="whitespace-pre-wrap"
                                      availableLanguages={availableLanguages}
                                      onSelectLanguage={onSelectLanguage}
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </fieldset>
                        );
                      }}
                    </ReadAloudBlock>
                  );
                })}

                <div className="row flow items-center">
                  <button
                    type="submit"
                    disabled={submittingQuizId === quiz.id}
                    className="btn compact"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {submittingQuizId === quiz.id
                      ? "Checking..."
                      : "Check answers"}
                  </button>
                  {evaluation && (
                    <span className="opacity-85" role="status">
                      {evaluation.clickedCount > 0 &&
                        `${evaluation.clickedCount} clicked`}
                      {evaluation.clickedCount > 0 &&
                        evaluation.revisitCount > 0 &&
                        " · "}
                      {evaluation.revisitCount > 0 &&
                        `${evaluation.revisitCount} worth another look`}
                      {evaluation.pendingReviewCount > 0 &&
                        ` · ${evaluation.pendingReviewCount} open answer${evaluation.pendingReviewCount === 1 ? "" : "s"} sent`}
                    </span>
                  )}
                </div>

                {!isEditor && !isOfflineMode && !myProgressShared && hasOpen && (
                  <p className="opacity-75">
                    Your quiz answers stay private by default. To share open
                    answers with your teacher for comments, agree to progress
                    sharing on this university page.
                  </p>
                )}
              </form>

              {/* Learner's own saved open-answer feedback */}
              {myAttempts.some((a) =>
                a.responses.some((r) => r.reviewStatus || r.teacherComment),
              ) && (
                <div className="space-y-2 border-t pt-2">
                  <div className="kicker">Your open answers &amp; teacher comments</div>
                  {myAttempts.slice(0, 3).map((attempt) =>
                    attempt.responses
                      .filter((r) => r.openText || r.attachmentUrl)
                      .map((r) => {
                        const q = quiz.questions.find((x) => x.id === r.questionId);
                        return (
                          <div
                            key={`${attempt.id}-${r.questionId}`}
                            className="rounded-lg border p-2 space-y-1"
                          >
                            <div className="row between">
                              <strong>{q?.prompt || "Open question"}</strong>
                              <span className="font-mono">
                                {r.reviewStatus === "reviewed"
                                  ? "Reviewed"
                                  : r.reviewStatus === "returned"
                                    ? "Returned for changes"
                                    : "Submitted"}
                              </span>
                            </div>
                            {r.openText && (
                              <p className="whitespace-pre-wrap">{r.openText}</p>
                            )}
                            {r.attachmentUrl && (
                              <a
                                href={r.attachmentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline block"
                              >
                                {r.attachmentName || "View attached photo"}
                              </a>
                            )}
                            {r.teacherComment && (
                              <div className="space-y-1">
                                <strong>Teacher feedback:</strong>
                                <ReadAloudBlock
                                  contentType="discussion-post"
                                  text={r.teacherComment}
                                  languageTag={languageTag}
                                  label="Listen"
                                  ariaLabel="Listen to teacher feedback"
                                  compact
                                  isGuest={!ownerEmail || isOfflineMode}
                                  textClassName="whitespace-pre-wrap"
                                  availableLanguages={availableLanguages}
                                  onSelectLanguage={onSelectLanguage}
                                />
                              </div>
                            )}
                            {r.reviewStatus === "returned" && !isOfflineMode && (
                              <button
                                type="button"
                                className="btn compact pale"
                                onClick={() =>
                                  void handleReviewOpen(
                                    attempt.id,
                                    r.questionId,
                                    "submitted",
                                  )
                                }
                              >
                                Mark resubmitted
                              </button>
                            )}
                          </div>
                        );
                      }),
                  )}
                </div>
              )}

              {/* Teacher review section (mutually-consented learners only) */}
              {isEditor && learnerAttemptsForTeacher.length > 0 && (
                <div className="space-y-2 border-t pt-2">
                  <div className="kicker">
                    Shared learner responses ({learnerAttemptsForTeacher.length})
                  </div>
                  {learnerAttemptsForTeacher.map((attempt) => (
                    <div
                      key={attempt.id}
                      className="rounded-lg border p-2.5 space-y-2"
                    >
                      <div className="row between">
                        <strong>{attempt.learnerName}</strong>
                        {attempt.teacherScore && (
                          <span className="font-mono">
                            Teacher view: {attempt.teacherScore.clicked} of{" "}
                            {attempt.teacherScore.totalAutoMarked} auto-marked
                            clicked
                          </span>
                        )}
                      </div>
                      {attempt.responses.map((r) => {
                        const q = quiz.questions.find((x) => x.id === r.questionId);
                        const cKey = `${attempt.id}::${r.questionId}`;
                        return (
                          <div key={r.questionId} className="border-t pt-1.5 space-y-1">
                            <div className="font-semibold">
                              {q?.prompt || r.questionId}
                            </div>
                            {r.outcome === "clicked" && <div>Outcome: What clicked</div>}
                            {r.outcome === "revisit" && (
                              <div>Outcome: Worth another look</div>
                            )}
                            {r.openText && (
                              <p className="whitespace-pre-wrap">{r.openText}</p>
                            )}
                            {r.attachmentUrl && (
                              <a
                                href={r.attachmentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline block"
                              >
                                {r.attachmentName || "View photo"}
                              </a>
                            )}
                            {q?.type === "open" && !isOfflineMode && (
                              <div className="row flow pt-1">
                                <input
                                  type="text"
                                  value={
                                    commentByKey[cKey] ?? r.teacherComment ?? ""
                                  }
                                  onChange={(e) =>
                                    setCommentByKey((prev) => ({
                                      ...prev,
                                      [cKey]: e.target.value,
                                    }))
                                  }
                                  placeholder="Write feedback..."
                                  className="flex-1"
                                />
                                <button
                                  type="button"
                                  className="btn compact pale"
                                  onClick={() =>
                                    void handleReviewOpen(
                                      attempt.id,
                                      r.questionId,
                                      "returned",
                                    )
                                  }
                                >
                                  Return for changes
                                </button>
                                <button
                                  type="button"
                                  className="btn compact"
                                  onClick={() =>
                                    void handleReviewOpen(
                                      attempt.id,
                                      r.questionId,
                                      "reviewed",
                                    )
                                  }
                                >
                                  Mark reviewed
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {queued.length > 0 && (
          <div className="space-y-1.5">
            <div className="row between text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-[#D94E28]">
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                {queued.length} quiz response{queued.length === 1 ? "" : "s"}{" "}
                queued offline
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
                    setSyncError(res.droppedErrors.join(" "));
                  }
                  await loadData();
                }}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" /> Sync now
              </button>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
