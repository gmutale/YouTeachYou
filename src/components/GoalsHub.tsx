"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Circle,
  CopyPlus,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Goal } from "@/lib/types";

interface GoalsHubProps {
  initialMyGoals: Goal[];
  inspirationGoals: Goal[];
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
      color: "text-[#121316]",
    };
  }
  if (level <= 55) {
    return {
      label: "Guided Studio",
      detail:
        "Light structural prompts and optional checkpoints — you steer the ship.",
      color: "text-[#D94E28]",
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

export function GoalsHub({
  initialMyGoals,
  inspirationGoals,
}: GoalsHubProps) {
  const [myGoals, setMyGoals] = useState<Goal[]>(initialMyGoals);
  const [title, setTitle] = useState("");
  const [discipline, setDiscipline] = useState("Distributed Systems");
  const [description, setDescription] = useState("");
  const [scaffoldingLevel, setScaffoldingLevel] = useState(50);
  const [isPublic, setIsPublic] = useState(false);

  const [newMilestoneByGoal, setNewMilestoneByGoal] = useState<
    Record<string, string>
  >({});

  const descriptor = describeScaffolding(scaffoldingLevel);

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        discipline,
        description,
        scaffoldingLevel,
        isPublic,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { goal: Goal };
      setMyGoals((prev) => [data.goal, ...prev]);
      setTitle("");
      setDescription("");
    }
  }

  async function handleForkInspiration(insp: Goal) {
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: insp.title,
        discipline: insp.discipline,
        description: insp.description,
        scaffoldingLevel: insp.scaffoldingLevel,
        isPublic: false,
        inspiredBy: insp.id,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { goal: Goal };
      setMyGoals((prev) => [data.goal, ...prev]);
    }
  }

  async function patchGoal(goalId: string, payload: Record<string, unknown>) {
    const res = await fetch(`/api/goals/${goalId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as { goal: Goal };
      setMyGoals((prev) =>
        prev.map((g) => (g.id === goalId ? data.goal : g))
      );
    }
  }

  async function deleteGoal(goalId: string) {
    const res = await fetch(`/api/goals/${goalId}`, { method: "DELETE" });
    if (res.ok) {
      setMyGoals((prev) => prev.filter((g) => g.id !== goalId));
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#121316]">
          Goals & Scaffolding Spectrum
        </h1>
        <p className="mt-1 text-sm text-[#64615B]">
          Pick your own goals or get inspiration from others. Dial your support
          anywhere from <strong>0% (Total Control)</strong> to{" "}
          <strong>100% (Full Help & Scaffolding)</strong>.
        </p>
      </div>

      {/* Create Goal + Scaffolding Slider */}
      <form
        onSubmit={handleCreateGoal}
        className="rounded-2xl border border-[#E2DDD5] bg-white p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#D94E28]" />
          <h2 className="text-lg font-bold text-[#121316]">
            Author a New Goal
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">
              Goal Title *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Master Baroque Counterpoint & Write 3 Fugues"
              className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Discipline
            </label>
            <input
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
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
            className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
          />
        </div>

        {/* Scaffolding Slider */}
        <div className="rounded-xl border border-[#E2DDD5] bg-[#FAF8F4] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-sm font-bold ${descriptor.color}`}>
              {descriptor.label}
            </span>
            <span className="font-mono text-sm font-bold text-[#121316]">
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
            className="w-full accent-[#D94E28] cursor-pointer"
          />
          <div className="flex justify-between font-mono text-[10px] uppercase text-[#64615B]">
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
              className="rounded border-[#E2DDD5]"
            />
            Share publicly to inspire other scholars
          </label>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[#121316] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#2A2C32]"
          >
            <Plus className="h-4 w-4" />
            Create Goal
          </button>
        </div>
      </form>

      {/* My Goals */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#121316]">
          Your Active Goals ({myGoals.length})
        </h2>

        <div className="grid gap-5 lg:grid-cols-2">
          {myGoals.map((goal) => {
            const info = describeScaffolding(goal.scaffoldingLevel);
            return (
              <div
                key={goal.id}
                className="rounded-2xl border border-[#E2DDD5] bg-white p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#64615B]">
                      <span>{goal.discipline}</span>
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() =>
                          patchGoal(goal.id, { isPublic: !goal.isPublic })
                        }
                        className="inline-flex items-center gap-1 hover:text-[#121316]"
                      >
                        {goal.isPublic ? (
                          <>
                            <Globe className="h-3 w-3" /> Public
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" /> Private
                          </>
                        )}
                      </button>
                    </div>
                    <h3 className="mt-1 text-lg font-bold text-[#121316]">
                      {goal.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#4A4742]">
                      {goal.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => deleteGoal(goal.id)}
                    className="text-[#64615B] hover:text-[#D94E28]"
                    title="Delete goal"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {/* Live Scaffolding Adjuster */}
                <div className="rounded-xl bg-[#FAF8F4] p-3 space-y-2">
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
                          g.id === goal.id ? { ...g, scaffoldingLevel: val } : g
                        )
                      );
                    }}
                    onMouseUp={(e) =>
                      patchGoal(goal.id, {
                        scaffoldingLevel: Number(
                          (e.target as HTMLInputElement).value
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
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D94E28] hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Regenerate plan for {goal.scaffoldingLevel}% scaffolding
                  </button>
                </div>

                {/* Milestones */}
                <div className="space-y-2">
                  {goal.milestones.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-start gap-2.5 rounded-lg border border-[#E2DDD5] p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          patchGoal(goal.id, { toggleMilestoneId: m.id })
                        }
                        className="mt-0.5 text-[#1F6F54]"
                      >
                        {m.completed ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Circle className="h-4 w-4 text-[#64615B]" />
                        )}
                      </button>
                      <div>
                        <div
                          className={`text-xs font-semibold ${
                            m.completed
                              ? "line-through text-[#64615B]"
                              : "text-[#121316]"
                          }`}
                        >
                          {m.title}
                        </div>
                        {m.guidance && goal.scaffoldingLevel >= 20 && (
                          <p className="mt-0.5 text-[11px] text-[#64615B]">
                            {m.guidance}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = newMilestoneByGoal[goal.id]?.trim();
                    if (!text) return;
                    patchGoal(goal.id, { newMilestoneTitle: text });
                    setNewMilestoneByGoal((prev) => ({
                      ...prev,
                      [goal.id]: "",
                    }));
                  }}
                >
                  <input
                    value={newMilestoneByGoal[goal.id] ?? ""}
                    onChange={(e) =>
                      setNewMilestoneByGoal((prev) => ({
                        ...prev,
                        [goal.id]: e.target.value,
                      }))
                    }
                    placeholder="Add custom milestone..."
                    className="flex-1 rounded-lg border border-[#E2DDD5] px-3 py-1.5 text-xs outline-none focus:border-[#121316]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-[#121316] px-3 py-1.5 text-xs font-semibold text-[#121316] hover:bg-[#121316] hover:text-white"
                  >
                    Add
                  </button>
                </form>
              </div>
            );
          })}
        </div>
      </section>

      {/* Inspiration from Others */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#D94E28]" />
          <h2 className="text-lg font-bold text-[#121316]">
            Get Inspiration from Others
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {inspirationGoals.map((insp) => (
            <div
              key={insp.id}
              className="rounded-2xl border border-[#E2DDD5] bg-white p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-center justify-between font-mono text-[11px] text-[#64615B]">
                  <span>{insp.discipline}</span>
                  <span>{insp.scaffoldingLevel}% Scaffolding</span>
                </div>
                <h3 className="mt-1.5 text-base font-bold text-[#121316]">
                  {insp.title}
                </h3>
                <p className="mt-1.5 text-xs text-[#4A4742]">
                  {insp.description}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleForkInspiration(insp)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#121316] px-3 py-2 text-xs font-semibold text-[#121316] hover:bg-[#121316] hover:text-white"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                Fork to My Goals
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
