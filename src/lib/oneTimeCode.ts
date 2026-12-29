import crypto from "node:crypto";

export const ONE_TIME_CODE_LENGTH = 6;
export const DEFAULT_ONE_TIME_CODE_MAX_ATTEMPTS = 5;

export interface HashedOneTimeCodeRecord {
  codeHash?: string;
  code?: string;
  expiresAt: string;
  attempts: number;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(secret, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(secret, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function generateSixDigitCode(): string {
  return String(100000 + crypto.randomInt(900000));
}

export function normalizeOneTimeCode(input: string): string {
  return input.replace(/[\s-]+/g, "").trim();
}

export function createHashedOneTimeCode(
  ttlMs: number,
  nowMs = Date.now(),
): {
  code: string;
  codeHash: string;
  expiresAt: string;
  attempts: 0;
} {
  const code = generateSixDigitCode();
  return {
    code,
    codeHash: hashSecret(code),
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
    attempts: 0,
  };
}

export function verifyCodeAgainstRecord(
  input: string,
  record: Pick<HashedOneTimeCodeRecord, "codeHash" | "code">,
): boolean {
  if (record.codeHash) {
    return verifySecret(input, record.codeHash);
  }
  if (record.code) {
    const a = Buffer.from(input, "utf8");
    const b = Buffer.from(record.code, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

export type VerifyOneTimeCodeResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing" | "expired" | "locked" | "invalid";
      shouldDelete: boolean;
      remainingAttempts: number;
    };

/**
 * Verifies a 6-digit one-time code against a stored hashed record.
 * Mutates `record.attempts` on wrong guesses and tells the caller when to
 * delete the record (on expiry, exhaustion after `maxAttempts` wrong tries,
 * or after single-use success).
 */
export function verifyHashedOneTimeCode(
  record: HashedOneTimeCodeRecord | undefined,
  rawInput: string,
  opts: {
    maxAttempts?: number;
    nowMs?: number;
  } = {},
): VerifyOneTimeCodeResult {
  const maxAttempts = opts.maxAttempts ?? DEFAULT_ONE_TIME_CODE_MAX_ATTEMPTS;
  const nowMs = opts.nowMs ?? Date.now();

  if (!record) {
    return {
      ok: false,
      reason: "missing",
      shouldDelete: false,
      remainingAttempts: 0,
    };
  }
  const expiresMs = Date.parse(record.expiresAt);
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    return {
      ok: false,
      reason: "expired",
      shouldDelete: true,
      remainingAttempts: 0,
    };
  }
  if ((record.attempts ?? 0) >= maxAttempts) {
    return {
      ok: false,
      reason: "locked",
      shouldDelete: true,
      remainingAttempts: 0,
    };
  }

  const normalized = normalizeOneTimeCode(rawInput);
  if (!normalized || !verifyCodeAgainstRecord(normalized, record)) {
    record.attempts = (record.attempts ?? 0) + 1;
    if (record.attempts >= maxAttempts) {
      return {
        ok: false,
        reason: "locked",
        shouldDelete: true,
        remainingAttempts: 0,
      };
    }
    return {
      ok: false,
      reason: "invalid",
      shouldDelete: false,
      remainingAttempts: maxAttempts - record.attempts,
    };
  }

  return { ok: true };
}
