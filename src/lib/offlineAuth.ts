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

/**
 * Registers or updates an account's SEPARATE device offline PIN.
 * Callers must NEVER pass the user's online sign-in PIN here.
 */
export async function registerOfflineAccount(params: {
  email: string;
  displayName: string;
  studentId?: string;
  offlinePin: string;
}): Promise<{ account: OfflineAccountSummary; key: CryptoKey }> {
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
  };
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
