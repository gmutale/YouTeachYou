import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";
import type {
  CreditedTeachBackRef,
  GoalTranslation,
  LearningPathCourseStep,
  OfflineLearningPath,
  OfflineLearningPathStep,
} from "./types.ts";

export type PathStepStatus = "done" | "next" | "waiting";

export interface ResolvedPathStep {
  id: string;
  order: number;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  translatedTitle: string;
  courseDepartment: string;
  courseLanguage?: string;
  courseTranslations?: Record<string, GoalTranslation>;
  prerequisiteStepIds: string[];
  unmetPrerequisiteStepIds: string[];
  note?: string;
  completedCount: number;
  totalCount: number;
  isCompleted: boolean;
  status: PathStepStatus;
  isPrimaryNext: boolean;
  available: boolean;
  href: string;
  creditedTeachBacks?: CreditedTeachBackRef[];
}

export interface LearningPathView {
  goalId: string;
  ownerEmail: string;
  title: string;
  translatedTitle: string;
  description: string;
  translatedDescription: string;
  discipline: string;
  scaffoldingLevel: number;
  isPublic: boolean;
  suggestedByUniversityId?: string;
  suggestedByUniversityName?: string;
  copiedFromGoalId?: string;
  copiedFromUniversityName?: string;
  translations?: Record<string, GoalTranslation>;
  steps: ResolvedPathStep[];
  completedCoursesCount: number;
  totalCoursesCount: number;
  nextStepIds: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface AvailablePathCourse {
  universityId: string;
  universityName: string;
  courseId: string;
  title: string;
  translatedTitle: string;
  department: string;
  language?: string;
  translations?: Record<string, GoalTranslation>;
  completedCount: number;
  totalCount: number;
  isCompleted: boolean;
}

export interface MapLayoutNode {
  stepId: string;
  x: number;
  y: number;
  xPct: number;
  yPct: number;
  depth: number;
}

export interface MapLayoutEdge {
  id: string;
  from: "goal" | string;
  to: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  kind: "root" | "prereq";
  satisfied: boolean;
}

export interface LearningPathMapLayout {
  width: number;
  height: number;
  center: { x: number; y: number; xPct: number; yPct: number };
  nodes: MapLayoutNode[];
  edges: MapLayoutEdge[];
}

export function resolveTranslatedField(
  original: string,
  translations: Record<string, GoalTranslation> | undefined,
  preferredLanguage: string | undefined | null,
  field: "title" | "description" = "title",
): string {
  if (!preferredLanguage || preferredLanguage === "default" || !translations) {
    return original;
  }
  const entries = Object.entries(translations);
  if (entries.length === 0) return original;

  const exactDirect = translations[preferredLanguage]?.[field]?.trim();
  if (exactDirect) return exactDirect;

  const normalizedWanted = normalizeLanguageTag(preferredLanguage, "");
  const primaryWanted = normalizedWanted
    ? getPrimaryLanguageSubtag(normalizedWanted)
    : "";

  for (const [key, val] of entries) {
    const candidate = val?.[field]?.trim();
    if (!candidate) continue;
    const normalizedKey = normalizeLanguageTag(key, "");
    if (
      key.toLowerCase() === preferredLanguage.toLowerCase() ||
      (normalizedWanted &&
        normalizedKey &&
        normalizedKey.toLowerCase() === normalizedWanted.toLowerCase())
    ) {
      return candidate;
    }
  }

  if (primaryWanted) {
    for (const [key, val] of entries) {
      const candidate = val?.[field]?.trim();
      if (!candidate) continue;
      const normalizedKey = normalizeLanguageTag(key, "");
      const primaryKey = normalizedKey
        ? getPrimaryLanguageSubtag(normalizedKey)
        : key.toLowerCase();
      if (primaryKey === primaryWanted) {
        return candidate;
      }
    }
  }

  return original;
}

export function hasPrerequisiteCycle(
  steps: Array<Pick<LearningPathCourseStep, "id" | "prerequisiteStepIds">>,
): boolean {
  const stepIds = new Set(steps.map((s) => s.id));
  const prereqsById = new Map<string, string[]>();
  for (const step of steps) {
    const refs = (step.prerequisiteStepIds ?? []).filter((pid) =>
      stepIds.has(pid),
    );
    if (refs.includes(step.id)) return true;
    prereqsById.set(step.id, refs);
  }

  const state = new Map<string, 0 | 1 | 2>();
  function visit(id: string): boolean {
    const s = state.get(id) ?? 0;
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(id, 1);
    for (const next of prereqsById.get(id) ?? []) {
      if (visit(next)) return true;
    }
    state.set(id, 2);
    return false;
  }

  for (const step of steps) {
    if (visit(step.id)) return true;
  }
  return false;
}

export function computeStepStatuses<
  T extends {
    id: string;
    isCompleted: boolean;
    prerequisiteStepIds: string[];
  },
>(
  steps: T[],
): Array<
  T & {
    unmetPrerequisiteStepIds: string[];
    status: PathStepStatus;
    isPrimaryNext: boolean;
  }
> {
  const byId = new Map(steps.map((s) => [s.id, s]));
  let primaryAssigned = false;

  return steps.map((step) => {
    const validPrereqs = step.prerequisiteStepIds.filter(
      (pid) => pid !== step.id && byId.has(pid),
    );
    const unmet = validPrereqs.filter((pid) => !byId.get(pid)?.isCompleted);

    let status: PathStepStatus;
    if (step.isCompleted) {
      status = "done";
    } else if (unmet.length > 0) {
      status = "waiting";
    } else {
      status = "next";
    }

    let isPrimaryNext = false;
    if (status === "next" && !primaryAssigned) {
      isPrimaryNext = true;
      primaryAssigned = true;
    }

    return {
      ...step,
      prerequisiteStepIds: validPrereqs,
      unmetPrerequisiteStepIds: unmet,
      status,
      isPrimaryNext,
    };
  });
}

function computeDepths(steps: ResolvedPathStep[]): Map<string, number> {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const memo = new Map<string, number>();

  function depthOf(id: string, visiting = new Set<string>()): number {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 1;
    visiting.add(id);
    const step = byId.get(id);
    if (!step) return 1;
    const validPrereqs = step.prerequisiteStepIds.filter(
      (pid) => pid !== id && byId.has(pid),
    );
    if (validPrereqs.length === 0) {
      memo.set(id, 1);
      return 1;
    }
    const maxPrereq = Math.max(
      ...validPrereqs.map((pid) => depthOf(pid, new Set(visiting))),
    );
    const d = maxPrereq + 1;
    memo.set(id, d);
    return d;
  }

  for (const s of steps) {
    depthOf(s.id);
  }
  return memo;
}

/**
 * Computes a clean radial map layout with the goal in the centre and courses
 * branching outward along their advisory prerequisite links.
 */
export function computeLearningPathMapLayout(
  steps: ResolvedPathStep[],
): LearningPathMapLayout {
  const count = steps.length;
  const depths = computeDepths(steps);
  const maxDepth =
    count > 0 ? Math.max(...Array.from(depths.values())) : 1;

  const isSingleChain =
    count > 1 &&
    Array.from({ length: maxDepth }, (_, i) => i + 1).every(
      (d) => steps.filter((s) => depths.get(s.id) === d).length <= 1,
    );

  const width = count >= 7 || maxDepth >= 4 ? 920 : 820;
  const height =
    count >= 7 ? 640 : maxDepth >= 3 && !isSingleChain ? 600 : 520;
  const cx = width / 2;
  const cy = height / 2;

  const posById = new Map<string, { x: number; y: number; depth: number; angle: number }>();

  if (count === 1) {
    const only = steps[0];
    posById.set(only.id, {
      x: cx + 220,
      y: cy,
      depth: 1,
      angle: 0,
    });
  } else if (isSingleChain) {
    // Graceful radial spiral around the central goal so linear chains stay compact and legible
    const ordered = [...steps].sort(
      (a, b) => (depths.get(a.id) ?? 1) - (depths.get(b.id) ?? 1),
    );
    const startAngle = -Math.PI * 0.78;
    const totalSpan = Math.min(Math.PI * 1.65, Math.PI * 0.45 * (count - 1) + Math.PI * 0.3);
    const rxBase = Math.min(width * 0.31, 265);
    const ryBase = Math.min(height * 0.33, 180);
    ordered.forEach((step, idx) => {
      const frac = count === 1 ? 0 : idx / (count - 1);
      const angle = startAngle + frac * totalSpan;
      const expand = 0.86 + frac * 0.22;
      posById.set(step.id, {
        x: cx + Math.cos(angle) * rxBase * expand,
        y: cy + Math.sin(angle) * ryBase * expand,
        depth: depths.get(step.id) ?? idx + 1,
        angle,
      });
    });
  } else if (count > 0) {
    const byDepth = new Map<number, ResolvedPathStep[]>();
    for (const s of steps) {
      const d = depths.get(s.id) ?? 1;
      const list = byDepth.get(d) ?? [];
      list.push(s);
      byDepth.set(d, list);
    }

    const roots = byDepth.get(1) ?? [];
    const rootCount = Math.max(roots.length, 1);
    const baseRx = maxDepth === 1 ? Math.min(width * 0.34, 285) : Math.min(width * 0.22, 195);
    const baseRy = maxDepth === 1 ? Math.min(height * 0.34, 185) : Math.min(height * 0.22, 130);
    const stepRx =
      maxDepth > 1
        ? (Math.min(width * 0.39, 350) - baseRx) / (maxDepth - 1)
        : 0;
    const stepRy =
      maxDepth > 1
        ? (Math.min(height * 0.39, 235) - baseRy) / (maxDepth - 1)
        : 0;

    roots.forEach((root, i) => {
      const angle = -Math.PI * 0.75 + (i / rootCount) * Math.PI * 2;
      posById.set(root.id, {
        x: cx + Math.cos(angle) * baseRx,
        y: cy + Math.sin(angle) * baseRy,
        depth: 1,
        angle,
      });
    });

    for (let d = 2; d <= maxDepth; d++) {
      const ringNodes = byDepth.get(d) ?? [];
      if (ringNodes.length === 0) continue;
      const rx = baseRx + (d - 1) * stepRx;
      const ry = baseRy + (d - 1) * stepRy;

      // Compute desired angle from average prerequisite angle
      const withDesired = ringNodes.map((node, idx) => {
        const parentAngles = node.prerequisiteStepIds
          .map((pid) => posById.get(pid)?.angle)
          .filter((a): a is number => typeof a === "number");
        let desiredAngle: number;
        if (parentAngles.length > 0) {
          const sumSin = parentAngles.reduce((acc, a) => acc + Math.sin(a), 0);
          const sumCos = parentAngles.reduce((acc, a) => acc + Math.cos(a), 0);
          desiredAngle = Math.atan2(sumSin, sumCos);
        } else {
          desiredAngle = -Math.PI * 0.5 + (idx / ringNodes.length) * Math.PI * 2;
        }
        return { node, desiredAngle };
      });

      withDesired.sort((a, b) => a.desiredAngle - b.desiredAngle);

      // Spread siblings that share nearly identical desired angles
      const minAngleSep = Math.min(
        (Math.PI * 1.8) / Math.max(ringNodes.length, 1),
        0.72,
      );
      const angles = withDesired.map((item) => item.desiredAngle);
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < angles.length; i++) {
          for (let j = i + 1; j < angles.length; j++) {
            const diff = angles[j] - angles[i];
            if (diff < minAngleSep) {
              const push = (minAngleSep - diff) / 2;
              angles[i] -= push;
              angles[j] += push;
            }
          }
        }
      }

      withDesired.forEach((item, i) => {
        const angle = angles[i];
        posById.set(item.node.id, {
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
          depth: d,
          angle,
        });
      });
    }
  }

  // Deterministic collision avoidance so cards never overlap each other or the centre Goal
  const padX = 108;
  const padY = 64;
  const minDistX = 185;
  const minDistY = 104;
  const centerClearX = 155;
  const centerClearY = 92;

  const entries = Array.from(posById.entries());
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i][1];
      // Keep clear of central goal node
      const dcx = a.x - cx;
      const dcy = a.y - cy;
      if (Math.abs(dcx) < centerClearX && Math.abs(dcy) < centerClearY) {
        const angle = Math.atan2(dcy || 0.1, dcx || 1);
        a.x = cx + Math.cos(angle) * centerClearX;
        a.y = cy + Math.sin(angle) * centerClearY;
      }

      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j][1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = minDistX - Math.abs(dx);
        const overlapY = minDistY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          if (overlapX < overlapY) {
            const sign = dx >= 0 ? 1 : -1;
            a.x -= sign * (overlapX / 2 + 2);
            b.x += sign * (overlapX / 2 + 2);
          } else {
            const sign = dy >= 0 ? 1 : -1;
            a.y -= sign * (overlapY / 2 + 2);
            b.y += sign * (overlapY / 2 + 2);
          }
        }
      }

      a.x = Math.max(padX, Math.min(width - padX, a.x));
      a.y = Math.max(padY, Math.min(height - padY, a.y));
    }
  }

  const nodes: MapLayoutNode[] = steps.map((step) => {
    const p = posById.get(step.id) ?? { x: cx, y: cy, depth: 1 };
    return {
      stepId: step.id,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      xPct: Math.round((p.x / width) * 1000) / 10,
      yPct: Math.round((p.y / height) * 1000) / 10,
      depth: p.depth,
    };
  });

  const stepById = new Map(steps.map((s) => [s.id, s]));
  const nodeById = new Map(nodes.map((n) => [n.stepId, n]));
  const edges: MapLayoutEdge[] = [];

  for (const step of steps) {
    const target = nodeById.get(step.id);
    if (!target) continue;
    const validPrereqs = step.prerequisiteStepIds.filter((pid) =>
      nodeById.has(pid),
    );
    if (validPrereqs.length === 0) {
      edges.push({
        id: `goal->${step.id}`,
        from: "goal",
        to: step.id,
        fromX: cx,
        fromY: cy,
        toX: target.x,
        toY: target.y,
        kind: "root",
        satisfied: true,
      });
    } else {
      for (const pid of validPrereqs) {
        const src = nodeById.get(pid);
        if (!src) continue;
        edges.push({
          id: `${pid}->${step.id}`,
          from: pid,
          to: step.id,
          fromX: src.x,
          fromY: src.y,
          toX: target.x,
          toY: target.y,
          kind: "prereq",
          satisfied: Boolean(stepById.get(pid)?.isCompleted),
        });
      }
    }
  }

  return {
    width,
    height,
    center: {
      x: cx,
      y: cy,
      xPct: 50,
      yPct: 50,
    },
    nodes,
    edges,
  };
}

export function learningPathViewToOfflineSnapshot(
  view: LearningPathView,
  savedAt = new Date().toISOString(),
): OfflineLearningPath {
  return {
    goalId: view.goalId,
    title: view.title,
    description: view.description,
    discipline: view.discipline,
    scaffoldingLevel: view.scaffoldingLevel,
    ...(view.copiedFromUniversityName
      ? { copiedFromUniversityName: view.copiedFromUniversityName }
      : {}),
    ...(view.translations ? { translations: view.translations } : {}),
    steps: view.steps.map(
      (s): OfflineLearningPathStep => ({
        id: s.id,
        universityId: s.universityId,
        universityName: s.universityName,
        courseId: s.courseId,
        courseTitle: s.courseTitle,
        courseDepartment: s.courseDepartment,
        ...(s.courseLanguage ? { courseLanguage: s.courseLanguage } : {}),
        ...(s.courseTranslations
          ? { courseTranslations: s.courseTranslations }
          : {}),
        ...(s.prerequisiteStepIds.length > 0
          ? { prerequisiteStepIds: s.prerequisiteStepIds }
          : {}),
        ...(s.note ? { note: s.note } : {}),
        completedCount: s.completedCount,
        totalCount: s.totalCount,
        isCompleted: s.isCompleted,
        ...(s.creditedTeachBacks && s.creditedTeachBacks.length > 0
          ? { creditedTeachBacks: s.creditedTeachBacks }
          : {}),
      }),
    ),
    savedAt,
  };
}

export function offlineSnapshotToPathView(
  snapshot: OfflineLearningPath,
  preferredLanguage?: string,
): LearningPathView {
  const rawSteps = snapshot.steps.map((step, order) => ({
    id: step.id,
    order,
    universityId: step.universityId,
    universityName: step.universityName,
    courseId: step.courseId,
    courseTitle: step.courseTitle,
    translatedTitle: resolveTranslatedField(
      step.courseTitle,
      step.courseTranslations,
      preferredLanguage,
      "title",
    ),
    courseDepartment: step.courseDepartment,
    courseLanguage: step.courseLanguage,
    courseTranslations: step.courseTranslations,
    prerequisiteStepIds: step.prerequisiteStepIds ?? [],
    note: step.note,
    completedCount: step.completedCount,
    totalCount: step.totalCount,
    isCompleted: step.isCompleted,
    available: true,
    href: `/university?id=${step.universityId}&course=${step.courseId}#${step.courseId}`,
    ...(step.creditedTeachBacks && step.creditedTeachBacks.length > 0
      ? { creditedTeachBacks: step.creditedTeachBacks }
      : {}),
  }));

  const steps = computeStepStatuses(rawSteps);
  return {
    goalId: snapshot.goalId,
    ownerEmail: "",
    title: snapshot.title,
    translatedTitle: resolveTranslatedField(
      snapshot.title,
      snapshot.translations,
      preferredLanguage,
      "title",
    ),
    description: snapshot.description,
    translatedDescription: resolveTranslatedField(
      snapshot.description,
      snapshot.translations,
      preferredLanguage,
      "description",
    ),
    discipline: snapshot.discipline,
    scaffoldingLevel: snapshot.scaffoldingLevel,
    isPublic: false,
    copiedFromUniversityName: snapshot.copiedFromUniversityName,
    translations: snapshot.translations,
    steps,
    completedCoursesCount: steps.filter((s) => s.isCompleted).length,
    totalCoursesCount: steps.length,
    nextStepIds: steps.filter((s) => s.status === "next").map((s) => s.id),
    createdAt: snapshot.savedAt,
  };
}
