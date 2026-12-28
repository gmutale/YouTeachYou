import crypto from "node:crypto";
import type { ApiScope, ApiTokenRecord, Database } from "./types.ts";

export const ALL_API_SCOPES: readonly ApiScope[] = [
  "read",
  "content:write",
  "publish",
  "students:write",
] as const;

export const API_SCOPE_DESCRIPTIONS: Record<ApiScope, string> = {
  read: "Read your universities, courses, lessons, quizzes, learning paths, lecture streams, certificates, and creator-visible enrolments, hand-ins, and progress.",
  "content:write":
    "Create, edit, reorder, and delete drafts: universities, courses, lessons, uploads, transcripts, translations, quizzes, learning paths, lecture streams, discussion and circle settings, certificates, and hand-in reviews.",
  publish:
    "Make universities, courses, learning paths, lecture streams, or certificate verification public or open to invited learners.",
  "students:write":
    "Create, view, reset PINs, and confirm emails for university-made student accounts (consent confirmation still applies).",
};

export const DEFAULT_TOKEN_EXPIRY_DAYS = 90;
export const MAX_TOKEN_EXPIRY_DAYS = 365;
export const MAX_ACTIVE_TOKENS_PER_USER = 50;
export const TOKEN_PREFIX = "yty_";

export class ApiTokenError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "VALIDATION_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ApiTokenSummary {
  id: string;
  userEmail: string;
  name: string;
  last4: string;
  scopes: ApiScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
  buildId?: string;
  status: "active" | "expired" | "revoked";
}

export function hashApiToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateRawApiToken(): string {
  return `${TOKEN_PREFIX}${crypto.randomBytes(24).toString("base64url")}`;
}

export function summarizeApiToken(
  record: ApiTokenRecord,
  nowMs = Date.now(),
): ApiTokenSummary {
  let status: ApiTokenSummary["status"] = "active";
  if (record.revokedAt) {
    status = "revoked";
  } else if (Date.parse(record.expiresAt) <= nowMs) {
    status = "expired";
  }
  return {
    id: record.id,
    userEmail: record.userEmail,
    name: record.name,
    last4: record.last4,
    scopes: [...record.scopes],
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    ...(record.lastUsedAt ? { lastUsedAt: record.lastUsedAt } : {}),
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.buildId ? { buildId: record.buildId } : {}),
    status,
  };
}

export function parseApiScopes(raw: unknown): ApiScope[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ApiTokenError(
      "Choose at least one permission scope for this token.",
      400,
    );
  }
  const seen = new Set<ApiScope>();
  for (const entry of raw) {
    if (
      typeof entry !== "string" ||
      !(ALL_API_SCOPES as readonly string[]).includes(entry)
    ) {
      throw new ApiTokenError(
        `Unknown scope "${String(entry)}". Valid scopes are: ${ALL_API_SCOPES.join(", ")}.`,
        400,
      );
    }
    seen.add(entry as ApiScope);
  }
  return [...seen];
}

export function createApiToken(
  db: Database,
  params: {
    userEmail: string;
    name: string;
    scopes: unknown;
    expiresInDays?: unknown;
    nowMs?: number;
  },
): { rawToken: string; token: ApiTokenSummary } {
  const email = params.userEmail.trim().toLowerCase();
  if (!email) {
    throw new ApiTokenError("Sign in first.", 401, "UNAUTHORIZED");
  }

  const name = typeof params.name === "string" ? params.name.trim() : "";
  if (!name || name.length > 100) {
    throw new ApiTokenError(
      "Give this token a name between 1 and 100 characters.",
      400,
    );
  }

  const scopes = parseApiScopes(params.scopes);

  let days = DEFAULT_TOKEN_EXPIRY_DAYS;
  if (
    params.expiresInDays !== undefined &&
    params.expiresInDays !== null &&
    params.expiresInDays !== ""
  ) {
    const parsed = Number(params.expiresInDays);
    if (
      !Number.isInteger(parsed) ||
      parsed < 1 ||
      parsed > MAX_TOKEN_EXPIRY_DAYS
    ) {
      throw new ApiTokenError(
        `Token expiry must be between 1 and ${MAX_TOKEN_EXPIRY_DAYS} days (1 year maximum).`,
        400,
      );
    }
    days = parsed;
  }

  const nowMs = params.nowMs ?? Date.now();
  db.apiTokens ??= [];

  const activeCount = db.apiTokens.filter(
    (t) =>
      t.userEmail === email &&
      !t.buildId &&
      !t.revokedAt &&
      Date.parse(t.expiresAt) > nowMs,
  ).length;
  if (activeCount >= MAX_ACTIVE_TOKENS_PER_USER) {
    throw new ApiTokenError(
      `You already have ${MAX_ACTIVE_TOKENS_PER_USER} active API tokens. Revoke an unused token before creating another.`,
      400,
    );
  }

  const rawToken = generateRawApiToken();
  const record: ApiTokenRecord = {
    id: `tok_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    userEmail: email,
    name,
    tokenHash: hashApiToken(rawToken),
    last4: rawToken.slice(-4),
    scopes,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString(),
  };

  db.apiTokens.unshift(record);
  return {
    rawToken,
    token: summarizeApiToken(record, nowMs),
  };
}

export function listApiTokensForUser(
  db: Database,
  userEmail: string,
  nowMs = Date.now(),
): ApiTokenSummary[] {
  const email = userEmail.trim().toLowerCase();
  return (db.apiTokens ?? [])
    .filter((t) => t.userEmail === email)
    .map((t) => summarizeApiToken(t, nowMs));
}

export function revokeApiToken(
  db: Database,
  params: {
    tokenId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    nowMs?: number;
  },
): ApiTokenSummary {
  const id = params.tokenId.trim();
  const email = params.actorEmail.trim().toLowerCase();
  const nowMs = params.nowMs ?? Date.now();
  const record = (db.apiTokens ?? []).find((t) => t.id === id);
  if (!record) {
    throw new ApiTokenError("API token not found.", 404, "NOT_FOUND");
  }
  if (record.userEmail !== email && !params.actorIsAdmin) {
    throw new ApiTokenError(
      "You do not have permission to revoke this API token.",
      403,
      "FORBIDDEN",
    );
  }
  if (!record.revokedAt) {
    record.revokedAt = new Date(nowMs).toISOString();
  }
  return summarizeApiToken(record, nowMs);
}

export type VerifyTokenResult =
  | {
      ok: true;
      record: ApiTokenRecord;
      lastUsedUpdated: boolean;
    }
  | {
      ok: false;
      status: 401;
      code: "UNAUTHORIZED" | "TOKEN_REVOKED" | "TOKEN_EXPIRED";
      message: string;
    };

export function verifyApiToken(
  db: Database,
  rawToken: string,
  nowMs = Date.now(),
): VerifyTokenResult {
  const trimmed = rawToken.trim();
  if (!trimmed || !trimmed.startsWith(TOKEN_PREFIX) || trimmed.length < 16) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message:
        "Invalid API token. Pass a valid personal token in the Authorization: Bearer header.",
    };
  }

  const candidateHash = hashApiToken(trimmed);
  let matched: ApiTokenRecord | undefined;
  for (const record of db.apiTokens ?? []) {
    if (timingSafeHexEqual(record.tokenHash, candidateHash)) {
      matched = record;
      break;
    }
  }

  if (!matched) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message:
        "Invalid API token. Check that you copied the full token and have not revoked it.",
    };
  }

  if (matched.revokedAt) {
    return {
      ok: false,
      status: 401,
      code: "TOKEN_REVOKED",
      message:
        "This API token was revoked and can no longer be used. Create a new token on your Account page.",
    };
  }

  if (Date.parse(matched.expiresAt) <= nowMs) {
    return {
      ok: false,
      status: 401,
      code: "TOKEN_EXPIRED",
      message:
        "This API token has expired. Create a new token on your Account page.",
    };
  }

  const prevMs = matched.lastUsedAt ? Date.parse(matched.lastUsedAt) : NaN;
  const shouldUpdate = Number.isNaN(prevMs) || nowMs - prevMs >= 1000;
  if (shouldUpdate) {
    matched.lastUsedAt = new Date(nowMs).toISOString();
  }

  return { ok: true, record: matched, lastUsedUpdated: shouldUpdate };
}

export function hasApiScope(
  token: Pick<ApiTokenRecord, "scopes">,
  scope: ApiScope,
): boolean {
  return token.scopes.includes(scope);
}

export const DEFAULT_BUILD_TOKEN_EXPIRY_MINUTES = 30;
export const MAX_BUILD_TOKEN_EXPIRY_MINUTES = 120;

/**
 * Mints a short-lived API token strictly scoped to `content:write` for a
 * single prompt-to-build run. It can never publish, manage students, invite
 * people, change payments or non-content settings, or delete resources not
 * created during that build.
 */
export function createBuildApiToken(
  db: Database,
  params: {
    userEmail: string;
    buildId: string;
    buildName: string;
    expiresInMinutes?: number;
    nowMs?: number;
  },
): { rawToken: string; token: ApiTokenSummary } {
  const email = params.userEmail.trim().toLowerCase();
  if (!email) {
    throw new ApiTokenError("Sign in first.", 401, "UNAUTHORIZED");
  }
  const buildId = params.buildId.trim();
  if (!buildId) {
    throw new ApiTokenError("Build ID is required.", 400);
  }
  const cleanName = params.buildName.trim().slice(0, 100) || `Build ${buildId}`;
  const minutes = Math.max(
    1,
    Math.min(
      MAX_BUILD_TOKEN_EXPIRY_MINUTES,
      Math.round(params.expiresInMinutes ?? DEFAULT_BUILD_TOKEN_EXPIRY_MINUTES),
    ),
  );
  const nowMs = params.nowMs ?? Date.now();
  db.apiTokens ??= [];

  const rawToken = generateRawApiToken();
  const record: ApiTokenRecord = {
    id: `btok_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    userEmail: email,
    name: cleanName,
    tokenHash: hashApiToken(rawToken),
    last4: rawToken.slice(-4),
    scopes: ["content:write"],
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + minutes * 60 * 1000).toISOString(),
    buildId,
    buildAllowedDeleteIds: [],
  };

  db.apiTokens.unshift(record);
  return {
    rawToken,
    token: summarizeApiToken(record, nowMs),
  };
}

export function allowBuildTokenDelete(
  token: ApiTokenRecord,
  resourceId: string,
): void {
  if (!token.buildId || !resourceId) return;
  token.buildAllowedDeleteIds ??= [];
  if (!token.buildAllowedDeleteIds.includes(resourceId)) {
    token.buildAllowedDeleteIds.push(resourceId);
  }
}

export function canBuildTokenDelete(
  token: Pick<ApiTokenRecord, "buildId" | "buildAllowedDeleteIds">,
  resourceId: string,
): boolean {
  if (!token.buildId) return true;
  return Boolean(
    resourceId && token.buildAllowedDeleteIds?.includes(resourceId),
  );
}
