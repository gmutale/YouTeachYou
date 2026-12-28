import type {
  AiBuildPlan,
  AiBuildPlanCourse,
  AiBuildPlanLearningPath,
} from "../types.ts";

export interface AiProviderConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiBuildLimits {
  dailyBuildsPerCreator: number;
  maxCoursesPerBuild: number;
  maxLessonsPerBuild: number;
  maxQuizzesPerBuild: number;
  maxStepsPerBuild: number;
}

export interface AiUsageMetrics {
  provider: string;
  model: string;
  inputChars: number;
  outputChars: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs: number;
}

export interface AiAttachmentInput {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  textContent?: string;
  imageDataUrl?: string;
}

export interface AiUniversityContextItem {
  id: string;
  type: "lecture" | "reading" | "note" | "project";
  title: string;
  notes?: string;
  transcript?: string;
}

export interface AiUniversityContextQuiz {
  id: string;
  itemId?: string;
  title: string;
  instructions?: string;
  questions: {
    id: string;
    type: "open" | "mcq" | "short";
    prompt: string;
    options?: string[];
    explanation?: string;
  }[];
}

export interface AiUniversityContextCourse {
  id: string;
  title: string;
  department: string;
  language?: string;
  description?: string;
  blockedWords?: string[];
  existingTranslationLanguages: string[];
  items: AiUniversityContextItem[];
  quizzes: AiUniversityContextQuiz[];
}

export interface AiUniversityContext {
  universityId: string;
  name: string;
  motto: string;
  manifesto: string;
  isChildrenUniversity: boolean;
  blockedWords: string[];
  selectedCourseId?: string;
  courses: AiUniversityContextCourse[];
}

export interface GeneratePlanInput {
  prompt: string;
  preferredLanguage?: string;
  universityContext?: AiUniversityContext;
  attachments: AiAttachmentInput[];
  previousPlan?: AiBuildPlan;
  revisionFeedback?: string;
  limits: AiBuildLimits;
  signal?: AbortSignal;
}

export interface GeneratePlanOutput {
  plan: AiBuildPlan;
  usage: AiUsageMetrics;
}

export interface AgentApiAction {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: Record<string, unknown>;
  /**
   * Optional attachment ID (from the creator's uploaded build attachments)
   * to upload via POST /api/v1/uploads as a course file.
   */
  uploadAttachmentId?: string;
  uploadUniversityId?: string;
  uploadCourseId?: string;
  /** Plain-language progress label shown live to the creator, e.g. "Making course 2 of 3" */
  progressLabel: string;
}

export interface AgentStepHistoryEntry {
  stepNumber: number;
  action: AgentApiAction;
  status: number;
  ok: boolean;
  responseSummary: string;
  createdId?: string;
}

export interface RunAgentStepInput {
  prompt: string;
  plan: AiBuildPlan;
  universityContext?: AiUniversityContext;
  attachments: AiAttachmentInput[];
  createdIds: {
    universityId?: string;
    courses: { id: string; title: string; language?: string }[];
    items: { id: string; courseId: string; title: string; type: string }[];
    quizzes: { id: string; courseId: string; title: string }[];
    translations: { courseId: string; language: string }[];
    learningPaths: { id: string; title: string }[];
    uploads: { filename: string; url: string; courseId?: string; name: string }[];
  };
  history: AgentStepHistoryEntry[];
  stepNumber: number;
  maxSteps: number;
  limits: AiBuildLimits;
  signal?: AbortSignal;
}

export interface RunAgentStepOutput {
  done: boolean;
  message: string;
  progressLabel?: string;
  action?: AgentApiAction;
  usage: AiUsageMetrics;
}

export interface AiProviderAdapter {
  readonly name: string;
  generatePlan(input: GeneratePlanInput): Promise<GeneratePlanOutput>;
  runAgentStep(input: RunAgentStepInput): Promise<RunAgentStepOutput>;
}

export type AiAdapterFactory = (config: AiProviderConfig) => AiProviderAdapter;

export class AiProviderError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = "AI_PROVIDER_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type { AiBuildPlan, AiBuildPlanCourse, AiBuildPlanLearningPath };
