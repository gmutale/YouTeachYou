import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createBuildApiToken, revokeApiToken } from "../apiTokens.ts";
import { getUploadDir } from "../mediaProcessing.ts";
import { deleteQuiz } from "../quizzes.ts";
import { readDb, writeDb } from "../store.ts";
import {
  courseHasChildStudentAccounts,
} from "../students.ts";
import type {
  AiBuildRecord,
  AiUsageLogEntry,
  Database,
} from "../types.ts";
import {
  changeUniversity,
  deleteCourseFromUniversity,
  deleteUniversityById,
  universityView,
} from "../universities.ts";
import {
  canPublishUniversity,
  getPassStatus,
  isApprovedCreator,
} from "../vetting.ts";
import {
  cleanupBuildAttachments,
  loadBuildAttachments,
  saveBuildAttachments,
} from "./attachments.ts";
import { getAiBuildLimits } from "./config.ts";
import {
  detectChildrenAudience,
  estimatePlanStepCount,
  validatePlanAgainstLimits,
} from "./prompts.ts";
import {
  runAgentBuild,
  type AgentApiTransport,
  type RunnerProgressUpdate,
} from "./runner.ts";
import {
  AiProviderError,
  type AiBuildLimits,
  type AiProviderAdapter,
  type AiUniversityContext,
  type AiUsageMetrics,
} from "./types.ts";

export const MAX_AI_BUILDS_STORED = 500;
export const MAX_AI_USAGE_LOGS = 5000;

export class BuildManagerError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(
    message: string,
    status = 400,
    code = "BUILD_ERROR",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const activeBuildControllers = new Map<string, AbortController>();

export interface CreatorBuildQuota {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  maxCoursesPerBuild: number;
  maxLessonsPerBuild: number;
  maxQuizzesPerBuild: number;
  maxStepsPerBuild: number;
}

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function getCreatorBuildQuota(
  db: Database,
  userEmail: string,
  limits: AiBuildLimits = getAiBuildLimits(),
  nowMs = Date.now(),
): CreatorBuildQuota {
  const email = userEmail.trim().toLowerCase();
  const today = utcDayKey(nowMs);
  const usedToday = (db.aiBuilds ?? []).filter(
    (b) =>
      b.userEmail.toLowerCase() === email && b.createdAt.slice(0, 10) === today,
  ).length;
  return {
    dailyLimit: limits.dailyBuildsPerCreator,
    usedToday,
    remainingToday: Math.max(0, limits.dailyBuildsPerCreator - usedToday),
    maxCoursesPerBuild: limits.maxCoursesPerBuild,
    maxLessonsPerBuild: limits.maxLessonsPerBuild,
    maxQuizzesPerBuild: limits.maxQuizzesPerBuild,
    maxStepsPerBuild: limits.maxStepsPerBuild,
  };
}

export function recordAiUsage(
  db: Database,
  entry: Omit<AiUsageLogEntry, "id" | "timestamp"> & { timestamp?: string },
): AiUsageLogEntry {
  db.aiUsageLogs ??= [];
  const saved: AiUsageLogEntry = {
    id: `aiu_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    buildId: entry.buildId,
    userEmail: entry.userEmail.trim().toLowerCase(),
    provider: entry.provider,
    model: entry.model,
    phase: entry.phase,
    inputChars: entry.inputChars,
    outputChars: entry.outputChars,
    ...(typeof entry.inputTokens === "number"
      ? { inputTokens: entry.inputTokens }
      : {}),
    ...(typeof entry.outputTokens === "number"
      ? { outputTokens: entry.outputTokens }
      : {}),
    ...(typeof entry.totalTokens === "number"
      ? { totalTokens: entry.totalTokens }
      : {}),
    latencyMs: entry.latencyMs,
    status: entry.status,
    ...(entry.errorCode ? { errorCode: entry.errorCode } : {}),
  };
  db.aiUsageLogs.unshift(saved);
  if (db.aiUsageLogs.length > MAX_AI_USAGE_LOGS) {
    db.aiUsageLogs.length = MAX_AI_USAGE_LOGS;
  }
  return saved;
}

export function listAiUsageLogs(
  db: Database,
  params: { limit?: number; offset?: number } = {},
): {
  entries: AiUsageLogEntry[];
  total: number;
  summary: {
    totalCalls: number;
    totalInputChars: number;
    totalOutputChars: number;
    totalTokens: number;
  };
} {
  const all = db.aiUsageLogs ?? [];
  const limit = Math.max(1, Math.min(200, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);
  let totalInputChars = 0;
  let totalOutputChars = 0;
  let totalTokens = 0;
  for (const e of all) {
    totalInputChars += e.inputChars || 0;
    totalOutputChars += e.outputChars || 0;
    totalTokens += e.totalTokens || 0;
  }
  return {
    entries: all.slice(offset, offset + limit),
    total: all.length,
    summary: {
      totalCalls: all.length,
      totalInputChars,
      totalOutputChars,
      totalTokens,
    },
  };
}

export function buildUniversityContextForCreator(
  db: Database,
  params: {
    universityId: string;
    courseId?: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
  },
): AiUniversityContext {
  const email = params.actorEmail.trim().toLowerCase();
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    throw new BuildManagerError("University not found.", 404, "NOT_FOUND");
  }
  const view = universityView(
    uni,
    email,
    canPublishUniversity(db, uni.ownerEmail),
  );
  if (!view?.editor && !params.actorIsAdmin) {
    throw new BuildManagerError(
      "You need editor access to build inside this university.",
      403,
      "FORBIDDEN",
    );
  }

  const hasChildStudents =
    uni.defaultStudentsAreChildren === true ||
    Object.values(db.students ?? {}).some(
      (s) => s.universityId === uni.id && s.isChildAccount !== false,
    ) ||
    uni.courses.some((c) => courseHasChildStudentAccounts(db, uni, c));

  const blockedWordsSet = new Set<string>();
  const courses = uni.courses.map((course) => {
    for (const w of course.discussionSettings?.blockedWords ?? []) {
      if (w.trim()) blockedWordsSet.add(w.trim());
    }
    const courseQuizzes = (db.quizzes ?? [])
      .filter((q) => q.universityId === uni.id && q.courseId === course.id)
      .map((q) => ({
        id: q.id,
        ...(q.itemId ? { itemId: q.itemId } : {}),
        title: q.title,
        ...(q.instructions ? { instructions: q.instructions } : {}),
        questions: q.questions.map((question) => ({
          id: question.id,
          type: question.type,
          prompt: question.prompt,
          ...(question.options ? { options: question.options } : {}),
          ...(question.explanation ? { explanation: question.explanation } : {}),
        })),
      }));

    return {
      id: course.id,
      title: course.title,
      department: course.department,
      ...(course.language ? { language: course.language } : {}),
      ...(course.description ? { description: course.description } : {}),
      ...(course.discussionSettings?.blockedWords?.length
        ? { blockedWords: [...course.discussionSettings.blockedWords] }
        : {}),
      existingTranslationLanguages: Object.keys(course.translations ?? {}),
      items: course.items.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        ...(item.notes ? { notes: item.notes.slice(0, 3000) } : {}),
        ...(item.transcript
          ? { transcript: item.transcript.slice(0, 3000) }
          : {}),
      })),
      quizzes: courseQuizzes,
    };
  });

  return {
    universityId: uni.id,
    name: uni.name,
    motto: uni.motto,
    manifesto: uni.manifesto,
    isChildrenUniversity: hasChildStudents,
    blockedWords: [...blockedWordsSet],
    ...(params.courseId ? { selectedCourseId: params.courseId } : {}),
    courses,
  };
}

export function sanitizeBuildForClient(build: AiBuildRecord): AiBuildRecord {
  return {
    ...build,
    attachments: build.attachments.map((a) => ({
      id: a.id,
      name: a.name,
      mimeType: a.mimeType,
      size: a.size,
      ...(a.textExcerpt ? { textExcerpt: a.textExcerpt } : {}),
    })),
  };
}

export function listBuildsForUser(
  db: Database,
  userEmail: string,
  universityId?: string,
): AiBuildRecord[] {
  const email = userEmail.trim().toLowerCase();
  return (db.aiBuilds ?? [])
    .filter((b) => {
      if (b.userEmail.toLowerCase() !== email) return false;
      if (universityId) {
        const matchesTarget = b.targetUniversityId === universityId;
        const createdThisUni = b.createdResources.some(
          (r) => r.type === "university" && r.id === universityId,
        );
        return matchesTarget || createdThisUni;
      }
      return true;
    })
    .slice(0, 20)
    .map(sanitizeBuildForClient);
}

export async function createPlannedBuild(
  db: Database,
  params: {
    userEmail: string;
    userName: string;
    prompt: string;
    preferredLanguage?: string;
    universityId?: string;
    courseId?: string;
    files?: { name: string; mimeType: string; bytes: Buffer }[];
    adapter: AiProviderAdapter;
    limits?: AiBuildLimits;
    nowMs?: number;
  },
): Promise<{ build: AiBuildRecord; quota: CreatorBuildQuota }> {
  const email = params.userEmail.trim().toLowerCase();
  if (!email) {
    throw new BuildManagerError("Sign in first.", 401, "UNAUTHORIZED");
  }
  const builderPass = getPassStatus(db, email, "builder", params.nowMs);
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const prompt = params.prompt.trim();
  if (prompt.length < 4 || prompt.length > 4000) {
    throw new BuildManagerError(
      "Describe what you want to build (between 4 and 4000 characters).",
      400,
      "VALIDATION_ERROR",
    );
  }

  const limits = params.limits ?? getAiBuildLimits();
  const nowMs = params.nowMs ?? Date.now();
  const quotaBefore = getCreatorBuildQuota(db, email, limits, nowMs);
  if (quotaBefore.remainingToday <= 0) {
    throw new BuildManagerError(
      `You have reached your daily limit of ${quotaBefore.dailyLimit} builds today. Try again tomorrow.`,
      429,
      "DAILY_BUILD_LIMIT_REACHED",
      {
        dailyLimit: quotaBefore.dailyLimit,
        usedToday: quotaBefore.usedToday,
        remainingToday: 0,
      },
    );
  }

  const universityContext = params.universityId
    ? buildUniversityContextForCreator(db, {
        universityId: params.universityId,
        courseId: params.courseId,
        actorEmail: email,
      })
    : undefined;

  const buildId = `bld_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  let parsedAttachments: ReturnType<typeof saveBuildAttachments> = [];
  try {
    if (params.files && params.files.length > 0) {
      parsedAttachments = saveBuildAttachments(buildId, params.files);
    }
  } catch (err) {
    cleanupBuildAttachments(buildId);
    throw new BuildManagerError(
      err instanceof Error ? err.message : "Could not read attached files.",
      400,
      "ATTACHMENT_ERROR",
    );
  }

  let planOut;
  try {
    planOut = await params.adapter.generatePlan({
      prompt,
      preferredLanguage: params.preferredLanguage,
      universityContext,
      attachments: parsedAttachments.map((p) => p.input),
      limits,
    });
  } catch (err) {
    cleanupBuildAttachments(buildId);
    recordAiUsage(db, {
      buildId,
      userEmail: email,
      provider: params.adapter.name,
      model: "unknown",
      phase: "plan",
      inputChars: prompt.length,
      outputChars: 0,
      latencyMs: 0,
      status: "error",
      errorCode: err instanceof AiProviderError ? err.code : "PLAN_ERROR",
    });
    writeDb(db);
    if (err instanceof AiProviderError) {
      throw new BuildManagerError(err.message, err.status, err.code);
    }
    throw new BuildManagerError(
      err instanceof Error ? err.message : "Could not generate a build plan.",
      502,
      "AI_PLAN_ERROR",
    );
  }

  recordAiUsage(db, {
    buildId,
    userEmail: email,
    provider: planOut.usage.provider,
    model: planOut.usage.model,
    phase: "plan",
    inputChars: planOut.usage.inputChars,
    outputChars: planOut.usage.outputChars,
    inputTokens: planOut.usage.inputTokens,
    outputTokens: planOut.usage.outputTokens,
    totalTokens: planOut.usage.totalTokens,
    latencyMs: planOut.usage.latencyMs,
    status: "ok",
  });

  const limitCheck = validatePlanAgainstLimits(planOut.plan, limits);
  if (!limitCheck.ok) {
    cleanupBuildAttachments(buildId);
    writeDb(db);
    throw new BuildManagerError(
      limitCheck.errors.join(" "),
      400,
      "BUILD_SIZE_LIMIT_EXCEEDED",
      {
        courseCount: limitCheck.courseCount,
        lessonCount: limitCheck.lessonCount,
        quizCount: limitCheck.quizCount,
        limits,
      },
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const buildName = `Build: ${planOut.plan.title}`.slice(0, 96);
  const isChildren =
    planOut.plan.isChildrenUniversity ||
    detectChildrenAudience(prompt, universityContext);

  const build: AiBuildRecord = {
    id: buildId,
    userEmail: email,
    userName: params.userName || "Creator",
    name: buildName,
    prompt,
    language: planOut.plan.language || params.preferredLanguage || "en",
    ...(params.universityId ? { targetUniversityId: params.universityId } : {}),
    ...(params.courseId ? { targetCourseId: params.courseId } : {}),
    isChildrenUniversity: isChildren,
    status: "planned",
    plan: {
      ...planOut.plan,
      isChildrenUniversity: isChildren,
    },
    planRevision: 1,
    revisionHistory: [],
    attachments: parsedAttachments.map((p) => p.meta),
    progress: {
      completedSteps: 0,
      totalSteps: estimatePlanStepCount(planOut.plan),
      currentStepLabel: "Waiting for your approval",
      events: [
        {
          timestamp: nowIso,
          label: "Plan ready for review",
          kind: "info",
        },
      ],
    },
    createdResources: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.aiBuilds ??= [];
  db.aiBuilds.unshift(build);
  if (db.aiBuilds.length > MAX_AI_BUILDS_STORED) {
    db.aiBuilds.length = MAX_AI_BUILDS_STORED;
  }
  writeDb(db);

  return {
    build: sanitizeBuildForClient(build),
    quota: getCreatorBuildQuota(db, email, limits, nowMs),
  };
}

export async function revisePlannedBuild(
  db: Database,
  params: {
    buildId: string;
    userEmail: string;
    feedback: string;
    adapter: AiProviderAdapter;
    limits?: AiBuildLimits;
    nowMs?: number;
  },
): Promise<AiBuildRecord> {
  const email = params.userEmail.trim().toLowerCase();
  const builderPass = getPassStatus(db, email, "builder", params.nowMs);
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const build = (db.aiBuilds ?? []).find((b) => b.id === params.buildId);
  if (!build) {
    throw new BuildManagerError("Build not found.", 404, "NOT_FOUND");
  }
  if (build.userEmail.toLowerCase() !== email) {
    throw new BuildManagerError(
      "You do not have permission to edit this build.",
      403,
      "FORBIDDEN",
    );
  }
  if (build.status !== "planned") {
    throw new BuildManagerError(
      "Only a pending plan can be revised before building starts.",
      409,
      "INVALID_BUILD_STATE",
    );
  }
  const feedback = params.feedback.trim();
  if (feedback.length < 2 || feedback.length > 2000) {
    throw new BuildManagerError(
      "Describe what you want changed in the plan (2 to 2000 characters).",
      400,
      "VALIDATION_ERROR",
    );
  }

  const limits = params.limits ?? getAiBuildLimits();
  const universityContext = build.targetUniversityId
    ? buildUniversityContextForCreator(db, {
        universityId: build.targetUniversityId,
        courseId: build.targetCourseId,
        actorEmail: email,
      })
    : undefined;
  const { inputs: attachmentInputs } = loadBuildAttachments(build.attachments);

  let revisedOut;
  try {
    revisedOut = await params.adapter.generatePlan({
      prompt: build.prompt,
      preferredLanguage: build.language,
      universityContext,
      attachments: attachmentInputs,
      previousPlan: build.plan,
      revisionFeedback: feedback,
      limits,
    });
  } catch (err) {
    recordAiUsage(db, {
      buildId: build.id,
      userEmail: email,
      provider: params.adapter.name,
      model: "unknown",
      phase: "revise",
      inputChars: feedback.length,
      outputChars: 0,
      latencyMs: 0,
      status: "error",
      errorCode: err instanceof AiProviderError ? err.code : "REVISE_ERROR",
    });
    writeDb(db);
    if (err instanceof AiProviderError) {
      throw new BuildManagerError(err.message, err.status, err.code);
    }
    throw new BuildManagerError(
      err instanceof Error ? err.message : "Could not revise the plan.",
      502,
      "AI_REVISE_ERROR",
    );
  }

  recordAiUsage(db, {
    buildId: build.id,
    userEmail: email,
    provider: revisedOut.usage.provider,
    model: revisedOut.usage.model,
    phase: "revise",
    inputChars: revisedOut.usage.inputChars,
    outputChars: revisedOut.usage.outputChars,
    inputTokens: revisedOut.usage.inputTokens,
    outputTokens: revisedOut.usage.outputTokens,
    totalTokens: revisedOut.usage.totalTokens,
    latencyMs: revisedOut.usage.latencyMs,
    status: "ok",
  });

  const limitCheck = validatePlanAgainstLimits(revisedOut.plan, limits);
  if (!limitCheck.ok) {
    writeDb(db);
    throw new BuildManagerError(
      limitCheck.errors.join(" "),
      400,
      "BUILD_SIZE_LIMIT_EXCEEDED",
      {
        courseCount: limitCheck.courseCount,
        lessonCount: limitCheck.lessonCount,
        quizCount: limitCheck.quizCount,
        limits,
      },
    );
  }

  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  const isChildren =
    revisedOut.plan.isChildrenUniversity ||
    build.isChildrenUniversity ||
    detectChildrenAudience(`${build.prompt}\n${feedback}`, universityContext);

  build.plan = {
    ...revisedOut.plan,
    isChildrenUniversity: isChildren,
  };
  build.isChildrenUniversity = isChildren;
  build.name = `Build: ${revisedOut.plan.title}`.slice(0, 96);
  build.language = revisedOut.plan.language || build.language;
  build.planRevision += 1;
  build.revisionHistory.push(feedback);
  build.progress.totalSteps = estimatePlanStepCount(build.plan);
  build.progress.events.push({
    timestamp: nowIso,
    label: `Plan updated (revision ${build.planRevision})`,
    kind: "info",
  });
  build.updatedAt = nowIso;
  writeDb(db);

  return sanitizeBuildForClient(build);
}

/**
 * Mints a short-lived `content:write`-only build token, runs the agent strictly
 * through `/api/v1/`, streams live progress, and ALWAYS revokes the build token
 * in `finally` when the build ends (whether completed, stopped, or failed).
 */
export async function executeApprovedBuild(params: {
  buildId: string;
  userEmail: string;
  adapter: AiProviderAdapter;
  apiTransport: AgentApiTransport;
  limits?: AiBuildLimits;
  onProgress?: (build: AiBuildRecord) => void;
}): Promise<AiBuildRecord> {
  const email = params.userEmail.trim().toLowerCase();
  const limits = params.limits ?? getAiBuildLimits();

  const initialDb = readDb();
  const builderPass = getPassStatus(initialDb, email, "builder");
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const initialBuild = (initialDb.aiBuilds ?? []).find(
    (b) => b.id === params.buildId,
  );
  if (!initialBuild) {
    throw new BuildManagerError("Build not found.", 404, "NOT_FOUND");
  }
  if (initialBuild.userEmail.toLowerCase() !== email) {
    throw new BuildManagerError(
      "You do not have permission to run this build.",
      403,
      "FORBIDDEN",
    );
  }
  if (initialBuild.status !== "planned") {
    throw new BuildManagerError(
      `This build cannot be started because its status is "${initialBuild.status}".`,
      409,
      "INVALID_BUILD_STATE",
    );
  }

  const limitCheck = validatePlanAgainstLimits(initialBuild.plan, limits);
  if (!limitCheck.ok) {
    throw new BuildManagerError(
      limitCheck.errors.join(" "),
      400,
      "BUILD_SIZE_LIMIT_EXCEEDED",
    );
  }

  const universityContext = initialBuild.targetUniversityId
    ? buildUniversityContextForCreator(initialDb, {
        universityId: initialBuild.targetUniversityId,
        courseId: initialBuild.targetCourseId,
        actorEmail: email,
      })
    : undefined;

  const { inputs: attachmentInputs, buffers: attachmentBuffers } =
    loadBuildAttachments(initialBuild.attachments);

  // Mint short-lived content:write-only token named after the build
  const { rawToken, token: tokenSummary } = createBuildApiToken(initialDb, {
    userEmail: email,
    buildId: initialBuild.id,
    buildName: initialBuild.name,
  });

  const nowIso = new Date().toISOString();
  initialBuild.status = "running";
  initialBuild.tokenId = tokenSummary.id;
  initialBuild.stopRequested = false;
  initialBuild.progress.currentStepLabel = "Starting build…";
  initialBuild.progress.events.push({
    timestamp: nowIso,
    label: "Plan approved — starting draft build",
    kind: "info",
  });
  initialBuild.updatedAt = nowIso;
  writeDb(initialDb);
  params.onProgress?.(sanitizeBuildForClient(initialBuild));

  const buildId = initialBuild.id;
  const controller = new AbortController();
  activeBuildControllers.set(buildId, controller);

  function persistProgress(update: RunnerProgressUpdate) {
    const freshDb = readDb();
    const rec = (freshDb.aiBuilds ?? []).find((b) => b.id === buildId);
    if (!rec) return;
    rec.progress.completedSteps = update.completedSteps;
    rec.progress.totalSteps = update.totalSteps;
    rec.progress.currentStepLabel = update.currentStepLabel;
    // Avoid duplicating exact consecutive step event
    const lastEvt = rec.progress.events[rec.progress.events.length - 1];
    if (
      !lastEvt ||
      lastEvt.label !== update.event.label ||
      lastEvt.kind !== update.event.kind ||
      lastEvt.detail !== update.event.detail
    ) {
      rec.progress.events.push(update.event);
      if (rec.progress.events.length > 200) {
        rec.progress.events = rec.progress.events.slice(-200);
      }
    }
    rec.createdResources = update.createdResources;
    rec.updatedAt = new Date().toISOString();
    writeDb(freshDb);
    params.onProgress?.(sanitizeBuildForClient(rec));
  }

  function persistUsage(
    usage: AiUsageMetrics,
    status: "ok" | "error",
    errorCode?: string,
  ) {
    const freshDb = readDb();
    recordAiUsage(freshDb, {
      buildId,
      userEmail: email,
      provider: usage.provider,
      model: usage.model,
      phase: "step",
      inputChars: usage.inputChars,
      outputChars: usage.outputChars,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      latencyMs: usage.latencyMs,
      status,
      errorCode,
    });
    writeDb(freshDb);
  }

  function checkStopFlag(): boolean {
    if (controller.signal.aborted) return true;
    const freshDb = readDb();
    const rec = (freshDb.aiBuilds ?? []).find((b) => b.id === buildId);
    return Boolean(rec?.stopRequested);
  }

  try {
    const result = await runAgentBuild({
      buildId: initialBuild.id,
      prompt: initialBuild.prompt,
      plan: initialBuild.plan,
      universityContext,
      attachments: attachmentInputs,
      attachmentBuffers,
      adapter: params.adapter,
      apiTransport: params.apiTransport,
      buildToken: rawToken,
      limits,
      signal: controller.signal,
      shouldStop: checkStopFlag,
      onProgress: persistProgress,
      onUsage: persistUsage,
    });

    const finalDb = readDb();
    const finalRec = (finalDb.aiBuilds ?? []).find(
      (b) => b.id === initialBuild.id,
    );
    if (finalRec) {
      finalRec.status = result.status;
      finalRec.progress.completedSteps = result.completedSteps;
      finalRec.progress.totalSteps = result.totalSteps;
      finalRec.progress.currentStepLabel = result.currentStepLabel;
      finalRec.createdResources = result.createdResources;
      if (result.errorMessage) {
        finalRec.errorMessage = result.errorMessage;
      }
      finalRec.updatedAt = new Date().toISOString();
    }
    // Revoke token in the same atomic write
    try {
      revokeApiToken(finalDb, {
        tokenId: tokenSummary.id,
        actorEmail: email,
        actorIsAdmin: true,
      });
    } catch {
      // Already revoked
    }
    writeDb(finalDb);

    const sanitized = finalRec
      ? sanitizeBuildForClient(finalRec)
      : sanitizeBuildForClient(initialBuild);
    params.onProgress?.(sanitized);
    return sanitized;
  } catch (err) {
    const finalDb = readDb();
    const finalRec = (finalDb.aiBuilds ?? []).find(
      (b) => b.id === initialBuild.id,
    );
    const errMsg =
      err instanceof Error ? err.message : "Build failed unexpectedly.";
    if (finalRec) {
      finalRec.status = "failed";
      finalRec.errorMessage = errMsg;
      finalRec.progress.currentStepLabel = "Build failed";
      finalRec.updatedAt = new Date().toISOString();
    }
    try {
      revokeApiToken(finalDb, {
        tokenId: tokenSummary.id,
        actorEmail: email,
        actorIsAdmin: true,
      });
    } catch {
      // Already revoked
    }
    writeDb(finalDb);
    throw err;
  } finally {
    activeBuildControllers.delete(initialBuild.id);
    // Guarantee revocation even if an earlier error skipped the try/catch revocation
    try {
      const cleanupDb = readDb();
      const tok = (cleanupDb.apiTokens ?? []).find(
        (t) => t.id === tokenSummary.id,
      );
      if (tok && !tok.revokedAt) {
        revokeApiToken(cleanupDb, {
          tokenId: tokenSummary.id,
          actorEmail: email,
          actorIsAdmin: true,
        });
        writeDb(cleanupDb);
      }
    } catch {
      // Best-effort safety net
    }
    cleanupBuildAttachments(initialBuild.id);
  }
}

export function requestStopBuild(
  db: Database,
  params: { buildId: string; userEmail: string; nowMs?: number },
): AiBuildRecord {
  const email = params.userEmail.trim().toLowerCase();
  const builderPass = getPassStatus(db, email, "builder", params.nowMs);
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const build = (db.aiBuilds ?? []).find((b) => b.id === params.buildId);
  if (!build) {
    throw new BuildManagerError("Build not found.", 404, "NOT_FOUND");
  }
  if (build.userEmail.toLowerCase() !== email) {
    throw new BuildManagerError(
      "You do not have permission to stop this build.",
      403,
      "FORBIDDEN",
    );
  }
  build.stopRequested = true;
  if (build.status === "running") {
    build.progress.currentStepLabel = "Stopping build…";
    build.progress.events.push({
      timestamp: new Date().toISOString(),
      label: "Stop requested by creator",
      kind: "info",
    });
  }
  build.updatedAt = new Date().toISOString();
  writeDb(db);

  const controller = activeBuildControllers.get(build.id);
  if (controller && !controller.signal.aborted) {
    controller.abort();
  }

  return sanitizeBuildForClient(build);
}

export interface DiscardBuildResult {
  build: AiBuildRecord;
  removedCount: number;
  removed: { type: string; id: string; label: string }[];
}

/**
 * Removes everything created by this specific build (and nothing else),
 * in safe reverse dependency order, revoking any lingering token and cleaning
 * up temporary attachments.
 */
export function discardBuild(
  db: Database,
  params: {
    buildId: string;
    userEmail: string;
    actorIsAdmin?: boolean;
    nowMs?: number;
  },
): DiscardBuildResult {
  const email = params.userEmail.trim().toLowerCase();
  const builderPass = getPassStatus(db, email, "builder", params.nowMs);
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const build = (db.aiBuilds ?? []).find((b) => b.id === params.buildId);
  if (!build) {
    throw new BuildManagerError("Build not found.", 404, "NOT_FOUND");
  }
  if (build.userEmail.toLowerCase() !== email && !params.actorIsAdmin) {
    throw new BuildManagerError(
      "You do not have permission to discard this build.",
      403,
      "FORBIDDEN",
    );
  }
  if (build.status === "running") {
    throw new BuildManagerError(
      "Stop the build before discarding it.",
      409,
      "BUILD_STILL_RUNNING",
    );
  }
  if (build.status === "discarded") {
    return {
      build: sanitizeBuildForClient(build),
      removedCount: 0,
      removed: [],
    };
  }

  // Revoke token if somehow still active
  if (build.tokenId) {
    try {
      revokeApiToken(db, {
        tokenId: build.tokenId,
        actorEmail: email,
        actorIsAdmin: true,
      });
    } catch {
      // ignore if already revoked or missing
    }
  }

  const removed: { type: string; id: string; label: string }[] = [];
  const createdUniIds = new Set(
    build.createdResources
      .filter((r) => r.type === "university")
      .map((r) => r.id),
  );
  const createdCourseIds = new Set(
    build.createdResources
      .filter((r) => r.type === "course")
      .map((r) => r.id),
  );

  // 1. Remove newly created translations on pre-existing courses
  for (const r of build.createdResources.filter(
    (x) => x.type === "translation" && !x.existedBefore,
  )) {
    if (
      r.universityId &&
      r.courseId &&
      r.language &&
      !createdUniIds.has(r.universityId) &&
      !createdCourseIds.has(r.courseId)
    ) {
      const uni = db.universities.find((u) => u.id === r.universityId);
      if (uni) {
        try {
          changeUniversity(
            uni,
            email,
            {
              action: "removeTranslation",
              courseId: r.courseId,
              language: r.language,
            },
            {
              ownerApproved: canPublishUniversity(db, uni.ownerEmail),
              actorApproved: isApprovedCreator(db, email),
            },
          );
          removed.push({ type: r.type, id: r.id, label: r.label });
        } catch {
          // Already gone
        }
      }
    }
  }

  // 2. Remove created learning paths
  for (const r of build.createdResources.filter(
    (x) => x.type === "learningPath",
  )) {
    const before = db.goals.length;
    db.goals = db.goals.filter((g) => g.id !== r.id);
    if (db.goals.length < before) {
      removed.push({ type: r.type, id: r.id, label: r.label });
    }
  }

  // 3. Remove created quizzes (if their parent course/university wasn't created in this build)
  for (const r of build.createdResources.filter((x) => x.type === "quiz")) {
    if (
      (r.universityId && createdUniIds.has(r.universityId)) ||
      (r.courseId && createdCourseIds.has(r.courseId))
    ) {
      removed.push({ type: r.type, id: r.id, label: r.label });
      continue;
    }
    try {
      deleteQuiz(db, {
        quizId: r.id,
        actorEmail: email,
        actorIsAdmin: params.actorIsAdmin,
      });
      removed.push({ type: r.type, id: r.id, label: r.label });
    } catch {
      // Already gone
    }
  }

  // 4. Remove created items on pre-existing courses
  for (const r of build.createdResources.filter((x) => x.type === "item")) {
    if (
      (r.universityId && createdUniIds.has(r.universityId)) ||
      (r.courseId && createdCourseIds.has(r.courseId))
    ) {
      removed.push({ type: r.type, id: r.id, label: r.label });
      continue;
    }
    if (r.universityId && r.courseId) {
      const uni = db.universities.find((u) => u.id === r.universityId);
      if (uni) {
        try {
          changeUniversity(
            uni,
            email,
            { action: "removeItem", courseId: r.courseId, itemId: r.id },
            {
              ownerApproved: canPublishUniversity(db, uni.ownerEmail),
              actorApproved: isApprovedCreator(db, email),
            },
          );
          removed.push({ type: r.type, id: r.id, label: r.label });
        } catch {
          // Already gone
        }
      }
    }
  }

  // 5. Remove created courses on pre-existing universities
  for (const r of build.createdResources.filter((x) => x.type === "course")) {
    if (r.universityId && createdUniIds.has(r.universityId)) {
      removed.push({ type: r.type, id: r.id, label: r.label });
      continue;
    }
    if (r.universityId) {
      try {
        deleteCourseFromUniversity(db, {
          universityId: r.universityId,
          courseId: r.id,
          actorEmail: email,
          actorIsAdmin: params.actorIsAdmin,
        });
        removed.push({ type: r.type, id: r.id, label: r.label });
      } catch {
        // Already gone
      }
    }
  }

  // 6. Remove created universities (cascades their courses, quizzes, paths, uploads)
  for (const r of build.createdResources.filter(
    (x) => x.type === "university",
  )) {
    try {
      deleteUniversityById(db, {
        universityId: r.id,
        actorEmail: email,
        actorIsAdmin: params.actorIsAdmin,
      });
      removed.push({ type: r.type, id: r.id, label: r.label });
    } catch {
      // Already gone
    }
  }

  // 7. Remove created upload files from disk and db.uploads
  const uploadDir = getUploadDir();
  for (const r of build.createdResources.filter((x) => x.type === "upload")) {
    if (db.uploads?.[r.id]) {
      delete db.uploads[r.id];
    }
    const filePath = path.join(uploadDir, r.id);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore fs race
      }
    }
    removed.push({ type: r.type, id: r.id, label: r.label });
  }

  cleanupBuildAttachments(build.id);

  const nowIso = new Date().toISOString();
  build.status = "discarded";
  build.discardedAt = nowIso;
  build.progress.currentStepLabel = "Build discarded";
  build.progress.events.push({
    timestamp: nowIso,
    label: "Build discarded — all draft items removed",
    kind: "info",
  });
  build.updatedAt = nowIso;
  writeDb(db);

  return {
    build: sanitizeBuildForClient(build),
    removedCount: removed.length,
    removed,
  };
}

export function markBuildPublished(
  db: Database,
  params: { buildId: string; userEmail: string; nowMs?: number },
): AiBuildRecord {
  const email = params.userEmail.trim().toLowerCase();
  const builderPass = getPassStatus(db, email, "builder", params.nowMs);
  if (!builderPass.active) {
    throw new BuildManagerError(
      builderPass.reason === "expired"
        ? "Your Builder Pass has ended. Renew your Builder Pass before using Prompt to Build."
        : "Activate a Builder Pass before using Prompt to Build.",
      403,
      "BUILDER_PASS_REQUIRED",
    );
  }
  const build = (db.aiBuilds ?? []).find((b) => b.id === params.buildId);
  if (!build) {
    throw new BuildManagerError("Build not found.", 404, "NOT_FOUND");
  }
  if (build.userEmail.toLowerCase() !== email) {
    throw new BuildManagerError("Forbidden.", 403, "FORBIDDEN");
  }
  const nowIso = new Date().toISOString();
  build.publishedAt = nowIso;
  build.updatedAt = nowIso;
  writeDb(db);
  return sanitizeBuildForClient(build);
}
