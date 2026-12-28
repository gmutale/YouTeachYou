import type {
  AiBuildCreatedResource,
  AiBuildPlan,
  AiBuildProgressEvent,
} from "../types.ts";
import {
  checkChildrenSafePayload,
  estimatePlanStepCount,
} from "./prompts.ts";
import {
  AiProviderError,
  type AgentApiAction,
  type AgentStepHistoryEntry,
  type AiAttachmentInput,
  type AiBuildLimits,
  type AiProviderAdapter,
  type AiUniversityContext,
  type AiUsageMetrics,
  type RunAgentStepInput,
} from "./types.ts";

/**
 * Transport function that executes an HTTP request strictly against `/api/v1/`.
 * The agent runner never touches `data/db.json` or domain stores directly.
 */
export type AgentApiTransport = (
  path: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string | FormData;
  },
) => Promise<Response>;

export function createHttpApiTransport(baseUrl: string): AgentApiTransport {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return async (apiPath, init) => {
    if (!apiPath.startsWith("/api/v1/")) {
      throw new Error("Agent API transport only allows /api/v1/ paths.");
    }
    return fetch(`${cleanBase}${apiPath}`, {
      method: init.method,
      headers: init.headers,
      body: init.body,
    });
  };
}

export interface RunnerProgressUpdate {
  completedSteps: number;
  totalSteps: number;
  currentStepLabel: string;
  event: AiBuildProgressEvent;
  createdResources: AiBuildCreatedResource[];
}

export interface RunAgentBuildParams {
  buildId: string;
  prompt: string;
  plan: AiBuildPlan;
  universityContext?: AiUniversityContext;
  attachments: AiAttachmentInput[];
  attachmentBuffers?: Map<
    string,
    { name: string; mimeType: string; bytes: Buffer }
  >;
  adapter: AiProviderAdapter;
  apiTransport: AgentApiTransport;
  buildToken: string;
  limits: AiBuildLimits;
  signal?: AbortSignal;
  shouldStop?: () => boolean;
  onProgress?: (update: RunnerProgressUpdate) => void;
  onUsage?: (
    usage: AiUsageMetrics,
    status: "ok" | "error",
    errorCode?: string,
  ) => void;
}

export interface RunAgentBuildResult {
  status: "completed" | "stopped" | "failed";
  completedSteps: number;
  totalSteps: number;
  currentStepLabel: string;
  events: AiBuildProgressEvent[];
  createdResources: AiBuildCreatedResource[];
  history: AgentStepHistoryEntry[];
  errorMessage?: string;
}

const CREATE_COURSE_PATH_RE = /^\/api\/v1\/universities\/[^/]+\/courses$/;
const CREATE_ITEM_PATH_RE =
  /^\/api\/v1\/universities\/[^/]+\/courses\/[^/]+\/items$/;
const CREATE_QUIZ_PATH_RE =
  /^\/api\/v1\/universities\/[^/]+\/courses\/[^/]+\/quizzes$/;
const TRANSLATION_PATH_RE =
  /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/translations$/;
const DISCUSSION_SETTINGS_PATH_RE =
  /^\/api\/v1\/universities\/[^/]+\/courses\/[^/]+\/discussion-settings$/;

function normalizeApiPath(rawPath: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/api/v1/")) return null;
  if (trimmed.includes("..") || trimmed.includes("://")) return null;
  return trimmed;
}

function summarizeApiResponse(
  status: number,
  body: Record<string, unknown> | null,
): string {
  if (!body) return `HTTP ${status}`;
  if (typeof body.message === "string" && body.message.trim()) {
    return `${status}: ${body.message.trim()}`;
  }
  if (typeof body.error === "string") {
    return `${status}: ${body.error}`;
  }
  return `HTTP ${status} OK`;
}

/**
 * Executes an approved build plan strictly through `/api/v1/` using the
 * single-build, short-lived `content:write` bearer token.
 */
export async function runAgentBuild(
  params: RunAgentBuildParams,
): Promise<RunAgentBuildResult> {
  const {
    buildId,
    prompt,
    plan,
    universityContext,
    attachments,
    attachmentBuffers,
    adapter,
    apiTransport,
    buildToken,
    limits,
    signal,
    shouldStop,
    onProgress,
    onUsage,
  } = params;

  const estimatedSteps = estimatePlanStepCount(plan);
  let totalSteps = estimatedSteps;
  let completedSteps = 0;
  let currentStepLabel = "Starting build…";
  const events: AiBuildProgressEvent[] = [];
  const createdResources: AiBuildCreatedResource[] = [];
  const history: AgentStepHistoryEntry[] = [];

  const createdIds: RunAgentStepInput["createdIds"] = {
    ...(plan.targetUniversity?.action === "use-existing" &&
    plan.targetUniversity.existingUniversityId
      ? { universityId: plan.targetUniversity.existingUniversityId }
      : {}),
    courses: [],
    items: [],
    quizzes: [],
    translations: [],
    learningPaths: [],
    uploads: [],
  };

  let createdCourseCount = 0;
  let createdLessonCount = 0;
  let createdQuizCount = 0;
  let consecutiveRefusals = 0;

  const existingTranslationKeys = new Set<string>();
  if (universityContext) {
    for (const c of universityContext.courses) {
      for (const lang of c.existingTranslationLanguages) {
        existingTranslationKeys.add(`${c.id}:${lang}`);
      }
    }
  }

  function pushEvent(
    kind: AiBuildProgressEvent["kind"],
    label: string,
    detail?: string,
  ) {
    currentStepLabel = label;
    const event: AiBuildProgressEvent = {
      timestamp: new Date().toISOString(),
      label,
      ...(detail ? { detail } : {}),
      kind,
    };
    events.push(event);
    onProgress?.({
      completedSteps,
      totalSteps,
      currentStepLabel,
      event,
      createdResources: [...createdResources],
    });
  }

  function isStopped(): boolean {
    return Boolean(signal?.aborted || shouldStop?.());
  }

  const maxSteps = Math.max(1, limits.maxStepsPerBuild);

  for (let stepNumber = 1; stepNumber <= maxSteps; stepNumber++) {
    if (isStopped()) {
      pushEvent("info", "Build stopped by creator.");
      return {
        status: "stopped",
        completedSteps,
        totalSteps,
        currentStepLabel,
        events,
        createdResources,
        history,
      };
    }

    let stepOut;
    try {
      stepOut = await adapter.runAgentStep({
        prompt,
        plan,
        universityContext,
        attachments,
        createdIds,
        history,
        stepNumber,
        maxSteps,
        limits,
        signal,
      });
      onUsage?.(stepOut.usage, "ok");
    } catch (err) {
      if (
        isStopped() ||
        (err instanceof AiProviderError && err.code === "BUILD_ABORTED")
      ) {
        pushEvent("info", "Build stopped by creator.");
        return {
          status: "stopped",
          completedSteps,
          totalSteps,
          currentStepLabel,
          events,
          createdResources,
          history,
        };
      }
      const message =
        err instanceof Error ? err.message : "AI provider step failed.";
      const code =
        err instanceof AiProviderError ? err.code : "AI_STEP_ERROR";
      onUsage?.(
        {
          provider: adapter.name,
          model: "unknown",
          inputChars: 0,
          outputChars: 0,
          latencyMs: 0,
        },
        "error",
        code,
      );
      pushEvent("error", "Build stopped after an AI provider error.", message);
      return {
        status: "failed",
        completedSteps,
        totalSteps,
        currentStepLabel,
        events,
        createdResources,
        history,
        errorMessage: message,
      };
    }

    if (isStopped()) {
      pushEvent("info", "Build stopped by creator.");
      return {
        status: "stopped",
        completedSteps,
        totalSteps,
        currentStepLabel,
        events,
        createdResources,
        history,
      };
    }

    if (stepOut.done || !stepOut.action) {
      totalSteps = Math.max(completedSteps, totalSteps);
      completedSteps = totalSteps;
      pushEvent("done", stepOut.message || "Draft build complete.");
      return {
        status: "completed",
        completedSteps,
        totalSteps,
        currentStepLabel,
        events,
        createdResources,
        history,
      };
    }

    const action: AgentApiAction = stepOut.action;
    const normalizedPath = normalizeApiPath(action.path);
    const label =
      action.progressLabel ||
      stepOut.progressLabel ||
      `Running step ${stepNumber}…`;

    if (!normalizedPath) {
      const reason = `Refused invalid API path "${action.path}". Only /api/v1/ endpoints are allowed.`;
      history.push({
        stepNumber,
        action,
        status: 400,
        ok: false,
        responseSummary: reason,
      });
      pushEvent("refused", label, reason);
      consecutiveRefusals += 1;
      if (consecutiveRefusals >= 5) {
        return {
          status: "failed",
          completedSteps,
          totalSteps,
          currentStepLabel,
          events,
          createdResources,
          history,
          errorMessage: reason,
        };
      }
      continue;
    }

    // Enforce per-build size limits before calling /api/v1/
    if (
      action.method === "POST" &&
      CREATE_COURSE_PATH_RE.test(normalizedPath) &&
      createdCourseCount >= limits.maxCoursesPerBuild
    ) {
      const reason = `Build limit reached: at most ${limits.maxCoursesPerBuild} courses per build.`;
      history.push({
        stepNumber,
        action,
        status: 400,
        ok: false,
        responseSummary: reason,
      });
      pushEvent("refused", label, reason);
      consecutiveRefusals += 1;
      if (consecutiveRefusals >= 3) break;
      continue;
    }
    if (
      action.method === "POST" &&
      CREATE_ITEM_PATH_RE.test(normalizedPath) &&
      createdLessonCount >= limits.maxLessonsPerBuild
    ) {
      const reason = `Build limit reached: at most ${limits.maxLessonsPerBuild} lessons per build.`;
      history.push({
        stepNumber,
        action,
        status: 400,
        ok: false,
        responseSummary: reason,
      });
      pushEvent("refused", label, reason);
      consecutiveRefusals += 1;
      if (consecutiveRefusals >= 3) break;
      continue;
    }
    if (
      action.method === "POST" &&
      CREATE_QUIZ_PATH_RE.test(normalizedPath) &&
      createdQuizCount >= limits.maxQuizzesPerBuild
    ) {
      const reason = `Build limit reached: at most ${limits.maxQuizzesPerBuild} quizzes per build.`;
      history.push({
        stepNumber,
        action,
        status: 400,
        ok: false,
        responseSummary: reason,
      });
      pushEvent("refused", label, reason);
      consecutiveRefusals += 1;
      if (consecutiveRefusals >= 3) break;
      continue;
    }

    // Enforce children's university content safety rules
    if (plan.isChildrenUniversity) {
      if (
        DISCUSSION_SETTINGS_PATH_RE.test(normalizedPath) &&
        action.body?.visibility === "public"
      ) {
        const reason =
          "Children's universities cannot use public lesson discussions.";
        history.push({
          stepNumber,
          action,
          status: 403,
          ok: false,
          responseSummary: reason,
        });
        pushEvent("refused", label, reason);
        consecutiveRefusals += 1;
        if (consecutiveRefusals >= 5) break;
        continue;
      }
      const safety = checkChildrenSafePayload(action.body, {
        isChildrenUniversity: true,
        blockedWords: universityContext?.blockedWords,
      });
      if (!safety.ok) {
        const reason =
          safety.reason || "Content blocked by children's safety rules.";
        history.push({
          stepNumber,
          action,
          status: 400,
          ok: false,
          responseSummary: reason,
        });
        pushEvent("refused", label, reason);
        consecutiveRefusals += 1;
        if (consecutiveRefusals >= 5) break;
        continue;
      }
    }

    // Execute strictly through /api/v1/ with the short-lived build token
    const headers: Record<string, string> = {
      Authorization: `Bearer ${buildToken}`,
    };
    if (action.method === "POST") {
      headers["Idempotency-Key"] = `${buildId}-step-${stepNumber}`;
    }

    let requestBody: string | FormData | undefined;
    if (
      normalizedPath === "/api/v1/uploads" &&
      action.method === "POST" &&
      action.uploadAttachmentId
    ) {
      const buf = attachmentBuffers?.get(action.uploadAttachmentId);
      if (!buf) {
        const reason = `Attachment "${action.uploadAttachmentId}" was not found.`;
        history.push({
          stepNumber,
          action,
          status: 400,
          ok: false,
          responseSummary: reason,
        });
        pushEvent("refused", label, reason);
        continue;
      }
      const fd = new FormData();
      fd.append(
        "file",
        new File([new Uint8Array(buf.bytes)], buf.name, { type: buf.mimeType }),
      );
      fd.append("scope", "course");
      if (action.uploadUniversityId) {
        fd.append("universityId", action.uploadUniversityId);
      }
      if (action.uploadCourseId) {
        fd.append("courseId", action.uploadCourseId);
      }
      requestBody = fd;
    } else if (action.body !== undefined) {
      headers["Content-Type"] = "application/json";
      requestBody = JSON.stringify(action.body);
    } else if (action.method === "POST" || action.method === "PATCH" || action.method === "PUT") {
      headers["Content-Type"] = "application/json";
      requestBody = "{}";
    }

    pushEvent("step", label);

    let res: Response;
    try {
      res = await apiTransport(normalizedPath, {
        method: action.method,
        headers,
        ...(requestBody !== undefined ? { body: requestBody } : {}),
      });
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "API request failed.";
      history.push({
        stepNumber,
        action,
        status: 500,
        ok: false,
        responseSummary: reason,
      });
      pushEvent("error", label, reason);
      return {
        status: "failed",
        completedSteps,
        totalSteps,
        currentStepLabel,
        events,
        createdResources,
        history,
        errorMessage: reason,
      };
    }

    const resJson = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const summary = summarizeApiResponse(res.status, resJson);

    if (!res.ok) {
      history.push({
        stepNumber,
        action,
        status: res.status,
        ok: false,
        responseSummary: summary,
      });
      pushEvent(
        res.status === 403 ? "refused" : "error",
        label,
        summary,
      );
      consecutiveRefusals += 1;
      if (consecutiveRefusals >= 5) {
        return {
          status: "failed",
          completedSteps,
          totalSteps,
          currentStepLabel,
          events,
          createdResources,
          history,
          errorMessage: summary,
        };
      }
      continue;
    }

    consecutiveRefusals = 0;
    completedSteps += 1;
    if (completedSteps > totalSteps) {
      totalSteps = completedSteps;
    }

    // Track created resources from the /api/v1/ response payload
    let createdId: string | undefined;

    if (
      action.method === "POST" &&
      normalizedPath === "/api/v1/universities" &&
      resJson?.university &&
      typeof resJson.university === "object"
    ) {
      const u = resJson.university as { id?: string; name?: string };
      if (u.id) {
        createdId = u.id;
        createdIds.universityId = u.id;
        createdResources.push({
          type: "university",
          id: u.id,
          label: u.name || "Draft university",
          universityId: u.id,
        });
      }
    } else if (
      action.method === "POST" &&
      CREATE_COURSE_PATH_RE.test(normalizedPath) &&
      resJson?.course &&
      typeof resJson.course === "object"
    ) {
      const c = resJson.course as {
        id?: string;
        title?: string;
        language?: string;
      };
      const uniIdMatch = /^\/api\/v1\/universities\/([^/]+)\/courses$/.exec(
        normalizedPath,
      );
      if (c.id) {
        createdId = c.id;
        createdCourseCount += 1;
        createdIds.courses.push({
          id: c.id,
          title: c.title || "Draft course",
          language: c.language,
        });
        createdResources.push({
          type: "course",
          id: c.id,
          label: c.title || "Draft course",
          universityId: uniIdMatch?.[1] || createdIds.universityId,
          courseId: c.id,
        });
      }
    } else if (
      action.method === "POST" &&
      CREATE_ITEM_PATH_RE.test(normalizedPath) &&
      resJson?.item &&
      typeof resJson.item === "object"
    ) {
      const it = resJson.item as { id?: string; title?: string; type?: string };
      const match =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items$/.exec(
          normalizedPath,
        );
      if (it.id && match) {
        createdId = it.id;
        createdLessonCount += 1;
        createdIds.items.push({
          id: it.id,
          courseId: match[2],
          title: it.title || "Draft lesson",
          type: it.type || "reading",
        });
        createdResources.push({
          type: "item",
          id: it.id,
          label: it.title || "Draft lesson",
          universityId: match[1],
          courseId: match[2],
          itemId: it.id,
        });
      }
    } else if (
      action.method === "POST" &&
      CREATE_QUIZ_PATH_RE.test(normalizedPath) &&
      resJson?.quiz &&
      typeof resJson.quiz === "object"
    ) {
      const q = resJson.quiz as { id?: string; title?: string };
      const match =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/quizzes$/.exec(
          normalizedPath,
        );
      if (q.id && match) {
        createdId = q.id;
        createdQuizCount += 1;
        createdIds.quizzes.push({
          id: q.id,
          courseId: match[2],
          title: q.title || "Draft quiz",
        });
        createdResources.push({
          type: "quiz",
          id: q.id,
          label: q.title || "Draft quiz",
          universityId: match[1],
          courseId: match[2],
        });
      }
    } else if (
      action.method === "PUT" &&
      TRANSLATION_PATH_RE.test(normalizedPath)
    ) {
      const match = TRANSLATION_PATH_RE.exec(normalizedPath);
      const lang =
        typeof resJson?.language === "string"
          ? resJson.language
          : typeof action.body?.language === "string"
            ? action.body.language
            : "";
      if (match && lang) {
        const resId = `translation:${match[2]}:${lang}`;
        createdId = resId;
        const alreadyTracked = createdResources.some(
          (r) => r.type === "translation" && r.id === resId,
        );
        if (!alreadyTracked) {
          createdIds.translations.push({ courseId: match[2], language: lang });
          createdResources.push({
            type: "translation",
            id: resId,
            label: `${lang} translation`,
            universityId: match[1],
            courseId: match[2],
            language: lang,
            existedBefore: existingTranslationKeys.has(`${match[2]}:${lang}`),
          });
        }
      }
    } else if (
      action.method === "POST" &&
      normalizedPath === "/api/v1/learning-paths" &&
      resJson?.goal &&
      typeof resJson.goal === "object"
    ) {
      const g = resJson.goal as {
        id?: string;
        title?: string;
        suggestedByUniversityId?: string;
      };
      if (g.id) {
        createdId = g.id;
        createdIds.learningPaths.push({
          id: g.id,
          title: g.title || "Draft learning path",
        });
        createdResources.push({
          type: "learningPath",
          id: g.id,
          label: g.title || "Draft learning path",
          ...(g.suggestedByUniversityId
            ? { universityId: g.suggestedByUniversityId }
            : {}),
        });
      }
    } else if (
      action.method === "POST" &&
      normalizedPath === "/api/v1/uploads" &&
      resJson?.upload &&
      typeof resJson.upload === "object"
    ) {
      const up = resJson.upload as {
        filename?: string;
        url?: string;
        fileName?: string;
      };
      if (up.filename && up.url) {
        createdId = up.filename;
        createdIds.uploads.push({
          filename: up.filename,
          url: up.url,
          courseId: action.uploadCourseId,
          name: up.fileName || up.filename,
        });
        createdResources.push({
          type: "upload",
          id: up.filename,
          label: up.fileName || up.filename,
          universityId: action.uploadUniversityId,
          courseId: action.uploadCourseId,
        });
      }
    }

    history.push({
      stepNumber,
      action,
      status: res.status,
      ok: true,
      responseSummary: summary,
      ...(createdId ? { createdId } : {}),
    });

    onProgress?.({
      completedSteps,
      totalSteps,
      currentStepLabel: label,
      event: {
        timestamp: new Date().toISOString(),
        label,
        kind: "step",
      },
      createdResources: [...createdResources],
    });
  }

  pushEvent(
    "done",
    completedSteps > 0
      ? "Build finished at step limit. Review your drafts below."
      : "Build stopped before completing any items.",
  );

  return {
    status: completedSteps > 0 ? "completed" : "failed",
    completedSteps,
    totalSteps,
    currentStepLabel,
    events,
    createdResources,
    history,
    ...(completedSteps === 0
      ? { errorMessage: "No content could be created within the build step limit." }
      : {}),
  };
}
