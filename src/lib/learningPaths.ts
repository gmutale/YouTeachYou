import {
  type AvailablePathCourse,
  computeStepStatuses,
  hasPrerequisiteCycle,
  type LearningPathView,
  type PathStepStatus,
  resolveTranslatedField,
} from "./learningPathsShared.ts";
import { hasMutualProgressConsent } from "./students.ts";
import { getCreditedTeachBacksForLearningPath } from "./teachBacks.ts";
import type {
  CourseModule,
  Database,
  Goal,
  GoalTranslation,
  LearningPathCourseStep,
  University,
} from "./types.ts";
import {
  catalogue,
  learnerCompletedItemIds,
  universityView,
} from "./universities.ts";
import { canPublishUniversity, viewGoal } from "./vetting.ts";

export class LearningPathError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface PathCourseInput {
  id?: string;
  universityId: string;
  courseId: string;
  prerequisiteStepIds?: string[];
  note?: string;
}

export interface TeacherLearnerPathStepProgress {
  stepId: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  progressShared: boolean;
  completedCount: number | null;
  totalCount: number | null;
  status: PathStepStatus | "private";
}

export interface TeacherLearnerPathProgress {
  goalId: string;
  title: string;
  discipline: string;
  sharedCoursesCompleted: number;
  sharedCoursesTotal: number;
  steps: TeacherLearnerPathStepProgress[];
}

function makeStepId(): string {
  return `step-${crypto.randomUUID().slice(0, 8)}`;
}

function extractCourseTranslations(
  course: CourseModule,
): Record<string, GoalTranslation> | undefined {
  if (!course.translations) return undefined;
  const out: Record<string, GoalTranslation> = {};
  for (const [lang, tr] of Object.entries(course.translations)) {
    if (tr.title || tr.description) {
      out[lang] = {
        ...(tr.title ? { title: tr.title } : {}),
        ...(tr.description ? { description: tr.description } : {}),
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeGoalTranslations(
  raw: unknown,
): Record<string, GoalTranslation> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, GoalTranslation> = {};
  for (const [lang, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanLang = lang.trim().slice(0, 40);
    if (!cleanLang || !val || typeof val !== "object" || Array.isArray(val)) {
      continue;
    }
    const obj = val as Record<string, unknown>;
    const title =
      typeof obj.title === "string" ? obj.title.trim().slice(0, 200) : "";
    const description =
      typeof obj.description === "string"
        ? obj.description.trim().slice(0, 1000)
        : "";
    if (title || description) {
      out[cleanLang] = {
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function computeCourseProgress(
  uni: University,
  course: CourseModule,
  learnerEmail: string,
): { completedCount: number; totalCount: number; isCompleted: boolean } {
  const totalCount = course.items.length;
  if (!learnerEmail) {
    return { completedCount: 0, totalCount, isCompleted: false };
  }
  const doneSet = new Set(learnerCompletedItemIds(uni, learnerEmail));
  const completedCount = course.items.filter((item) =>
    doneSet.has(item.id),
  ).length;
  const isCompleted = totalCount > 0 && completedCount >= totalCount;
  return { completedCount, totalCount, isCompleted };
}

export function canUserSeeCourse(
  db: Database,
  universityId: string,
  courseId: string,
  viewerEmail: string,
  now: Date | number = Date.now(),
): { uni: University; course: CourseModule } | null {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) return null;
  const view = universityView(
    uni,
    viewerEmail,
    canPublishUniversity(db, uni.ownerEmail),
    now,
  );
  if (!view) return null;
  const visibleCourse = view.courses.find((c) => c.id === courseId);
  if (!visibleCourse) return null;
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!rawCourse) return null;
  return { uni, course: rawCourse };
}

export function canEditUniversitySuggestedPaths(
  db: Database,
  universityId: string,
  actorEmail: string,
  actorIsAdmin = false,
  now: Date | number = Date.now(),
): boolean {
  if (!actorEmail) return false;
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) return false;
  if (actorIsAdmin) return true;
  const view = universityView(
    uni,
    actorEmail,
    canPublishUniversity(db, uni.ownerEmail),
    now,
  );
  return Boolean(view?.editor);
}

export function validateAndBuildPathSteps(
  db: Database,
  inputs: PathCourseInput[],
  actorEmail: string,
  now: Date | number = Date.now(),
): LearningPathCourseStep[] {
  if (inputs.length > 50) {
    throw new LearningPathError(
      "A learning path can contain up to 50 courses.",
      400,
    );
  }

  const seenIds = new Set<string>();
  const steps: LearningPathCourseStep[] = inputs.map((raw) => {
    const universityId = String(raw.universityId ?? "").trim();
    const courseId = String(raw.courseId ?? "").trim();
    if (!universityId || !courseId) {
      throw new LearningPathError(
        "Choose a university and course for each step.",
        400,
      );
    }
    const visible = canUserSeeCourse(db, universityId, courseId, actorEmail, now);
    if (!visible) {
      throw new LearningPathError(
        "One of the selected courses is unavailable or hidden from your account.",
        403,
      );
    }

    let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : makeStepId();
    if (seenIds.has(id)) {
      id = makeStepId();
    }
    seenIds.add(id);

    const note =
      typeof raw.note === "string" && raw.note.trim()
        ? raw.note.trim().slice(0, 300)
        : undefined;

    const prereqs = Array.isArray(raw.prerequisiteStepIds)
      ? [
          ...new Set(
            raw.prerequisiteStepIds
              .map((p) => String(p).trim())
              .filter(Boolean),
          ),
        ]
      : [];

    return {
      id,
      universityId,
      courseId,
      ...(prereqs.length > 0 ? { prerequisiteStepIds: prereqs } : {}),
      ...(note ? { note } : {}),
    };
  });

  const validIdSet = new Set(steps.map((s) => s.id));
  for (const step of steps) {
    if (step.prerequisiteStepIds) {
      step.prerequisiteStepIds = step.prerequisiteStepIds.filter((pid) =>
        validIdSet.has(pid),
      );
      if (step.prerequisiteStepIds.length === 0) {
        delete step.prerequisiteStepIds;
      }
    }
  }

  if (hasPrerequisiteCycle(steps)) {
    throw new LearningPathError(
      "Prerequisites cannot form a loop.",
      400,
    );
  }

  return steps;
}

export function getAvailableCoursesForLearner(
  db: Database,
  viewerEmail: string,
  preferredLanguage?: string,
  now: Date | number = Date.now(),
): AvailablePathCourse[] {
  const visibleUnis = catalogue(
    db.universities,
    viewerEmail,
    (owner) => canPublishUniversity(db, owner),
    now,
  );

  const out: AvailablePathCourse[] = [];
  for (const uniView of visibleUnis) {
    const rawUni = db.universities.find((u) => u.id === uniView.id);
    if (!rawUni) continue;
    for (const cView of uniView.courses) {
      const rawCourse = rawUni.courses.find((c) => c.id === cView.id);
      if (!rawCourse) continue;
      const translations = extractCourseTranslations(rawCourse);
      const progress = computeCourseProgress(rawUni, rawCourse, viewerEmail);
      out.push({
        universityId: rawUni.id,
        universityName: rawUni.name,
        courseId: rawCourse.id,
        title: rawCourse.title,
        translatedTitle: resolveTranslatedField(
          rawCourse.title,
          translations,
          preferredLanguage,
          "title",
        ),
        department: rawCourse.department,
        language: rawCourse.language,
        translations,
        ...progress,
      });
    }
  }
  return out;
}

export function buildLearningPathView(
  db: Database,
  goal: Goal,
  viewerEmail: string,
  options: {
    preferredLanguage?: string;
    progressEmail?: string;
    now?: Date | number;
  } = {},
): LearningPathView {
  const now = options.now ?? Date.now();
  const preferredLanguage = options.preferredLanguage;
  const progressEmail =
    options.progressEmail !== undefined ? options.progressEmail : viewerEmail;

  const suggestedUni = goal.suggestedByUniversityId
    ? db.universities.find((u) => u.id === goal.suggestedByUniversityId)
    : undefined;

  const rawSteps = (goal.pathCourses ?? []).map((step, order) => {
    const visible = canUserSeeCourse(
      db,
      step.universityId,
      step.courseId,
      viewerEmail,
      now,
    );
    const uni = visible?.uni ?? db.universities.find((u) => u.id === step.universityId);
    const course = visible?.course;

    const courseTitle = course?.title ?? "Unavailable course";
    const courseTranslations = course
      ? extractCourseTranslations(course)
      : undefined;
    const translatedTitle = resolveTranslatedField(
      courseTitle,
      courseTranslations,
      preferredLanguage,
      "title",
    );
    const progress =
      uni && course
        ? computeCourseProgress(uni, course, progressEmail)
        : { completedCount: 0, totalCount: 0, isCompleted: false };
    const creditedTeachBacks =
      uni && course && progressEmail
        ? getCreditedTeachBacksForLearningPath(db, {
            universityId: step.universityId,
            courseId: step.courseId,
            learnerEmail: progressEmail,
            viewerEmail,
            now,
          })
        : [];

    return {
      id: step.id,
      order,
      universityId: step.universityId,
      universityName: uni?.name ?? "University",
      courseId: step.courseId,
      courseTitle,
      translatedTitle,
      courseDepartment: course?.department ?? "",
      courseLanguage: course?.language,
      courseTranslations,
      prerequisiteStepIds: step.prerequisiteStepIds ?? [],
      note: step.note,
      ...progress,
      // Prerequisites NEVER block opening a course; only missing/unlisted courses are unavailable
      available: Boolean(visible),
      href: `/university?id=${step.universityId}&course=${step.courseId}#${step.courseId}`,
      ...(creditedTeachBacks.length > 0 ? { creditedTeachBacks } : {}),
    };
  });

  const steps = computeStepStatuses(rawSteps);

  return {
    goalId: goal.id,
    ownerEmail: goal.ownerEmail,
    title: goal.title,
    translatedTitle: resolveTranslatedField(
      goal.title,
      goal.translations,
      preferredLanguage,
      "title",
    ),
    description: goal.description,
    translatedDescription: resolveTranslatedField(
      goal.description,
      goal.translations,
      preferredLanguage,
      "description",
    ),
    discipline: goal.discipline,
    scaffoldingLevel: goal.scaffoldingLevel,
    isPublic: goal.isPublic,
    suggestedByUniversityId: goal.suggestedByUniversityId,
    suggestedByUniversityName: suggestedUni?.name,
    copiedFromGoalId: goal.copiedFromGoalId,
    copiedFromUniversityName: goal.copiedFromUniversityName,
    translations: goal.translations,
    steps,
    completedCoursesCount: steps.filter((s) => s.isCompleted).length,
    totalCoursesCount: steps.length,
    nextStepIds: steps.filter((s) => s.status === "next").map((s) => s.id),
    createdAt: goal.createdAt,
    updatedAt: goal.updatedAt,
  };
}

export function canViewSuggestedPath(
  db: Database,
  goal: Goal,
  viewerEmail: string,
  now: Date | number = Date.now(),
): boolean {
  if (!goal.suggestedByUniversityId) return false;
  const uni = db.universities.find(
    (u) => u.id === goal.suggestedByUniversityId,
  );
  if (!uni) return false;
  const view = universityView(
    uni,
    viewerEmail,
    canPublishUniversity(db, uni.ownerEmail),
    now,
  );
  return Boolean(view && (view.editor || view.listed));
}

export function getVisibleSuggestedPaths(
  db: Database,
  viewerEmail: string,
  options: {
    universityId?: string;
    preferredLanguage?: string;
    now?: Date | number;
  } = {},
): LearningPathView[] {
  const now = options.now ?? Date.now();
  return db.goals
    .filter((g) => {
      if (!g.suggestedByUniversityId) return false;
      if (
        options.universityId &&
        g.suggestedByUniversityId !== options.universityId
      ) {
        return false;
      }
      return canViewSuggestedPath(db, g, viewerEmail, now);
    })
    .map((g) =>
      buildLearningPathView(db, g, viewerEmail, {
        preferredLanguage: options.preferredLanguage,
        now,
      }),
    );
}

export function createUniversitySuggestedPath(
  db: Database,
  params: {
    universityId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    title: string;
    description?: string;
    discipline?: string;
    pathCourses: PathCourseInput[];
    translations?: Record<string, GoalTranslation>;
    now?: Date | number;
  },
): Goal {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new LearningPathError("Sign in first.", 401);
  if (
    !canEditUniversitySuggestedPaths(
      db,
      params.universityId,
      actor,
      params.actorIsAdmin,
      params.now,
    )
  ) {
    throw new LearningPathError(
      "Only this university's owner or editors can publish suggested paths.",
      403,
    );
  }
  const cleanTitle = params.title.trim();
  if (!cleanTitle || cleanTitle.length > 200) {
    throw new LearningPathError(
      "Enter a path title up to 200 characters.",
      400,
    );
  }
  const steps = validateAndBuildPathSteps(
    db,
    params.pathCourses,
    actor,
    params.now,
  );
  if (steps.length === 0) {
    throw new LearningPathError(
      "Add at least one course to a suggested path.",
      400,
    );
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const goal: Goal = {
    id: `goal-${crypto.randomUUID().slice(0, 8)}`,
    ownerEmail: actor,
    title: cleanTitle,
    description:
      params.description?.trim().slice(0, 1000) ||
      "Suggested learning path.",
    discipline: params.discipline?.trim().slice(0, 120) || "General studies",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: steps,
    suggestedByUniversityId: params.universityId,
    ...(sanitizeGoalTranslations(params.translations)
      ? { translations: sanitizeGoalTranslations(params.translations) }
      : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  db.goals.unshift(goal);
  return goal;
}

export function copyGoalOrSuggestedPath(
  db: Database,
  params: {
    sourceGoalId: string;
    learnerEmail: string;
    title?: string;
    now?: Date | number;
  },
): Goal {
  const learner = params.learnerEmail.trim().toLowerCase();
  if (!learner) throw new LearningPathError("Sign in first.", 401);

  const source = db.goals.find((g) => g.id === params.sourceGoalId);
  if (!source) {
    throw new LearningPathError("Path not found.", 404);
  }

  const now = params.now ?? Date.now();
  let allowed = false;
  let sourceUniName: string | undefined;

  if (source.suggestedByUniversityId) {
    allowed = canViewSuggestedPath(db, source, learner, now);
    sourceUniName = db.universities.find(
      (u) => u.id === source.suggestedByUniversityId,
    )?.name;
  } else {
    const viewed = viewGoal(db, source, learner, now);
    allowed = Boolean(viewed && !viewed.locked);
  }

  if (!allowed) {
    throw new LearningPathError(
      "You don't have access to copy this path.",
      403,
    );
  }

  // Deep-clone steps with fresh step IDs and remapped prerequisite links
  const idMap = new Map<string, string>();
  const sourceSteps = source.pathCourses ?? [];
  for (const step of sourceSteps) {
    idMap.set(step.id, makeStepId());
  }
  const clonedSteps: LearningPathCourseStep[] = sourceSteps.map((step) => {
    const newId = idMap.get(step.id) ?? makeStepId();
    const mappedPrereqs = (step.prerequisiteStepIds ?? [])
      .map((pid) => idMap.get(pid))
      .filter((pid): pid is string => Boolean(pid));
    return {
      id: newId,
      universityId: step.universityId,
      courseId: step.courseId,
      ...(mappedPrereqs.length > 0 ? { prerequisiteStepIds: mappedPrereqs } : {}),
      ...(step.note ? { note: step.note } : {}),
    };
  });

  const clonedMilestones = source.milestones.map((m) => ({
    id: `m-${crypto.randomUUID().slice(0, 8)}`,
    title: m.title,
    ...(m.guidance ? { guidance: m.guidance } : {}),
    completed: false,
  }));

  const nowIso = new Date(now).toISOString();
  const copy: Goal = {
    id: `goal-${crypto.randomUUID().slice(0, 8)}`,
    ownerEmail: learner,
    title: params.title?.trim().slice(0, 200) || source.title,
    description: source.description,
    discipline: source.discipline,
    scaffoldingLevel: source.scaffoldingLevel,
    isPublic: false,
    inspiredBy: source.id,
    copiedFromGoalId: source.id,
    ...(sourceUniName ? { copiedFromUniversityName: sourceUniName } : {}),
    ...(source.translations
      ? { translations: JSON.parse(JSON.stringify(source.translations)) }
      : {}),
    milestones: clonedMilestones,
    ...(clonedSteps.length > 0 ? { pathCourses: clonedSteps } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.goals.unshift(copy);
  return copy;
}

export function canEditGoalOrPath(
  db: Database,
  goal: Goal,
  actorEmail: string,
  actorIsAdmin = false,
  now: Date | number = Date.now(),
): boolean {
  const actor = actorEmail.trim().toLowerCase();
  if (!actor) return false;
  if (goal.suggestedByUniversityId) {
    return canEditUniversitySuggestedPaths(
      db,
      goal.suggestedByUniversityId,
      actor,
      actorIsAdmin,
      now,
    );
  }
  return goal.ownerEmail.toLowerCase() === actor;
}

export function applyPathMutationToGoal(
  db: Database,
  goal: Goal,
  actorEmail: string,
  patch: {
    title?: string;
    description?: string;
    discipline?: string;
    translations?: Record<string, GoalTranslation>;
    addPathCourse?: PathCourseInput;
    removePathCourseStepId?: string;
    movePathCourse?: { stepId: string; direction: "up" | "down" };
    reorderPathCourseIds?: string[];
    updatePathCourseStep?: {
      stepId: string;
      prerequisiteStepIds?: string[];
      note?: string;
    };
    setPathCourses?: PathCourseInput[];
    linkPathInOrder?: boolean;
  },
  now: Date | number = Date.now(),
): void {
  if (patch.title !== undefined) {
    const nextTitle = patch.title.trim();
    if (!nextTitle || nextTitle.length > 200) {
      throw new LearningPathError(
        "Enter a title up to 200 characters.",
        400,
      );
    }
    goal.title = nextTitle;
  }
  if (patch.description !== undefined) {
    goal.description = patch.description.trim().slice(0, 1000);
  }
  if (patch.discipline !== undefined) {
    goal.discipline = patch.discipline.trim().slice(0, 120) || "General studies";
  }
  if (patch.translations !== undefined) {
    goal.translations = sanitizeGoalTranslations(patch.translations);
  }

  if (patch.setPathCourses !== undefined) {
    goal.pathCourses = validateAndBuildPathSteps(
      db,
      patch.setPathCourses,
      actorEmail,
      now,
    );
  }

  if (patch.addPathCourse) {
    const existing = goal.pathCourses ?? [];
    const visible = canUserSeeCourse(
      db,
      patch.addPathCourse.universityId,
      patch.addPathCourse.courseId,
      actorEmail,
      now,
    );
    if (!visible) {
      throw new LearningPathError(
        "That course is unavailable or hidden from your account.",
        403,
      );
    }
    const existingIds = new Set(existing.map((s) => s.id));
    const prereqs = [
      ...new Set(
        (patch.addPathCourse.prerequisiteStepIds ?? []).filter((pid) =>
          existingIds.has(pid),
        ),
      ),
    ];
    const newStep: LearningPathCourseStep = {
      id: makeStepId(),
      universityId: patch.addPathCourse.universityId,
      courseId: patch.addPathCourse.courseId,
      ...(prereqs.length > 0 ? { prerequisiteStepIds: prereqs } : {}),
      ...(patch.addPathCourse.note?.trim()
        ? { note: patch.addPathCourse.note.trim().slice(0, 300) }
        : {}),
    };
    const nextSteps = [...existing, newStep];
    if (hasPrerequisiteCycle(nextSteps)) {
      throw new LearningPathError("Prerequisites cannot form a loop.", 400);
    }
    goal.pathCourses = nextSteps;
  }

  if (patch.removePathCourseStepId) {
    const existing = goal.pathCourses ?? [];
    const targetId = patch.removePathCourseStepId;
    goal.pathCourses = existing
      .filter((s) => s.id !== targetId)
      .map((s) => {
        if (!s.prerequisiteStepIds?.includes(targetId)) return s;
        const remaining = s.prerequisiteStepIds.filter((pid) => pid !== targetId);
        const next: LearningPathCourseStep = { ...s };
        if (remaining.length > 0) {
          next.prerequisiteStepIds = remaining;
        } else {
          delete next.prerequisiteStepIds;
        }
        return next;
      });
  }

  if (patch.movePathCourse) {
    const list = [...(goal.pathCourses ?? [])];
    const idx = list.findIndex((s) => s.id === patch.movePathCourse?.stepId);
    if (idx === -1) {
      throw new LearningPathError("Course step not found in path.", 404);
    }
    const delta = patch.movePathCourse.direction === "up" ? -1 : 1;
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      const [moved] = list.splice(idx, 1);
      list.splice(nextIdx, 0, moved);
      goal.pathCourses = list;
    }
  }

  if (patch.reorderPathCourseIds) {
    const existing = goal.pathCourses ?? [];
    const byId = new Map(existing.map((s) => [s.id, s]));
    const reordered: LearningPathCourseStep[] = [];
    const seen = new Set<string>();
    for (const id of patch.reorderPathCourseIds) {
      const step = byId.get(id);
      if (step && !seen.has(id)) {
        reordered.push(step);
        seen.add(id);
      }
    }
    for (const step of existing) {
      if (!seen.has(step.id)) {
        reordered.push(step);
      }
    }
    goal.pathCourses = reordered;
  }

  if (patch.updatePathCourseStep) {
    const list = (goal.pathCourses ?? []).map((s) => ({ ...s }));
    const target = list.find(
      (s) => s.id === patch.updatePathCourseStep?.stepId,
    );
    if (!target) {
      throw new LearningPathError("Course step not found in path.", 404);
    }
    const validIds = new Set(list.map((s) => s.id));
    if (patch.updatePathCourseStep.prerequisiteStepIds !== undefined) {
      const cleaned = [
        ...new Set(
          patch.updatePathCourseStep.prerequisiteStepIds.filter(
            (pid) => pid !== target.id && validIds.has(pid),
          ),
        ),
      ];
      if (cleaned.length > 0) {
        target.prerequisiteStepIds = cleaned;
      } else {
        delete target.prerequisiteStepIds;
      }
    }
    if (patch.updatePathCourseStep.note !== undefined) {
      const cleanNote = patch.updatePathCourseStep.note.trim().slice(0, 300);
      if (cleanNote) {
        target.note = cleanNote;
      } else {
        delete target.note;
      }
    }
    if (hasPrerequisiteCycle(list)) {
      throw new LearningPathError(
        "Prerequisites cannot form a loop.",
        400,
      );
    }
    goal.pathCourses = list;
  }

  if (patch.linkPathInOrder) {
    const list = (goal.pathCourses ?? []).map((s, idx, arr) => {
      const next: LearningPathCourseStep = { ...s };
      if (idx === 0) {
        delete next.prerequisiteStepIds;
      } else {
        next.prerequisiteStepIds = [arr[idx - 1].id];
      }
      return next;
    });
    goal.pathCourses = list;
  }

  goal.updatedAt = new Date(now).toISOString();
}

/**
 * Consent-gated teacher view of a learner's learning path progress.
 * Returns `null` unless BOTH teacher and learner agreed to mutual progress
 * sharing on `universityId`. Courses belonging to other universities without
 * mutual consent have their progress redacted (`progressShared: false`).
 */
export function getTeacherLearnerPathProgress(
  db: Database,
  params: {
    universityId: string;
    learnerEmail: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): TeacherLearnerPathProgress[] | null {
  const actor = params.actorEmail.trim().toLowerCase();
  const learner = params.learnerEmail.trim().toLowerCase();
  if (!actor || !learner) return null;

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) return null;

  const view = universityView(
    uni,
    actor,
    canPublishUniversity(db, uni.ownerEmail),
    params.now,
  );
  if (!view?.editor && !params.actorIsAdmin) {
    throw new LearningPathError("Forbidden", 403);
  }

  // Strictly require mutual consent before revealing ANY learning path data
  if (!hasMutualProgressConsent(uni, learner)) {
    return null;
  }

  const learnerPaths = db.goals.filter(
    (g) =>
      !g.suggestedByUniversityId &&
      g.ownerEmail.toLowerCase() === learner &&
      (g.pathCourses?.length ?? 0) > 0 &&
      g.pathCourses!.some((s) => s.universityId === params.universityId),
  );

  return learnerPaths.map((goal) => {
    const rawSteps = goal.pathCourses ?? [];
    const stepMeta = rawSteps.map((step) => {
      const stepUni = db.universities.find((u) => u.id === step.universityId);
      const stepCourse = stepUni?.courses.find((c) => c.id === step.courseId);
      const canSeeStepProgress = Boolean(
        stepUni &&
          (stepUni.id === params.universityId ||
            ((params.actorIsAdmin ||
              universityView(
                stepUni,
                actor,
                canPublishUniversity(db, stepUni.ownerEmail),
                params.now,
              )?.editor) &&
              hasMutualProgressConsent(stepUni, learner))),
      );

      if (!canSeeStepProgress || !stepUni || !stepCourse) {
        return {
          id: step.id,
          universityId: step.universityId,
          universityName: stepUni?.name ?? "Other university",
          courseId: step.courseId,
          courseTitle: stepCourse?.title ?? "Course",
          progressShared: false,
          completedCount: null as number | null,
          totalCount: null as number | null,
          isCompleted: false,
          prerequisiteStepIds: step.prerequisiteStepIds ?? [],
        };
      }

      const prog = computeCourseProgress(stepUni, stepCourse, learner);
      return {
        id: step.id,
        universityId: stepUni.id,
        universityName: stepUni.name,
        courseId: stepCourse.id,
        courseTitle: stepCourse.title,
        progressShared: true,
        completedCount: prog.completedCount,
        totalCount: prog.totalCount,
        isCompleted: prog.isCompleted,
        prerequisiteStepIds: step.prerequisiteStepIds ?? [],
      };
    });

    const computed = computeStepStatuses(stepMeta);
    const steps: TeacherLearnerPathStepProgress[] = computed.map((s) => ({
      stepId: s.id,
      universityId: s.universityId,
      universityName: s.universityName,
      courseId: s.courseId,
      courseTitle: s.courseTitle,
      progressShared: s.progressShared,
      completedCount: s.completedCount,
      totalCount: s.totalCount,
      status: s.progressShared ? s.status : "private",
    }));

    const sharedSteps = computed.filter((s) => s.progressShared);
    return {
      goalId: goal.id,
      title: goal.title,
      discipline: goal.discipline,
      sharedCoursesCompleted: sharedSteps.filter((s) => s.isCompleted).length,
      sharedCoursesTotal: sharedSteps.length,
      steps,
    };
  });
}
