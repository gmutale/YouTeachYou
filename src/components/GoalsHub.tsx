"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Compass,
  CopyPlus,
  Globe,
  HardDriveDownload,
  Languages,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  type AvailablePathCourse,
  type LearningPathView as LearningPathViewData,
  learningPathViewToOfflineSnapshot,
  resolveTranslatedField,
} from "@/lib/learningPathsShared";
import {
  getUnlockedOfflineKey,
  hasOfflineAccount,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { syncOfflineLearningPaths } from "@/lib/offlinePaths";
import {
  createPathTranslator,
  SUPPORTED_PATH_UI_LANGUAGES,
} from "@/lib/pathI18n";
import { effectiveScheduleWindow, evaluateSchedule } from "@/lib/schedule";
import type { Goal } from "@/lib/types";
import type { GoalView } from "@/lib/vetting";
import { LearningPathEditor } from "./LearningPathEditor";
import { LearningPathView } from "./LearningPathView";
import { ScheduleBadge, ScheduleFields } from "./ScheduleControls";

interface GoalsHubProps {
  initialMyGoals: Goal[];
  initialMyPathViews?: LearningPathViewData[];
  inspirationGoals: GoalView[];
  initialSuggestedPaths?: LearningPathViewData[];
  availableCourses?: AvailablePathCourse[];
  userEmail?: string;
  preferredLanguage?: string;
}

function describeScaffolding(level: number): {
  label: string;
  detail: string;
  color: string;
} {
  if (level <= 15) {
    return {
      label: "Total Control (0% Scaffolding)",
      detail:
        "Blank sovereign canvas. Zero unsolicited hints, pacing, or structure.",
      color: "text-[#173e38]",
    };
  }
  if (level <= 55) {
    return {
      label: "Guided Studio",
      detail:
        "Light structural prompts and optional checkpoints — you steer the ship.",
      color: "text-[#b6421e]",
    };
  }
  if (level < 90) {
    return {
      label: "High Scaffolding",
      detail:
        "Structured syllabus steps, study blocks, and milestone guidance.",
      color: "text-[#1F6F54]",
    };
  }
  return {
    label: "100% Scaffolding & Full Help",
    detail:
      "Complete step-by-step roadmap, prerequisite checks, and guided exercises.",
    color: "text-[#1F6F54]",
  };
}

function localizePathView(
  view: LearningPathViewData,
  lang: string,
): LearningPathViewData {
  return {
    ...view,
    translatedTitle: resolveTranslatedField(
      view.title,
      view.translations,
      lang,
      "title",
    ),
    translatedDescription: resolveTranslatedField(
      view.description,
      view.translations,
      lang,
      "description",
    ),
    steps: view.steps.map((s) => ({
      ...s,
      translatedTitle: resolveTranslatedField(
        s.courseTitle,
        s.courseTranslations,
        lang,
        "title",
      ),
    })),
  };
}

export function GoalsHub({
  initialMyGoals,
  initialMyPathViews = [],
  inspirationGoals,
  initialSuggestedPaths = [],
  availableCourses = [],
  userEmail = "",
  preferredLanguage,
}: GoalsHubProps) {
  const [activeLang, setActiveLang] = useState(preferredLanguage || "en");
  const { t } = createPathTranslator(activeLang);

  const [myGoals, setMyGoals] = useState<Goal[]>(initialMyGoals);
  const [pathViewByGoalId, setPathViewByGoalId] = useState<
    Record<string, LearningPathViewData>
  >(() =>
    Object.fromEntries(initialMyPathViews.map((pv) => [pv.goalId, pv])),
  );
  const [suggestedPaths] = useState<LearningPathViewData[]>(
    initialSuggestedPaths,
  );

  // Create form state
  const [title, setTitle] = useState("");
  const [discipline, setDiscipline] = useState("Distributed Systems");
  const [description, setDescription] = useState("");
  const [scaffoldingLevel, setScaffoldingLevel] = useState(50);
  const [isPublic, setIsPublic] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [allowPreview, setAllowPreview] = useState(false);
  const [selectedNewCourses, setSelectedNewCourses] = useState<string[]>([]);
  const [linkNewCoursesInOrder, setLinkNewCoursesInOrder] = useState(true);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [cardErrorByGoal, setCardErrorByGoal] = useState<
    Record<string, string>
  >({});

  // Rename & path editing state per goal
  const [editingPathGoalId, setEditingPathGoalId] = useState<string | null>(
    null,
  );
  const [renamingGoalId, setRenamingGoalId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [copyingSuggestedId, setCopyingSuggestedId] = useState<string | null>(
    null,
  );

  // Offline save state
  const [showOfflineUnlock, setShowOfflineUnlock] = useState(false);
  const [offlinePin, setOfflinePin] = useState("");
  const [offlineSaveError, setOfflineSaveError] = useState<string | null>(null);
  const [hasDeviceOfflinePin, setHasDeviceOfflinePin] = useState<boolean | null>(
    null,
  );

  const [newMilestoneByGoal, setNewMilestoneByGoal] = useState<
    Record<string, string>
  >({});
  const [newMilestoneScheduleByGoal, setNewMilestoneScheduleByGoal] = useState<
    Record<string, { startsAt: string; endsAt: string }>
  >({});

  const descriptor = describeScaffolding(scaffoldingLevel);

  const localizedAvailableCourses = useMemo(
    () =>
      availableCourses.map((c) => ({
        ...c,
        translatedTitle: resolveTranslatedField(
          c.title,
          c.translations,
          activeLang,
          "title",
        ),
      })),
    [availableCourses, activeLang],
  );

  const learnerPathSnapshots = useMemo(() => {
    const out: LearningPathViewData[] = [];
    for (const g of myGoals) {
      const pv = pathViewByGoalId[g.id];
      if (pv && pv.steps.length > 0) {
        out.push(pv);
      }
    }
    return out;
  }, [myGoals, pathViewByGoalId]);

  // Quietly keep encrypted offline store updated whenever the learner's offline key is already unlocked
  useEffect(() => {
    if (!userEmail) return;
    const key = getUnlockedOfflineKey(userEmail);
    if (!key) return;
    const snapshots = learnerPathSnapshots.map((pv) =>
      learningPathViewToOfflineSnapshot(pv),
    );
    void syncOfflineLearningPaths(snapshots, userEmail, key).catch(() => {});
  }, [userEmail, learnerPathSnapshots]);

  async function handleLanguageChange(nextLang: string) {
    setActiveLang(nextLang);
    try {
      await fetch("/api/account/language", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: nextLang }),
      });
    } catch {
      // Best-effort preference persistence
    }
  }

  async function handleSavePathsOffline() {
    if (!userEmail) return;
    setOfflineSaveError(null);
    const key = getUnlockedOfflineKey(userEmail);
    const snapshots = learnerPathSnapshots.map((pv) =>
      learningPathViewToOfflineSnapshot(pv),
    );
    if (key) {
      await syncOfflineLearningPaths(snapshots, userEmail, key);
      setStatusNotice(t("savedOfflineNotice", { count: snapshots.length }));
      return;
    }
    const exists = await hasOfflineAccount(userEmail);
    setHasDeviceOfflinePin(exists);
    setShowOfflineUnlock(true);
  }

  async function handleUnlockAndSaveOffline(e: React.FormEvent) {
    e.preventDefault();
    if (!userEmail || !offlinePin.trim()) return;
    setOfflineSaveError(null);
    const res = await unlockOfflineAccount(userEmail, offlinePin);
    if (!res.ok) {
      setOfflineSaveError(res.error);
      setOfflinePin("");
      return;
    }
    const snapshots = learnerPathSnapshots.map((pv) =>
      learningPathViewToOfflineSnapshot(pv),
    );
    await syncOfflineLearningPaths(snapshots, userEmail, res.key);
    setOfflinePin("");
    setShowOfflineUnlock(false);
    setStatusNotice(t("savedOfflineNotice", { count: snapshots.length }));
  }

  function toggleNewCourseSelection(key: string) {
    setSelectedNewCourses((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setGoalError(null);
    const pathCourses = selectedNewCourses.map((key, idx) => {
      const [universityId, courseId] = key.split("::");
      return {
        id: `draft-${idx}`,
        universityId,
        courseId,
        ...(linkNewCoursesInOrder && idx > 0
          ? { prerequisiteStepIds: [`draft-${idx - 1}`] }
          : {}),
      };
    });

    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        discipline,
        description,
        scaffoldingLevel,
        isPublic,
        startsAt: startsAt || undefined,
        endsAt: endsAt || undefined,
        allowPreview,
        ...(pathCourses.length > 0 ? { pathCourses } : {}),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        goal: Goal;
        pathView?: LearningPathViewData;
      };
      setMyGoals((prev) => [data.goal, ...prev]);
      if (data.pathView) {
        setPathViewByGoalId((prev) => ({
          ...prev,
          [data.goal.id]: data.pathView!,
        }));
      }
      setTitle("");
      setDescription("");
      setStartsAt("");
      setEndsAt("");
      setAllowPreview(false);
      setSelectedNewCourses([]);
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setGoalError(err.error || "Could not create goal.");
    }
  }

  async function handleCopySuggestedPath(sourceGoalId: string) {
    setCopyingSuggestedId(sourceGoalId);
    setStatusNotice(null);
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ copyFromGoalId: sourceGoalId }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          goal: Goal;
          pathView?: LearningPathViewData;
        };
        setMyGoals((prev) => [data.goal, ...prev]);
        if (data.pathView) {
          setPathViewByGoalId((prev) => ({
            ...prev,
            [data.goal.id]: data.pathView!,
          }));
        }
        setStatusNotice(t("copiedNotice"));
      }
    } finally {
      setCopyingSuggestedId(null);
    }
  }

  async function handleForkInspiration(insp: Goal) {
    const payload =
      insp.pathCourses && insp.pathCourses.length > 0
        ? { copyFromGoalId: insp.id }
        : {
            title: insp.title,
            discipline: insp.discipline,
            description: insp.description,
            scaffoldingLevel: insp.scaffoldingLevel,
            isPublic: false,
            inspiredBy: insp.id,
          };
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        goal: Goal;
        pathView?: LearningPathViewData;
      };
      setMyGoals((prev) => [data.goal, ...prev]);
      if (data.pathView) {
        setPathViewByGoalId((prev) => ({
          ...prev,
          [data.goal.id]: data.pathView!,
        }));
      }
    }
  }

  async function patchGoal(goalId: string, payload: Record<string, unknown>) {
    setCardErrorByGoal((prev) => ({ ...prev, [goalId]: "" }));
    const res = await fetch(`/api/goals/${goalId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        goal: Goal;
        pathView?: LearningPathViewData;
      };
      setMyGoals((prev) => prev.map((g) => (g.id === goalId ? data.goal : g)));
      if (data.pathView) {
        setPathViewByGoalId((prev) => ({
          ...prev,
          [goalId]: data.pathView!,
        }));
      }
      return true;
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setCardErrorByGoal((prev) => ({
        ...prev,
        [goalId]: err.error || "Could not update goal.",
      }));
      return false;
    }
  }

  async function deleteGoal(goalId: string) {
    const res = await fetch(`/api/goals/${goalId}`, { method: "DELETE" });
    if (res.ok) {
      setMyGoals((prev) => prev.filter((g) => g.id !== goalId));
      setPathViewByGoalId((prev) => {
        const next = { ...prev };
        delete next[goalId];
        return next;
      });
    }
  }

  // Group available courses by university for the create form
  const coursesByUniversity = useMemo(() => {
    const map = new Map<string, AvailablePathCourse[]>();
    for (const c of localizedAvailableCourses) {
      const list = map.get(c.universityName) ?? [];
      list.push(c);
      map.set(c.universityName, list);
    }
    return map;
  }, [localizedAvailableCourses]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#173e38]">
            {t("pageHeading")}
          </h1>
          <p className="mt-1 text-sm text-[#506763]">{t("pageSubtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ded6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#173e38]">
            <Languages className="h-3.5 w-3.5 text-[#506763]" aria-hidden="true" />
            <span className="sr-only">{t("languageLabel")}</span>
            <select
              aria-label={t("languageLabel")}
              value={activeLang}
              onChange={(e) => void handleLanguageChange(e.target.value)}
              className="bg-transparent text-xs font-semibold outline-none"
            >
              {SUPPORTED_PATH_UI_LANGUAGES.map((opt) => (
                <option key={opt.tag} value={opt.tag}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {userEmail && learnerPathSnapshots.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSavePathsOffline()}
              className="btn compact pale"
            >
              <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
              {t("saveOfflineButton")}
            </button>
          )}
        </div>
      </div>

      {statusNotice && (
        <div
          role="status"
          className="rounded-xl border border-[#174b41] bg-[#e6f0ec] px-4 py-3 text-xs text-[#173e38] flex items-center justify-between gap-2"
        >
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="underline font-semibold"
          >
            {t("cancel")}
          </button>
        </div>
      )}

      {showOfflineUnlock && (
        <section className="rounded-2xl border border-[#d9ded6] bg-[#eeefe6] p-4 space-y-3 text-xs">
          {hasDeviceOfflinePin ? (
            <form
              onSubmit={handleUnlockAndSaveOffline}
              className="space-y-2 max-w-md"
            >
              <div className="font-semibold text-[#173e38]">
                Unlock your separate device offline PIN to encrypt &amp; save
                your learning paths on this device:
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  required
                  value={offlinePin}
                  onChange={(e) => setOfflinePin(e.target.value)}
                  placeholder="Separate device offline PIN"
                  className="flex-1 rounded-lg border border-[#b6c5bd] bg-white px-3 py-1.5 text-xs"
                />
                <button type="submit" className="btn compact">
                  Unlock &amp; save
                </button>
                <button
                  type="button"
                  onClick={() => setShowOfflineUnlock(false)}
                  className="text-link text-xs"
                >
                  {t("cancel")}
                </button>
              </div>
              {offlineSaveError && (
                <div className="text-[#8a1f11]" role="alert">
                  {offlineSaveError}
                </div>
              )}
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{t("unlockOfflineForPaths")}</span>
              <div className="flex items-center gap-3">
                <Link href="/offline" className="btn compact">
                  Open /offline
                </Link>
                <button
                  type="button"
                  onClick={() => setShowOfflineUnlock(false)}
                  className="text-link text-xs"
                >
                  {t("cancel")}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Create Goal or Learning Path */}
      <form
        onSubmit={handleCreateGoal}
        className="rounded-2xl border border-[#d9ded6] bg-white p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#b6421e]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#173e38]">
            Create a goal or learning path
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">
              Goal or Path Title *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., My Architecture Path or Master Baroque Counterpoint"
              className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm outline-none focus:border-[#173e38]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Discipline
            </label>
            <input
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm outline-none focus:border-[#173e38]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">
            Intent / Notes
          </label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Why does this matter to you?"
            className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm outline-none focus:border-[#173e38]"
          />
        </div>

        {/* Optional course selection to string courses across universities into a learning path */}
        {localizedAvailableCourses.length > 0 && (
          <details className="rounded-xl border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3">
            <summary className="text-xs font-semibold text-[#173e38]">
              <Compass className="h-4 w-4 text-[#b6421e]" aria-hidden="true" />
              String courses into a learning path map (optional —{" "}
              {selectedNewCourses.length} selected)
            </summary>
            <p className="text-xs text-[#506763] mt-2">
              Pick courses from any university you can see in your preferred
              order. You can reorder, rename, or adjust suggested prerequisites
              anytime.
            </p>
            <div className="space-y-3 mt-2 max-h-60 overflow-y-auto pr-1">
              {Array.from(coursesByUniversity.entries()).map(
                ([uniName, courses]) => (
                  <div key={uniName} className="space-y-1">
                    <div className="font-mono text-[11px] font-semibold uppercase text-[#506763]">
                      {uniName}
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {courses.map((c) => {
                        const key = `${c.universityId}::${c.courseId}`;
                        const orderIdx = selectedNewCourses.indexOf(key);
                        return (
                          <label
                            key={key}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer ${
                              orderIdx !== -1
                                ? "border-[#174b41] bg-[#e6f0ec] text-[#173e38]"
                                : "border-[#d9ded6] bg-white text-[#172f31]"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={orderIdx !== -1}
                              onChange={() => toggleNewCourseSelection(key)}
                            />
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {c.translatedTitle}
                            </span>
                            {orderIdx !== -1 && (
                              <span className="font-mono text-[11px] font-bold text-[#174b41]">
                                #{orderIdx + 1}
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
            {selectedNewCourses.length >= 2 && (
              <label className="inline-flex items-center gap-2 text-xs text-[#173e38] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={linkNewCoursesInOrder}
                  onChange={(e) => setLinkNewCoursesInOrder(e.target.checked)}
                />
                <span>{t("linkInOrderButton")}</span>
              </label>
            )}
          </details>
        )}

        <ScheduleFields
          startsAt={startsAt}
          endsAt={endsAt}
          allowPreview={allowPreview}
          compact
          onChange={({ startsAt: s, endsAt: e, allowPreview: p }) => {
            setStartsAt(s);
            setEndsAt(e);
            setAllowPreview(p);
          }}
          helperText="Optional strict start and end date/time for this goal. Outside this window, milestones are locked and public sharing is paused."
        />

        {goalError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {goalError}
          </div>
        )}

        {/* Scaffolding Slider */}
        <div className="rounded-xl border border-[#d9ded6] bg-[#f4f5ef] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-sm font-bold ${descriptor.color}`}>
              {descriptor.label}
            </span>
            <span className="font-mono text-sm font-bold text-[#173e38]">
              {scaffoldingLevel}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={scaffoldingLevel}
            onChange={(e) => setScaffoldingLevel(Number(e.target.value))}
            className="w-full accent-[#b6421e] cursor-pointer"
          />
          <div className="flex justify-between font-mono text-[10px] uppercase text-[#506763]">
            <span>0% Total Control</span>
            <span>50% Guided Studio</span>
            <span>100% Full Scaffolding</span>
          </div>
          <p className="text-xs text-[#4A4742]">{descriptor.detail}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4A4742] cursor-pointer">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="rounded border-[#d9ded6]"
            />
            Share publicly to inspire other scholars
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[#173e38] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2A2C32]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {selectedNewCourses.length > 0
              ? "Create Learning Path"
              : "Create Goal"}
          </button>
        </div>
      </form>

      {/* My Goals & Learning Paths */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#173e38]">
          Your Active Goals &amp; Paths ({myGoals.length})
        </h2>

        <div className="grid gap-5 lg:grid-cols-2">
          {myGoals.map((goal) => {
            const info = describeScaffolding(goal.scaffoldingLevel);
            const rawPathView = pathViewByGoalId[goal.id];
            const pathView = rawPathView
              ? localizePathView(rawPathView, activeLang)
              : undefined;
            const hasCourses = Boolean(pathView && pathView.steps.length > 0);
            const isEditingPath = editingPathGoalId === goal.id;
            const isRenaming = renamingGoalId === goal.id;

            return (
              <div
                key={goal.id}
                className={`rounded-2xl border border-[#d9ded6] bg-white p-6 space-y-4 ${
                  hasCourses || isEditingPath ? "lg:col-span-2" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#506763]">
                      {hasCourses && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f0ec] px-2 py-0.5 font-sans text-[11px] font-semibold text-[#174b41]">
                          <Compass className="h-3 w-3" aria-hidden="true" />
                          {t("learningPathBadge")}
                        </span>
                      )}
                      <span>{goal.discipline}</span>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() =>
                          patchGoal(goal.id, { isPublic: !goal.isPublic })
                        }
                        className="inline-flex items-center gap-1 hover:text-[#173e38]"
                      >
                        {goal.isPublic ? (
                          <>
                            <Globe className="h-3 w-3" aria-hidden="true" />{" "}
                            Public
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" aria-hidden="true" />{" "}
                            Private
                          </>
                        )}
                      </button>
                    </div>

                    {isRenaming ? (
                      <form
                        className="mt-2 flex flex-wrap items-center gap-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!renameDraft.trim()) return;
                          const ok = await patchGoal(goal.id, {
                            title: renameDraft.trim(),
                          });
                          if (ok) setRenamingGoalId(null);
                        }}
                      >
                        <input
                          required
                          maxLength={200}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          aria-label={t("renamePath")}
                          className="flex-1 min-w-[200px] rounded-lg border border-[#173e38] px-3 py-1.5 text-sm"
                        />
                        <button type="submit" className="btn compact">
                          {t("saveName")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingGoalId(null)}
                          className="text-link text-xs"
                        >
                          {t("cancel")}
                        </button>
                      </form>
                    ) : (
                      <h3 className="mt-1 text-lg font-bold text-[#173e38]">
                        {pathView?.translatedTitle ?? goal.title}
                      </h3>
                    )}

                    <p className="mt-1 text-xs text-[#4A4742]">
                      {pathView?.translatedDescription ?? goal.description}
                    </p>

                    {goal.copiedFromUniversityName && (
                      <p className="mt-1 text-[11px] font-medium text-[#506763]">
                        {t("copiedFromUniversity", {
                          university: goal.copiedFromUniversityName,
                        })}
                      </p>
                    )}

                    {(goal.startsAt || goal.endsAt) && (
                      <div className="mt-2">
                        <ScheduleBadge
                          startsAt={goal.startsAt}
                          endsAt={goal.endsAt}
                          compact
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingGoalId(goal.id);
                        setRenameDraft(goal.title);
                      }}
                      className="rounded-lg border border-[#d9ded6] px-2.5 py-1 text-xs font-semibold text-[#173e38] hover:bg-[#eeefe6]"
                      title={t("renamePath")}
                    >
                      <Pencil
                        className="inline h-3.5 w-3.5 mr-1"
                        aria-hidden="true"
                      />
                      {t("renamePath")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPathGoalId(isEditingPath ? null : goal.id)
                      }
                      className="rounded-lg border border-[#174b41] px-2.5 py-1 text-xs font-semibold text-[#174b41] hover:bg-[#174b41] hover:text-white"
                    >
                      <Compass
                        className="inline h-3.5 w-3.5 mr-1"
                        aria-hidden="true"
                      />
                      {isEditingPath ? t("doneEditing") : t("editPath")}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteGoal(goal.id)}
                      className="text-[#506763] hover:text-[#b6421e] p-1"
                      aria-label={`${t("deletePath")}: ${goal.title}`}
                      title={t("deletePath")}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {cardErrorByGoal[goal.id] && (
                  <div className="text-xs text-[#8A1F11]" role="alert">
                    {cardErrorByGoal[goal.id]}
                  </div>
                )}

                {/* Visual Learning Path Map & Accessible List */}
                {hasCourses && pathView && (
                  <LearningPathView path={pathView} languageTag={activeLang} />
                )}

                {/* Path Course Editor (Add / Reorder / Advisory Prerequisites / Remove) */}
                {isEditingPath && pathView && (
                  <LearningPathEditor
                    path={pathView}
                    availableCourses={localizedAvailableCourses}
                    languageTag={activeLang}
                    onPatch={(payload) => patchGoal(goal.id, payload)}
                  />
                )}

                <details
                  key={`${goal.id}-${goal.startsAt ?? ""}-${goal.endsAt ?? ""}-${goal.allowPreview ? "1" : "0"}`}
                  className="rounded-xl border border-[#d9ded6] bg-[#faf9f4] px-3 py-2"
                >
                  <summary className="text-xs font-semibold text-[#173e38]">
                    Strict start &amp; end dates
                  </summary>
                  <form
                    className="mt-2 space-y-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const fd = new FormData(e.currentTarget);
                      const ok = await patchGoal(goal.id, {
                        startsAt: String(fd.get("startsAt") ?? ""),
                        endsAt: String(fd.get("endsAt") ?? ""),
                        allowPreview: fd.get("allowPreview") === "true",
                      });
                      const details = e.currentTarget.closest("details");
                      if (ok && details) details.open = false;
                    }}
                  >
                    <ScheduleFields
                      startsAt={goal.startsAt}
                      endsAt={goal.endsAt}
                      allowPreview={goal.allowPreview}
                      compact
                      helperText="Outside this window, milestone progress is strictly locked and public visibility is paused."
                    />
                    <button type="submit" className="btn compact">
                      Save dates
                    </button>
                  </form>
                </details>

                {/* Live Scaffolding Adjuster */}
                <div className="rounded-xl bg-[#f4f5ef] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${info.color}`}>
                      {info.label}
                    </span>
                    <span className="font-mono font-bold">
                      {goal.scaffoldingLevel}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={goal.scaffoldingLevel}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setMyGoals((prev) =>
                        prev.map((g) =>
                          g.id === goal.id
                            ? { ...g, scaffoldingLevel: val }
                            : g,
                        ),
                      );
                    }}
                    onMouseUp={(e) =>
                      patchGoal(goal.id, {
                        scaffoldingLevel: Number(
                          (e.target as HTMLInputElement).value,
                        ),
                      })
                    }
                    className="w-full accent-[#1F6F54] cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patchGoal(goal.id, {
                        scaffoldingLevel: goal.scaffoldingLevel,
                        regenerateMilestones: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#b6421e] hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Regenerate plan for {goal.scaffoldingLevel}% scaffolding
                  </button>
                </div>

                {/* Milestones */}
                {goal.milestones.length > 0 && (
                  <div className="space-y-2">
                    {goal.milestones.map((m) => {
                      const mStatus = evaluateSchedule(
                        effectiveScheduleWindow(goal, m),
                      );
                      return (
                        <div
                          key={m.id}
                          className="rounded-lg border border-[#d9ded6] p-2.5 space-y-2"
                        >
                          <div className="flex items-start gap-2.5">
                            <button
                              type="button"
                              disabled={!mStatus.active}
                              title={
                                mStatus.active
                                  ? "Toggle milestone completion"
                                  : mStatus.reason
                              }
                              onClick={() =>
                                patchGoal(goal.id, { toggleMilestoneId: m.id })
                              }
                              className="mt-0.5 text-[#1F6F54]"
                            >
                              {m.completed ? (
                                <CheckCircle2 className="h-4 w-4" />
                              ) : (
                                <Circle className="h-4 w-4 text-[#506763]" />
                              )}
                            </button>
                            <div className="grow min-w-0">
                              <div
                                className={`text-xs font-semibold ${
                                  m.completed
                                    ? "line-through text-[#506763]"
                                    : "text-[#173e38]"
                                }`}
                              >
                                {m.title}
                              </div>
                              {(m.startsAt ||
                                m.endsAt ||
                                goal.startsAt ||
                                goal.endsAt) && (
                                <div className="mt-1">
                                  <ScheduleBadge
                                    startsAt={m.startsAt}
                                    endsAt={m.endsAt}
                                    parentWindow={{
                                      startsAt: goal.startsAt,
                                      endsAt: goal.endsAt,
                                    }}
                                    compact
                                  />
                                </div>
                              )}
                              {m.guidance && goal.scaffoldingLevel >= 20 && (
                                <p className="mt-0.5 text-[11px] text-[#506763]">
                                  {m.guidance}
                                </p>
                              )}
                            </div>
                          </div>
                          <details
                            key={`${m.id}-${m.startsAt ?? ""}-${m.endsAt ?? ""}`}
                            className="ml-6 text-xs"
                          >
                            <summary className="text-[11px] font-semibold text-[#506763]">
                              Milestone dates
                            </summary>
                            <form
                              className="mt-2 space-y-2"
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const fd = new FormData(e.currentTarget);
                                const ok = await patchGoal(goal.id, {
                                  updateMilestoneSchedule: {
                                    milestoneId: m.id,
                                    startsAt: String(fd.get("startsAt") ?? ""),
                                    endsAt: String(fd.get("endsAt") ?? ""),
                                  },
                                });
                                const details =
                                  e.currentTarget.closest("details");
                                if (ok && details) details.open = false;
                              }}
                            >
                              <ScheduleFields
                                startsAt={m.startsAt}
                                endsAt={m.endsAt}
                                showPreviewOption={false}
                                parentWindow={{
                                  startsAt: goal.startsAt,
                                  endsAt: goal.endsAt,
                                }}
                                compact
                                helperText="Strictly locks checking off this milestone outside these dates and times."
                              />
                              <button type="submit" className="btn compact pale">
                                Save milestone dates
                              </button>
                            </form>
                          </details>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form
                  className="space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const text = newMilestoneByGoal[goal.id]?.trim();
                    if (!text) return;
                    const sched = newMilestoneScheduleByGoal[goal.id];
                    const ok = await patchGoal(goal.id, {
                      newMilestoneTitle: text,
                      newMilestoneStartsAt: sched?.startsAt || undefined,
                      newMilestoneEndsAt: sched?.endsAt || undefined,
                    });
                    if (ok) {
                      setNewMilestoneByGoal((prev) => ({
                        ...prev,
                        [goal.id]: "",
                      }));
                      setNewMilestoneScheduleByGoal((prev) => ({
                        ...prev,
                        [goal.id]: { startsAt: "", endsAt: "" },
                      }));
                    }
                  }}
                >
                  <div className="flex gap-2">
                    <input
                      value={newMilestoneByGoal[goal.id] ?? ""}
                      onChange={(e) =>
                        setNewMilestoneByGoal((prev) => ({
                          ...prev,
                          [goal.id]: e.target.value,
                        }))
                      }
                      placeholder="Add custom milestone..."
                      className="flex-1 rounded-lg border border-[#d9ded6] px-3 py-1.5 text-xs outline-none focus:border-[#173e38]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-[#173e38] px-3 py-1.5 text-xs font-semibold text-[#173e38] hover:bg-[#173e38] hover:text-white"
                    >
                      Add
                    </button>
                  </div>
                  <details className="text-xs">
                    <summary className="text-[11px] font-semibold text-[#506763]">
                      Set strict start &amp; end dates for new milestone
                    </summary>
                    <div className="mt-2">
                      <ScheduleFields
                        startsAt={
                          newMilestoneScheduleByGoal[goal.id]?.startsAt ?? ""
                        }
                        endsAt={
                          newMilestoneScheduleByGoal[goal.id]?.endsAt ?? ""
                        }
                        showPreviewOption={false}
                        parentWindow={{
                          startsAt: goal.startsAt,
                          endsAt: goal.endsAt,
                        }}
                        compact
                        onChange={({ startsAt: s, endsAt: e }) =>
                          setNewMilestoneScheduleByGoal((prev) => ({
                            ...prev,
                            [goal.id]: { startsAt: s, endsAt: e },
                          }))
                        }
                      />
                    </div>
                  </details>
                </form>
              </div>
            );
          })}
        </div>
      </section>

      {/* Suggested paths published by universities */}
      {suggestedPaths.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[#b6421e]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[#173e38]">
              {t("suggestedPathsHeading")}
            </h2>
          </div>

          <div className="space-y-4">
            {suggestedPaths.map((sp) => {
              const localized = localizePathView(sp, activeLang);
              return (
                <article
                  key={sp.goalId}
                  className="rounded-2xl border border-[#d9ded6] bg-white p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-[11px] text-[#506763]">
                        {t("suggestedByUniversity", {
                          university:
                            sp.suggestedByUniversityName || "University",
                        })}
                        {" · "}
                        {sp.discipline}
                      </div>
                      <h3 className="mt-1 text-lg font-bold text-[#173e38]">
                        {localized.translatedTitle}
                      </h3>
                      {localized.translatedDescription && (
                        <p className="mt-1 text-xs text-[#4A4742]">
                          {localized.translatedDescription}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={copyingSuggestedId === sp.goalId}
                      onClick={() => void handleCopySuggestedPath(sp.goalId)}
                      className="btn compact"
                    >
                      <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      {copyingSuggestedId === sp.goalId
                        ? t("copying")
                        : t("copyToMyPaths")}
                    </button>
                  </div>

                  <LearningPathView
                    path={localized}
                    languageTag={activeLang}
                    compact
                  />
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Inspiration from Others */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#b6421e]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#173e38]">
            Get Inspiration from Others
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {inspirationGoals.map((insp) => (
            <div
              key={insp.id}
              className="rounded-2xl border border-[#d9ded6] bg-white p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-center justify-between font-mono text-[11px] text-[#506763]">
                  <span>{insp.discipline}</span>
                  <span>{insp.scaffoldingLevel}% Scaffolding</span>
                </div>
                <h3 className="mt-1.5 text-base font-bold text-[#173e38]">
                  {insp.title}
                </h3>
                {insp.locked ? (
                  <p className="mt-1.5 text-xs text-[#8c3517]">
                    Preview only — details and forking unlock at the scheduled
                    start time.
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-[#4A4742]">
                    {insp.description}
                  </p>
                )}
                {(insp.startsAt || insp.endsAt) && (
                  <div className="mt-2">
                    <ScheduleBadge
                      startsAt={insp.startsAt}
                      endsAt={insp.endsAt}
                      compact
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={Boolean(insp.locked)}
                onClick={() => handleForkInspiration(insp)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#173e38] px-3 py-2 text-xs font-semibold text-[#173e38] hover:bg-[#173e38] hover:text-white"
              >
                {insp.locked ? (
                  <>
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Opens soon
                  </>
                ) : (
                  <>
                    <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Fork to My Goals
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
