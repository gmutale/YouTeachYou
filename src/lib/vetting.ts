import { computePassExpiry, PASS_KINDS } from "./payments.ts";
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
  PaidPassPlan,
  PassKind,
  PassPlan,
  PaymentMethod,
  UserAccount,
  UserPassRecord,
} from "./types.ts";

const DEFAULT_ADMINS = ["gmutale@gmail.com", "scholar@youteachyou.edu"];

export const PASS_REQUIRES_APPROVAL: Record<PassKind, boolean> = {
  publishing: true,
  voice: false,
  certificates: true,
  builder: false,
};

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

export function isStudentPinIdentifier(email: string): boolean {
  return Boolean(email && email.trim().toLowerCase().startsWith("student:"));
}

function isSiteAdmin(db: Database, email: string): boolean {
  const norm = (email ?? "").trim().toLowerCase();
  if (!norm || isStudentPinIdentifier(norm)) return false;
  return isAdminEmail(norm) || db.accounts?.[norm]?.role === "admin";
}

function syncLegacyFieldsFromPasses(account: UserAccount): void {
  if (!account.passes) return;
  if (Object.prototype.hasOwnProperty.call(account.passes, "publishing")) {
    const pub = account.passes.publishing;
    account.publishingPaid = Boolean(pub?.active);
    account.publisherPlan = pub?.plan;
    account.paidAt = pub?.paidAt;
    account.publisherPassExpiresAt = pub?.expiresAt;
    account.paymentMethod = pub?.paymentMethod;
    account.paymentRef = pub?.paymentRef;
  }
  if (Object.prototype.hasOwnProperty.call(account.passes, "builder")) {
    const bld = account.passes.builder;
    account.builderPaid = Boolean(bld?.active);
    account.builderPlan = bld?.plan;
    account.builderPaidAt = bld?.paidAt;
    account.builderPassExpiresAt = bld?.expiresAt;
    account.builderPaymentMethod = bld?.paymentMethod;
    account.builderPaymentRef = bld?.paymentRef;
  }
}

/**
 * Reads a user's pass record for `kind`, supporting both the four-pass
 * `account.passes` structure and legacy unmigrated `publishingPaid` /
 * `builderPaid` / `ngo-free` fields until `migrate:passes` has run.
 */
export function getPassRecord(
  account: UserAccount | undefined,
  kind: PassKind,
): UserPassRecord | undefined {
  if (!account) return undefined;
  if (isStudentPinIdentifier(account.email)) return undefined;

  if (account.passes && Object.prototype.hasOwnProperty.call(account.passes, kind)) {
    return account.passes[kind];
  }

  // Legacy unmigrated records:
  const isLegacyNgo =
    (account.ngoStatus === "approved" || account.publisherPlan === "ngo-free") &&
    account.publishingPaid !== false;

  if (isLegacyNgo) {
    return {
      active: true,
      plan: "ngo-free",
      paidAt: account.paidAt,
      expiresAt: account.publisherPassExpiresAt,
      paymentMethod: account.paymentMethod,
      paymentRef: account.paymentRef,
    };
  }

  if (kind === "publishing" || kind === "voice" || kind === "certificates") {
    if (account.publishingPaid) {
      return {
        active: true,
        plan: account.publisherPlan,
        paidAt: account.paidAt,
        expiresAt: account.publisherPassExpiresAt,
        paymentMethod: account.paymentMethod,
        paymentRef: account.paymentRef,
      };
    }
    return undefined;
  }

  if (kind === "builder") {
    if (account.builderPaid) {
      return {
        active: true,
        plan: account.builderPlan,
        paidAt: account.builderPaidAt,
        expiresAt: account.builderPassExpiresAt,
        paymentMethod: account.builderPaymentMethod,
        paymentRef: account.builderPaymentRef,
      };
    }
    return undefined;
  }

  return undefined;
}

/**
 * Materializes any legacy fields into explicit `account.passes` entries before
 * mutating a single pass, so revoking or editing one pass does not fall back to
 * legacy fields.
 */
export function materializeAccountPasses(account: UserAccount): void {
  if (isStudentPinIdentifier(account.email)) {
    account.passes = undefined;
    account.publishingPaid = false;
    account.builderPaid = false;
    return;
  }
  const next: Partial<Record<PassKind, UserPassRecord>> = {
    ...(account.passes ?? {}),
  };
  for (const kind of PASS_KINDS) {
    if (!Object.prototype.hasOwnProperty.call(next, kind)) {
      const legacy = getPassRecord(account, kind);
      if (legacy) {
        next[kind] = { ...legacy };
      }
    }
  }
  account.passes = next;
}

/**
 * Ensures every signed-in user has an account record.
 * New members start as "pending" (private-only) until vetted by an administrator.
 * Site admins receive all four passes; student PIN accounts never hold passes.
 */
export function ensureAccount(
  db: Database,
  email: string,
  name = "Scholar",
): { account: UserAccount; created: boolean } {
  const normalized = email.trim().toLowerCase();
  db.accounts ??= {};
  const existing = db.accounts[normalized];
  const isStudent = isStudentPinIdentifier(normalized);
  const admin = !isStudent && isAdminEmail(normalized);

  if (existing) {
    if (name && existing.name !== name && name !== "Sovereign Scholar") {
      existing.name = name;
    }
    if (admin) {
      const now = new Date().toISOString();
      if (existing.role !== "admin") {
        existing.role = "admin";
        if (existing.status === "pending") {
          existing.status = "approved";
          existing.reviewedAt = now;
        }
      }
      existing.passes ??= {};
      for (const kind of PASS_KINDS) {
        if (!existing.passes[kind]?.active) {
          existing.passes[kind] = {
            ...(existing.passes[kind] ?? {}),
            active: true,
            paidAt: existing.passes[kind]?.paidAt ?? now,
          };
        }
      }
      syncLegacyFieldsFromPasses(existing);
    }
    return { account: existing, created: false };
  }

  const now = new Date().toISOString();
  const adminPasses: Partial<Record<PassKind, UserPassRecord>> | undefined = admin
    ? {
        publishing: { active: true, paidAt: now },
        voice: { active: true, paidAt: now },
        certificates: { active: true, paidAt: now },
        builder: { active: true, paidAt: now },
      }
    : undefined;

  const account: UserAccount = {
    email: normalized,
    name: name || normalized.split("@")[0],
    status: admin ? "approved" : "pending",
    role: admin ? "admin" : "member",
    publishingPaid: admin,
    builderPaid: admin,
    ...(adminPasses ? { passes: adminPasses } : {}),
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
  if (isStudentPinIdentifier(email)) return "pending";
  if (isSiteAdmin(db, email)) return "approved";
  return db.accounts?.[email.toLowerCase()]?.status ?? "pending";
}

export function isApprovedCreator(db: Database, email: string): boolean {
  return getCreatorStatus(db, email) === "approved";
}

export function isPassRecordExpired(
  record: Pick<UserPassRecord, "active" | "expiresAt"> | undefined,
  now: Date | number = Date.now(),
): boolean {
  if (!record?.active || !record.expiresAt) return false;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const expMs = Date.parse(record.expiresAt);
  return Number.isFinite(expMs) && expMs <= nowMs;
}

export type PassStatusReason =
  | "active"
  | "guest"
  | "student-account"
  | "not-approved"
  | "no-pass"
  | "expired";

export interface PassStatus {
  kind: PassKind;
  active: boolean;
  reason: PassStatusReason;
  plan?: PassPlan;
  paidAt?: string;
  expiresAt?: string;
  paymentRef?: string;
  requiresApproval: boolean;
}

export type PublisherPassStatus = PassStatus;

/**
 * Single canonical server-side pass status evaluator for all four passes:
 * - `publishing` (needs approved creator + active publishing pass)
 * - `voice` (needs active voice pass only)
 * - `certificates` (needs approved creator + active certificates pass)
 * - `builder` (needs active builder pass only)
 *
 * Site admins always have all four active. Student ID/PIN accounts and guests
 * never hold any pass.
 */
export function getPassStatus(
  db: Database,
  email: string,
  kind: PassKind,
  now: Date | number = Date.now(),
): PassStatus {
  const requiresApproval = PASS_REQUIRES_APPROVAL[kind];
  const norm = (email ?? "").trim().toLowerCase();
  if (!norm) {
    return { kind, active: false, reason: "guest", requiresApproval };
  }
  if (isStudentPinIdentifier(norm)) {
    return { kind, active: false, reason: "student-account", requiresApproval };
  }

  const account = db.accounts?.[norm];
  const record = getPassRecord(account, kind);

  if (isSiteAdmin(db, norm)) {
    return {
      kind,
      active: true,
      reason: "active",
      plan: record?.plan,
      paidAt: record?.paidAt,
      expiresAt: record?.expiresAt,
      paymentRef: record?.paymentRef,
      requiresApproval,
    };
  }

  if (!record?.active) {
    return {
      kind,
      active: false,
      reason: "no-pass",
      plan: record?.plan,
      paidAt: record?.paidAt,
      expiresAt: record?.expiresAt,
      paymentRef: record?.paymentRef,
      requiresApproval,
    };
  }

  if (isPassRecordExpired(record, now)) {
    return {
      kind,
      active: false,
      reason: "expired",
      plan: record.plan,
      paidAt: record.paidAt,
      expiresAt: record.expiresAt,
      paymentRef: record.paymentRef,
      requiresApproval,
    };
  }

  if (requiresApproval && !isApprovedCreator(db, norm)) {
    return {
      kind,
      active: false,
      reason: "not-approved",
      plan: record.plan,
      paidAt: record.paidAt,
      expiresAt: record.expiresAt,
      paymentRef: record.paymentRef,
      requiresApproval,
    };
  }

  return {
    kind,
    active: true,
    reason: "active",
    plan: record.plan,
    paidAt: record.paidAt,
    expiresAt: record.expiresAt,
    paymentRef: record.paymentRef,
    requiresApproval,
  };
}

/**
 * Single generic pass check used across all features.
 */
export function hasPass(
  db: Database,
  email: string,
  kind: PassKind,
  now: Date | number = Date.now(),
): boolean {
  return getPassStatus(db, email, kind, now).active;
}

export function getAllPassStatuses(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): Record<PassKind, PassStatus> {
  return {
    publishing: getPassStatus(db, email, "publishing", now),
    voice: getPassStatus(db, email, "voice", now),
    certificates: getPassStatus(db, email, "certificates", now),
    builder: getPassStatus(db, email, "builder", now),
  };
}

/**
 * Checks whether the user holds a non-expired pass of `kind`, independent of
 * creator vetting approval (useful for showing "pass paid, waiting for vetting").
 */
export function hasUnexpiredPass(
  db: Database,
  email: string,
  kind: PassKind,
  now: Date | number = Date.now(),
): boolean {
  const st = getPassStatus(db, email, kind, now);
  return st.reason === "active" || st.reason === "not-approved";
}

// Rebuilt wrappers on top of `hasPass` / `getPassStatus`:

export function isPublisherPassExpired(
  account: Pick<UserAccount, "publishingPaid" | "publisherPassExpiresAt" | "passes" | "email"> | undefined,
  now: Date | number = Date.now(),
): boolean {
  if (!account) return false;
  const record = getPassRecord(account as UserAccount, "publishing");
  return isPassRecordExpired(record, now);
}

export function isPaidPublisher(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasUnexpiredPass(db, email, "publishing", now);
}

export function canPublishUniversity(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasPass(db, email, "publishing", now);
}

export function canUseEnhancedVoice(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasPass(db, email, "voice", now);
}

export function canIssueCertificates(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasPass(db, email, "certificates", now);
}

export function isPaidBuilder(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasPass(db, email, "builder", now);
}

export function canUsePromptToBuild(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): boolean {
  return hasPass(db, email, "builder", now);
}

export function getPublisherPassStatus(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): PassStatus {
  return getPassStatus(db, email, "publishing", now);
}

/**
 * Grants or renews a single pass on a user account, refusing student PIN accounts.
 */
export function grantPass(
  db: Database,
  email: string,
  params: {
    kind: PassKind;
    plan: PassPlan;
    name?: string;
    paidAt?: string;
    expiresAt?: string | null;
    paymentMethod?: PaymentMethod;
    paymentRef?: string;
    now?: Date | number;
  },
): UserPassRecord {
  const norm = email.trim().toLowerCase();
  if (!norm || isStudentPinIdentifier(norm)) {
    throw new Error("Student ID and PIN accounts cannot hold passes.");
  }
  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { account } = ensureAccount(db, norm, params.name);
  materializeAccountPasses(account);
  account.passes ??= {};

  const existing = account.passes[params.kind];
  let expiresAt: string | undefined;
  if (params.expiresAt === null) {
    expiresAt = undefined;
  } else if (typeof params.expiresAt === "string" && params.expiresAt.trim()) {
    expiresAt = params.expiresAt.trim();
  } else if (params.plan === "ngo-free") {
    expiresAt = undefined;
  } else {
    const existingExpMs =
      existing?.active && existing.expiresAt ? Date.parse(existing.expiresAt) : NaN;
    const baseMs =
      Number.isFinite(existingExpMs) && existingExpMs > nowMs
        ? existingExpMs
        : nowMs;
    expiresAt = computePassExpiry(params.plan, baseMs);
  }

  const record: UserPassRecord = {
    active: true,
    plan: params.plan,
    paidAt: params.paidAt || nowIso,
    ...(expiresAt ? { expiresAt } : {}),
    ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
    ...(params.paymentRef ? { paymentRef: params.paymentRef } : {}),
  };

  account.passes[params.kind] = record;
  syncLegacyFieldsFromPasses(account);
  return record;
}

/**
 * Extends an existing (or expired/inactive) pass by one plan duration or to an
 * explicit expiry date.
 */
export function extendPass(
  db: Database,
  email: string,
  params: {
    kind: PassKind;
    plan?: PaidPassPlan;
    expiresAt?: string;
    paymentRef?: string;
    now?: Date | number;
  },
): UserPassRecord {
  const norm = email.trim().toLowerCase();
  if (!norm || isStudentPinIdentifier(norm)) {
    throw new Error("Student ID and PIN accounts cannot hold passes.");
  }
  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { account } = ensureAccount(db, norm);
  materializeAccountPasses(account);
  account.passes ??= {};
  const existing = account.passes[params.kind];
  const plan: PaidPassPlan =
    params.plan ?? (existing?.plan === "annual" ? "annual" : "monthly");

  let expiresAt: string;
  if (params.expiresAt && Number.isFinite(Date.parse(params.expiresAt))) {
    expiresAt = new Date(Date.parse(params.expiresAt)).toISOString();
  } else {
    const existingExpMs = existing?.expiresAt
      ? Date.parse(existing.expiresAt)
      : NaN;
    const baseMs =
      existing?.active && Number.isFinite(existingExpMs) && existingExpMs > nowMs
        ? existingExpMs
        : nowMs;
    expiresAt = computePassExpiry(plan, baseMs);
  }

  const record: UserPassRecord = {
    active: true,
    plan: existing?.plan === "ngo-free" && !params.plan ? "ngo-free" : plan,
    paidAt: existing?.paidAt || nowIso,
    expiresAt,
    paymentMethod: existing?.paymentMethod,
    paymentRef: params.paymentRef ?? existing?.paymentRef ?? "admin-extend",
  };

  account.passes[params.kind] = record;
  syncLegacyFieldsFromPasses(account);
  return record;
}

/**
 * Revokes a single pass without affecting the user's other passes.
 */
export function revokePass(
  db: Database,
  email: string,
  kind: PassKind,
): UserPassRecord {
  const norm = email.trim().toLowerCase();
  if (!norm || isStudentPinIdentifier(norm)) {
    throw new Error("Student ID and PIN accounts cannot hold passes.");
  }
  const { account } = ensureAccount(db, norm);
  materializeAccountPasses(account);
  account.passes ??= {};
  const existing = account.passes[kind];
  const record: UserPassRecord = {
    ...(existing ?? {}),
    active: false,
  };
  account.passes[kind] = record;
  syncLegacyFieldsFromPasses(account);
  return record;
}

/**
 * Approves a not-for-profit account and grants all four passes free (Builder included).
 */
export function grantNgoFreePasses(
  db: Database,
  email: string,
  now: Date | number = Date.now(),
): UserAccount {
  const norm = email.trim().toLowerCase();
  if (!norm || isStudentPinIdentifier(norm)) {
    throw new Error("Student ID and PIN accounts cannot hold passes.");
  }
  const nowIso = new Date(
    typeof now === "number" ? now : now.getTime(),
  ).toISOString();
  const { account } = ensureAccount(db, norm);
  materializeAccountPasses(account);
  account.status = "approved";
  account.ngoStatus = "approved";
  account.ngoRejectionReason = undefined;
  account.passes ??= {};
  for (const kind of PASS_KINDS) {
    account.passes[kind] = {
      active: true,
      plan: "ngo-free",
      paidAt: nowIso,
      paymentRef: "ngo-free",
    };
  }
  syncLegacyFieldsFromPasses(account);
  return account;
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
