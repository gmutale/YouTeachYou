"use client";

import { useState } from "react";
import Link from "next/link";
import { Compass, CopyPlus, Pencil, Plus, Trash2 } from "lucide-react";
import type {
  AvailablePathCourse,
  LearningPathView as LearningPathViewData,
} from "@/lib/learningPathsShared";
import { createPathTranslator } from "@/lib/pathI18n";
import { LearningPathEditor } from "./LearningPathEditor";
import { LearningPathView } from "./LearningPathView";

interface UniversitySuggestedPathsProps {
  universityId: string;
  universityName: string;
  initialPaths: LearningPathViewData[];
  availableCourses: AvailablePathCourse[];
  canEdit: boolean;
  guest: boolean;
  languageTag?: string;
  onNotice: (msg: string) => void;
}

export function UniversitySuggestedPaths({
  universityId,
  universityName,
  initialPaths,
  availableCourses,
  canEdit,
  guest,
  languageTag,
  onNotice,
}: UniversitySuggestedPathsProps) {
  const { t } = createPathTranslator(languageTag);
  const [paths, setPaths] = useState<LearningPathViewData[]>(initialPaths);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedGoalId, setCopiedGoalId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // New suggested path form (editors only)
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newDiscipline, setNewDiscipline] = useState("General studies");
  const [selectedCourseKeys, setSelectedCourseKeys] = useState<string[]>([]);
  const [linkInOrder, setLinkInOrder] = useState(true);

  // Prefer this university's courses first in the selector
  const uniCourses = availableCourses.filter(
    (c) => c.universityId === universityId,
  );
  const otherCourses = availableCourses.filter(
    (c) => c.universityId !== universityId,
  );

  function toggleSelectedCourse(key: string) {
    setSelectedCourseKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleCreateSuggested(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || selectedCourseKeys.length === 0) return;
    setBusy(true);
    try {
      const steps = selectedCourseKeys.map((key, idx) => {
        const [uId, cId] = key.split("::");
        const id = `draft-${idx}`;
        return {
          id,
          universityId: uId,
          courseId: cId,
          ...(linkInOrder && idx > 0
            ? { prerequisiteStepIds: [`draft-${idx - 1}`] }
            : {}),
        };
      });
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          suggestedByUniversityId: universityId,
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          discipline: newDiscipline.trim() || undefined,
          pathCourses: steps,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pathView?: LearningPathViewData;
        error?: string;
      };
      if (!res.ok || !data.pathView) {
        onNotice(data.error || "Could not publish suggested path.");
        return;
      }
      setPaths((prev) => [data.pathView!, ...prev]);
      setNewTitle("");
      setNewDescription("");
      setSelectedCourseKeys([]);
      onNotice(`Published suggested path "${data.pathView.title}".`);
    } finally {
      setBusy(false);
    }
  }

  async function handlePatchSuggested(
    goalId: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pathView?: LearningPathViewData;
        error?: string;
      };
      if (!res.ok || !data.pathView) {
        onNotice(data.error || "Could not update suggested path.");
        return false;
      }
      setPaths((prev) =>
        prev.map((p) => (p.goalId === goalId ? data.pathView! : p)),
      );
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSuggested(goalId: string) {
    if (!confirm(t("deleteConfirm"))) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goalId}`, { method: "DELETE" });
      if (res.ok) {
        setPaths((prev) => prev.filter((p) => p.goalId !== goalId));
        if (editingId === goalId) setEditingId(null);
      } else {
        onNotice("Could not delete suggested path.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyToMyPaths(goalId: string) {
    setCopyingId(goalId);
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ copyFromGoalId: goalId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        goal?: { id: string };
        error?: string;
      };
      if (!res.ok) {
        onNotice(data.error || "Could not copy suggested path.");
        return;
      }
      setCopiedGoalId(data.goal?.id ?? goalId);
      onNotice(t("copiedNotice"));
    } finally {
      setCopyingId(null);
    }
  }

  if (paths.length === 0 && !canEdit) return null;

  return (
    <section className="mt-10 space-y-4">
      <div className="section-head">
        <h2>
          <Compass
            className="inline h-5 w-5 mr-2 align-text-bottom text-[#b6421e]"
            aria-hidden="true"
          />
          {t("suggestedPathsHeading")}
        </h2>
        <small>
          {paths.length} {paths.length === 1 ? "path" : "paths"}
        </small>
      </div>

      {copiedGoalId && (
        <div
          role="status"
          className="rounded-xl border border-[#174b41] bg-[#e6f0ec] px-4 py-3 text-xs text-[#173e38] flex flex-wrap items-center justify-between gap-2"
        >
          <span>{t("copiedNotice")}</span>
          <Link href="/goals" className="font-semibold underline">
            Open My goals &amp; paths →
          </Link>
        </div>
      )}

      {canEdit && (
        <details className="panel">
          <summary>
            <Plus size={16} aria-hidden="true" />
            {t("createSuggestedPath")}
          </summary>
          <form onSubmit={handleCreateSuggested} className="fields mt-2">
            <label>
              {t("suggestedPathTitle")} *
              <input
                required
                maxLength={200}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Foundations Track"
              />
            </label>
            <label>
              {t("suggestedPathDiscipline")}
              <input
                maxLength={120}
                value={newDiscipline}
                onChange={(e) => setNewDiscipline(e.target.value)}
              />
            </label>
            <label>
              {t("suggestedPathDescription")}
              <textarea
                rows={2}
                maxLength={1000}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Describe who this suggested sequence is for."
              />
            </label>

            <fieldset className="w-full space-y-2">
              <legend className="text-sm font-semibold">
                Courses in this suggested path (in order) *
              </legend>
              {uniCourses.length === 0 && otherCourses.length === 0 ? (
                <small>Add at least one course to this university first.</small>
              ) : (
                <div className="space-y-1.5">
                  {[...uniCourses, ...otherCourses].map((c) => {
                    const key = `${c.universityId}::${c.courseId}`;
                    const orderIdx = selectedCourseKeys.indexOf(key);
                    return (
                      <label
                        key={key}
                        className="flex items-center gap-2 rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-xs font-normal cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          className="!w-auto !m-0"
                          checked={orderIdx !== -1}
                          onChange={() => toggleSelectedCourse(key)}
                        />
                        <span className="flex-1">
                          <strong>{c.translatedTitle}</strong>{" "}
                          <span className="text-[#506763]">
                            · {c.universityName}
                          </span>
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
              )}
            </fieldset>

            <label className="row text-xs font-normal cursor-pointer">
              <input
                type="checkbox"
                className="!w-auto !m-0"
                checked={linkInOrder}
                onChange={(e) => setLinkInOrder(e.target.checked)}
              />
              <span>{t("linkInOrderButton")}</span>
            </label>

            <button
              type="submit"
              disabled={busy || !newTitle.trim() || selectedCourseKeys.length === 0}
              className="btn compact"
            >
              <Plus size={15} aria-hidden="true" />
              {t("publishSuggestedPath")}
            </button>
          </form>
        </details>
      )}

      {paths.length === 0 ? (
        <p className="text-xs text-[#506763]">{t("suggestedPathsEmpty")}</p>
      ) : (
        <div className="space-y-4">
          {paths.map((path) => {
            const isEditing = editingId === path.goalId;
            return (
              <article
                key={path.goalId}
                className="rounded-2xl border border-[#d9ded6] bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="kicker">
                      {t("suggestedByUniversity", {
                        university:
                          path.suggestedByUniversityName || universityName,
                      })}
                      {" · "}
                      {path.discipline}
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-[#173e38]">
                      {path.translatedTitle}
                    </h3>
                    {path.translatedDescription && (
                      <p className="mt-1 text-xs text-[#506763]">
                        {path.translatedDescription}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!guest && (
                      <button
                        type="button"
                        disabled={copyingId === path.goalId}
                        onClick={() => void handleCopyToMyPaths(path.goalId)}
                        className="btn compact"
                      >
                        <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        {copyingId === path.goalId
                          ? t("copying")
                          : t("copyToMyPaths")}
                      </button>
                    )}
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingId(isEditing ? null : path.goalId)
                          }
                          className="btn compact pale"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          {isEditing ? t("doneEditing") : t("editPath")}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDeleteSuggested(path.goalId)
                          }
                          className="text-link text-xs text-[#8a1f11]"
                          aria-label={`${t("deletePath")}: ${path.translatedTitle}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <LearningPathView
                  path={path}
                  languageTag={languageTag}
                  compact
                />

                {canEdit && isEditing && (
                  <LearningPathEditor
                    path={path}
                    availableCourses={availableCourses}
                    languageTag={languageTag}
                    busy={busy}
                    onPatch={(payload) =>
                      handlePatchSuggested(path.goalId, payload)
                    }
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
