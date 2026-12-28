import { idbDelete, idbGet, idbGetAll, idbPut } from "./idb.ts";
import { courseStorageKey, type OfflineCoursePackage } from "./offline.ts";
import type { QueuedSubmission } from "./offlineQueue.ts";

export const OFFLINE_MAX_PIN_ATTEMPTS = 5;
export const OFFLINE_LOCKOUT_MS = 5 * 60 * 1000; // 5-minute lockout matching server
export const OFFLINE_MIN_PIN_LENGTH = 4;
const PBKDF2_ITERATIONS = 100_000;

export const GENERIC_OFFLINE_UNLOCK_ERROR =
  "Incorrect PIN, or account temporarily locked.";

export interface OfflineDeviceAccount {
  email: string; // canonical lowercase account identifier
  displayName: string;
  studentId?: string;
  pinSalt: string;
  pinHash: string;
  failedAttempts: number;
  lockedUntil?: string;
  updatedAt: string;
}

export interface OfflineAccountSummary {
  email: string;
  displayName: string;
  studentId?: string;
  lockedUntil?: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(Math.floor(hex.length / 2));
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function deriveOfflinePinHash(
  pin: string,
  saltHex?: string,
): Promise<{ salt: string; hash: string }> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API is unavailable in this environment.");
  }
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    "raw",
    enc.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = await subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    256,
  );
  return {
    salt: bytesToHex(saltBytes),
    hash: bytesToHex(new Uint8Array(derived)),
  };
}

export async function registerOfflineAccount(params: {
  email: string;
  displayName: string;
  studentId?: string;
  pin: string;
}): Promise<OfflineDeviceAccount> {
  const email = params.email.trim().toLowerCase();
  const pin = params.pin.trim();
  if (!email) {
    throw new Error("Account email is required.");
  }
  if (pin.length < OFFLINE_MIN_PIN_LENGTH) {
    throw new Error(
      `PIN must be at least ${OFFLINE_MIN_PIN_LENGTH} characters.`,
    );
  }
  const { salt, hash } = await deriveOfflinePinHash(pin);
  const record: OfflineDeviceAccount = {
    email,
    displayName: params.displayName.trim() || email,
    studentId: params.studentId?.trim() || undefined,
    pinSalt: salt,
    pinHash: hash,
    failedAttempts: 0,
    lockedUntil: undefined,
    updatedAt: new Date().toISOString(),
  };
  await idbPut("accounts", record);
  return record;
}

export async function listOfflineAccounts(): Promise<OfflineAccountSummary[]> {
  const all = await idbGetAll<OfflineDeviceAccount>("accounts");
  return all
    .map((a) => ({
      email: a.email,
      displayName: a.displayName,
      studentId: a.studentId,
      lockedUntil: a.lockedUntil,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function unlockOfflineAccount(
  emailInput: string,
  pinInput: string,
  nowMs = Date.now(),
): Promise<
  | { ok: true; account: OfflineAccountSummary }
  | { ok: false; error: string; locked?: boolean }
> {
  const email = emailInput.trim().toLowerCase();
  const pin = pinInput.trim();
  if (!email || !pin) {
    return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR };
  }

  const record = await idbGet<OfflineDeviceAccount>("accounts", email);
  if (!record) {
    return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR };
  }

  if (record.lockedUntil) {
    const lockedMs = Date.parse(record.lockedUntil);
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) {
      return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR, locked: true };
    }
    record.lockedUntil = undefined;
    record.failedAttempts = 0;
  }

  const { hash } = await deriveOfflinePinHash(pin, record.pinSalt);
  if (!constantTimeEqual(hash, record.pinHash)) {
    record.failedAttempts = (record.failedAttempts ?? 0) + 1;
    let locked = false;
    if (record.failedAttempts >= OFFLINE_MAX_PIN_ATTEMPTS) {
      record.lockedUntil = new Date(nowMs + OFFLINE_LOCKOUT_MS).toISOString();
      locked = true;
    }
    record.updatedAt = new Date(nowMs).toISOString();
    await idbPut("accounts", record);
    return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR, locked };
  }

  record.failedAttempts = 0;
  record.lockedUntil = undefined;
  record.updatedAt = new Date(nowMs).toISOString();
  await idbPut("accounts", record);
  return {
    ok: true,
    account: {
      email: record.email,
      displayName: record.displayName,
      studentId: record.studentId,
    },
  };
}

export async function migrateOfflineIdentity(
  oldEmailInput: string,
  newEmailInput: string,
): Promise<void> {
  const oldEmail = oldEmailInput.trim().toLowerCase();
  const newEmail = newEmailInput.trim().toLowerCase();
  if (!oldEmail || !newEmail || oldEmail === newEmail) return;

  const acc = await idbGet<OfflineDeviceAccount>("accounts", oldEmail);
  if (acc) {
    await idbPut("accounts", {
      ...acc,
      email: newEmail,
      updatedAt: new Date().toISOString(),
    });
    await idbDelete("accounts", oldEmail);
  }

  const courses = await idbGetAll<OfflineCoursePackage>("courses");
  for (const c of courses) {
    if (c.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = c.storageKey || courseStorageKey(oldEmail, c.universityId, c.courseId);
      const nextKey = courseStorageKey(newEmail, c.universityId, c.courseId);
      await idbPut("courses", {
        ...c,
        ownerEmail: newEmail,
        storageKey: nextKey,
      });
      if (oldKey !== nextKey) {
        await idbDelete("courses", oldKey);
      }
    }
  }

  const queue = await idbGetAll<QueuedSubmission>("queue");
  for (const q of queue) {
    if (q.ownerEmail?.toLowerCase() === oldEmail) {
      await idbPut("queue", { ...q, ownerEmail: newEmail });
    }
  }
}
