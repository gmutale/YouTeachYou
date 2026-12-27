"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Circle,
  Copy,
  Globe,
  Lock,
  Plus,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import type { SessionUser } from "@/lib/session";
import type { CollabMode, University, Visibility } from "@/lib/types";

interface UniversityBuilderProps {
  initialUniversities: University[];
  initialActiveId?: string;
  currentUser: SessionUser;
}

export function UniversityBuilder({
  initialUniversities,
  initialActiveId,
  currentUser,
}: UniversityBuilderProps) {
  const [universities, setUniversities] =
    useState<University[]>(initialUniversities);
  const [selectedId, setSelectedId] = useState<string>(
    initialActiveId && initialUniversities.some((u) => u.id === initialActiveId)
      ? initialActiveId
      : initialUniversities[0]?.id ?? ""
  );

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newMotto, setNewMotto] = useState("");
  const [newManifesto, setNewManifesto] = useState("");
  const [newVis, setNewVis] = useState<Visibility>("private");
  const [newCollab, setNewCollab] = useState<CollabMode>("solo");

  const [newCourseTitle, setNewCourseTitle] = useState("");
  const [newCourseDept, setNewCourseDept] = useState("");
  const [itemTitleByCourse, setItemTitleByCourse] = useState<
    Record<string, string>
  >({});
  const [itemTypeByCourse, setItemTypeByCourse] = useState<
    Record<string, "lecture" | "reading" | "note" | "project">
  >({});
  const [inviteEmail, setInviteEmail] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);
  const [busy, setBusy] = useState(false);

  const activeUni = universities.find((u) => u.id === selectedId);
  const canEdit = activeUni
    ? activeUni.ownerEmail === currentUser.email ||
      activeUni.collaborators.includes(currentUser.email) ||
      activeUni.collabMode === "open"
    : false;

  function replaceUniversity(updated: University) {
    setUniversities((prev) =>
      prev.map((u) => (u.id === updated.id ? updated : u))
    );
  }

  async function handleCreateUniversity(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/universities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          motto: newMotto,
          manifesto: newManifesto,
          visibility: newVis,
          collabMode: newCollab,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { university: University };
        setUniversities((prev) => [data.university, ...prev]);
        setSelectedId(data.university.id);
        setShowCreate(false);
        setNewName("");
        setNewMotto("");
        setNewManifesto("");
      }
    } finally {
      setBusy(false);
    }
  }

  async function patchActive(payload: Record<string, unknown>) {
    if (!activeUni) return;
    const res = await fetch(`/api/universities/${activeUni.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as { university: University };
      replaceUniversity(data.university);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#121316]">
            University Architect
          </h1>
          <p className="text-sm text-[#64615B]">
            Create, curate, keep private or share, collaborate or go completely solo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#121316] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2A2C32]"
        >
          <Plus className="h-4 w-4" />
          New University
        </button>
      </div>

      {/* Create University Drawer */}
      {showCreate && (
        <form
          onSubmit={handleCreateUniversity}
          className="rounded-2xl border border-[#121316] bg-white p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-[#121316]">
            Charter a New University
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#121316] mb-1">
                University Name *
              </label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Institute of Sovereign Systems"
                className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#121316] mb-1">
                Motto
              </label>
              <input
                value={newMotto}
                onChange={(e) => setNewMotto(e.target.value)}
                placeholder="e.g., First principles over credentials"
                className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#121316] mb-1">
              Manifesto
            </label>
            <textarea
              rows={2}
              value={newManifesto}
              onChange={(e) => setNewManifesto(e.target.value)}
              placeholder="What does this university exist to explore?"
              className="w-full rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#121316] mb-1">
                Privacy
              </label>
              <select
                value={newVis}
                onChange={(e) => setNewVis(e.target.value as Visibility)}
                className="w-full rounded-lg border border-[#E2DDD5] bg-white px-3 py-2 text-sm"
              >
                <option value="private">Private Vault (Only You)</option>
                <option value="invite-only">Invite-Only</option>
                <option value="public">Public Commons</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#121316] mb-1">
                Collaboration
              </label>
              <select
                value={newCollab}
                onChange={(e) => setNewCollab(e.target.value as CollabMode)}
                className="w-full rounded-lg border border-[#E2DDD5] bg-white px-3 py-2 text-sm"
              >
                <option value="solo">Solo (Don&apos;t Collaborate)</option>
                <option value="invite">By Invitation Only</option>
                <option value="open">Open Co-Creation</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[#E2DDD5] px-4 py-2 text-xs font-semibold text-[#4A4742]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#D94E28] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83E1D]"
            >
              {busy ? "Creating..." : "Create University"}
            </button>
          </div>
        </form>
      )}

      {/* University Switcher Pills */}
      <div className="flex flex-wrap gap-2">
        {universities.map((u) => {
          const isSelected = u.id === activeUni?.id;
          return (
            <button
              key={u.id}
              type="button"
              onClick={() => setSelectedId(u.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                isSelected
                  ? "border-[#121316] bg-[#121316] text-white"
                  : "border-[#E2DDD5] bg-white text-[#121316] hover:border-[#121316]"
              }`}
            >
              {u.visibility === "private" ? (
                <Lock className="h-3.5 w-3.5" />
              ) : u.visibility === "public" ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <Users className="h-3.5 w-3.5" />
              )}
              <span>{u.name}</span>
              {u.ownerEmail !== currentUser.email && (
                <span className="rounded bg-black/10 px-1.5 py-0.5 font-mono text-[10px]">
                  Community
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeUni && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left Column: Charter & Total Freedom Controls */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#E2DDD5] bg-white p-6 space-y-4">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-wider text-[#64615B]">
                  Charter · Founded by {activeUni.ownerName}
                </div>
                <h2 className="mt-1 text-xl font-bold text-[#121316]">
                  {activeUni.name}
                </h2>
                <p className="mt-1 text-xs italic text-[#64615B]">
                  “{activeUni.motto}”
                </p>
                <p className="mt-3 text-sm text-[#4A4742] leading-relaxed">
                  {activeUni.manifesto}
                </p>
              </div>

              <div className="border-t border-[#E2DDD5] pt-4 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#121316]">
                  <Shield className="h-3.5 w-3.5 text-[#D94E28]" />
                  Total Freedom Controls
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#64615B] mb-1">
                    Visibility
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["private", "invite-only", "public"] as Visibility[]).map(
                      (vis) => (
                        <button
                          key={vis}
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            patchActive({
                              action: "updateSettings",
                              visibility: vis,
                            })
                          }
                          className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold capitalize transition ${
                            activeUni.visibility === vis
                              ? "border-[#121316] bg-[#121316] text-white"
                              : "border-[#E2DDD5] bg-[#FAF8F4] text-[#4A4742] hover:border-[#121316]"
                          } disabled:opacity-60`}
                        >
                          {vis}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase text-[#64615B] mb-1">
                    Collaboration
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["solo", "invite", "open"] as CollabMode[]).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            patchActive({
                              action: "updateSettings",
                              collabMode: mode,
                            })
                          }
                          className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold capitalize transition ${
                            activeUni.collabMode === mode
                              ? "border-[#1F6F54] bg-[#1F6F54] text-white"
                              : "border-[#E2DDD5] bg-[#FAF8F4] text-[#4A4742] hover:border-[#121316]"
                          } disabled:opacity-60`}
                        >
                          {mode}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Invite & Collaborators */}
                {activeUni.collabMode !== "solo" && (
                  <div className="rounded-xl bg-[#FAF8F4] p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#64615B]">
                        Invite Code:{" "}
                        <strong className="text-[#121316]">
                          {activeUni.inviteCode}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(activeUni.inviteCode);
                          setCopiedCode(true);
                          setTimeout(() => setCopiedCode(false), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D94E28]"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedCode ? "Copied" : "Copy"}
                      </button>
                    </div>

                    {canEdit && (
                      <form
                        className="flex gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!inviteEmail.trim()) return;
                          patchActive({
                            action: "inviteCollaborator",
                            collaboratorEmail: inviteEmail,
                          });
                          setInviteEmail("");
                        }}
                      >
                        <input
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="Invite scholar email..."
                          className="flex-1 rounded-lg border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#121316]"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-[#121316] px-2.5 py-1.5 text-xs font-semibold text-white"
                          title="Invite"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    )}

                    {activeUni.collaborators.length > 0 && (
                      <div className="space-y-1">
                        {activeUni.collaborators.map((email) => (
                          <div
                            key={email}
                            className="flex items-center justify-between text-xs text-[#4A4742]"
                          >
                            <span className="font-mono truncate">{email}</span>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() =>
                                  patchActive({
                                    action: "removeCollaborator",
                                    collaboratorEmail: email,
                                  })
                                }
                                className="text-[#64615B] hover:text-[#D94E28]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right 2 Columns: Curriculum & Courses */}
          <div className="lg:col-span-2 space-y-5">
            {canEdit && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCourseTitle.trim()) return;
                  patchActive({
                    action: "addCourse",
                    courseTitle: newCourseTitle,
                    department: newCourseDept,
                  });
                  setNewCourseTitle("");
                  setNewCourseDept("");
                }}
                className="flex flex-col sm:flex-row gap-2 rounded-2xl border border-[#E2DDD5] bg-white p-4"
              >
                <input
                  value={newCourseTitle}
                  onChange={(e) => setNewCourseTitle(e.target.value)}
                  placeholder="New course or seminar title..."
                  className="flex-1 rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
                />
                <input
                  value={newCourseDept}
                  onChange={(e) => setNewCourseDept(e.target.value)}
                  placeholder="Department (optional)"
                  className="sm:w-44 rounded-lg border border-[#E2DDD5] px-3 py-2 text-sm outline-none focus:border-[#121316]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#121316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2C32]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Course
                </button>
              </form>
            )}

            {activeUni.courses.map((course) => (
              <div
                key={course.id}
                className="rounded-2xl border border-[#E2DDD5] bg-white p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#64615B]">
                      {course.department}
                    </span>
                    <h3 className="text-lg font-bold text-[#121316]">
                      {course.title}
                    </h3>
                  </div>
                  <span className="rounded-full border border-[#E2DDD5] bg-[#FAF8F4] px-2.5 py-0.5 font-mono text-[11px] text-[#64615B]">
                    Visibility: {course.visibilityOverride}
                  </span>
                </div>

                {/* Curated Items */}
                <div className="space-y-2">
                  {course.items.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#E2DDD5] p-4 text-xs text-[#64615B]">
                      No curated lectures, readings, or notes yet. Add one below or
                      curate from Lecture Streams.
                    </p>
                  ) : (
                    course.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-[#E2DDD5] bg-[#FAF8F4] p-3"
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() =>
                              patchActive({
                                action: "toggleItem",
                                courseId: course.id,
                                itemId: item.id,
                              })
                            }
                            className="mt-0.5 text-[#1F6F54] disabled:opacity-50"
                          >
                            {item.completed ? (
                              <CheckCircle2 className="h-4 w-4" />
                            ) : (
                              <Circle className="h-4 w-4 text-[#64615B]" />
                            )}
                          </button>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-[#121316] px-1.5 py-0.5 font-mono text-[10px] uppercase text-white">
                                {item.type}
                              </span>
                              <span
                                className={`text-sm font-semibold ${
                                  item.completed
                                    ? "line-through text-[#64615B]"
                                    : "text-[#121316]"
                                }`}
                              >
                                {item.title}
                              </span>
                            </div>
                            {(item.authorName || item.notes) && (
                              <p className="mt-1 text-xs text-[#64615B]">
                                {item.authorName && (
                                  <span className="font-medium text-[#121316]">
                                    {item.authorName}
                                  </span>
                                )}
                                {item.authorName && item.notes && " · "}
                                {item.notes}
                              </p>
                            )}
                          </div>
                        </div>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              patchActive({
                                action: "removeItem",
                                courseId: course.id,
                                itemId: item.id,
                              })
                            }
                            className="text-[#64615B] hover:text-[#D94E28]"
                            title="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Add Curated Item */}
                {canEdit && (
                  <form
                    className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#E2DDD5]"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const title = itemTitleByCourse[course.id]?.trim();
                      if (!title) return;
                      patchActive({
                        action: "addItem",
                        courseId: course.id,
                        item: {
                          type: itemTypeByCourse[course.id] ?? "reading",
                          title,
                        },
                      });
                      setItemTitleByCourse((prev) => ({
                        ...prev,
                        [course.id]: "",
                      }));
                    }}
                  >
                    <select
                      value={itemTypeByCourse[course.id] ?? "reading"}
                      onChange={(e) =>
                        setItemTypeByCourse((prev) => ({
                          ...prev,
                          [course.id]: e.target.value as
                            | "lecture"
                            | "reading"
                            | "note"
                            | "project",
                        }))
                      }
                      className="rounded-lg border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      <option value="reading">Reading</option>
                      <option value="lecture">Lecture</option>
                      <option value="note">Note</option>
                      <option value="project">Project</option>
                    </select>
                    <input
                      value={itemTitleByCourse[course.id] ?? ""}
                      onChange={(e) =>
                        setItemTitleByCourse((prev) => ({
                          ...prev,
                          [course.id]: e.target.value,
                        }))
                      }
                      placeholder="Add paper, lecture, note, or project..."
                      className="flex-1 rounded-lg border border-[#E2DDD5] px-3 py-1.5 text-xs outline-none focus:border-[#121316]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-[#121316] px-3 py-1.5 text-xs font-semibold text-[#121316] hover:bg-[#121316] hover:text-white"
                    >
                      Curate Item
                    </button>
                  </form>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
