import {
  evaluateSchedule,
  isScheduleActive,
  type ScheduleState,
} from "./schedule.ts";
import type {
  CreatorStatus,
  Database,
  Goal,
  LectureStream,
  PublisherPlan,
  UserAccount,
} from "./types";

const DEFAULT_ADMINS = ["gmutale@gmail.com", "scholar@youteachyou.edu"];

export function getAdminEmails(): string[] {
  const raw = process.env.YTY_ADMIN_EMAILS;
  if (!raw?.trim()) return DEFAULT_ADMINS;
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  if (!email) return false;
  return getAdminEmails().includes(email.toLowerCase());
}

/**
 * Ensures every signed-in user has an account record.
 * New members start as "pending" (private-only) until vetted by an administrator.
 */
export function ensureAccount(
  db: Database,
  email: string,
  name = "Scholar",
): { account: UserAccount; created: boolean } {
  const normalized = email.trim().toLowerCase();
  db.accounts ??= {};
  const existing = db.accounts[normalized];
  const admin = isAdminEmail(normalized);

  if (existing) {
    if (name && existing.name !== name && name !== "Sovereign Scholar") {
      existing.name = name;
    }
    if (admin && existing.role !== "admin") {
      existing.role = "admin";
      existing.publishingPaid = true;
      existing.builderPaid = true;
      if (existing.status === "pending") {
        existing.status = "approved";
        existing.reviewedAt = new Date().toISOString();
      }
    }
    return { account: existing, created: false };
  }

  const now = new Date().toISOString();
  const account: UserAccount = {
    email: normalized,
    name: name || normalized.split("@")[0],
    status: admin ? "approved" : "pending",
    role: admin ? "admin" : "member",
    publishingPaid: admin,
    builderPaid: admin,
    requestedAt: now,
    ...(admin
      ? {
          reviewedAt: now,
          reviewedBy: "system",
          paidAt: now,
          builderPaidAt: now,
        }
      : {}),
  };
  db.accounts[normalized] = account;
  return { account, created: true };
}

export function getCreatorStatus(db: Database, email: string): CreatorStatus {
  if (!email) return "pending";
  if (isAdminEmail(email)) return "approved";
  return db.accounts?.[email.toLowerCase()]?.status ?? "pending";
}

export function isApprovedCreator(db: Database, email: string): boolean {
  return getCreatorStatus(db, email) === "approved";
}

export function isStudentPinIdentifier(email: string): boolean {
  return Boolean(email && email.trim().toLowerCase().startsWith("student:"));
}

export function isPublisherPassExpired(
  account: Pick<UserAccount, "publishingPaid" | "publisherPassExpiresAt"> | undefined,
  now: Date | number = Date.now(),
): boolean {
  if (!account?.publishingPaid || !account.publisherPassExpiresAt) return false;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const expMs = Date.parse(account.publisherPassExpiresAt);
  return Number.isFinite(expMs) && expMs <= nowMs;
}

export function isPaidPublisher(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  if (!email) return false;
  const norm = email.trim().toLowerCase();
  if (isStudentPinIdentifier(norm)) return false;
  if (isAdminEmail(norm)) return true;
  const account = db.accounts?.[norm];
  if (!account?.publishingPaid) return false;
  if (isPublisherPassExpired(account, now)) return false;
  return true;
}

export function canPublishUniversity(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  if (!email || isStudentPinIdentifier(email)) return false;
  return isApprovedCreator(db, email) && isPaidPublisher(db, email, now);
}

export type PassStatusReason =
  | "active"
  | "guest"
  | "student-account"
  | "not-approved"
  | "no-pass"
  | "expired";

export interface PublisherPassStatus {
  active: boolean;
  reason: PassStatusReason;
  plan?: PublisherPlan;
  expiresAt?: string;
}

/**
 * Evaluates a user's pass status using the single canonical `canPublishUniversity`
 * rule (paid pass, approved not-for-profit pass, or admin; never student ID/PIN
 * accounts or expired passes).
 */
export function getPublisherPassStatus(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): PublisherPassStatus {
  const norm = (email ?? "").trim().toLowerCase();
  if (!norm) return { active: false, reason: "guest" };
  if (isStudentPinIdentifier(norm)) {
    return { active: false, reason: "student-account" };
  }
  const account = db.accounts?.[norm];
  if (canPublishUniversity(db, norm, now)) {
    return {
      active: true,
      reason: "active",
      plan: account?.publisherPlan,
      expiresAt: account?.publisherPassExpiresAt,
    };
  }
  if (isPublisherPassExpired(account, now)) {
    return {
      active: false,
      reason: "expired",
      plan: account?.publisherPlan,
      expiresAt: account?.publisherPassExpiresAt,
    };
  }
  if (!account?.publishingPaid && !isAdminEmail(norm)) {
    return { active: false, reason: "no-pass" };
  }
  return {
    active: false,
    reason: "not-approved",
    plan: account?.publisherPlan,
    expiresAt: account?.publisherPassExpiresAt,
  };
}

export function isPaidBuilder(db: Database, email: string): boolean {
  if (!email) return false;
  if (isAdminEmail(email)) return true;
  return Boolean(db.accounts?.[email.toLowerCase()]?.builderPaid);
}

export function canUsePromptToBuild(db: Database, email: string): boolean {
  return isPaidBuilder(db, email);
}

export interface LectureStreamView extends LectureStream {
  locked?: boolean;
  scheduleState?: ScheduleState;
}

export interface GoalView extends Goal {
  locked?: boolean;
  scheduleState?: ScheduleState;
}

export function canViewStream(
  db: Database,
  stream: LectureStream,
  viewerEmail: string,
  now: Date | number = Date.now(),
): boolean {
  const isOwner = !!viewerEmail && stream.ownerEmail === viewerEmail;
  if (isOwner) return true;
  if (stream.visibility === "private") return false;
  if (stream.ownerEmail && !isApprovedCreator(db, stream.ownerEmail)) {
    return false;
  }
  if (!isScheduleActive(stream, now)) {
    return false;
  }
  return true;
}

/**
 * Returns a viewer-safe representation of a lecture stream:
 * - Full stream for the owner or when active.
 * - Sanitized locked preview (title/author/schedule only, no description/syllabus/notes)
 *   when upcoming and `allowPreview` is enabled.
 * - `null` otherwise.
 */
export function viewStream(
  db: Database,
  stream: LectureStream,
  viewerEmail: string,
  now: Date | number = Date.now(),
): LectureStreamView | null {
  const isOwner = !!viewerEmail && stream.ownerEmail === viewerEmail;
  const status = evaluateSchedule(stream, now);
  if (isOwner) {
    return { ...stream, locked: false, scheduleState: status.state };
  }
  if (stream.visibility === "private") return null;
  if (stream.ownerEmail && !isApprovedCreator(db, stream.ownerEmail)) {
    return null;
  }
  if (status.active) {
    return { ...stream, locked: false, scheduleState: "active" };
  }
  if (status.state === "upcoming" && stream.allowPreview) {
    return {
      id: stream.id,
      title: stream.title,
      visibility: stream.visibility,
      authorId: stream.authorId,
      authorName: stream.authorName,
      authorHandle: stream.authorHandle,
      topic: stream.topic,
      discipline: stream.discipline,
      mode: stream.mode,
      scheduledFor: stream.scheduledFor,
      startsAt: stream.startsAt,
      endsAt: stream.endsAt,
      allowPreview: true,
      durationMinutes: stream.durationMinutes,
      viewersCount: 0,
      description: "",
      syllabusPoints: [],
      streamNotes: [],
      createdAt: stream.createdAt,
      locked: true,
      scheduleState: "upcoming",
    };
  }
  return null;
}

export function canViewGoal(
  db: Database,
  goal: Goal,
  viewerEmail: string,
  now: Date | number = Date.now(),
): boolean {
  if (!!viewerEmail && goal.ownerEmail === viewerEmail) return true;
  return (
    goal.isPublic &&
    isApprovedCreator(db, goal.ownerEmail) &&
    isScheduleActive(goal, now)
  );
}

/**
 * Returns a viewer-safe representation of a goal:
 * - Full goal for the owner or when public + active.
 * - Sanitized locked preview (no description or milestones) when public,
 *   upcoming, and `allowPreview` is enabled.
 * - `null` otherwise.
 */
export function viewGoal(
  db: Database,
  goal: Goal,
  viewerEmail: string,
  now: Date | number = Date.now(),
): GoalView | null {
  const isOwner = !!viewerEmail && goal.ownerEmail === viewerEmail;
  const status = evaluateSchedule(goal, now);
  if (isOwner) {
    return { ...goal, locked: false, scheduleState: status.state };
  }
  if (!goal.isPublic || !isApprovedCreator(db, goal.ownerEmail)) return null;
  if (status.active) {
    return { ...goal, locked: false, scheduleState: "active" };
  }
  if (status.state === "upcoming" && goal.allowPreview) {
    return {
      ...goal,
      description: "",
      milestones: [],
      pathCourses: [],
      locked: true,
      scheduleState: "upcoming",
    };
  }
  return null;
}
