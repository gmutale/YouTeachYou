import crypto from "node:crypto";
import {
  detectRecallQuestion,
  evaluateQuizResponses,
  type EvaluatedQuestionFeedback,
  type QuizEvaluationResult,
  type RecallNudge,
  THINKING_PROMPT_STYLES,
  type ThinkingPromptTemplate,
  type VisibleQuizAttemptView,
} from "./quizShared.ts";
import { effectiveScheduleWindow, evaluateSchedule } from "./schedule.ts";
import { hasMutualProgressConsent } from "./students.ts";
import type {
  Database,
  Quiz,
  QuizAttempt,
  QuizQuestion,
  ThinkingPromptStyle,
} from "./types.ts";
import { universityView } from "./universities.ts";
import { validateAssignmentAttachmentUrl } from "./uploads.ts";
import { canPublishUniversity } from "./vetting.ts";

export {
  detectRecallQuestion,
  evaluateQuizResponses,
  THINKING_PROMPT_STYLES,
  type EvaluatedQuestionFeedback,
  type QuizEvaluationResult,
  type RecallNudge,
  type ThinkingPromptTemplate,
  type VisibleQuizAttemptView,
};

export class QuizError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function sanitizeQuestions(rawQuestions: unknown): QuizQuestion[] {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new QuizError("Add at least one question to the quiz.", 400);
  }
  if (rawQuestions.length > 50) {
    throw new QuizError("Keep quizzes to 50 questions or fewer.", 400);
  }

  const validStyles = new Set<ThinkingPromptStyle>(
    THINKING_PROMPT_STYLES.map((s) => s.style),
  );

  return rawQuestions.map((raw, index) => {
    if (!raw || typeof raw !== "object") {
      throw new QuizError(`Question ${index + 1} is invalid.`, 400);
    }
    const q = raw as Record<string, unknown>;
    const type = q.type;
    if (type !== "open" && type !== "mcq" && type !== "short") {
      throw new QuizError(
        `Question ${index + 1} must be open, multiple choice, or short answer.`,
        400,
      );
    }
    const prompt = typeof q.prompt === "string" ? q.prompt.trim() : "";
    if (!prompt || prompt.length > 2000) {
      throw new QuizError(
        `Question ${index + 1} needs prompt text (up to 2000 characters).`,
        400,
      );
    }
    const explanation =
      typeof q.explanation === "string" && q.explanation.trim()
        ? q.explanation.trim().slice(0, 4000)
        : undefined;
    const thinkingStyle =
      typeof q.thinkingStyle === "string" &&
      validStyles.has(q.thinkingStyle as ThinkingPromptStyle)
        ? (q.thinkingStyle as ThinkingPromptStyle)
        : undefined;
    const id =
      typeof q.id === "string" && q.id.trim()
        ? q.id.trim().slice(0, 80)
        : `q-${crypto.randomUUID().slice(0, 8)}`;

    if (type === "mcq") {
      const options = Array.isArray(q.options)
        ? q.options
            .map((o) => (typeof o === "string" ? o.trim() : ""))
            .filter(Boolean)
            .slice(0, 8)
        : [];
      if (options.length < 2) {
        throw new QuizError(
          `Multiple choice question ${index + 1} needs at least 2 options.`,
          400,
        );
      }
      const correctOptionIndex = Number(q.correctOptionIndex);
      if (
        !Number.isInteger(correctOptionIndex) ||
        correctOptionIndex < 0 ||
        correctOptionIndex >= options.length
      ) {
        throw new QuizError(
          `Choose a valid answer option for question ${index + 1}.`,
          400,
        );
      }
      return {
        id,
        type,
        prompt,
        options,
        correctOptionIndex,
        explanation,
        thinkingStyle,
      };
    }

    if (type === "short") {
      const acceptedAnswers = Array.isArray(q.acceptedAnswers)
        ? q.acceptedAnswers
            .map((a) => (typeof a === "string" ? a.trim() : ""))
            .filter(Boolean)
            .slice(0, 20)
        : typeof q.acceptedAnswers === "string"
          ? q.acceptedAnswers
              .split(/\r?\n|,/)
              .map((a) => a.trim())
              .filter(Boolean)
              .slice(0, 20)
          : [];
      if (acceptedAnswers.length === 0) {
        throw new QuizError(
          `Short answer question ${index + 1} needs at least one accepted answer.`,
          400,
        );
      }
      return {
        id,
        type,
        prompt,
        acceptedAnswers,
        explanation,
        thinkingStyle,
      };
    }

    // Open question
    return {
      id,
      type: "open",
      prompt,
      allowPhoto: q.allowPhoto !== false,
      explanation,
      thinkingStyle,
    };
  });
}

function getUniversityAndCourse(
  db: Database,
  universityId: string,
  courseId: string,
  actorEmail: string,
  now: Date | number = Date.now(),
) {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) throw new QuizError("University not found.", 404);
  const view = universityView(
    uni,
    actorEmail,
    canPublishUniversity(db, uni.ownerEmail),
    now,
  );
  const course = view?.courses.find((c) => c.id === courseId);
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!view || !course || !rawCourse) {
    throw new QuizError("Course unavailable.", 404);
  }
  return { uni, view, course, rawCourse };
}

export function createQuiz(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    itemId?: string;
    title: string;
    instructions?: string;
    showScoreToTeacher?: boolean;
    questions: unknown;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): Quiz {
  const { view, rawCourse } = getUniversityAndCourse(
    db,
    params.universityId,
    params.courseId,
    params.actorEmail,
    params.now,
  );
  if (!view.editor && !params.actorIsAdmin) {
    throw new QuizError("Only course teachers can create quizzes.", 403);
  }
  const title = params.title.trim();
  if (!title || title.length > 200) {
    throw new QuizError("Enter a quiz title (up to 200 characters).", 400);
  }
  const itemId = params.itemId?.trim() || undefined;
  if (itemId && !rawCourse.items.some((i) => i.id === itemId)) {
    throw new QuizError("Target lesson item was not found in this course.", 404);
  }
  const questions = sanitizeQuestions(params.questions);
  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const quiz: Quiz = {
    id: `quiz-${crypto.randomUUID().slice(0, 10)}`,
    universityId: params.universityId,
    courseId: params.courseId,
    itemId,
    title,
    instructions: params.instructions?.trim().slice(0, 2000) || undefined,
    showScoreToTeacher: Boolean(params.showScoreToTeacher),
    questions,
    createdBy: params.actorEmail.trim().toLowerCase(),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.quizzes ??= [];
  db.quizzes.push(quiz);
  return quiz;
}

export function updateQuiz(
  db: Database,
  params: {
    quizId: string;
    title?: string;
    instructions?: string;
    showScoreToTeacher?: boolean;
    questions?: unknown;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): Quiz {
  const quiz = (db.quizzes ?? []).find((q) => q.id === params.quizId);
  if (!quiz) throw new QuizError("Quiz not found.", 404);
  const { view } = getUniversityAndCourse(
    db,
    quiz.universityId,
    quiz.courseId,
    params.actorEmail,
    params.now,
  );
  if (!view.editor && !params.actorIsAdmin) {
    throw new QuizError("Only course teachers can edit quizzes.", 403);
  }
  if (params.title !== undefined) {
    const t = params.title.trim();
    if (!t || t.length > 200) {
      throw new QuizError("Enter a quiz title (up to 200 characters).", 400);
    }
    quiz.title = t;
  }
  if (params.instructions !== undefined) {
    quiz.instructions = params.instructions.trim().slice(0, 2000) || undefined;
  }
  if (params.showScoreToTeacher !== undefined) {
    quiz.showScoreToTeacher = Boolean(params.showScoreToTeacher);
  }
  if (params.questions !== undefined) {
    quiz.questions = sanitizeQuestions(params.questions);
  }
  quiz.updatedAt = new Date(params.now ?? Date.now()).toISOString();
  return quiz;
}

export function deleteQuiz(
  db: Database,
  params: {
    quizId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): void {
  const index = (db.quizzes ?? []).findIndex((q) => q.id === params.quizId);
  if (index === -1) throw new QuizError("Quiz not found.", 404);
  const quiz = db.quizzes[index];
  const { view } = getUniversityAndCourse(
    db,
    quiz.universityId,
    quiz.courseId,
    params.actorEmail,
    params.now,
  );
  if (!view.editor && !params.actorIsAdmin) {
    throw new QuizError("Only course teachers can delete quizzes.", 403);
  }
  db.quizzes.splice(index, 1);
}

export function submitQuizAttempt(
  db: Database,
  params: {
    quizId: string;
    learnerEmail: string;
    learnerName: string;
    responses: Array<{
      questionId: string;
      selectedOptionIndex?: number;
      shortAnswer?: string;
      openText?: string;
      attachmentName?: string;
      attachmentUrl?: string;
    }>;
    now?: Date | number;
  },
): { attempt: QuizAttempt; evaluation: QuizEvaluationResult } {
  const email = params.learnerEmail.trim().toLowerCase();
  if (!email) throw new QuizError("Sign in before taking a quiz.", 401);

  const quiz = (db.quizzes ?? []).find((q) => q.id === params.quizId);
  if (!quiz) throw new QuizError("Quiz not found.", 404);

  const { uni, view, course, rawCourse } = getUniversityAndCourse(
    db,
    quiz.universityId,
    quiz.courseId,
    email,
    params.now,
  );
  if (!course.study) {
    throw new QuizError("Enrol in this course before taking its quizzes.", 403);
  }

  // Enforce strict schedule window for non-editors
  if (!view.editor) {
    const targetItem = quiz.itemId
      ? rawCourse.items.find((i) => i.id === quiz.itemId)
      : undefined;
    const status = evaluateSchedule(
      effectiveScheduleWindow(uni, rawCourse, targetItem),
      params.now,
    );
    if (!status.active) {
      throw new QuizError(
        status.reason || "This quiz is outside its scheduled window.",
        403,
      );
    }
  }

  // Validate any photo attachments on open responses
  for (const r of params.responses ?? []) {
    if (r.attachmentUrl) {
      const check = validateAssignmentAttachmentUrl(
        db,
        email,
        quiz.universityId,
        quiz.courseId,
        r.attachmentUrl,
      );
      if (!check.ok) {
        throw new QuizError(check.error, check.status);
      }
    }
  }

  const evaluation = evaluateQuizResponses(quiz, params.responses ?? []);
  if (evaluation.responses.length === 0) {
    throw new QuizError("Answer at least one question before submitting.", 400);
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const attempt: QuizAttempt = {
    id: `qa-${crypto.randomUUID().slice(0, 10)}`,
    quizId: quiz.id,
    universityId: quiz.universityId,
    courseId: quiz.courseId,
    itemId: quiz.itemId,
    learnerEmail: email,
    learnerName: params.learnerName.trim() || email,
    responses: evaluation.responses,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.quizAttempts ??= [];
  db.quizAttempts.unshift(attempt);
  return { attempt, evaluation };
}

export function reviewQuizOpenResponse(
  db: Database,
  params: {
    attemptId: string;
    questionId: string;
    status: "submitted" | "returned" | "reviewed";
    teacherComment?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): QuizAttempt {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new QuizError("Sign in first.", 401);

  const attempt = (db.quizAttempts ?? []).find((a) => a.id === params.attemptId);
  if (!attempt) throw new QuizError("Quiz attempt not found.", 404);

  const { uni, view } = getUniversityAndCourse(
    db,
    attempt.universityId,
    attempt.courseId,
    actor,
    params.now,
  );
  const response = attempt.responses.find(
    (r) => r.questionId === params.questionId,
  );
  if (!response) throw new QuizError("Question response not found.", 404);

  const isTeacher = Boolean(view.editor || params.actorIsAdmin);
  const isOwnerLearner = attempt.learnerEmail.toLowerCase() === actor;

  if (isTeacher && !isOwnerLearner) {
    if (!hasMutualProgressConsent(uni, attempt.learnerEmail)) {
      throw new QuizError(
        "Quiz results are private until both teacher and learner agree to share progress.",
        403,
      );
    }
    response.reviewStatus = params.status;
    if (params.teacherComment !== undefined) {
      response.teacherComment =
        params.teacherComment.trim().slice(0, 2000) || undefined;
    }
    response.reviewedBy = actor;
    response.reviewedAt = new Date(params.now ?? Date.now()).toISOString();
    attempt.updatedAt = response.reviewedAt;
    return attempt;
  }

  if (isOwnerLearner && params.status === "submitted") {
    response.reviewStatus = "submitted";
    attempt.updatedAt = new Date(params.now ?? Date.now()).toISOString();
    return attempt;
  }

  throw new QuizError("Forbidden", 403);
}

/**
 * Enforces mutual-consent privacy for quiz results:
 * - A learner always sees their own attempts (never a percentage score).
 * - A teacher sees another learner's attempts ONLY when both teacher and
 *   learner agreed to share progress (`hasMutualProgressConsent`).
 * - A teacher sees an auto-marked count ONLY if `quiz.showScoreToTeacher` is on.
 */
export function getVisibleQuizAttempts(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    quizId?: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    now?: Date | number;
  },
): VisibleQuizAttemptView[] {
  const viewer = params.viewerEmail.trim().toLowerCase();
  if (!viewer) return [];
  const { uni, view } = getUniversityAndCourse(
    db,
    params.universityId,
    params.courseId,
    viewer,
    params.now,
  );
  const isTeacher = Boolean(view.editor || params.viewerIsAdmin);
  const quizById = new Map((db.quizzes ?? []).map((q) => [q.id, q]));

  return (db.quizAttempts ?? [])
    .filter((attempt) => {
      if (
        attempt.universityId !== params.universityId ||
        attempt.courseId !== params.courseId
      ) {
        return false;
      }
      if (params.quizId && attempt.quizId !== params.quizId) return false;
      if (attempt.learnerEmail.toLowerCase() === viewer) return true;
      if (!isTeacher) return false;
      return hasMutualProgressConsent(uni, attempt.learnerEmail);
    })
    .map((attempt) => {
      const quiz = quizById.get(attempt.quizId);
      const isOwn = attempt.learnerEmail.toLowerCase() === viewer;
      if (isTeacher && !isOwn && quiz?.showScoreToTeacher) {
        const autoMarked = attempt.responses.filter(
          (r) => r.outcome === "clicked" || r.outcome === "revisit",
        );
        const clicked = autoMarked.filter(
          (r) => r.outcome === "clicked",
        ).length;
        return {
          ...attempt,
          teacherScore: {
            clicked,
            totalAutoMarked: autoMarked.length,
          },
        };
      }
      return { ...attempt };
    });
}
