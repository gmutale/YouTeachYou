import type {
  Quiz,
  QuizAttempt,
  QuizQuestionResponse,
  QuizQuestionType,
  ThinkingPromptStyle,
} from "./types.ts";

export interface ThinkingPromptTemplate {
  style: ThinkingPromptStyle;
  label: string;
  description: string;
  buildPrompt: (topic: string) => string;
}

export const THINKING_PROMPT_STYLES: readonly ThinkingPromptTemplate[] = [
  {
    style: "explain-why",
    label: "Explain why",
    description: "Ask for the reason or mechanism behind the fact.",
    buildPrompt: (topic) =>
      `Why does ${topic} work the way it does, and what makes that true?`,
  },
  {
    style: "predict",
    label: "Predict what happens",
    description: "Ask what would change if one condition were altered.",
    buildPrompt: (topic) =>
      `What would happen if a key condition in ${topic} changed? Explain your prediction.`,
  },
  {
    style: "spot-mistake",
    label: "Spot the mistake",
    description: "Give a flawed claim or solution and ask what went wrong.",
    buildPrompt: (topic) =>
      `A classmate makes a claim about ${topic} that has one flaw. Spot the mistake and explain how to fix it.`,
  },
  {
    style: "compare",
    label: "Compare two options",
    description: "Ask learners to weigh trade-offs between two approaches.",
    buildPrompt: (topic) =>
      `Compare two different ways to approach ${topic}. When would you pick one over the other?`,
  },
  {
    style: "apply-real-case",
    label: "Apply it to a real case",
    description: "Ask learners to use the idea in a concrete everyday scenario.",
    buildPrompt: (topic) =>
      `How would you apply ${topic} to solve a real situation you might encounter?`,
  },
] as const;

export interface RecallNudge {
  reason: string;
  suggestedRewrite: string;
  styles: Array<{
    style: ThinkingPromptStyle;
    label: string;
    description: string;
    example: string;
  }>;
}

const THINKING_SIGNAL_RE =
  /\b(why|how\s+does|how\s+would|how\s+might|explain|predict|what\s+would\s+happen|compare|contrast|trade-?off|mistake|flaw|wrong|fix|apply|real\s+case|scenario|justify|evaluate|evidence|design|convince)\b/i;

const RECALL_STEM_RE =
  /^\s*(what\s+is\s+(the\s+)?(capital|name|date|year|definition|meaning|formula|symbol|author|inventor|population|size|colour|color|currency|boiling\s+point|melting\s+point)\b|what\s+are\s+the\s+\d+\b|in\s+what\s+year\b|which\s+year\b|when\s+(was|did|were)\b|who\s+(invented|wrote|discovered|founded|built|painted|composed)\b|where\s+is\b|define\b|list\s+the\b|name\s+the\b|state\s+the\b|recall\b)/i;

function extractTopicSnippet(prompt: string): string {
  const cleaned = prompt
    .trim()
    .replace(/\?+$/, "")
    .replace(
      /^(what\s+is\s+(the\s+)?|in\s+what\s+year\s+(was|did)\s+|when\s+(was|did|were)\s+|who\s+(invented|wrote|discovered|founded)\s+|where\s+is\s+|define\s+|list\s+(the\s+)?|name\s+(the\s+)?|state\s+(the\s+)?|recall\s+)/i,
      "",
    )
    .trim();
  return cleaned || "this idea";
}

/**
 * Gently detects likely pure-recall questions and suggests thinking alternatives.
 * Informational only — NEVER blocks saving a question or quiz.
 */
export function detectRecallQuestion(prompt: string): RecallNudge | null {
  const text = prompt.trim();
  if (text.length < 6) return null;
  if (THINKING_SIGNAL_RE.test(text)) return null;
  if (!RECALL_STEM_RE.test(text)) return null;

  const topic = extractTopicSnippet(text);
  const styles = THINKING_PROMPT_STYLES.map((s) => ({
    style: s.style,
    label: s.label,
    description: s.description,
    example: s.buildPrompt(topic),
  }));

  return {
    reason:
      "This looks like a recall question. Asking learners to explain, predict, compare, or apply the idea helps understanding stick — or dismiss this nudge to keep it as written.",
    suggestedRewrite: styles[0].example,
    styles,
  };
}

function normalizeShortAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface EvaluatedQuestionFeedback {
  questionId: string;
  type: QuizQuestionType;
  outcome: "clicked" | "revisit" | "pending-review";
  explanation?: string;
}

export interface QuizEvaluationResult {
  responses: QuizQuestionResponse[];
  feedback: EvaluatedQuestionFeedback[];
  clickedCount: number;
  revisitCount: number;
  pendingReviewCount: number;
}

export interface VisibleQuizAttemptView extends QuizAttempt {
  teacherScore?: { clicked: number; totalAutoMarked: number };
}

/**
 * Pure evaluator shared between online server routes and offline course packages.
 * Returns "what clicked" / "worth another look" buckets plus worked explanations —
 * never leaderboards, rankings, streaks, or learner-facing percentages.
 */
export function evaluateQuizResponses(
  quiz: Pick<Quiz, "questions">,
  rawResponses: Array<{
    questionId: string;
    selectedOptionIndex?: number;
    shortAnswer?: string;
    openText?: string;
    attachmentName?: string;
    attachmentUrl?: string;
  }>,
): QuizEvaluationResult {
  const byId = new Map(rawResponses.map((r) => [r.questionId, r]));
  const responses: QuizQuestionResponse[] = [];
  const feedback: EvaluatedQuestionFeedback[] = [];
  let clickedCount = 0;
  let revisitCount = 0;
  let pendingReviewCount = 0;

  for (const q of quiz.questions) {
    const input = byId.get(q.id);
    if (!input) continue;

    if (q.type === "mcq") {
      const idx =
        typeof input.selectedOptionIndex === "number" &&
        Number.isInteger(input.selectedOptionIndex)
          ? input.selectedOptionIndex
          : undefined;
      if (idx === undefined) continue;
      const clicked = idx === q.correctOptionIndex;
      const outcome = clicked ? "clicked" : "revisit";
      if (clicked) clickedCount += 1;
      else revisitCount += 1;
      responses.push({
        questionId: q.id,
        selectedOptionIndex: idx,
        outcome,
      });
      feedback.push({
        questionId: q.id,
        type: q.type,
        outcome,
        explanation: q.explanation,
      });
      continue;
    }

    if (q.type === "short") {
      const ans = (input.shortAnswer ?? "").trim();
      if (!ans) continue;
      const norm = normalizeShortAnswer(ans);
      const accepted = (q.acceptedAnswers ?? []).map(normalizeShortAnswer);
      const clicked = accepted.length > 0 && accepted.includes(norm);
      const outcome = clicked ? "clicked" : "revisit";
      if (clicked) clickedCount += 1;
      else revisitCount += 1;
      responses.push({
        questionId: q.id,
        shortAnswer: ans,
        outcome,
      });
      feedback.push({
        questionId: q.id,
        type: q.type,
        outcome,
        explanation: q.explanation,
      });
      continue;
    }

    const openText = (input.openText ?? "").trim();
    const attachmentUrl = input.attachmentUrl?.trim() || undefined;
    const attachmentName = input.attachmentName?.trim() || undefined;
    if (!openText && !attachmentUrl) continue;
    pendingReviewCount += 1;
    responses.push({
      questionId: q.id,
      openText: openText || undefined,
      attachmentName,
      attachmentUrl,
      outcome: "pending-review",
      reviewStatus: "submitted",
    });
    feedback.push({
      questionId: q.id,
      type: q.type,
      outcome: "pending-review",
      explanation: q.explanation,
    });
  }

  return {
    responses,
    feedback,
    clickedCount,
    revisitCount,
    pendingReviewCount,
  };
}
