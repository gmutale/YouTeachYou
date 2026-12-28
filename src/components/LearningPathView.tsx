"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowRightCircle,
  CheckCircle2,
  Clock,
  Compass,
  List,
  Map as MapIcon,
  WifiOff,
} from "lucide-react";
import {
  computeLearningPathMapLayout,
  type LearningPathView as LearningPathViewData,
  type PathStepStatus,
  type ResolvedPathStep,
} from "@/lib/learningPathsShared";
import { createPathTranslator, type PathStrings } from "@/lib/pathI18n";

interface LearningPathViewProps {
  path: LearningPathViewData;
  languageTag?: string;
  offlineMode?: boolean;
  downloadedCourseKeys?: Set<string>;
  onOpenOfflineCourse?: (universityId: string, courseId: string) => void;
  defaultView?: "map" | "list";
  compact?: boolean;
}

function StatusBadge({
  status,
  t,
}: {
  status: PathStepStatus;
  t: (key: keyof PathStrings, vars?: Record<string, string | number>) => string;
}) {
  if (status === "done") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#174b41] px-2 py-0.5 text-[11px] font-semibold text-[#faf9f4]">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        <span>{t("statusDone")}</span>
      </span>
    );
  }
  if (status === "next") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#b6421e] px-2 py-0.5 text-[11px] font-semibold text-white">
        <ArrowRightCircle className="h-3 w-3" aria-hidden="true" />
        <span>{t("statusNext")}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#b6c5bd] bg-[#eeefe6] px-2 py-0.5 text-[11px] font-semibold text-[#506763]">
      <Clock className="h-3 w-3" aria-hidden="true" />
      <span>{t("statusWaiting")}</span>
    </span>
  );
}

function stepCardClass(status: PathStepStatus, isPrimaryNext: boolean): string {
  if (status === "done") {
    return "border-2 border-[#174b41] bg-[#e6f0ec] text-[#173e38] shadow-xs hover:bg-[#dcebe5]";
  }
  if (status === "next") {
    return isPrimaryNext
      ? "border-2 border-[#df6131] bg-[#fff7f0] text-[#172f31] ring-2 ring-[#df6131]/30 shadow-sm hover:bg-[#ffefe2]"
      : "border-2 border-[#df6131] bg-[#fffaf5] text-[#172f31] shadow-xs hover:bg-[#fff3e6]";
  }
  return "border border-dashed border-[#9eb0a9] bg-[#faf9f4]/95 text-[#506763] opacity-75 hover:opacity-100 focus-visible:opacity-100";
}

function buildCurvedPath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  cx: number,
  cy: number,
  kind: "root" | "prereq",
): string {
  const mx = (fromX + toX) / 2;
  const my = (fromY + toY) / 2;
  if (kind === "root") {
    // Subtle organic curve radiating outward from the centre goal
    const dx = toX - fromX;
    const dy = toY - fromY;
    const nx = -dy * 0.08;
    const ny = dx * 0.08;
    return `M ${fromX} ${fromY} Q ${mx + nx} ${my + ny} ${toX} ${toY}`;
  }
  // Gently curve prerequisite links outward away from the centre
  const outX = mx - cx;
  const outY = my - cy;
  const len = Math.hypot(outX, outY) || 1;
  const bend = 22;
  const ctrlX = mx + (outX / len) * bend;
  const ctrlY = my + (outY / len) * bend;
  return `M ${fromX} ${fromY} Q ${ctrlX} ${ctrlY} ${toX} ${toY}`;
}

export function LearningPathView({
  path,
  languageTag,
  offlineMode = false,
  downloadedCourseKeys,
  onOpenOfflineCourse,
  defaultView,
  compact = false,
}: LearningPathViewProps) {
  const { t } = createPathTranslator(languageTag);
  const markerIdBase = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [viewMode, setViewMode] = useState<"map" | "list">(
    defaultView ?? "map",
  );
  const [userChoseView, setUserChoseView] = useState(Boolean(defaultView));
  const [offlineInfo, setOfflineInfo] = useState<string | null>(null);
  const nodeRefs = useRef<Array<HTMLElement | null>>([]);

  // Automatically default to List view on small screens unless the user explicitly toggled
  useEffect(() => {
    if (userChoseView || typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 640px)");
    const sync = () => setViewMode(mq.matches ? "list" : "map");
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [userChoseView]);

  const layout = useMemo(
    () => computeLearningPathMapLayout(path.steps),
    [path.steps],
  );

  const stepById = useMemo(
    () => new Map(path.steps.map((s) => [s.id, s])),
    [path.steps],
  );

  function prereqTitlesFor(step: ResolvedPathStep): string {
    return step.prerequisiteStepIds
      .map((pid) => stepById.get(pid)?.translatedTitle)
      .filter((title): title is string => Boolean(title))
      .join(", ");
  }

  function handleOfflineActivate(step: ResolvedPathStep) {
    const key = `${step.universityId}::${step.courseId}`;
    if (downloadedCourseKeys?.has(key) && onOpenOfflineCourse) {
      setOfflineInfo(null);
      onOpenOfflineCourse(step.universityId, step.courseId);
      return;
    }
    setOfflineInfo(
      `${step.translatedTitle}: ${t("notDownloadedOffline")}`,
    );
  }

  function handleMapKeyDown(
    e: React.KeyboardEvent<HTMLElement>,
    index: number,
  ) {
    const total = path.steps.length;
    if (total <= 1) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (index + 1) % total;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (index - 1 + total) % total;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = total - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      nodeRefs.current[nextIdx]?.focus();
    }
  }

  if (path.steps.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#d9ded6] bg-[#faf9f4] p-4 text-xs text-[#506763]">
        {t("noCoursesInPath")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header bar: progress summary + Map / List switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#506763]">
          <span className="font-semibold text-[#173e38]">
            {t("coursesCompleted", {
              done: path.completedCoursesCount,
              total: path.totalCoursesCount,
            })}
          </span>
          <span aria-hidden="true">·</span>
          <span>{t("prerequisitesAdviceNote")}</span>
        </div>

        <div
          role="group"
          aria-label={t("viewModeLabel")}
          className="inline-flex rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === "map"}
            onClick={() => {
              setUserChoseView(true);
              setViewMode("map");
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === "map"
                ? "bg-[#174b41] text-[#faf9f4]"
                : "text-[#173e38] hover:bg-[#eeefe6]"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("mapView")}</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => {
              setUserChoseView(true);
              setViewMode("list");
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === "list"
                ? "bg-[#174b41] text-[#faf9f4]"
                : "text-[#173e38] hover:bg-[#eeefe6]"
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("listView")}</span>
          </button>
        </div>
      </div>

      {/* Status legend (never relying on colour alone) */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#506763]">
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status="done" t={t} />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status="next" t={t} />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status="waiting" t={t} />
          <span>({t("stillOpenHint")})</span>
        </span>
      </div>

      {offlineInfo && (
        <div
          role="status"
          className="rounded-lg border border-[#d9ded6] bg-[#fff7f0] px-3 py-2 text-xs text-[#8c3517] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {offlineInfo}
          </span>
          <button
            type="button"
            onClick={() => setOfflineInfo(null)}
            className="underline font-semibold"
          >
            {t("cancel")}
          </button>
        </div>
      )}

      {/* MAP VIEW */}
      {viewMode === "map" ? (
        <div
          role="region"
          aria-label={t("mapAriaLabel", { title: path.translatedTitle })}
          className="relative w-full overflow-x-auto rounded-2xl border border-[#d9ded6] bg-[#faf9f4]"
        >
          <div
            className="relative mx-auto"
            style={{
              minWidth: compact ? "580px" : "660px",
              aspectRatio: `${layout.width} / ${layout.height}`,
              minHeight: compact ? "380px" : "440px",
            }}
          >
            {/* Background SVG links */}
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                <marker
                  id={`${markerIdBase}-done`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#174b41" />
                </marker>
                <marker
                  id={`${markerIdBase}-wait`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#8fa39e" />
                </marker>
              </defs>

              {/* Soft guide ring around centre */}
              <circle
                cx={layout.center.x}
                cy={layout.center.y}
                r={Math.min(layout.width, layout.height) * 0.27}
                fill="none"
                stroke="#e5e8df"
                strokeWidth="1"
                strokeDasharray="4 6"
              />

              {layout.edges.map((edge) => {
                const d = buildCurvedPath(
                  edge.fromX,
                  edge.fromY,
                  edge.toX,
                  edge.toY,
                  layout.center.x,
                  layout.center.y,
                  edge.kind,
                );
                const isWaitingPrereq = edge.kind === "prereq" && !edge.satisfied;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    fill="none"
                    stroke={isWaitingPrereq ? "#8fa39e" : "#174b41"}
                    strokeWidth={isWaitingPrereq ? 2 : 2.5}
                    strokeDasharray={isWaitingPrereq ? "6 5" : undefined}
                    strokeOpacity={isWaitingPrereq ? 0.75 : 0.85}
                    markerEnd={
                      edge.kind === "prereq"
                        ? `url(#${markerIdBase}-${isWaitingPrereq ? "wait" : "done"})`
                        : undefined
                    }
                  />
                );
              })}
            </svg>

            {/* Central Goal Node */}
            <div
              style={{
                left: `${layout.center.xPct}%`,
                top: `${layout.center.yPct}%`,
              }}
              className="pointer-events-none absolute z-10 w-[168px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-[#df6131] bg-[#174b41] px-3 py-2.5 text-center text-[#faf9f4] shadow-md"
            >
              <div className="inline-flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#f7d8c6]">
                <Compass className="h-3 w-3" aria-hidden="true" />
                <span>{t("goalCenterLabel")}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 font-serif text-sm font-semibold leading-tight">
                {path.translatedTitle}
              </div>
              <div className="mt-1 text-[11px] text-[#dce8e2]">
                {t("progressSummary", {
                  done: path.completedCoursesCount,
                  total: path.totalCoursesCount,
                })}
              </div>
            </div>

            {/* Course Nodes (real interactive links/buttons, keyboard reachable) */}
            {path.steps.map((step, index) => {
              const pos = layout.nodes.find((n) => n.stepId === step.id);
              if (!pos) return null;
              const prereqsText = prereqTitlesFor(step);
              const isDownloaded = downloadedCourseKeys?.has(
                `${step.universityId}::${step.courseId}`,
              );
              const statusWord =
                step.status === "done"
                  ? t("statusDone")
                  : step.status === "next"
                    ? t("statusNext")
                    : t("statusWaiting");
              const accessibleLabel = [
                `${index + 1}. ${step.translatedTitle}`,
                step.universityName,
                statusWord,
                t("itemsCompleted", {
                  done: step.completedCount,
                  total: step.totalCount,
                }),
                prereqsText ? t("suggestedAfter", { courses: prereqsText }) : "",
                step.status === "waiting" ? t("stillOpenHint") : "",
              ]
                .filter(Boolean)
                .join(". ");

              const nodeContent = (
                <>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-bold opacity-75">
                      #{index + 1}
                    </span>
                    <StatusBadge status={step.status} t={t} />
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs font-bold leading-snug">
                    {step.translatedTitle}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] opacity-80">
                    {step.universityName}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-medium">
                    <span>
                      {t("itemsCompleted", {
                        done: step.completedCount,
                        total: step.totalCount,
                      })}
                    </span>
                    <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </div>
                  {step.status === "waiting" && prereqsText && (
                    <div className="mt-1 truncate border-t border-current/15 pt-1 text-[10px]">
                      {t("suggestedAfter", { courses: prereqsText })}
                    </div>
                  )}
                  {step.creditedTeachBacks &&
                    step.creditedTeachBacks.length > 0 && (
                      <div className="mt-1 truncate border-t border-current/15 pt-1 text-[10px] font-semibold text-[#174b41]">
                        {t("teachBacksShared", {
                          titles: step.creditedTeachBacks
                            .map((tb) => tb.title)
                            .join(", "),
                        })}
                      </div>
                    )}
                  {offlineMode && (
                    <div className="mt-0.5 text-[10px] font-semibold">
                      {isDownloaded
                        ? t("openOfflineCourse")
                        : t("notDownloadedOffline").split("—")[0].trim()}
                    </div>
                  )}
                </>
              );

              const sharedClass = `absolute z-20 block w-[178px] -translate-x-1/2 -translate-y-1/2 rounded-xl p-2.5 text-left transition ${stepCardClass(
                step.status,
                step.isPrimaryNext,
              )}`;

              if (offlineMode) {
                return (
                  <button
                    key={step.id}
                    ref={(el) => {
                      nodeRefs.current[index] = el;
                    }}
                    type="button"
                    aria-label={accessibleLabel}
                    onClick={() => handleOfflineActivate(step)}
                    onKeyDown={(e) => handleMapKeyDown(e, index)}
                    style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
                    className={sharedClass}
                  >
                    {nodeContent}
                  </button>
                );
              }

              return (
                <Link
                  key={step.id}
                  ref={(el) => {
                    nodeRefs.current[index] = el;
                  }}
                  href={step.href}
                  aria-label={accessibleLabel}
                  onKeyDown={(e) => handleMapKeyDown(e, index)}
                  style={{ left: `${pos.xPct}%`, top: `${pos.yPct}%` }}
                  className={sharedClass}
                >
                  {nodeContent}
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        /* LIST VIEW (accessible screen-reader + keyboard + mobile default) */
        <ol
          aria-label={t("listAriaLabel", { title: path.translatedTitle })}
          className="space-y-2.5 list-none p-0 m-0"
        >
          {path.steps.map((step, index) => {
            const prereqsText = prereqTitlesFor(step);
            const isDownloaded = downloadedCourseKeys?.has(
              `${step.universityId}::${step.courseId}`,
            );

            return (
              <li
                key={step.id}
                className={`rounded-xl p-3.5 transition ${stepCardClass(
                  step.status,
                  step.isPrimaryNext,
                )}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold opacity-80">
                        {index + 1}.
                      </span>
                      <StatusBadge status={step.status} t={t} />
                      {step.isPrimaryNext && (
                        <span className="text-[11px] font-semibold text-[#b6421e]">
                          · {t("nextUpLabel")}
                        </span>
                      )}
                    </div>

                    <div className="font-serif text-base font-semibold leading-snug">
                      {step.translatedTitle}
                    </div>

                    <div className="text-xs opacity-85">
                      {step.universityName}
                      {step.courseDepartment ? ` · ${step.courseDepartment}` : ""}
                      {" · "}
                      {t("itemsCompleted", {
                        done: step.completedCount,
                        total: step.totalCount,
                      })}
                    </div>

                    {prereqsText && (
                      <div className="text-xs">
                        {t("suggestedAfter", { courses: prereqsText })}
                        {step.status === "waiting" && (
                          <span className="ml-1 opacity-80">
                            · {t("stillOpenHint")}
                          </span>
                        )}
                      </div>
                    )}

                    {step.note && (
                      <p className="text-xs italic opacity-90">{step.note}</p>
                    )}

                    {step.creditedTeachBacks &&
                      step.creditedTeachBacks.length > 0 && (
                        <div className="text-xs font-medium text-[#174b41]">
                          {t("teachBacksShared", {
                            titles: step.creditedTeachBacks
                              .map((tb) => tb.title)
                              .join(", "),
                          })}
                        </div>
                      )}
                  </div>

                  <div className="shrink-0 self-center">
                    {offlineMode ? (
                      <button
                        type="button"
                        onClick={() => handleOfflineActivate(step)}
                        className="btn compact"
                      >
                        {isDownloaded
                          ? t("openOfflineCourse")
                          : t("openCourse")}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <Link href={step.href} className="btn compact">
                        {t("openCourse")}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
