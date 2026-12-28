import crypto from "node:crypto";
import {
  getSignInRateLimitConfig,
  getTrustedClientIp,
  type HeaderSource,
  isRateLimited,
  recordRateLimitFailure,
} from "./rateLimit.ts";
import type { Database, StudentAccount } from "./types";

export const MAX_PIN_ATTEMPTS = 5;
export const LOCKOUT_MS = 5 * 60 * 1000; // 5-minute short lockout
export const DEFAULT_MIN_PIN_LENGTH = 6;
export const LAST_ACTIVE_THROTTLE_MS = 5 * 60 * 1000;
export const MAX_EMAIL_UPGRADE_ATTEMPTS = 5;
export const EMAIL_UPGRADE_TTL_MS = 30 * 60 * 1000;

export const GENERIC_STUDENT_AUTH_ERROR = "Invalid Student ID or PIN.";

export class StudentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function studentIdentifier(
  student: Pick<StudentAccount, "id" | "email">,
) {
  return (
    student.email?.trim().toLowerCase() || `student:${student.id.toLowerCase()}`
  );
}

export function hasMutualProgressConsent(
  uni: Pick<Database["universities"][number], "progressSharing">,
  learnerIdent: string,
): boolean {
  const norm = learnerIdent.trim().toLowerCase();
  const sharing = uni.progressSharing?.[norm];
  return Boolean(sharing?.teacherRequested && sharing?.learnerApproved);
}

export function getChildAccountUniversityId(
  db: Database,
  learnerIdent: string,
): string | null {
  const norm = learnerIdent.trim().toLowerCase();
  if (!norm) return null;
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === norm,
  );
  if (!student) return null;
  if (typeof student.isChildAccount === "boolean") {
    return student.isChildAccount ? student.universityId : null;
  }
  const uni = db.universities.find((u) => u.id === student.universityId);
  if (uni && uni.defaultStudentsAreChildren === false) {
    return null;
  }
  return student.universityId;
}

/**
 * University-made student accounts default to children's accounts unless the
 * university explicitly marks them otherwise (per student or university-wide).
 */
export function isChildStudentAccount(
  db: Database,
  learnerIdent: string,
  universityId?: string,
): boolean {
  const norm = learnerIdent.trim().toLowerCase();
  if (!norm) return false;
  const student = Object.values(db.students ?? {}).find(
    (s) =>
      studentIdentifier(s) === norm &&
      (!universityId || s.universityId === universityId),
  );
  if (!student) return false;
  if (typeof student.isChildAccount === "boolean") {
    return student.isChildAccount;
  }
  const uni = db.universities.find((u) => u.id === student.universityId);
  if (uni && uni.defaultStudentsAreChildren === false) {
    return false;
  }
  return true;
}

export function courseHasChildStudentAccounts(
  db: Database,
  uni: Database["universities"][number],
  course: Database["universities"][number]["courses"][number],
): boolean {
  const candidates = new Set<string>([
    ...(uni.learners ?? []),
    ...(course.learners ?? []),
  ]);
  for (const stu of Object.values(db.students ?? {})) {
    if (stu.universityId === uni.id) {
      candidates.add(studentIdentifier(stu));
    }
  }
  for (const ident of candidates) {
    if (isChildStudentAccount(db, ident, uni.id)) {
      return true;
    }
  }
  return false;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function generateStudentId(db: Database): string {
  for (let i = 0; i < 20; i++) {
    const num = 1000 + crypto.randomInt(9000);
    const candidate = `STU-${num}`;
    if (!db.students[candidate]) return candidate;
  }
  return `STU-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function getMinPinLength(db: Database, universityId: string): number {
  const uni = db.universities.find((u) => u.id === universityId);
  const configured = uni?.minPinLength;
  if (typeof configured === "number" && configured >= 4 && configured <= 32) {
    return configured;
  }
  return DEFAULT_MIN_PIN_LENGTH;
}

export function createStudentAccount(
  db: Database,
  params: {
    universityId: string;
    displayName: string;
    pin: string;
    studentId?: string;
    consentConfirmed: boolean;
    createdBy: string;
    email?: string;
    isChildAccount?: boolean;
  },
): StudentAccount {
  if (!params.consentConfirmed) {
    throw new StudentError(
      "Tick the consent box to confirm permission before adding a student.",
      400,
    );
  }
  const displayName = params.displayName.trim();
  if (!displayName) {
    throw new StudentError("Enter the student's name.", 400);
  }
  const minLen = getMinPinLength(db, params.universityId);
  const pin = params.pin.trim();
  if (pin.length < minLen) {
    throw new StudentError(
      `Use a PIN or password of at least ${minLen} characters.`,
      400,
    );
  }

  db.students ??= {};
  const id = params.studentId?.trim()
    ? params.studentId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "")
    : generateStudentId(db);

  if (!id) {
    throw new StudentError("Enter a valid student ID.", 400);
  }
  if (db.students[id]) {
    throw new StudentError(`Student ID ${id} already exists.`, 409);
  }

  const email = params.email?.trim().toLowerCase() || undefined;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new StudentError("Enter a valid email address or leave it blank.", 400);
  }

  const now = new Date().toISOString();
  const uniForDefault = db.universities.find((u) => u.id === params.universityId);
  const isChildAccount =
    typeof params.isChildAccount === "boolean"
      ? params.isChildAccount
      : uniForDefault?.defaultStudentsAreChildren !== false;
  const student: StudentAccount = {
    id,
    universityId: params.universityId,
    displayName,
    email,
    pinHash: hashPin(pin),
    pinLoginEnabled: true,
    isChildAccount,
    consentConfirmed: true,
    consentAt: now,
    createdBy: params.createdBy,
    createdAt: now,
    failedAttempts: 0,
  };
  db.students[id] = student;

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (uni) {
    const ident = studentIdentifier(student);
    uni.learners = [...new Set([...(uni.learners ?? []), ident])];
    uni.invitations = [...new Set([...(uni.invitations ?? []), ident])];
  }

  return student;
}

export function authenticateStudent(
  db: Database,
  rawId: string,
  rawPin: string,
  nowMs = Date.now(),
): { ok: true; student: StudentAccount } | { ok: false; error: string } {
  const id = rawId.trim().toUpperCase();
  const pin = rawPin.trim();
  if (!id || !pin) {
    return { ok: false, error: GENERIC_STUDENT_AUTH_ERROR };
  }

  const student = db.students?.[id];
  if (!student || student.pinLoginEnabled === false) {
    return { ok: false, error: GENERIC_STUDENT_AUTH_ERROR };
  }

  if (student.lockedUntil) {
    const lockedMs = Date.parse(student.lockedUntil);
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) {
      // Never hint whether an ID exists or is locked
      return { ok: false, error: GENERIC_STUDENT_AUTH_ERROR };
    }
    student.lockedUntil = undefined;
    student.failedAttempts = 0;
  }

  if (!verifyPin(pin, student.pinHash)) {
    student.failedAttempts = (student.failedAttempts ?? 0) + 1;
    if (student.failedAttempts >= MAX_PIN_ATTEMPTS) {
      student.lockedUntil = new Date(nowMs + LOCKOUT_MS).toISOString();
    }
    return { ok: false, error: GENERIC_STUDENT_AUTH_ERROR };
  }

  student.failedAttempts = 0;
  student.lockedUntil = undefined;
  student.lastActiveAt = new Date(nowMs).toISOString();
  return { ok: true, student };
}

/**
 * Authorizes a student ID & PIN sign-in attempt with per-address rate limiting
 * that counts ONLY failed sign-ins (so a class sharing one NAT address can all
 * sign in successfully), while keeping per-account lockout in
 * `authenticateStudent` as the primary guard.
 */
export function authorizeStudentSignIn(
  db: Database,
  params: {
    studentId: string;
    pin: string;
    headers?: HeaderSource;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  },
):
  | { ok: true; student: StudentAccount }
  | { ok: false; error: string; rateLimited?: boolean } {
  const env = params.env ?? process.env;
  const nowMs = params.nowMs ?? Date.now();
  const ip = getTrustedClientIp(params.headers, env.YTY_TRUSTED_PROXY);
  const rateKey = `student-pin:${ip}`;
  const { maxAttempts, windowMs } = getSignInRateLimitConfig(env);

  if (!isRateLimited(rateKey, maxAttempts, windowMs, nowMs).allowed) {
    return { ok: false, error: GENERIC_STUDENT_AUTH_ERROR, rateLimited: true };
  }

  const result = authenticateStudent(db, params.studentId, params.pin, nowMs);
  if (!result.ok) {
    recordRateLimitFailure(rateKey, maxAttempts, windowMs, nowMs);
    return { ok: false, error: result.error };
  }

  return { ok: true, student: result.student };
}

export function resetStudentPin(
  db: Database,
  universityId: string,
  studentId: string,
  newPin: string,
): StudentAccount {
  const student = db.students?.[studentId.trim().toUpperCase()];
  if (!student || student.universityId !== universityId) {
    throw new StudentError("Student not found.", 404);
  }
  const minLen = getMinPinLength(db, universityId);
  const pin = newPin.trim();
  if (pin.length < minLen) {
    throw new StudentError(
      `Use a PIN or password of at least ${minLen} characters.`,
      400,
    );
  }
  student.pinHash = hashPin(pin);
  student.failedAttempts = 0;
  student.lockedUntil = undefined;
  return student;
}

function isEmailTaken(
  db: Database,
  email: string,
  ignoreStudentId?: string,
): boolean {
  if (db.accounts?.[email]) return true;
  return Object.values(db.students ?? {}).some(
    (s) => s.id !== ignoreStudentId && s.email?.toLowerCase() === email,
  );
}

function migrateIdentityRecords(
  db: Database,
  oldIdent: string,
  newIdent: string,
) {
  if (oldIdent === newIdent) return;

  for (const uni of db.universities) {
    if (uni.ownerEmail === oldIdent) uni.ownerEmail = newIdent;
    uni.learners = (uni.learners ?? []).map((l) =>
      l === oldIdent ? newIdent : l,
    );
    uni.invitations = (uni.invitations ?? []).map((l) =>
      l === oldIdent ? newIdent : l,
    );
    uni.collaborators = (uni.collaborators ?? []).map((l) =>
      l === oldIdent ? newIdent : l,
    );
    for (const c of uni.courses) {
      if (c.learners) {
        c.learners = c.learners.map((l) => (l === oldIdent ? newIdent : l));
      }
    }
    if (uni.progress?.[oldIdent]) {
      uni.progress[newIdent] = [
        ...new Set([...(uni.progress[newIdent] ?? []), ...uni.progress[oldIdent]]),
      ];
      delete uni.progress[oldIdent];
    }
    if (uni.progressSharing?.[oldIdent]) {
      uni.progressSharing[newIdent] = uni.progressSharing[oldIdent];
      delete uni.progressSharing[oldIdent];
    }
    if (uni.pausedDiscussionLearners?.[oldIdent]) {
      uni.pausedDiscussionLearners[newIdent] =
        uni.pausedDiscussionLearners[oldIdent];
      delete uni.pausedDiscussionLearners[oldIdent];
    }
  }

  for (const sub of db.submissions ?? []) {
    if (sub.learnerEmail === oldIdent) {
      sub.learnerEmail = newIdent;
    }
  }

  for (const attempt of db.quizAttempts ?? []) {
    if (attempt.learnerEmail === oldIdent) {
      attempt.learnerEmail = newIdent;
    }
  }

  for (const cert of db.certificates ?? []) {
    if (cert.learnerEmail === oldIdent) {
      cert.learnerEmail = newIdent;
    }
  }

  for (const post of db.discussionPosts ?? []) {
    if (post.authorEmail === oldIdent) {
      post.authorEmail = newIdent;
    }
    for (const rep of post.reports ?? []) {
      if (rep.reporterEmail === oldIdent) {
        rep.reporterEmail = newIdent;
      }
    }
  }

  for (const circle of db.studyCircles ?? []) {
    if (circle.createdBy === oldIdent) {
      circle.createdBy = newIdent;
    }
    if (circle.invitedMembers) {
      circle.invitedMembers = [
        ...new Set(
          circle.invitedMembers.map((m) => (m === oldIdent ? newIdent : m)),
        ),
      ];
    }
    for (const member of circle.members ?? []) {
      if (member.email === oldIdent) {
        member.email = newIdent;
      }
    }
    if (circle.removedMembers?.[oldIdent]) {
      circle.removedMembers[newIdent] = circle.removedMembers[oldIdent];
      delete circle.removedMembers[oldIdent];
    }
    if (circle.nextMeetup?.updatedBy === oldIdent) {
      circle.nextMeetup.updatedBy = newIdent;
    }
  }

  for (const post of db.studyCirclePosts ?? []) {
    if (post.authorEmail === oldIdent) {
      post.authorEmail = newIdent;
    }
    if (post.moderatedBy === oldIdent) {
      post.moderatedBy = newIdent;
    }
    for (const rep of post.reports ?? []) {
      if (rep.reporterEmail === oldIdent) {
        rep.reporterEmail = newIdent;
      }
    }
  }

  for (const tb of db.teachBacks ?? []) {
    if (tb.authorEmail === oldIdent) {
      tb.authorEmail = newIdent;
    }
    if (tb.approvedBy === oldIdent) {
      tb.approvedBy = newIdent;
    }
    if (tb.moderatedBy === oldIdent) {
      tb.moderatedBy = newIdent;
    }
    if (tb.reviewedBy === oldIdent) {
      tb.reviewedBy = newIdent;
    }
    for (const rep of tb.reports ?? []) {
      if (rep.reporterEmail === oldIdent) {
        rep.reporterEmail = newIdent;
      }
    }
  }

  for (const comment of db.teachBackComments ?? []) {
    if (comment.authorEmail === oldIdent) {
      comment.authorEmail = newIdent;
    }
    if (comment.moderatedBy === oldIdent) {
      comment.moderatedBy = newIdent;
    }
    for (const rep of comment.reports ?? []) {
      if (rep.reporterEmail === oldIdent) {
        rep.reporterEmail = newIdent;
      }
    }
  }

  for (const review of db.courseReviews ?? []) {
    if (review.reviewerEmail === oldIdent) {
      review.reviewerEmail = newIdent;
    }
    if (review.hiddenBy === oldIdent) {
      review.hiddenBy = newIdent;
    }
    if (review.teacherReply?.authorEmail === oldIdent) {
      review.teacherReply.authorEmail = newIdent;
    }
    for (const flag of review.flags ?? []) {
      if (flag.reporterEmail === oldIdent) {
        flag.reporterEmail = newIdent;
      }
      if (flag.resolvedBy === oldIdent) {
        flag.resolvedBy = newIdent;
      }
    }
  }

  for (const goal of db.goals ?? []) {
    if (goal.ownerEmail === oldIdent) {
      goal.ownerEmail = newIdent;
    }
  }

  for (const up of Object.values(db.uploads ?? {})) {
    if (up.ownerEmail === oldIdent) {
      up.ownerEmail = newIdent;
    }
  }

  if (db.preferences?.[oldIdent]) {
    const oldPref = db.preferences[oldIdent];
    db.preferences[newIdent] = { ...oldPref, email: newIdent };
    delete db.preferences[oldIdent];
  }

  if (db.accounts?.[oldIdent]) {
    const oldAcc = db.accounts[oldIdent];
    db.accounts[newIdent] = { ...oldAcc, email: newIdent };
    delete db.accounts[oldIdent];
  }

  if (db.portfolios?.[oldIdent]) {
    const oldPortfolio = db.portfolios[oldIdent];
    db.portfolios[newIdent] = { ...oldPortfolio, ownerEmail: newIdent };
    delete db.portfolios[oldIdent];
  }

  for (const token of db.apiTokens ?? []) {
    if (token.userEmail === oldIdent) {
      token.userEmail = newIdent;
    }
  }

  for (const entry of db.apiAuditLogs ?? []) {
    if (entry.userEmail === oldIdent) {
      entry.userEmail = newIdent;
    }
  }
}

export function requestEmailUpgrade(
  db: Database,
  currentIdent: string,
  newEmailInput: string,
  nowMs = Date.now(),
): { code: string; newEmail: string } {
  const oldIdent = currentIdent.trim().toLowerCase();
  const newEmail = newEmailInput.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) {
    throw new StudentError("Enter a valid email address.", 400);
  }

  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === oldIdent,
  );
  if (!student) {
    throw new StudentError("Student account not found.", 404);
  }
  if (isEmailTaken(db, newEmail, student.id)) {
    throw new StudentError(
      "That email already belongs to another account.",
      409,
    );
  }

  const code = String(100000 + crypto.randomInt(900000));
  db.emailUpgrades ??= {};
  db.emailUpgrades[oldIdent] = {
    oldEmail: oldIdent,
    newEmail,
    codeHash: hashPin(code),
    expiresAt: new Date(nowMs + EMAIL_UPGRADE_TTL_MS).toISOString(),
    attempts: 0,
  };
  return { code, newEmail };
}

function verifyEmailUpgradeCode(
  input: string,
  token: { codeHash?: string; code?: string },
): boolean {
  if (token.codeHash) {
    return verifyPin(input, token.codeHash);
  }
  if (token.code) {
    const a = Buffer.from(input, "utf8");
    const b = Buffer.from(token.code, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

export function confirmEmailUpgrade(
  db: Database,
  currentIdent: string,
  codeInput: string,
  nowMs = Date.now(),
): StudentAccount {
  const oldIdent = currentIdent.trim().toLowerCase();
  const token = db.emailUpgrades?.[oldIdent];
  if (!token) {
    throw new StudentError("No pending email upgrade found.", 404);
  }
  if (Date.parse(token.expiresAt) <= nowMs) {
    delete db.emailUpgrades[oldIdent];
    throw new StudentError("Confirmation code expired. Request a new one.", 400);
  }
  if ((token.attempts ?? 0) >= MAX_EMAIL_UPGRADE_ATTEMPTS) {
    delete db.emailUpgrades[oldIdent];
    throw new StudentError(
      "Too many incorrect attempts. Request a new confirmation code.",
      429,
    );
  }
  if (!verifyEmailUpgradeCode(codeInput.trim(), token)) {
    token.attempts = (token.attempts ?? 0) + 1;
    if (token.attempts >= MAX_EMAIL_UPGRADE_ATTEMPTS) {
      delete db.emailUpgrades[oldIdent];
      throw new StudentError(
        "Too many incorrect attempts. Request a new confirmation code.",
        429,
      );
    }
    const remaining = MAX_EMAIL_UPGRADE_ATTEMPTS - token.attempts;
    throw new StudentError(
      `Incorrect confirmation code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`,
      400,
    );
  }

  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === oldIdent,
  );
  if (!student) {
    throw new StudentError("Student account not found.", 404);
  }
  if (isEmailTaken(db, token.newEmail, student.id)) {
    throw new StudentError(
      "That email already belongs to another account.",
      409,
    );
  }

  student.email = token.newEmail;
  migrateIdentityRecords(db, oldIdent, token.newEmail);
  delete db.emailUpgrades[oldIdent];
  return student;
}

export function adminConfirmStudentEmail(
  db: Database,
  universityId: string,
  studentId: string,
  newEmailInput: string,
): { student: StudentAccount; oldIdent: string } {
  const student = db.students?.[studentId.trim().toUpperCase()];
  if (!student || student.universityId !== universityId) {
    throw new StudentError("Student not found.", 404);
  }
  const newEmail = newEmailInput.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) {
    throw new StudentError("Enter a valid email address.", 400);
  }
  if (isEmailTaken(db, newEmail, student.id)) {
    throw new StudentError(
      "That email already belongs to another account.",
      409,
    );
  }

  const oldIdent = studentIdentifier(student);
  student.email = newEmail;
  migrateIdentityRecords(db, oldIdent, newEmail);
  if (db.emailUpgrades?.[oldIdent]) {
    delete db.emailUpgrades[oldIdent];
  }
  return { student, oldIdent };
}

export function touchStudentActivity(
  db: Database,
  email: string,
  nowMs = Date.now(),
): boolean {
  if (!email) return false;
  const match = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === email.toLowerCase(),
  );
  if (!match) return false;
  if (match.lastActiveAt) {
    const prev = Date.parse(match.lastActiveAt);
    if (!Number.isNaN(prev) && nowMs - prev < LAST_ACTIVE_THROTTLE_MS) {
      return false;
    }
  }
  match.lastActiveAt = new Date(nowMs).toISOString();
  return true;
}
