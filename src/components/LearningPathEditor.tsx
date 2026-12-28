"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  Plus,
  Trash2,
} from "lucide-react";
import type {
  AvailablePathCourse,
  LearningPathView as LearningPathViewData,
} from "@/lib/learningPathsShared";
import { createPathTranslator } from "@/lib/pathI18n";

interface LearningPathEditorProps {
  path: LearningPathViewData;
  availableCourses: AvailablePathCourse[];
  languageTag?: string;
  busy?: boolean;
  onPatch: (payload: Record<string, unknown>) => Promise<boolean>;
}

export function LearningPathEditor({
  path,
  availableCourses,
  languageTag,
  busy = false,
  onPatch,
}: LearningPathEditorProps) {
  const { t } = createPathTranslator(languageTag);
  const [selectedCourseKey, setSelectedCourseKey] = useState("");
  const [selectedPrereqs, setSelectedPrereqs] = useState<string[]>([]);
  const [stepNote, setStepNote] = useState("");

  async function handleAddCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCourseKey) return;
    const [universityId, courseId] = selectedCourseKey.split("::");
    if (!universityId || !courseId) return;
    const ok = await onPatch({
      addPathCourse: {
        universityId,
        courseId,
        prerequisiteStepIds: selectedPrereqs,
        note: stepNote.trim() || undefined,
      },
    });
    if (ok) {
      setSelectedCourseKey("");
      setSelectedPrereqs([]);
      setStepNote("");
    }
  }

  function toggleNewPrereq(stepId: string) {
    setSelectedPrereqs((prev) =>
      prev.includes(stepId)
        ? prev.filter((id) => id !== stepId)
        : [...prev, stepId],
    );
  }

  async function toggleExistingPrereq(
    stepId: string,
    currentPrereqs: string[],
    targetPrereqId: string,
  ) {
    const next = currentPrereqs.includes(targetPrereqId)
      ? currentPrereqs.filter((id) => id !== targetPrereqId)
      : [...currentPrereqs, targetPrereqId];
    await onPatch({
      updatePathCourseStep: {
        stepId,
        prerequisiteStepIds: next,
      },
    });
  }

  // Group available courses by university for clean selection
  const coursesByUni = new Map<string, AvailablePathCourse[]>();
  for (const c of availableCourses) {
    const list = coursesByUni.get(c.universityName) ?? [];
    list.push(c);
    coursesByUni.set(c.universityName, list);
  }

  return (
    <div className="space-y-4 rounded-xl border border-[#d9ded6] bg-[#f4f5ef] p-4">
      {/* Existing ordered steps with reorder, prerequisite toggles, and remove */}
      {path.steps.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#173e38]">
              {t("learningPathsHeading")} ({path.steps.length})
            </span>
            {path.steps.length >= 2 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onPatch({ linkPathInOrder: true })}
                className="inline-flex items-center gap-1 rounded-md border border-[#174b41] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#174b41] hover:bg-[#174b41] hover:text-white"
              >
                <GitBranch className="h-3 w-3" aria-hidden="true" />
                {t("linkInOrderButton")}
              </button>
            )}
          </div>

          <ol className="space-y-2 list-none p-0 m-0">
            {path.steps.map((step, idx) => {
              const otherSteps = path.steps.filter((s) => s.id !== step.id);
              return (
                <li
                  key={step.id}
                  className="rounded-lg border border-[#d9ded6] bg-white p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-bold text-[#506763] mr-1.5">
                        #{idx + 1}
                      </span>
                      <strong className="text-[#173e38]">
                        {step.translatedTitle}
                      </strong>
                      <span className="ml-1.5 text-[#506763]">
                        · {step.universityName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        aria-label={`${t("moveUp")}: ${step.translatedTitle}`}
                        title={t("moveUp")}
                        onClick={() =>
                          void onPatch({
                            movePathCourse: {
                              stepId: step.id,
                              direction: "up",
                            },
                          })
                        }
                        className="rounded border border-[#d9ded6] p-1 text-[#173e38] hover:bg-[#eeefe6]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === path.steps.length - 1}
                        aria-label={`${t("moveDown")}: ${step.translatedTitle}`}
                        title={t("moveDown")}
                        onClick={() =>
                          void onPatch({
                            movePathCourse: {
                              stepId: step.id,
                              direction: "down",
                            },
                          })
                        }
                        className="rounded border border-[#d9ded6] p-1 text-[#173e38] hover:bg-[#eeefe6]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${t("removeCourse")}: ${step.translatedTitle}`}
                        title={t("removeCourse")}
                        onClick={() =>
                          void onPatch({ removePathCourseStepId: step.id })
                        }
                        className="rounded border border-[#d9ded6] p-1 text-[#8a1f11] hover:bg-[#fff0de]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {otherSteps.length > 0 && (
                    <fieldset className="border-t border-[#eeefe6] pt-2">
                      <legend className="text-[11px] font-semibold text-[#506763]">
                        {t("suggestedPrereqsLabel")}
                      </legend>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {otherSteps.map((other) => {
                          const checked = step.prerequisiteStepIds.includes(
                            other.id,
                          );
                          return (
                            <label
                              key={other.id}
                              className="inline-flex items-center gap-1.5 rounded-md border border-[#d9ded6] bg-[#faf9f4] px-2 py-1 text-[11px] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                disabled={busy}
                                checked={checked}
                                onChange={() =>
                                  void toggleExistingPrereq(
                                    step.id,
                                    step.prerequisiteStepIds,
                                    other.id,
                                  )
                                }
                              />
                              <span>{other.translatedTitle}</span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Add course form */}
      <form onSubmit={handleAddCourse} className="space-y-3 border-t border-[#d9ded6] pt-3">
        <div>
          <label className="block text-xs font-semibold text-[#173e38] mb-1">
            {t("addCourseLabel")}
          </label>
          <select
            value={selectedCourseKey}
            disabled={busy}
            onChange={(e) => setSelectedCourseKey(e.target.value)}
            className="w-full rounded-lg border border-[#b6c5bd] bg-white px-3 py-2 text-xs text-[#172f31]"
          >
            <option value="">{t("chooseCoursePlaceholder")}</option>
            {Array.from(coursesByUni.entries()).map(([uniName, courses]) => (
              <optgroup key={uniName} label={uniName}>
                {courses.map((c) => (
                  <option
                    key={`${c.universityId}::${c.courseId}`}
                    value={`${c.universityId}::${c.courseId}`}
                  >
                    {c.translatedTitle} ({c.department})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {path.steps.length > 0 && selectedCourseKey && (
          <fieldset className="space-y-1">
            <legend className="text-[11px] font-semibold text-[#506763]">
              {t("suggestedPrereqsLabel")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {path.steps.map((existing) => (
                <label
                  key={existing.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#d9ded6] bg-white px-2 py-1 text-[11px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPrereqs.includes(existing.id)}
                    onChange={() => toggleNewPrereq(existing.id)}
                  />
                  <span>{existing.translatedTitle}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {selectedCourseKey && (
          <div>
            <input
              type="text"
              maxLength={300}
              value={stepNote}
              onChange={(e) => setStepNote(e.target.value)}
              placeholder={t("optionalStepNote")}
              className="w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-1.5 text-xs"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !selectedCourseKey}
          className="btn compact"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t("addCourseButton")}
        </button>
      </form>
    </div>
  );
}
