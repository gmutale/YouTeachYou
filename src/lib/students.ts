import crypto from "node:crypto";
import type { Database, StudentAccount } from "./types";

export class StudentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_PIN_ATTEMPTS = 5;
export const LOCKOUT_MS = 5 * 60 * 1000; // 5-minute short lockout

export function studentIdentifier(student: Pick<StudentAccount, "id" | "email">) {
  return student.email?.trim().toLowerCase() || `student:${student.id.toLowerCase()}`;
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
  const pin = params.pin.trim();
  if (pin.length < 4) {
    throw new StudentError("Use a PIN or password of at least 4 characters.", 400);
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
  const student: StudentAccount = {
    id,
    universityId: params.universityId,
    displayName,
    email,
    pinHash: hashPin(pin),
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
    return {
      ok: false,
      error: "Both a Student ID and a PIN/password are required.",
    };
  }

  const student = db.students?.[id];
  if (!student) {
    return { ok: false, error: "Invalid Student ID or PIN." };
  }

  if (student.lockedUntil) {
    const lockedMs = Date.parse(student.lockedUntil);
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) {
      const mins = Math.max(1, Math.ceil((lockedMs - nowMs) / 60000));
      return {
        ok: false,
        error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? "" : "s"} or ask a volunteer to reset it.`,
      };
    }
    student.lockedUntil = undefined;
    student.failedAttempts = 0;
  }

  if (!verifyPin(pin, student.pinHash)) {
    student.failedAttempts = (student.failedAttempts ?? 0) + 1;
    if (student.failedAttempts >= MAX_PIN_ATTEMPTS) {
      student.lockedUntil = new Date(nowMs + LOCKOUT_MS).toISOString();
      return {
        ok: false,
        error:
          "Too many wrong PINs. Account locked for 5 minutes — ask a volunteer to reset your PIN.",
      };
    }
    return { ok: false, error: "Invalid Student ID or PIN." };
  }

  student.failedAttempts = 0;
  student.lockedUntil = undefined;
  student.lastActiveAt = new Date(nowMs).toISOString();
  return { ok: true, student };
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
  const pin = newPin.trim();
  if (pin.length < 4) {
    throw new StudentError("Use a PIN or password of at least 4 characters.", 400);
  }
  student.pinHash = hashPin(pin);
  student.failedAttempts = 0;
  student.lockedUntil = undefined;
  return student;
}

export function linkStudentEmail(
  db: Database,
  universityId: string,
  studentId: string,
  emailInput: string,
): StudentAccount {
  const student = db.students?.[studentId.trim().toUpperCase()];
  if (!student || student.universityId !== universityId) {
    throw new StudentError("Student not found.", 404);
  }
  const email = emailInput.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new StudentError("Enter a valid email address.", 400);
  }

  const oldIdent = studentIdentifier(student);
  student.email = email;
  const newIdent = studentIdentifier(student);

  const uni = db.universities.find((u) => u.id === universityId);
  if (uni && oldIdent !== newIdent) {
    uni.learners = (uni.learners ?? []).map((l) =>
      l === oldIdent ? newIdent : l,
    );
    uni.invitations = (uni.invitations ?? []).map((l) =>
      l === oldIdent ? newIdent : l,
    );
    if (uni.progress?.[oldIdent]) {
      uni.progress[newIdent] = uni.progress[oldIdent];
      delete uni.progress[oldIdent];
    }
    if (uni.progressSharing?.[oldIdent]) {
      uni.progressSharing[newIdent] = uni.progressSharing[oldIdent];
      delete uni.progressSharing[oldIdent];
    }
  }
  return student;
}

export function touchStudentActivity(db: Database, email: string): boolean {
  if (!email) return false;
  const match = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === email.toLowerCase(),
  );
  if (!match) return false;
  match.lastActiveAt = new Date().toISOString();
  return true;
}
