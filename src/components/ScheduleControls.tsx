"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Clock, X } from "lucide-react";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  formatUtcTimestamp,
  hasSchedule,
  type ScheduleWindow,
} from "@/lib/schedule";

const emptySubscribe = () => () => {};
function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function isoToLocalDatetimeInput(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function localDatetimeInputToIso(localValue: string): string {
  const trimmed = localValue.trim();
  if (!trimmed) return "";
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString();
}

function formatDateTime(iso: string, isClient: boolean): string {
  if (!isClient) return formatUtcTimestamp(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  } catch {
    return formatUtcTimestamp(iso);
  }
}

function getLocalTimezoneLabel(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const offsetMins = -new Date().getTimezoneOffset();
    const sign = offsetMins >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMins);
    const hh = pad2(Math.floor(abs / 60));
    const mm = pad2(abs % 60);
    return tz ? `${tz} (UTC${sign}${hh}:${mm})` : `UTC${sign}${hh}:${mm}`;
  } catch {
    return "local time";
  }
}

export function ScheduleFields({
  startsAt,
  endsAt,
  allowPreview = false,
  startsAtName = "startsAt",
  endsAtName = "endsAt",
  allowPreviewName = "allowPreview",
  showPreviewOption = true,
  onChange,
  compact = false,
  parentWindow,
  helperText,
}: {
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  startsAtName?: string;
  endsAtName?: string;
  allowPreviewName?: string;
  showPreviewOption?: boolean;
  onChange?: (next: {
    startsAt: string;
    endsAt: string;
    allowPreview: boolean;
  }) => void;
  compact?: boolean;
  parentWindow?: ScheduleWindow;
  helperText?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const endInputRef = useRef<HTMLInputElement>(null);
  const isClient = useIsClient();
  const [editedStart, setEditedStart] = useState<string | null>(null);
  const [editedEnd, setEditedEnd] = useState<string | null>(null);
  const [editedPreview, setEditedPreview] = useState<boolean | null>(null);

  useEffect(() => {
    const form = containerRef.current?.closest("form");
    if (!form) return;
    const onReset = () => {
      setEditedStart(null);
      setEditedEnd(null);
      setEditedPreview(null);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  const localStart =
    editedStart !== null
      ? editedStart
      : isClient
        ? isoToLocalDatetimeInput(startsAt)
        : "";
  const localEnd =
    editedEnd !== null
      ? editedEnd
      : isClient
        ? isoToLocalDatetimeInput(endsAt)
        : "";

  const isoStart =
    editedStart !== null
      ? localDatetimeInputToIso(editedStart)
      : (startsAt ?? "");
  const isoEnd =
    editedEnd !== null ? localDatetimeInputToIso(editedEnd) : (endsAt ?? "");
  const previewEnabled =
    editedPreview !== null ? editedPreview : Boolean(allowPreview);

  const invalidOrder =
    Boolean(isoStart && isoEnd) &&
    new Date(isoEnd).getTime() <= new Date(isoStart).getTime();

  useEffect(() => {
    if (endInputRef.current) {
      endInputRef.current.setCustomValidity(
        invalidOrder
          ? "End date and time must be strictly after the start date and time."
          : "",
      );
    }
  }, [invalidOrder]);

  function handleStartChange(val: string) {
    setEditedStart(val);
    const nextStart = localDatetimeInputToIso(val);
    onChange?.({
      startsAt: nextStart,
      endsAt: isoEnd,
      allowPreview: previewEnabled,
    });
  }

  function handleEndChange(val: string) {
    setEditedEnd(val);
    const nextEnd = localDatetimeInputToIso(val);
    onChange?.({
      startsAt: isoStart,
      endsAt: nextEnd,
      allowPreview: previewEnabled,
    });
  }

  function handlePreviewChange(checked: boolean) {
    setEditedPreview(checked);
    onChange?.({
      startsAt: isoStart,
      endsAt: isoEnd,
      allowPreview: checked,
    });
  }

  const parentHasBounds = hasSchedule(parentWindow);
  const tzLabel = isClient ? getLocalTimezoneLabel() : "UTC";

  return (
    <div ref={containerRef} className="w-full space-y-2">
      <input type="hidden" name={startsAtName} value={isoStart} />
      <input type="hidden" name={endsAtName} value={isoEnd} />
      {showPreviewOption && (
        <input
          type="hidden"
          name={allowPreviewName}
          value={previewEnabled ? "true" : "false"}
        />
      )}
      <div
        className={
          compact ? "grid gap-2 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2"
        }
      >
        <div className="space-y-1">
          <label className={compact ? "text-xs font-semibold block" : undefined}>
            Strict start date &amp; time
            <input
              type="datetime-local"
              value={localStart}
              onChange={(e) => handleStartChange(e.target.value)}
              className={
                compact
                  ? "mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-2.5 py-1.5 text-xs"
                  : undefined
              }
            />
          </label>
          {localStart && (
            <button
              type="button"
              onClick={() => handleStartChange("")}
              className="inline-flex items-center gap-1 text-xs text-[#506763] hover:text-[#b6421e]"
            >
              <X size={12} /> Clear start
            </button>
          )}
        </div>
        <div className="space-y-1">
          <label className={compact ? "text-xs font-semibold block" : undefined}>
            Strict end date &amp; time
            <input
              ref={endInputRef}
              type="datetime-local"
              value={localEnd}
              min={localStart || undefined}
              onChange={(e) => handleEndChange(e.target.value)}
              className={
                compact
                  ? "mt-1 w-full rounded-lg border border-[#d9ded6] bg-white px-2.5 py-1.5 text-xs"
                  : undefined
              }
            />
          </label>
          {localEnd && (
            <button
              type="button"
              onClick={() => handleEndChange("")}
              className="inline-flex items-center gap-1 text-xs text-[#506763] hover:text-[#b6421e]"
            >
              <X size={12} /> Clear end
            </button>
          )}
        </div>
      </div>

      {invalidOrder && (
        <div className="text-xs text-[#8A1F11] font-semibold" role="alert">
          End date and time must be strictly after the start date and time.
        </div>
      )}

      {showPreviewOption && (
        <label
          className="inline-flex items-center gap-2 text-xs font-medium text-[#173e38] cursor-pointer"
          style={{ width: "auto" }}
        >
          <input
            type="checkbox"
            checked={previewEnabled}
            onChange={(e) => handlePreviewChange(e.target.checked)}
            style={{ width: "auto", display: "inline-block", marginTop: 0 }}
          />
          <span>
            Allow preview before start (shows title &amp; open time while
            keeping content locked)
          </span>
        </label>
      )}

      <small className="block text-xs text-[#506763]">
        {helperText ??
          "Leave blank for no limit. Outside this window, access and hand-ins are strictly locked."}
        {isClient ? ` Entered in ${tzLabel}, enforced strictly in UTC.` : ""}
      </small>

      {parentHasBounds && (
        <small className="block text-xs text-[#506763]">
          Parent window:{" "}
          {parentWindow?.startsAt
            ? `from ${formatDateTime(parentWindow.startsAt, isClient)}`
            : "open immediately"}
          {" · "}
          {parentWindow?.endsAt
            ? `until ${formatDateTime(parentWindow.endsAt, isClient)}`
            : "no end"}
          . Effective availability is the stricter overlap of parent and item
          bounds.
        </small>
      )}
    </div>
  );
}

export function ScheduleBadge({
  startsAt,
  endsAt,
  parentWindow,
  compact = false,
}: {
  startsAt?: string;
  endsAt?: string;
  parentWindow?: ScheduleWindow;
  compact?: boolean;
}) {
  const isClient = useIsClient();

  const ownHasBounds = Boolean(startsAt || endsAt);
  const effective = effectiveScheduleWindow(parentWindow, { startsAt, endsAt });
  const status = evaluateSchedule(effective);

  if (!ownHasBounds && status.active) return null;
  if (!hasSchedule(effective)) return null;

  const startLabel = effective.startsAt
    ? formatDateTime(effective.startsAt, isClient)
    : null;
  const endLabel = effective.endsAt
    ? formatDateTime(effective.endsAt, isClient)
    : null;

  let text = "";
  let tone = "bg-[#e6f0ec] text-[#164a43] border-[#c4d9d1]";

  if (status.state === "upcoming") {
    tone = "bg-[#fff0de] text-[#8c3517] border-[#e8c6a2]";
    text = startLabel
      ? endLabel
        ? `Upcoming · Opens ${startLabel} · Ends ${endLabel}`
        : `Upcoming · Opens ${startLabel}`
      : "Upcoming · Locked by parent schedule";
  } else if (status.state === "ended") {
    tone = "bg-[#fbeae7] text-[#8A1F11] border-[#e6b9b1]";
    text = endLabel
      ? startLabel
        ? `Ended · ${startLabel} – ${endLabel}`
        : `Ended · Closed ${endLabel}`
      : "Ended · Locked by parent schedule";
  } else {
    text =
      startLabel && endLabel
        ? `Open ${startLabel} – ${endLabel}`
        : endLabel
          ? `Open until ${endLabel}`
          : startLabel
            ? `Opened ${startLabel}`
            : "Active";
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-mono ${tone} ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      <Clock className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
      <span>{text}</span>
    </span>
  );
}
