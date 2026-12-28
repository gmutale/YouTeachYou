export interface ScheduleWindow {
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
}

export type ScheduleState = "active" | "upcoming" | "ended";

export interface ScheduleStatus {
  state: ScheduleState;
  active: boolean;
  startsAt?: string;
  endsAt?: string;
  reason?: string;
}

export class ScheduleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ScheduleError";
    this.status = status;
  }
}

const ISO_DATETIME_WITH_TZ_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/i;

function isValidCalendarDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): boolean {
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Parses and validates a strict ISO-8601 date+time string with timezone
 * (e.g. "2026-09-01T08:00:00.000Z" or "2026-09-01T16:00:00+08:00").
 * Empty / null / undefined values return undefined (no bound).
 */
export function parseScheduleDate(
  value: unknown,
  label = "Date and time",
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new ScheduleError(`${label} must be a valid ISO date and time.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  const match = ISO_DATETIME_WITH_TZ_RE.exec(trimmed);
  if (!match) {
    throw new ScheduleError(
      `${label} must include a full date, time, and timezone (ISO 8601).`,
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (!isValidCalendarDateTime(year, month, day, hour, minute, second)) {
    throw new ScheduleError(`${label} is not a valid calendar date and time.`);
  }

  const tz = match[8];
  if (tz !== "Z" && tz !== "z") {
    const tzHours = Number(tz.slice(1, 3));
    const tzMins = Number(tz.slice(4, 6));
    if (tzHours > 23 || tzMins > 59) {
      throw new ScheduleError(`${label} has an invalid timezone offset.`);
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ScheduleError(`${label} is invalid.`);
  }
  return parsed.toISOString();
}

/**
 * Validates an optional strict start and end date/time window.
 * If both are supplied, endsAt must be strictly after startsAt.
 */
export function parseScheduleWindow(
  startsAtRaw: unknown,
  endsAtRaw: unknown,
): ScheduleWindow {
  const startsAt = parseScheduleDate(startsAtRaw, "Start date and time");
  const endsAt = parseScheduleDate(endsAtRaw, "End date and time");

  if (startsAt && endsAt) {
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new ScheduleError(
        "End date and time must be strictly after the start date and time.",
      );
    }
  }

  return {
    ...(startsAt ? { startsAt } : {}),
    ...(endsAt ? { endsAt } : {}),
  };
}

/**
 * Resolves updates to an existing schedule window when either startsAt or endsAt
 * (or both) are present in a PATCH payload, validating the resulting pair.
 */
export function resolveUpdatedSchedule(
  current: ScheduleWindow,
  patch: { startsAt?: unknown; endsAt?: unknown },
): ScheduleWindow {
  const hasStart = Object.prototype.hasOwnProperty.call(patch, "startsAt");
  const hasEnd = Object.prototype.hasOwnProperty.call(patch, "endsAt");
  const nextStartRaw = hasStart ? patch.startsAt : current.startsAt;
  const nextEndRaw = hasEnd ? patch.endsAt : current.endsAt;
  return parseScheduleWindow(nextStartRaw, nextEndRaw);
}

/**
 * Computes the strict effective window by intersecting a hierarchy of windows
 * (e.g. University -> Course -> Material, or Goal -> Milestone).
 * Effective start = latest startsAt; Effective end = earliest endsAt.
 */
export function effectiveScheduleWindow(
  ...windows: Array<ScheduleWindow | undefined | null>
): ScheduleWindow {
  let latestStartMs: number | undefined;
  let earliestEndMs: number | undefined;

  for (const w of windows) {
    if (!w) continue;
    if (w.startsAt) {
      const ms = new Date(w.startsAt).getTime();
      if (!Number.isNaN(ms)) {
        latestStartMs =
          latestStartMs === undefined ? ms : Math.max(latestStartMs, ms);
      }
    }
    if (w.endsAt) {
      const ms = new Date(w.endsAt).getTime();
      if (!Number.isNaN(ms)) {
        earliestEndMs =
          earliestEndMs === undefined ? ms : Math.min(earliestEndMs, ms);
      }
    }
  }

  return {
    ...(latestStartMs !== undefined
      ? { startsAt: new Date(latestStartMs).toISOString() }
      : {}),
    ...(earliestEndMs !== undefined
      ? { endsAt: new Date(earliestEndMs).toISOString() }
      : {}),
  };
}

export function formatUtcTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

/**
 * Evaluates whether content is strictly within its [startsAt, endsAt) window
 * at the given reference time (defaults to current server/client time).
 */
export function evaluateSchedule(
  window: ScheduleWindow | undefined | null,
  now: Date | number = Date.now(),
): ScheduleStatus {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const startsAt = window?.startsAt;
  const endsAt = window?.endsAt;

  const startMs = startsAt ? new Date(startsAt).getTime() : undefined;
  const endMs = endsAt ? new Date(endsAt).getTime() : undefined;

  // Disjoint intersected windows (e.g., child ends before parent starts) are never active.
  if (
    startMs !== undefined &&
    endMs !== undefined &&
    !Number.isNaN(startMs) &&
    !Number.isNaN(endMs) &&
    endMs <= startMs
  ) {
    return {
      state: nowMs < startMs ? "upcoming" : "ended",
      active: false,
      startsAt,
      endsAt,
      reason: "This content is outside its scheduled availability window.",
    };
  }

  if (startMs !== undefined && !Number.isNaN(startMs) && nowMs < startMs) {
    return {
      state: "upcoming",
      active: false,
      startsAt,
      endsAt,
      reason: `Not available yet. Opens ${formatUtcTimestamp(startsAt!)}.`,
    };
  }

  if (endMs !== undefined && !Number.isNaN(endMs) && nowMs >= endMs) {
    return {
      state: "ended",
      active: false,
      startsAt,
      endsAt,
      reason: `Availability ended ${formatUtcTimestamp(endsAt!)}.`,
    };
  }

  return {
    state: "active",
    active: true,
    startsAt,
    endsAt,
  };
}

export function isScheduleActive(
  window: ScheduleWindow | undefined | null,
  now: Date | number = Date.now(),
): boolean {
  return evaluateSchedule(window, now).active;
}

export function hasSchedule(window: ScheduleWindow | undefined | null): boolean {
  return Boolean(window?.startsAt || window?.endsAt);
}

/**
 * Parses an optional boolean allowPreview flag from JSON or FormData values.
 * Returns undefined when omitted so partial updates can preserve existing state.
 */
export function parseAllowPreview(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const norm = value.trim().toLowerCase();
    if (norm === "true" || norm === "1" || norm === "on" || norm === "yes") {
      return true;
    }
    if (norm === "false" || norm === "0" || norm === "off" || norm === "no" || norm === "") {
      return false;
    }
  }
  return Boolean(value);
}
