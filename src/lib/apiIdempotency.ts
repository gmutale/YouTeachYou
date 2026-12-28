import crypto from "node:crypto";
import type { ApiIdempotencyRecord, Database } from "./types.ts";

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_IDEMPOTENCY_RECORDS = 1000;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

export function normalizeIdempotencyKey(raw: string | null): string | null {
  if (!raw) return null;
  const key = raw.trim();
  if (!key) return null;
  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH || /\s/.test(key)) {
    throw new Error(
      `Idempotency-Key must be 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters with no spaces.`,
    );
  }
  return key;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(",")}}`;
}

export function hashIdempotencyPayload(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(stableStringify(payload), "utf8")
    .digest("hex");
}

function storageKey(
  userEmail: string,
  method: string,
  path: string,
  key: string,
): string {
  return `${userEmail.trim().toLowerCase()}|${method.toUpperCase()}|${path}|${key}`;
}

export function pruneExpiredIdempotencyRecords(
  db: Database,
  nowMs = Date.now(),
): void {
  if (!db.apiIdempotency) return;
  for (const [k, rec] of Object.entries(db.apiIdempotency)) {
    if (Date.parse(rec.expiresAt) <= nowMs) {
      delete db.apiIdempotency[k];
    }
  }
  const entries = Object.entries(db.apiIdempotency);
  if (entries.length > MAX_IDEMPOTENCY_RECORDS) {
    entries.sort(([, a], [, b]) => b.createdAt.localeCompare(a.createdAt));
    db.apiIdempotency = Object.fromEntries(
      entries.slice(0, MAX_IDEMPOTENCY_RECORDS),
    );
  }
}

export type IdempotencyLookup =
  | { state: "miss" }
  | { state: "replay"; record: ApiIdempotencyRecord }
  | { state: "conflict" };

export function lookupIdempotency(
  db: Database,
  params: {
    userEmail: string;
    method: string;
    path: string;
    key: string;
    requestHash: string;
    nowMs?: number;
  },
): IdempotencyLookup {
  const nowMs = params.nowMs ?? Date.now();
  pruneExpiredIdempotencyRecords(db, nowMs);
  const storeKey = storageKey(
    params.userEmail,
    params.method,
    params.path,
    params.key,
  );
  const existing = db.apiIdempotency?.[storeKey];
  if (!existing) return { state: "miss" };
  if (existing.requestHash !== params.requestHash) {
    return { state: "conflict" };
  }
  return { state: "replay", record: existing };
}

export function saveIdempotency(
  db: Database,
  params: {
    userEmail: string;
    method: string;
    path: string;
    key: string;
    requestHash: string;
    status: number;
    body: unknown;
    nowMs?: number;
  },
): void {
  if (params.status < 200 || params.status >= 300) return;
  const nowMs = params.nowMs ?? Date.now();
  db.apiIdempotency ??= {};
  pruneExpiredIdempotencyRecords(db, nowMs);
  const storeKey = storageKey(
    params.userEmail,
    params.method,
    params.path,
    params.key,
  );
  db.apiIdempotency[storeKey] = {
    key: params.key,
    userEmail: params.userEmail.trim().toLowerCase(),
    method: params.method.toUpperCase(),
    path: params.path,
    requestHash: params.requestHash,
    status: params.status,
    body: params.body,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + IDEMPOTENCY_TTL_MS).toISOString(),
  };
}
