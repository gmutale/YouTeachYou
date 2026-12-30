"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  FileUp,
  Globe,
  Loader2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { CreatorBuildQuota } from "@/lib/ai/buildManager";
import {
  getBuilderStrings,
  interpolateBuilderString,
} from "@/lib/ai/builderI18n";
import { formatPassesString, getPassesUiStrings } from "@/lib/passesI18n";
import type { PublishUniversityResult } from "@/lib/publish";
import type { AiBuildRecord } from "@/lib/types";

interface CourseOption {
  id: string;
  title: string;
}

export interface PromptToBuildPanelProps {
  universityId?: string;
  universityName?: string;
  courses?: CourseOption[];
  selectedCourseId?: string;
  languageTag?: string;
  initialConfigured?: boolean;
  initialBuilderPaid?: boolean;
  builderPassReason?: string;
  builderPriceConfigured?: boolean;
  isStudentAccount?: boolean;
  initialQuota?: CreatorBuildQuota;
  initialBuilds?: AiBuildRecord[];
  onNotice?: (message: string) => void;
}

export function PromptToBuildPanel({
  universityId,
  universityName,
  courses = [],
  selectedCourseId,
  languageTag,
  initialConfigured = true,
  initialBuilderPaid = false,
  builderPassReason,
  builderPriceConfigured = true,
  isStudentAccount = false,
  initialQuota,
  initialBuilds = [],
  onNotice,
}: PromptToBuildPanelProps) {
  const router = useRouter();
  const s = getBuilderStrings(languageTag);
  const passStrings = getPassesUiStrings(languageTag);
  const promptInputId = useId();
  const promptHelpId = useId();
  const reviseInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const [configured, setConfigured] = useState(initialConfigured);
  const [builderPaid, setBuilderPaid] = useState(initialBuilderPaid);
  const [quota, setQuota] = useState<CreatorBuildQuota | null>(
    initialQuota ?? null,
  );
  const [recentBuilds, setRecentBuilds] =
    useState<AiBuildRecord[]>(initialBuilds);
  const [activeBuild, setActiveBuild] = useState<AiBuildRecord | null>(() => {
    return (
      initialBuilds.find(
        (b) => b.status === "planned" || b.status === "running",
      ) ?? null
    );
  });

  const [prompt, setPrompt] = useState("");
  const [targetCourseId, setTargetCourseId] = useState(selectedCourseId ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [reviseText, setReviseText] = useState("");

  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Publish dry-run state
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishPreview, setPublishPreview] =
    useState<PublishUniversityResult | null>(null);
  const [selectedPublishCourseIds, setSelectedPublishCourseIds] = useState<
    string[]
  >([]);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Discard confirmation state
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [discardBusy, setDiscardBusy] = useState(false);

  useEffect(() => {
    if (initialQuota) return;
    let cancelled = false;
    async function loadInitial() {
      try {
        const qs = universityId
          ? `?universityId=${encodeURIComponent(universityId)}`
          : "";
        const res = await fetch(`/api/ai/builds${qs}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          configured: boolean;
          builderPaid?: boolean;
          quota: CreatorBuildQuota;
          builds: AiBuildRecord[];
        };
        if (cancelled) return;
        setConfigured(data.configured);
        if (typeof data.builderPaid === "boolean") {
          setBuilderPaid(data.builderPaid);
        }
        setQuota(data.quota);
        setRecentBuilds(data.builds ?? []);
        const runningOrPlanned = (data.builds ?? []).find(
          (b) => b.status === "planned" || b.status === "running",
        );
        if (runningOrPlanned) {
          setActiveBuild(runningOrPlanned);
        }
      } catch {
        // Ignore transient offline load error
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [initialQuota, universityId]);

  // Fallback polling while a build is in "running" state (e.g. after page reload)
  useEffect(() => {
    if (!activeBuild || activeBuild.status !== "running") return;
    let active = true;
    const interval = setInterval(async () => {
      if (!active) return;
      try {
        const res = await fetch(
          `/api/ai/builds/${encodeURIComponent(activeBuild.id)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { build?: AiBuildRecord };
        if (data.build && active) {
          setActiveBuild(data.build);
          if (data.build.status !== "running") {
            router.refresh();
          }
        }
      } catch {
        // Retry next tick
      }
    }, 1200);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeBuild?.id, activeBuild?.status, router]);

  function upsertRecent(build: AiBuildRecord) {
    setRecentBuilds((prev) => [
      build,
      ...prev.filter((item) => item.id !== build.id),
    ]);
  }

  function handleAddFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;
    setFiles((prev) => [...prev, ...picked].slice(0, 5));
    e.target.value = "";
  }

  function handleRemoveFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function applyExample(example: string) {
    setPrompt(example);
    setError(null);
    promptRef.current?.focus();
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setPublishPreview(null);
    setShowDiscardConfirm(false);

    try {
      const fd = new FormData();
      fd.append("prompt", prompt.trim());
      if (universityId) fd.append("universityId", universityId);
      if (targetCourseId) fd.append("courseId", targetCourseId);
      for (const file of files) {
        fd.append("files", file);
      }

      const res = await fetch("/api/ai/builds", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json().catch(() => ({}))) as {
        build?: AiBuildRecord;
        quota?: CreatorBuildQuota;
        error?: string;
        code?: string;
      };
      if (!res.ok || !data.build) {
        if (data.code === "BUILDER_PASS_REQUIRED") {
          setBuilderPaid(false);
        }
        setError(data.error || "Could not create a build plan.");
        return;
      }
      setActiveBuild(data.build);
      upsertRecent(data.build);
      if (data.quota) setQuota(data.quota);
      setFiles([]);
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevisePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBuild || !reviseText.trim() || busy) return;
    setBusy(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/revise`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback: reviseText.trim() }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        build?: AiBuildRecord;
        error?: string;
      };
      if (!res.ok || !data.build) {
        setError(data.error || "Could not update the plan.");
        return;
      }
      setActiveBuild(data.build);
      upsertRecent(data.build);
      setReviseText("");
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveAndBuild() {
    if (!activeBuild || busy) return;
    setBusy(true);
    setStopping(false);
    setError(null);
    setStatusMessage(null);
    setPublishPreview(null);
    setShowDiscardConfirm(false);

    // Optimistically move to running state
    setActiveBuild((prev) =>
      prev
        ? {
            ...prev,
            status: "running",
            progress: {
              ...prev.progress,
              currentStepLabel: "Starting build…",
            },
          }
        : prev,
    );

    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/execute`,
        {
          method: "POST",
          headers: { Accept: "text/event-stream" },
        },
      );

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(errData.error || "Could not start the build.");
        return;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const lines = frame.split("\n");
            let eventType = "message";
            let dataLine = "";
            for (const line of lines) {
              if (line.startsWith("event:")) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLine += line.slice(5).trim();
              }
            }
            if (!dataLine) continue;
            try {
              const payload = JSON.parse(dataLine) as {
                build?: AiBuildRecord;
                error?: string;
              };
              if (payload.build) {
                setActiveBuild(payload.build);
                upsertRecent(payload.build);
              }
              if (eventType === "error" && payload.error) {
                setError(payload.error);
              }
            } catch {
              // Ignore malformed SSE frame
            }
          }
        }
      } else {
        const data = (await res.json().catch(() => ({}))) as {
          build?: AiBuildRecord;
        };
        if (data.build) {
          setActiveBuild(data.build);
          upsertRecent(data.build);
        }
      }
      router.refresh();
    } catch {
      setError("Connection interrupted while building. Refresh to check status.");
    } finally {
      setBusy(false);
      setStopping(false);
    }
  }

  async function handleStopBuild() {
    if (!activeBuild || stopping) return;
    setStopping(true);
    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/stop`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        build?: AiBuildRecord;
      };
      if (data.build) {
        setActiveBuild(data.build);
        upsertRecent(data.build);
      }
    } catch {
      setError("Could not send stop request.");
    }
  }

  async function handlePreviewPublishAll() {
    if (!activeBuild || publishBusy) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/publish?dryRun=true`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => ({}))) as PublishUniversityResult & {
        error?: string;
      };
      if (!res.ok) {
        setPublishError(data.error || "Could not preview publishing.");
        setPublishPreview(null);
        return;
      }
      setPublishPreview(data);
      setSelectedPublishCourseIds(data.published.map((c) => c.courseId));
    } catch {
      setPublishError("Could not reach the server. Check your connection.");
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleConfirmPublishAll() {
    if (!activeBuild || publishBusy) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            selectedPublishCourseIds.length > 0
              ? { courseIds: selectedPublishCourseIds }
              : {},
          ),
        },
      );
      const data = (await res.json().catch(() => ({}))) as PublishUniversityResult & {
        error?: string;
      };
      if (!res.ok) {
        setPublishError(data.error || "Could not publish.");
        return;
      }
      setPublishPreview(null);
      const updated: AiBuildRecord = {
        ...activeBuild,
        publishedAt: new Date().toISOString(),
      };
      setActiveBuild(updated);
      upsertRecent(updated);
      setStatusMessage(s.publishSuccessNotice);
      onNotice?.(s.publishSuccessNotice);
      router.refresh();
    } catch {
      setPublishError("Could not reach the server. Check your connection.");
    } finally {
      setPublishBusy(false);
    }
  }

  async function handleDiscardBuild() {
    if (!activeBuild || discardBusy) return;
    setDiscardBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ai/builds/${encodeURIComponent(activeBuild.id)}/discard`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        build?: AiBuildRecord;
        error?: string;
      };
      if (!res.ok || !data.build) {
        setError(data.error || "Could not discard build.");
        return;
      }
      upsertRecent(data.build);
      setActiveBuild(null);
      setShowDiscardConfirm(false);
      setPublishPreview(null);
      setStatusMessage(s.discardSuccessNotice);
      onNotice?.(s.discardSuccessNotice);
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setDiscardBusy(false);
    }
  }

  const examples = universityId ? s.universityExamples : s.dashboardExamples;
  const heading = universityId
    ? interpolateBuilderString(s.headingUniversity, {
        universityName: universityName || "this university",
      })
    : s.headingDashboard;

  const createdUniversity = activeBuild?.createdResources.find(
    (r) => r.type === "university",
  );
  const previewUniversityId =
    createdUniversity?.id || activeBuild?.targetUniversityId;
  const createdCourses = (activeBuild?.createdResources ?? []).filter(
    (r) => r.type === "course",
  );
  const createdLessons = (activeBuild?.createdResources ?? []).filter(
    (r) => r.type === "item",
  );
  const createdQuizzes = (activeBuild?.createdResources ?? []).filter(
    (r) => r.type === "quiz",
  );
  const createdTranslations = (activeBuild?.createdResources ?? []).filter(
    (r) => r.type === "translation",
  );
  const createdPaths = (activeBuild?.createdResources ?? []).filter(
    (r) => r.type === "learningPath",
  );

  return (
    <section
      className="panel mb-6 space-y-4"
      aria-labelledby={`ptb-heading-${promptInputId}`}
    >
      <div className="row between flow items-start">
        <div>
          <div className="kicker">
            <Sparkles size={14} aria-hidden="true" />
            {s.kicker}
          </div>
          <h2 id={`ptb-heading-${promptInputId}`} className="mt-1">
            {heading}
          </h2>
          <p className="mt-1 !mb-0 text-sm">
            {universityId ? s.subtitleUniversity : s.subtitleDashboard}
          </p>
        </div>
        {activeBuild && activeBuild.status !== "running" && (
          <button
            type="button"
            className="btn compact pale"
            onClick={() => {
              setActiveBuild(null);
              setPublishPreview(null);
              setShowDiscardConfirm(false);
              setError(null);
            }}
          >
            {s.newBuildButton}
          </button>
        )}
      </div>

      {!builderPaid && !isStudentAccount && (
        <div
          role="status"
          className="rounded-lg border border-[#e3c8b7] bg-[#fdf5ee] px-3 py-2 text-sm text-[#7a3117]"
        >
          <span>
            {builderPassReason === "expired"
              ? passStrings.lockedBuilderExpiredNote
              : passStrings.lockedBuilderNote}{" "}
          </span>
          {builderPriceConfigured && (
            <Link href="/builder-pass" className="font-semibold underline">
              {formatPassesString(passStrings.buyThisPassLink, {
                pass: passStrings.passNames.builder,
              })}{" "}
              →
            </Link>
          )}
        </div>
      )}

      {!configured && (
        <div
          role="status"
          className="rounded-lg border border-[#e3c8b7] bg-[#fdf5ee] px-3 py-2 text-sm text-[#7a3117]"
        >
          {s.notConfiguredNotice}
        </div>
      )}

      {quota && (
        <p className="text-xs !my-0 text-[#506763]" role="status">
          {quota.remainingToday > 0
            ? interpolateBuilderString(s.quotaLine, {
                remaining: quota.remainingToday,
                dailyLimit: quota.dailyLimit,
                maxCourses: quota.maxCoursesPerBuild,
                maxLessons: quota.maxLessonsPerBuild,
              })
            : interpolateBuilderString(s.quotaExhausted, {
                dailyLimit: quota.dailyLimit,
              })}
        </p>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[#b9d4c6] bg-[#edf6f1] px-3 py-2 text-sm text-[#164a43]"
        >
          {statusMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#e0b4a6] bg-[#fdf1ed] px-3 py-2 text-sm text-[#8c3517]"
        >
          {error}
        </div>
      )}

      {/* 1. SINGLE TEXT BOX INPUT */}
      {!activeBuild && (
        <form onSubmit={handleCreatePlan} className="space-y-3">
          {universityId && courses.length > 0 && (
            <label className="block text-sm font-medium">
              {s.targetCourseLabel}
              <select
                className="mt-1 w-full rounded-lg border border-[#cdd5cc] bg-white px-3 py-2 text-sm"
                value={targetCourseId}
                onChange={(e) => setTargetCourseId(e.target.value)}
                disabled={busy}
              >
                <option value="">{s.targetWholeUniversity}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div>
            <label
              htmlFor={promptInputId}
              className="block text-sm font-semibold text-[#172f31]"
            >
              {s.promptLabel}
            </label>
            <textarea
              ref={promptRef}
              id={promptInputId}
              aria-describedby={promptHelpId}
              rows={3}
              maxLength={4000}
              required
              disabled={
                busy ||
                !configured ||
                !builderPaid ||
                quota?.remainingToday === 0
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                universityId
                  ? s.promptPlaceholderUniversity
                  : s.promptPlaceholderDashboard
              }
              className="mt-1.5 w-full rounded-lg border border-[#c8d0c7] bg-[#fffefa] px-3 py-2.5 text-base leading-relaxed text-[#172f31] placeholder:text-[#6b7f7b]"
            />
            <div
              id={promptHelpId}
              className="mt-2 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".txt,.md,.csv,.pdf,image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAddFiles}
                  className="sr-only"
                  aria-label={s.attachFilesButton}
                />
                <button
                  type="button"
                  className="btn compact pale min-h-[40px]"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy || !builderPaid || files.length >= 5}
                >
                  <FileUp size={15} aria-hidden="true" />
                  {s.attachFilesButton}
                </button>
                <span className="text-xs text-[#506763]">
                  {s.attachFilesHint}
                </span>
              </div>

              <button
                type="submit"
                className="btn min-h-[44px] w-full sm:w-auto"
                disabled={
                  busy ||
                  !prompt.trim() ||
                  !configured ||
                  !builderPaid ||
                  quota?.remainingToday === 0
                }
              >
                {busy ? (
                  <>
                    <Loader2
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                    {s.planningLabel}
                  </>
                ) : (
                  <>
                    <Sparkles size={16} aria-hidden="true" />
                    {s.createPlanButton}
                  </>
                )}
              </button>
            </div>
          </div>

          {files.length > 0 && (
            <ul
              className="flex flex-wrap gap-2 pt-1"
              aria-label="Attached files"
            >
              {files.map((file, idx) => (
                <li
                  key={`${file.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#cdd5cc] bg-[#f4f2ea] px-3 py-1 text-xs"
                >
                  <span className="max-w-[180px] truncate font-medium">
                    {file.name}
                  </span>
                  <button
                    type="button"
                    aria-label={interpolateBuilderString(s.removeFileLabel, {
                      name: file.name,
                    })}
                    onClick={() => handleRemoveFile(idx)}
                    className="rounded-full p-0.5 hover:bg-[#e1e6de]"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="pt-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#506763]">
              {s.examplesHeading}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => applyExample(example)}
                  disabled={busy}
                  className="rounded-lg border border-[#d6dcd3] bg-[#fffefa] px-3 py-2 text-left text-xs text-[#172f31] transition hover:border-[#164a43] hover:bg-[#f5f3ea]"
                >
                  “{example}”
                </button>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* 2. PLAN REVIEW & REVISION */}
      {activeBuild && activeBuild.status === "planned" && (
        <div className="space-y-4 rounded-xl border border-[#d2d9cf] bg-[#fffefa] p-4">
          <div className="row between flow">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#e6efe9] px-2.5 py-0.5 text-xs font-semibold text-[#164a43]">
                  {s.draftBadge}
                </span>
                <span className="text-xs text-[#506763]">
                  {interpolateBuilderString(s.planRevisionLabel, {
                    revision: activeBuild.planRevision,
                  })}
                </span>
                {activeBuild.isChildrenUniversity && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fdf1e8] px-2.5 py-0.5 text-xs font-semibold text-[#8c3517]">
                    <ShieldCheck size={13} aria-hidden="true" />
                    {s.childrenSafetyBadge}
                  </span>
                )}
              </div>
              <h3 className="!mt-2 !mb-1">{s.planHeading}</h3>
              <p className="!my-0 text-sm">{activeBuild.plan.summary}</p>
            </div>
          </div>

          {activeBuild.plan.targetUniversity && (
            <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
              <div className="kicker">
                {activeBuild.plan.targetUniversity.action === "create"
                  ? s.planUniversityCreate
                  : s.planUniversityUseExisting}
              </div>
              <div className="mt-1 font-semibold">
                {activeBuild.plan.targetUniversity.name}
              </div>
              {activeBuild.plan.targetUniversity.motto && (
                <div className="text-xs text-[#506763]">
                  {activeBuild.plan.targetUniversity.motto}
                </div>
              )}
              {activeBuild.plan.targetUniversity.manifesto && (
                <p className="!mt-1 !mb-0 text-xs">
                  {activeBuild.plan.targetUniversity.manifesto}
                </p>
              )}
            </div>
          )}

          {activeBuild.plan.courses.length > 0 && (
            <div className="space-y-2">
              <div className="kicker">{s.planCoursesHeading}</div>
              <ol className="space-y-2.5">
                {activeBuild.plan.courses.map((course, cIdx) => (
                  <li
                    key={`${course.title}-${cIdx}`}
                    className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm">{course.title}</strong>
                      <span className="rounded-full bg-[#e6efe9] px-2 py-0.5 text-[11px] font-semibold text-[#164a43]">
                        {course.action === "translate"
                          ? interpolateBuilderString(
                              s.planCourseActionTranslate,
                              { lang: course.targetTranslationLanguage || "" },
                            )
                          : course.action === "update"
                            ? s.planCourseActionUpdate
                            : s.planCourseActionCreate}
                      </span>
                    </div>
                    {course.description && (
                      <p className="!mt-1 !mb-1.5 text-xs">
                        {course.description}
                      </p>
                    )}
                    <div className="text-xs text-[#506763]">
                      {interpolateBuilderString(s.planLessonsCount, {
                        count: course.lessons.length,
                      })}{" "}
                      ·{" "}
                      {interpolateBuilderString(s.planQuizzesCount, {
                        count: course.quizzes.length,
                      })}
                    </div>
                    {course.lessons.length > 0 && (
                      <ul className="mt-2 space-y-1 border-t border-[#e5e9e2] pt-2 text-xs">
                        {course.lessons.map((lesson, lIdx) => (
                          <li key={`${lesson.title}-${lIdx}`}>
                            <span className="font-semibold uppercase text-[10px] text-[#34655c]">
                              {lesson.type}
                            </span>{" "}
                            · <span>{lesson.title}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {course.quizzes.length > 0 && (
                      <ul className="mt-1.5 space-y-1 text-xs text-[#506763]">
                        {course.quizzes.map((quiz, qIdx) => (
                          <li key={`${quiz.title}-${qIdx}`}>
                            Quiz: <strong>{quiz.title}</strong> (
                            {quiz.questionCount} questions
                            {quiz.focus ? ` · ${quiz.focus}` : ""})
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {activeBuild.plan.learningPaths.length > 0 && (
            <div className="space-y-1.5">
              <div className="kicker">{s.planPathsHeading}</div>
              <ul className="space-y-1 text-sm">
                {activeBuild.plan.learningPaths.map((p, idx) => (
                  <li
                    key={`${p.title}-${idx}`}
                    className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] px-3 py-2 text-xs"
                  >
                    <strong>{p.title}</strong>
                    {p.courseTitles.length > 0 && (
                      <span> — {p.courseTitles.join(" → ")}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form
            onSubmit={handleRevisePlan}
            className="space-y-2 border-t border-[#e0e5dc] pt-3"
          >
            <label
              htmlFor={reviseInputId}
              className="block text-xs font-semibold text-[#172f31]"
            >
              {s.reviseLabel}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id={reviseInputId}
                type="text"
                maxLength={2000}
                value={reviseText}
                onChange={(e) => setReviseText(e.target.value)}
                placeholder={s.revisePlaceholder}
                disabled={busy}
                className="flex-1 rounded-lg border border-[#c8d0c7] bg-white px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="btn compact pale min-h-[42px]"
                disabled={busy || !reviseText.trim()}
              >
                {busy ? s.revisingLabel : s.reviseButton}
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              className="btn min-h-[44px] w-full sm:w-auto"
              onClick={() => void handleApproveAndBuild()}
              disabled={busy}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              {s.approveButton}
            </button>
            <button
              type="button"
              className="btn compact pale min-h-[42px]"
              onClick={() => void handleDiscardBuild()}
              disabled={busy || discardBusy}
            >
              {s.startOverButton}
            </button>
          </div>
        </div>
      )}

      {/* 3. LIVE PROGRESS + STOP */}
      {activeBuild && activeBuild.status === "running" && (
        <div
          className="space-y-3 rounded-xl border border-[#c5d6cc] bg-[#f4f8f5] p-4"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="row between flow">
            <div className="flex items-center gap-2">
              <Loader2
                size={18}
                className="animate-spin text-[#164a43]"
                aria-hidden="true"
              />
              <h3 className="!my-0">{s.progressHeading}</h3>
            </div>
            <button
              type="button"
              className="btn compact pale min-h-[40px]"
              onClick={() => void handleStopBuild()}
              disabled={stopping}
            >
              <Square size={14} aria-hidden="true" />
              {stopping ? s.stoppingLabel : s.stopButton}
            </button>
          </div>

          <p className="!my-0 text-sm font-semibold text-[#164a43]">
            {activeBuild.progress.currentStepLabel}
          </p>

          <div>
            <progress
              className="w-full"
              value={activeBuild.progress.completedSteps}
              max={Math.max(1, activeBuild.progress.totalSteps)}
              aria-label={activeBuild.progress.currentStepLabel}
            />
            <div className="mt-1 text-xs text-[#506763]">
              {interpolateBuilderString(s.progressStepsCounter, {
                completed: activeBuild.progress.completedSteps,
                total: Math.max(1, activeBuild.progress.totalSteps),
              })}
            </div>
          </div>

          {activeBuild.progress.events.length > 0 && (
            <ul className="max-h-44 space-y-1 overflow-y-auto border-t border-[#d7e3dc] pt-2 text-xs">
              {activeBuild.progress.events.slice(-10).map((evt, idx) => (
                <li
                  key={`${evt.timestamp}-${idx}`}
                  className={
                    evt.kind === "refused" || evt.kind === "error"
                      ? "text-[#8c3517]"
                      : "text-[#324a48]"
                  }
                >
                  • {evt.label}
                  {evt.detail ? ` — ${evt.detail}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 4. PREVIEW, PUBLISH EVERYTHING, AND DISCARD */}
      {activeBuild &&
        (activeBuild.status === "completed" ||
          activeBuild.status === "stopped" ||
          activeBuild.status === "failed") && (
          <div className="space-y-4 rounded-xl border border-[#d2d9cf] bg-[#fffefa] p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#e6efe9] px-2.5 py-0.5 text-xs font-semibold text-[#164a43]">
                  {activeBuild.publishedAt ? "Published" : s.draftBadge}
                </span>
                {activeBuild.isChildrenUniversity && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fdf1e8] px-2.5 py-0.5 text-xs font-semibold text-[#8c3517]">
                    <ShieldCheck size={13} aria-hidden="true" />
                    {s.childrenSafetyBadge}
                  </span>
                )}
              </div>
              <h3 className="!mt-2 !mb-1">
                {activeBuild.status === "completed"
                  ? s.previewHeadingCompleted
                  : activeBuild.status === "stopped"
                    ? s.previewHeadingStopped
                    : s.previewHeadingFailed}
              </h3>
              {!activeBuild.publishedAt && (
                <p className="!my-0 text-sm text-[#506763]">
                  {s.previewDraftNotice}
                </p>
              )}
              {activeBuild.errorMessage && (
                <p className="!mt-1 text-sm text-[#8c3517]" role="alert">
                  {activeBuild.errorMessage}
                </p>
              )}
              <p className="!mt-1 text-xs text-[#506763]">
                {interpolateBuilderString(s.previewSummaryLine, {
                  courses: createdCourses.length,
                  lessons: createdLessons.length,
                  quizzes: createdQuizzes.length,
                  translations: createdTranslations.length,
                  paths: createdPaths.length,
                })}
              </p>
            </div>

            {createdUniversity && (
              <div className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3">
                <div className="row between flow">
                  <div>
                    <div className="kicker">{s.draftBadge}</div>
                    <strong className="text-base">
                      {createdUniversity.label}
                    </strong>
                  </div>
                  <Link
                    href={`/university?id=${encodeURIComponent(createdUniversity.id)}`}
                    className="btn compact pale"
                  >
                    {s.previewUniversityLink}
                  </Link>
                </div>
              </div>
            )}

            {createdCourses.length > 0 && (
              <ul className="space-y-2" aria-label="Created draft courses">
                {createdCourses.map((course) => {
                  const uniId = course.universityId || previewUniversityId;
                  const lessonCount = createdLessons.filter(
                    (l) => l.courseId === course.id,
                  ).length;
                  const quizCount = createdQuizzes.filter(
                    (q) => q.courseId === course.id,
                  ).length;
                  return (
                    <li
                      key={course.id}
                      className="rounded-lg border border-[#e0e5dc] bg-[#faf9f4] p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="text-sm">{course.label}</strong>
                            <span className="rounded-full bg-[#e6efe9] px-2 py-0.5 text-[11px] font-semibold text-[#164a43]">
                              {activeBuild.publishedAt
                                ? "Published"
                                : s.draftBadge}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-[#506763]">
                            {interpolateBuilderString(s.planLessonsCount, {
                              count: lessonCount,
                            })}{" "}
                            ·{" "}
                            {interpolateBuilderString(s.planQuizzesCount, {
                              count: quizCount,
                            })}
                          </div>
                        </div>
                        {uniId && (
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href={`/university?id=${encodeURIComponent(uniId)}&course=${encodeURIComponent(course.id)}&preview=learner#${encodeURIComponent(course.id)}`}
                              className="btn compact pale min-h-[38px]"
                            >
                              <Eye size={14} aria-hidden="true" />
                              {s.previewAsLearnerLink}
                            </Link>
                            <Link
                              href={`/university?id=${encodeURIComponent(uniId)}&course=${encodeURIComponent(course.id)}#${encodeURIComponent(course.id)}`}
                              className="text-link text-xs"
                            >
                              {s.editCourseOfferLink}
                            </Link>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {createdTranslations.length > 0 && (
              <ul className="space-y-1 text-xs">
                {createdTranslations.map((t) => (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e0e5dc] bg-[#faf9f4] px-3 py-2"
                  >
                    <span>
                      <strong>{t.label}</strong> ({s.draftBadge})
                    </span>
                    {t.universityId && t.courseId && (
                      <Link
                        href={`/university?id=${encodeURIComponent(t.universityId)}&course=${encodeURIComponent(t.courseId)}&preview=learner#${encodeURIComponent(t.courseId)}`}
                        className="text-link"
                      >
                        {s.previewAsLearnerLink}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {createdPaths.length > 0 && (
              <ul className="space-y-1 text-xs">
                {createdPaths.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e0e5dc] bg-[#faf9f4] px-3 py-2"
                  >
                    <span>
                      <strong>{p.label}</strong> ({s.draftBadge})
                    </span>
                    <Link
                      href={
                        p.universityId
                          ? `/university?id=${encodeURIComponent(p.universityId)}`
                          : "/goals"
                      }
                      className="text-link"
                    >
                      Open learning path
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {/* Publish everything (dry run first) + Discard this build */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#e0e5dc] pt-3">
              {previewUniversityId && !activeBuild.publishedAt && (
                <button
                  type="button"
                  className="btn min-h-[44px] w-full sm:w-auto"
                  onClick={() => void handlePreviewPublishAll()}
                  disabled={publishBusy || discardBusy}
                >
                  <Globe size={16} aria-hidden="true" />
                  {publishBusy ? s.publishPreviewBusy : s.publishAllButton}
                </button>
              )}

              {activeBuild.createdResources.length > 0 && (
                <button
                  type="button"
                  className="btn compact pale min-h-[42px]"
                  onClick={() => setShowDiscardConfirm((v) => !v)}
                  disabled={discardBusy || publishBusy}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  {s.discardButton}
                </button>
              )}

              <Link href="/account" className="text-link text-xs ml-auto">
                {s.viewAuditLogLink} →
              </Link>
            </div>

            {publishError && (
              <div
                role="alert"
                className="rounded-lg border border-[#e0b4a6] bg-[#fdf1ed] p-3 text-sm text-[#8c3517]"
              >
                <p className="!my-0">{publishError}</p>
                <Link
                  href="/publish"
                  className="mt-1 inline-block text-xs font-semibold underline"
                >
                  {s.publishPassLink} →
                </Link>
              </div>
            )}

            {publishPreview && (
              <div className="space-y-3 rounded-lg border border-[#b9d4c6] bg-[#edf6f1] p-3">
                <div className="kicker">{s.publishDryRunHeading}</div>
                <p className="!my-0 text-sm">
                  <strong>{publishPreview.university.name}</strong>:{" "}
                  <code>{publishPreview.university.previousVisibility}</code> →{" "}
                  <code>{publishPreview.university.visibility}</code>
                </p>

                {publishPreview.published.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-[#164a43]">
                      {s.publishWillPublishHeading} (
                      {publishPreview.published.length})
                    </div>
                    <ul className="mt-1 space-y-1 text-xs">
                      {publishPreview.published.map((c) => {
                        const checked = selectedPublishCourseIds.includes(
                          c.courseId,
                        );
                        return (
                          <li key={c.courseId}>
                            <label className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setSelectedPublishCourseIds((prev) =>
                                    e.target.checked
                                      ? [...prev, c.courseId]
                                      : prev.filter((id) => id !== c.courseId),
                                  );
                                }}
                              />
                              <span>
                                <strong>{c.title}</strong> ({c.itemCount} items)
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {publishPreview.skipped.length > 0 && (
                  <div>
                    <div className="text-xs font-semibold text-[#8c3517]">
                      {s.publishSkippedHeading} ({publishPreview.skipped.length})
                    </div>
                    <ul className="mt-1 space-y-1 text-xs text-[#506763]">
                      {publishPreview.skipped.map((c) => (
                        <li key={c.courseId}>
                          {c.title || c.courseId} — {c.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn compact min-h-[42px]"
                    onClick={() => void handleConfirmPublishAll()}
                    disabled={publishBusy}
                  >
                    {publishBusy
                      ? s.publishConfirmingLabel
                      : s.publishConfirmButton}
                  </button>
                  <button
                    type="button"
                    className="btn compact pale min-h-[42px]"
                    onClick={() => setPublishPreview(null)}
                    disabled={publishBusy}
                  >
                    {s.publishCancelButton}
                  </button>
                </div>
              </div>
            )}

            {showDiscardConfirm && (
              <div
                role="region"
                aria-label={s.discardConfirmHeading}
                className="space-y-2.5 rounded-lg border border-[#e0b4a6] bg-[#fdf1ed] p-3"
              >
                <strong className="block text-sm text-[#8c3517]">
                  {s.discardConfirmHeading}
                </strong>
                <p className="!my-0 text-xs text-[#506763]">
                  {s.discardConfirmIntro}
                </p>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-[#172f31]">
                  {activeBuild.createdResources.map((r) => (
                    <li key={`${r.type}-${r.id}`}>
                      • <span className="uppercase text-[10px]">{r.type}</span>:{" "}
                      <strong>{r.label}</strong>
                    </li>
                  ))}
                </ul>
                <p className="!my-0 text-xs font-medium text-[#164a43]">
                  {s.discardConfirmSafety}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    className="btn compact min-h-[40px] !bg-[#8c3517]"
                    onClick={() => void handleDiscardBuild()}
                    disabled={discardBusy}
                  >
                    {discardBusy ? s.discardingLabel : s.discardConfirmYes}
                  </button>
                  <button
                    type="button"
                    className="btn compact pale min-h-[40px]"
                    onClick={() => setShowDiscardConfirm(false)}
                    disabled={discardBusy}
                  >
                    {s.publishCancelButton}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

      {/* RECENT BUILDS DRAWER */}
      {recentBuilds.length > 0 && (
        <details className="border-t border-[#e0e5dc] pt-2 text-xs">
          <summary className="text-xs font-semibold text-[#506763]">
            {interpolateBuilderString(s.recentBuildsSummary, {
              count: recentBuilds.length,
            })}
          </summary>
          <ul className="mt-2 space-y-1.5">
            {recentBuilds.slice(0, 8).map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#e5e9e2] bg-[#faf9f4] px-2.5 py-1.5"
              >
                <button
                  type="button"
                  className="text-left font-medium text-[#172f31] underline"
                  onClick={() => {
                    setActiveBuild(b);
                    setPublishPreview(null);
                    setShowDiscardConfirm(false);
                    setError(null);
                  }}
                >
                  {b.name}
                </button>
                <span className="text-[11px] text-[#506763]">
                  {b.publishedAt ? "published" : b.status} ·{" "}
                  {b.createdResources.length} items
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
