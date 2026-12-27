import type {
  CreatorStatus,
  Database,
  Goal,
  LectureStream,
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
    requestedAt: now,
    ...(admin ? { reviewedAt: now, reviewedBy: "system", paidAt: now } : {}),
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

export function isPaidPublisher(db: Database, email: string): boolean {
  if (!email) return false;
  if (isAdminEmail(email)) return true;
  return Boolean(db.accounts?.[email.toLowerCase()]?.publishingPaid);
}

export function canPublishUniversity(db: Database, email: string): boolean {
  return isApprovedCreator(db, email) && isPaidPublisher(db, email);
}

export function canViewStream(
  db: Database,
  stream: LectureStream,
  viewerEmail: string,
): boolean {
  const isOwner = !!viewerEmail && stream.ownerEmail === viewerEmail;
  if (isOwner) return true;
  if (stream.visibility === "private") return false;
  if (stream.ownerEmail && !isApprovedCreator(db, stream.ownerEmail)) {
    return false;
  }
  return true;
}

export function canViewGoal(
  db: Database,
  goal: Goal,
  viewerEmail: string,
): boolean {
  if (!!viewerEmail && goal.ownerEmail === viewerEmail) return true;
  return goal.isPublic && isApprovedCreator(db, goal.ownerEmail);
}
