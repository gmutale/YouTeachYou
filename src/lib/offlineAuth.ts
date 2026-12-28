import { idbDelete, idbGet, idbGetAll, idbPut } from "./idb.ts";

export const OFFLINE_MAX_PIN_ATTEMPTS = 5;
export const OFFLINE_LOCKOUT_MS = 5 * 60 * 1000; // 5-minute lockout matching server
export const OFFLINE_MIN_PIN_LENGTH = 8;
export const OFFLINE_RECOMMENDED_PIN_LENGTH = 10;
const PBKDF2_ITERATIONS = 100_000;

export const GENERIC_OFFLINE_UNLOCK_ERROR =
  "Incorrect offline PIN, or account temporarily locked.";

export interface OfflineDeviceAccount {
  email: string; // canonical lowercase account identifier
  displayName: string;
  studentId?: string;
  pinSalt: string; // PBKDF2 salt for verifying the separate device offline PIN
  pinHash: string; // PBKDF2-SHA256 hash of the separate device offline PIN (never the online sign-in PIN)
  encSalt: string; // Domain-separated PBKDF2 salt for deriving the AES-256-GCM encryption key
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

export interface EncryptedEnvelope {
  v: 1;
  iv: string; // 12-byte random hex IV
  ciphertext: string; // base64 AES-256-GCM ciphertext
}

// Keys exist strictly in volatile memory while unlocked and are cleared on
// Switch user, Sign out, or page reload — never persisted to browser storage.
const unlockedKeys = new Map<string, CryptoKey>();

export function getUnlockedOfflineKey(email: string): CryptoKey | null {
  if (!email) return null;
  return unlockedKeys.get(email.trim().toLowerCase()) ?? null;
}

export function lockOfflineKey(email: string): void {
  if (!email) return;
  unlockedKeys.delete(email.trim().toLowerCase());
}

export function lockAllOfflineKeys(): void {
  unlockedKeys.clear();
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API is unavailable in this environment.");
  }
  return subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(
    new Uint8Array(new ArrayBuffer(length)),
  );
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

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
      "base64",
    );
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== "undefined") {
    const nodeBuf = Buffer.from(base64, "base64");
    const ab = new ArrayBuffer(nodeBuf.byteLength);
    const out = new Uint8Array(ab);
    out.set(nodeBuf);
    return out;
  }
  const binary = atob(base64);
  const ab = new ArrayBuffer(binary.length);
  const out = new Uint8Array(ab);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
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

async function importPinKeyMaterial(pin: string): Promise<CryptoKey> {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  return subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, [
    "deriveBits",
    "deriveKey",
  ]);
}

export async function deriveOfflinePinHash(
  offlinePin: string,
  saltHex?: string,
): Promise<{ salt: string; hash: string }> {
  const subtle = getSubtle();
  const saltBytes = saltHex ? hexToBytes(saltHex) : randomBytes(16);
  const baseKey = await importPinKeyMaterial(offlinePin);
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

export async function deriveOfflineEncryptionKey(
  offlinePin: string,
  encSaltHex?: string,
): Promise<{ salt: string; key: CryptoKey }> {
  const subtle = getSubtle();
  const saltBytes = encSaltHex ? hexToBytes(encSaltHex) : randomBytes(16);
  const baseKey = await importPinKeyMaterial(offlinePin);
  const key = await subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false, // non-extractable
    ["encrypt", "decrypt"],
  );
  return {
    salt: bytesToHex(saltBytes),
    key,
  };
}

export async function encryptJsonPayload(
  key: CryptoKey,
  payload: unknown,
): Promise<EncryptedEnvelope> {
  const subtle = getSubtle();
  const iv = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext,
  );
  return {
    v: 1,
    iv: bytesToHex(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptJsonPayload<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope,
): Promise<T> {
  const subtle = getSubtle();
  const iv = hexToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const decrypted = await subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext,
  );
  const text = new TextDecoder().decode(decrypted);
  return JSON.parse(text) as T;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === 1 &&
    typeof v.iv === "string" &&
    v.iv.length > 0 &&
    typeof v.ciphertext === "string" &&
    v.ciphertext.length > 0
  );
}

export interface ChangeOfflinePinResultOk {
  ok: true;
  account: OfflineAccountSummary;
  key: CryptoKey;
  reencryptedCourses: number;
  reencryptedQueue: number;
  unreadableCourses: number;
  unreadableQueue: number;
}

export type ChangeOfflinePinResult =
  | ChangeOfflinePinResultOk
  | { ok: false; error: string; locked?: boolean };

export interface RegisterOfflineAccountResult {
  account: OfflineAccountSummary;
  key: CryptoKey;
  reencryptedCourses?: number;
  reencryptedQueue?: number;
  unreadableCourses: number;
  unreadableQueue: number;
}

interface StoredEncryptedCourse {
  storageKey: string;
  ownerEmail?: string;
  [k: string]: unknown;
}

interface StoredEncryptedQueueItem {
  localId: string;
  ownerEmail?: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  queuedAt?: string;
  [k: string]: unknown;
}

/**
 * Registers a brand-new account's SEPARATE device offline PIN.
 * If the account already exists on this device, refuses to overwrite unless
 * `currentOfflinePin` is supplied (in which case all courses and queued
 * hand-ins are verified and re-encrypted with the new key).
 * Callers must NEVER pass the user's online sign-in PIN here.
 */
export async function registerOfflineAccount(params: {
  email: string;
  displayName: string;
  studentId?: string;
  offlinePin: string;
  currentOfflinePin?: string;
}): Promise<RegisterOfflineAccountResult> {
  const email = params.email.trim().toLowerCase();
  const pin = params.offlinePin.trim();
  if (!email) {
    throw new Error("Account email is required.");
  }
  if (pin.length < OFFLINE_MIN_PIN_LENGTH) {
    throw new Error(
      `Use a separate offline PIN or passphrase of at least ${OFFLINE_MIN_PIN_LENGTH} characters (${OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended).`,
    );
  }

  const existing = await idbGet<OfflineDeviceAccount>("accounts", email);
  if (existing) {
    if (!params.currentOfflinePin) {
      throw new Error(
        "An offline PIN is already set for this account on this device. Enter your current offline PIN to change it, or use forgotten-PIN reset.",
      );
    }
    const changed = await changeOfflinePin({
      email,
      currentOfflinePin: params.currentOfflinePin,
      newOfflinePin: pin,
      displayName: params.displayName,
      studentId: params.studentId,
    });
    if (!changed.ok) {
      throw new Error(changed.error);
    }
    return {
      account: changed.account,
      key: changed.key,
      reencryptedCourses: changed.reencryptedCourses,
      reencryptedQueue: changed.reencryptedQueue,
      unreadableCourses: changed.unreadableCourses,
      unreadableQueue: changed.unreadableQueue,
    };
  }

  // Never leave orphaned undecryptable records behind silently if any exist
  // for this email before first registration on the device.
  const orphanCourses = (
    await idbGetAll<StoredEncryptedCourse>("courses")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const orphanCircles = (
    await idbGetAll<StoredEncryptedCourse>("circles")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const orphanPaths = (
    await idbGetAll<StoredEncryptedCourse>("paths")
  ).filter((p) => p.ownerEmail?.toLowerCase() === email);
  const orphanTeachBacks = (
    await idbGetAll<StoredEncryptedCourse>("teachbacks")
  ).filter((t) => t.ownerEmail?.toLowerCase() === email);
  const orphanPortfolios = (
    await idbGetAll<StoredEncryptedCourse>("portfolios")
  ).filter((p) => p.ownerEmail?.toLowerCase() === email);
  const orphanQueue = (
    await idbGetAll<StoredEncryptedQueueItem>("queue")
  ).filter((q) => q.ownerEmail?.toLowerCase() === email);
  for (const c of orphanCourses) {
    await idbDelete("courses", c.storageKey);
  }
  for (const c of orphanCircles) {
    await idbDelete("circles", c.storageKey);
  }
  for (const p of orphanPaths) {
    await idbDelete("paths", p.storageKey);
  }
  for (const t of orphanTeachBacks) {
    await idbDelete("teachbacks", t.storageKey);
  }
  for (const p of orphanPortfolios) {
    await idbDelete("portfolios", p.storageKey);
  }
  for (const q of orphanQueue) {
    await idbDelete("queue", q.localId);
  }

  const { salt: pinSalt, hash: pinHash } = await deriveOfflinePinHash(pin);
  const { salt: encSalt, key } = await deriveOfflineEncryptionKey(pin);
  const record: OfflineDeviceAccount = {
    email,
    displayName: params.displayName.trim() || email,
    studentId: params.studentId?.trim() || undefined,
    pinSalt,
    pinHash,
    encSalt,
    failedAttempts: 0,
    lockedUntil: undefined,
    updatedAt: new Date().toISOString(),
  };
  await idbPut("accounts", record);
  unlockedKeys.set(email, key);
  return {
    account: {
      email: record.email,
      displayName: record.displayName,
      studentId: record.studentId,
    },
    key,
    unreadableCourses: orphanCourses.length,
    unreadableQueue: orphanQueue.length,
  };
}

/**
 * Verifies the account's current device offline PIN, derives a new key from
 * `newOfflinePin`, and re-encrypts all stored offline courses and queued
 * hand-ins so no offline work is lost. Any corrupted/undecryptable records are
 * removed and counted rather than left behind silently.
 */
export async function changeOfflinePin(params: {
  email: string;
  currentOfflinePin: string;
  newOfflinePin: string;
  displayName?: string;
  studentId?: string;
  nowMs?: number;
}): Promise<ChangeOfflinePinResult> {
  const email = params.email.trim().toLowerCase();
  const currentPin = params.currentOfflinePin.trim();
  const newPin = params.newOfflinePin.trim();
  const nowMs = params.nowMs ?? Date.now();

  if (!email) {
    return { ok: false, error: "Account email is required." };
  }
  if (!currentPin) {
    return { ok: false, error: "Enter your current device offline PIN." };
  }
  if (newPin.length < OFFLINE_MIN_PIN_LENGTH) {
    return {
      ok: false,
      error: `Use a separate offline PIN or passphrase of at least ${OFFLINE_MIN_PIN_LENGTH} characters (${OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended).`,
    };
  }

  const existing = await idbGet<OfflineDeviceAccount>("accounts", email);
  if (!existing) {
    return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR };
  }

  if (existing.lockedUntil) {
    const lockedMs = Date.parse(existing.lockedUntil);
    if (!Number.isNaN(lockedMs) && lockedMs > nowMs) {
      return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR, locked: true };
    }
    existing.lockedUntil = undefined;
    existing.failedAttempts = 0;
  }

  const { hash: currentHash } = await deriveOfflinePinHash(
    currentPin,
    existing.pinSalt,
  );
  if (!constantTimeEqual(currentHash, existing.pinHash)) {
    existing.failedAttempts = (existing.failedAttempts ?? 0) + 1;
    let locked = false;
    if (existing.failedAttempts >= OFFLINE_MAX_PIN_ATTEMPTS) {
      existing.lockedUntil = new Date(nowMs + OFFLINE_LOCKOUT_MS).toISOString();
      locked = true;
    }
    existing.updatedAt = new Date(nowMs).toISOString();
    await idbPut("accounts", existing);
    return { ok: false, error: GENERIC_OFFLINE_UNLOCK_ERROR, locked };
  }

  const { key: oldKey } = await deriveOfflineEncryptionKey(
    currentPin,
    existing.encSalt,
  );
  const { salt: newPinSalt, hash: newPinHash } =
    await deriveOfflinePinHash(newPin);
  const { salt: newEncSalt, key: newKey } =
    await deriveOfflineEncryptionKey(newPin);

  const allCourses = await idbGetAll<StoredEncryptedCourse>("courses");
  const myCourses = allCourses.filter(
    (c) => c.ownerEmail?.toLowerCase() === email,
  );
  const nextCourses: StoredEncryptedCourse[] = [];
  const unreadableCourseKeys: string[] = [];

  for (const record of myCourses) {
    if (!isEncryptedEnvelope(record)) {
      unreadableCourseKeys.push(record.storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextCourses.push({
        storageKey: record.storageKey,
        ownerEmail: email,
        ...envelope,
      });
    } catch {
      unreadableCourseKeys.push(record.storageKey);
    }
  }

  const allQueue = await idbGetAll<StoredEncryptedQueueItem>("queue");
  const myQueue = allQueue.filter(
    (q) => q.ownerEmail?.toLowerCase() === email,
  );
  const nextQueue: StoredEncryptedQueueItem[] = [];
  const unreadableQueueIds: string[] = [];

  for (const record of myQueue) {
    if (!isEncryptedEnvelope(record)) {
      unreadableQueueIds.push(record.localId);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextQueue.push({
        localId: record.localId,
        ownerEmail: email,
        ...(record.universityId ? { universityId: record.universityId } : {}),
        ...(record.courseId ? { courseId: record.courseId } : {}),
        ...(record.itemId ? { itemId: record.itemId } : {}),
        ...(record.queuedAt ? { queuedAt: record.queuedAt } : {}),
        ...envelope,
      });
    } catch {
      unreadableQueueIds.push(record.localId);
    }
  }

  const allCircles = await idbGetAll<StoredEncryptedCourse>("circles");
  const myCircles = allCircles.filter(
    (c) => c.ownerEmail?.toLowerCase() === email,
  );
  const nextCircles: StoredEncryptedCourse[] = [];
  const unreadableCircleKeys: string[] = [];

  for (const record of myCircles) {
    if (!isEncryptedEnvelope(record)) {
      unreadableCircleKeys.push(record.storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextCircles.push({
        storageKey: record.storageKey,
        ownerEmail: email,
        ...envelope,
      });
    } catch {
      unreadableCircleKeys.push(record.storageKey);
    }
  }

  const allPaths = await idbGetAll<StoredEncryptedCourse>("paths");
  const myPaths = allPaths.filter(
    (p) => p.ownerEmail?.toLowerCase() === email,
  );
  const nextPaths: StoredEncryptedCourse[] = [];
  const unreadablePathKeys: string[] = [];

  for (const record of myPaths) {
    if (!isEncryptedEnvelope(record)) {
      unreadablePathKeys.push(record.storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextPaths.push({
        storageKey: record.storageKey,
        ownerEmail: email,
        ...envelope,
      });
    } catch {
      unreadablePathKeys.push(record.storageKey);
    }
  }

  const allTeachBacks = await idbGetAll<StoredEncryptedCourse>("teachbacks");
  const myTeachBacks = allTeachBacks.filter(
    (t) => t.ownerEmail?.toLowerCase() === email,
  );
  const nextTeachBacks: StoredEncryptedCourse[] = [];
  const unreadableTeachBackKeys: string[] = [];

  for (const record of myTeachBacks) {
    if (!isEncryptedEnvelope(record)) {
      unreadableTeachBackKeys.push(record.storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextTeachBacks.push({
        storageKey: record.storageKey,
        ownerEmail: email,
        ...(record.universityId ? { universityId: record.universityId } : {}),
        ...(record.courseId ? { courseId: record.courseId } : {}),
        ...(record.itemId ? { itemId: record.itemId } : {}),
        ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
        ...envelope,
      });
    } catch {
      unreadableTeachBackKeys.push(record.storageKey);
    }
  }

  const allPortfolios = await idbGetAll<StoredEncryptedCourse>("portfolios");
  const myPortfolios = allPortfolios.filter(
    (p) => p.ownerEmail?.toLowerCase() === email,
  );
  const nextPortfolios: StoredEncryptedCourse[] = [];
  const unreadablePortfolioKeys: string[] = [];

  for (const record of myPortfolios) {
    if (!isEncryptedEnvelope(record)) {
      unreadablePortfolioKeys.push(record.storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<unknown>(oldKey, record);
      const envelope = await encryptJsonPayload(newKey, payload);
      nextPortfolios.push({
        storageKey: record.storageKey,
        ownerEmail: email,
        ...envelope,
      });
    } catch {
      unreadablePortfolioKeys.push(record.storageKey);
    }
  }

  for (const c of nextCourses) {
    await idbPut("courses", c);
  }
  for (const badKey of unreadableCourseKeys) {
    await idbDelete("courses", badKey);
  }
  for (const c of nextCircles) {
    await idbPut("circles", c);
  }
  for (const badKey of unreadableCircleKeys) {
    await idbDelete("circles", badKey);
  }
  for (const p of nextPaths) {
    await idbPut("paths", p);
  }
  for (const badKey of unreadablePathKeys) {
    await idbDelete("paths", badKey);
  }
  for (const t of nextTeachBacks) {
    await idbPut("teachbacks", t);
  }
  for (const badKey of unreadableTeachBackKeys) {
    await idbDelete("teachbacks", badKey);
  }
  for (const p of nextPortfolios) {
    await idbPut("portfolios", p);
  }
  for (const badKey of unreadablePortfolioKeys) {
    await idbDelete("portfolios", badKey);
  }
  for (const q of nextQueue) {
    await idbPut("queue", q);
  }
  for (const badId of unreadableQueueIds) {
    await idbDelete("queue", badId);
  }

  const updatedRecord: OfflineDeviceAccount = {
    email,
    displayName: params.displayName?.trim() || existing.displayName,
    studentId:
      params.studentId !== undefined
        ? params.studentId.trim() || undefined
        : existing.studentId,
    pinSalt: newPinSalt,
    pinHash: newPinHash,
    encSalt: newEncSalt,
    failedAttempts: 0,
    lockedUntil: undefined,
    updatedAt: new Date(nowMs).toISOString(),
  };
  await idbPut("accounts", updatedRecord);
  unlockedKeys.set(email, newKey);

  return {
    ok: true,
    account: {
      email: updatedRecord.email,
      displayName: updatedRecord.displayName,
      studentId: updatedRecord.studentId,
    },
    key: newKey,
    reencryptedCourses: nextCourses.length,
    reencryptedQueue: nextQueue.length,
    unreadableCourses: unreadableCourseKeys.length,
    unreadableQueue: unreadableQueueIds.length,
  };
}

/**
 * Resets a forgotten device offline PIN by removing the account's old
 * encrypted courses and unsent queue records (so no undecryptable records are
 * left behind) and setting a fresh salt and key.
 * Callers MUST first verify the online session, attempt to flush queued
 * hand-ins, and warn the student plainly before calling this function
 * (see `prepareForgottenOfflinePinReset` / `confirmForgottenOfflinePinReset`).
 */
export async function resetOfflineAccountPin(params: {
  email: string;
  displayName: string;
  studentId?: string;
  newOfflinePin: string;
}): Promise<{
  account: OfflineAccountSummary;
  key: CryptoKey;
  removedCourses: number;
  removedQueue: number;
}> {
  const email = params.email.trim().toLowerCase();
  const newPin = params.newOfflinePin.trim();
  if (!email) {
    throw new Error("Account email is required.");
  }
  if (newPin.length < OFFLINE_MIN_PIN_LENGTH) {
    throw new Error(
      `Use a separate offline PIN or passphrase of at least ${OFFLINE_MIN_PIN_LENGTH} characters (${OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended).`,
    );
  }

  const existing = await idbGet<OfflineDeviceAccount>("accounts", email);
  const myCourses = (
    await idbGetAll<StoredEncryptedCourse>("courses")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const myCircles = (
    await idbGetAll<StoredEncryptedCourse>("circles")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const myPaths = (
    await idbGetAll<StoredEncryptedCourse>("paths")
  ).filter((p) => p.ownerEmail?.toLowerCase() === email);
  const myTeachBacks = (
    await idbGetAll<StoredEncryptedCourse>("teachbacks")
  ).filter((t) => t.ownerEmail?.toLowerCase() === email);
  const myPortfolios = (
    await idbGetAll<StoredEncryptedCourse>("portfolios")
  ).filter((p) => p.ownerEmail?.toLowerCase() === email);
  const myQueue = (
    await idbGetAll<StoredEncryptedQueueItem>("queue")
  ).filter((q) => q.ownerEmail?.toLowerCase() === email);

  for (const c of myCourses) {
    await idbDelete("courses", c.storageKey);
  }
  for (const c of myCircles) {
    await idbDelete("circles", c.storageKey);
  }
  for (const p of myPaths) {
    await idbDelete("paths", p.storageKey);
  }
  for (const t of myTeachBacks) {
    await idbDelete("teachbacks", t.storageKey);
  }
  for (const p of myPortfolios) {
    await idbDelete("portfolios", p.storageKey);
  }
  for (const q of myQueue) {
    await idbDelete("queue", q.localId);
  }

  const { salt: pinSalt, hash: pinHash } = await deriveOfflinePinHash(newPin);
  const { salt: encSalt, key } = await deriveOfflineEncryptionKey(newPin);
  const record: OfflineDeviceAccount = {
    email,
    displayName: params.displayName.trim() || existing?.displayName || email,
    studentId:
      params.studentId !== undefined
        ? params.studentId.trim() || undefined
        : existing?.studentId,
    pinSalt,
    pinHash,
    encSalt,
    failedAttempts: 0,
    lockedUntil: undefined,
    updatedAt: new Date().toISOString(),
  };
  await idbPut("accounts", record);
  unlockedKeys.set(email, key);

  return {
    account: {
      email: record.email,
      displayName: record.displayName,
      studentId: record.studentId,
    },
    key,
    removedCourses: myCourses.length,
    removedQueue: myQueue.length,
  };
}

/**
 * Deletes any stored course or queue records for `emailInput` that cannot be
 * decrypted with the active key, returning exact counts so nothing is hidden.
 */
export async function removeUnreadableOfflineRecords(
  emailInput: string,
  key?: CryptoKey,
): Promise<{ removedCourses: number; removedQueue: number }> {
  const email = emailInput.trim().toLowerCase();
  if (!email) return { removedCourses: 0, removedQueue: 0 };
  const activeKey = key ?? getUnlockedOfflineKey(email);
  if (!activeKey) return { removedCourses: 0, removedQueue: 0 };

  let removedCourses = 0;
  const courses = (await idbGetAll<StoredEncryptedCourse>("courses")).filter(
    (c) => c.ownerEmail?.toLowerCase() === email,
  );
  for (const record of courses) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("courses", record.storageKey);
      removedCourses += 1;
    }
  }

  const circles = (await idbGetAll<StoredEncryptedCourse>("circles")).filter(
    (c) => c.ownerEmail?.toLowerCase() === email,
  );
  for (const record of circles) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("circles", record.storageKey);
    }
  }

  const paths = (await idbGetAll<StoredEncryptedCourse>("paths")).filter(
    (p) => p.ownerEmail?.toLowerCase() === email,
  );
  for (const record of paths) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("paths", record.storageKey);
    }
  }

  const teachbacks = (
    await idbGetAll<StoredEncryptedCourse>("teachbacks")
  ).filter((t) => t.ownerEmail?.toLowerCase() === email);
  for (const record of teachbacks) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("teachbacks", record.storageKey);
    }
  }

  const portfolios = (
    await idbGetAll<StoredEncryptedCourse>("portfolios")
  ).filter((p) => p.ownerEmail?.toLowerCase() === email);
  for (const record of portfolios) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("portfolios", record.storageKey);
    }
  }

  let removedQueue = 0;
  const queue = (await idbGetAll<StoredEncryptedQueueItem>("queue")).filter(
    (q) => q.ownerEmail?.toLowerCase() === email,
  );
  for (const record of queue) {
    let ok = false;
    if (isEncryptedEnvelope(record)) {
      try {
        await decryptJsonPayload<unknown>(activeKey, record);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      await idbDelete("queue", record.localId);
      removedQueue += 1;
    }
  }

  return { removedCourses, removedQueue };
}

export async function hasOfflineAccount(emailInput: string): Promise<boolean> {
  const email = emailInput.trim().toLowerCase();
  if (!email) return false;
  const rec = await idbGet<OfflineDeviceAccount>("accounts", email);
  return Boolean(rec);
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
  offlinePinInput: string,
  nowMs = Date.now(),
): Promise<
  | { ok: true; account: OfflineAccountSummary; key: CryptoKey }
  | { ok: false; error: string; locked?: boolean }
> {
  const email = emailInput.trim().toLowerCase();
  const pin = offlinePinInput.trim();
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

  const { salt: encSalt, key } = await deriveOfflineEncryptionKey(
    pin,
    record.encSalt || undefined,
  );
  record.encSalt = encSalt;
  record.failedAttempts = 0;
  record.lockedUntil = undefined;
  record.updatedAt = new Date(nowMs).toISOString();
  await idbPut("accounts", record);
  unlockedKeys.set(email, key);

  return {
    ok: true,
    account: {
      email: record.email,
      displayName: record.displayName,
      studentId: record.studentId,
    },
    key,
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

  const cachedKey = unlockedKeys.get(oldEmail);
  if (cachedKey) {
    unlockedKeys.set(newEmail, cachedKey);
    unlockedKeys.delete(oldEmail);
  }

  const courses = await idbGetAll<{
    storageKey: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("courses");
  for (const c of courses) {
    if (c.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = c.storageKey;
      const suffix = oldKey.startsWith(`${oldEmail}::`)
        ? oldKey.slice(oldEmail.length + 2)
        : oldKey;
      const nextKey = `${newEmail}::${suffix}`;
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

  const circles = await idbGetAll<{
    storageKey: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("circles");
  for (const c of circles) {
    if (c.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = c.storageKey;
      const suffix = oldKey.startsWith(`${oldEmail}::`)
        ? oldKey.slice(oldEmail.length + 2)
        : oldKey;
      const nextKey = `${newEmail}::${suffix}`;
      await idbPut("circles", {
        ...c,
        ownerEmail: newEmail,
        storageKey: nextKey,
      });
      if (oldKey !== nextKey) {
        await idbDelete("circles", oldKey);
      }
    }
  }

  const paths = await idbGetAll<{
    storageKey: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("paths");
  for (const p of paths) {
    if (p.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = p.storageKey;
      const suffix = oldKey.startsWith(`${oldEmail}::`)
        ? oldKey.slice(oldEmail.length + 2)
        : oldKey;
      const nextKey = `${newEmail}::${suffix}`;
      await idbPut("paths", {
        ...p,
        ownerEmail: newEmail,
        storageKey: nextKey,
      });
      if (oldKey !== nextKey) {
        await idbDelete("paths", oldKey);
      }
    }
  }

  const teachbacks = await idbGetAll<{
    storageKey: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("teachbacks");
  for (const t of teachbacks) {
    if (t.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = t.storageKey;
      const suffix = oldKey.startsWith(`${oldEmail}::`)
        ? oldKey.slice(oldEmail.length + 2)
        : oldKey;
      const nextKey = `${newEmail}::${suffix}`;
      await idbPut("teachbacks", {
        ...t,
        ownerEmail: newEmail,
        storageKey: nextKey,
      });
      if (oldKey !== nextKey) {
        await idbDelete("teachbacks", oldKey);
      }
    }
  }

  const portfolios = await idbGetAll<{
    storageKey: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("portfolios");
  for (const p of portfolios) {
    if (p.ownerEmail?.toLowerCase() === oldEmail) {
      const oldKey = p.storageKey;
      const suffix = oldKey.startsWith(`${oldEmail}::`)
        ? oldKey.slice(oldEmail.length + 2)
        : oldKey;
      const nextKey = `${newEmail}::${suffix}`;
      await idbPut("portfolios", {
        ...p,
        ownerEmail: newEmail,
        storageKey: nextKey,
      });
      if (oldKey !== nextKey) {
        await idbDelete("portfolios", oldKey);
      }
    }
  }

  const queue = await idbGetAll<{
    localId: string;
    ownerEmail?: string;
    [k: string]: unknown;
  }>("queue");
  for (const q of queue) {
    if (q.ownerEmail?.toLowerCase() === oldEmail) {
      await idbPut("queue", { ...q, ownerEmail: newEmail });
    }
  }
}
