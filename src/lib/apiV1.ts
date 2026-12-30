import { recordApiAudit } from "./apiAudit.ts";
import {
  hashIdempotencyPayload,
  lookupIdempotency,
  normalizeIdempotencyKey,
  saveIdempotency,
} from "./apiIdempotency.ts";
import { consumeApiRateLimit } from "./apiRateLimit.ts";
import {
  allowBuildTokenDelete,
  ApiTokenError,
  canBuildTokenDelete,
  hasApiScope,
  summarizeApiToken,
  verifyApiToken,
} from "./apiTokens.ts";
import { CertificateError } from "./certificates.ts";
import { DiscussionError } from "./discussions.ts";
import { LearningPathError } from "./learningPaths.ts";
import { PublishError } from "./publish.ts";
import { QuizError } from "./quizzes.ts";
import { ScheduleError } from "./schedule.ts";
import { readDb, writeDb } from "./store.ts";
import { StudentError, studentIdentifier } from "./students.ts";
import { StudyCircleError } from "./studyCircles.ts";
import type { ApiScope, ApiTokenRecord, Database, PassKind } from "./types.ts";
import { CourseError } from "./universities.ts";
import {
  canPublishUniversity,
  ensureAccount,
  getAllPassStatuses,
  getPassStatus,
  isAdminEmail,
  isApprovedCreator,
  isPaidPublisher,
  type PassStatus,
} from "./vetting.ts";

export class ApiHttpError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function apiErrorResponse(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  return Response.json(
    {
      error: code,
      message,
      ...(details ? { details } : {}),
    },
    {
      status,
      ...(extraHeaders ? { headers: extraHeaders } : {}),
    },
  );
}

const FORBIDDEN_URL_TOKEN_PARAMS = [
  "token",
  "api_key",
  "apikey",
  "access_token",
  "bearer",
  "authorization",
  "yty_token",
];

export function assertNoTokenInUrl(req: Request): void {
  const url = new URL(req.url);
  for (const key of url.searchParams.keys()) {
    if (FORBIDDEN_URL_TOKEN_PARAMS.includes(key.toLowerCase())) {
      throw new ApiHttpError(
        400,
        "TOKEN_IN_URL",
        "API tokens must be sent in the Authorization: Bearer header, never in the URL.",
      );
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : null;
}

export interface ApiUserContext {
  email: string;
  name: string;
  isAdmin: boolean;
  isApproved: boolean;
  publishingPaid: boolean;
  canPublish: boolean;
  passes: Record<PassKind, PassStatus>;
  creatorStatus: "pending" | "approved" | "suspended";
  preferredLanguage?: string;
}

export interface ApiV1Context {
  db: Database;
  user: ApiUserContext;
  token: ApiTokenRecord;
  isBuildToken: boolean;
  hasScope: (scope: ApiScope) => boolean;
  requireScope: (scope: ApiScope, actionDescription?: string) => void;
  assertBuildAllowed: (allowed: boolean, message: string) => void;
  recordBuildCreatedId: (resourceId: string | undefined) => void;
  assertBuildCanDelete: (resourceId: string, resourceLabel?: string) => void;
  setAudit: (info: {
    targetType?: string;
    targetId?: string;
    summary?: string;
    skipAudit?: boolean;
  }) => void;
  markDirty: () => void;
}

export interface PaginationParams {
  limit: number;
  offset: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
}

export function parsePagination(req: Request): PaginationParams {
  const { searchParams } = new URL(req.url);
  const rawLimit = searchParams.get("limit");
  const rawOffset = searchParams.get("offset");

  let limit = 20;
  if (rawLimit !== null && rawLimit !== "") {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw new ApiHttpError(
        400,
        "VALIDATION_ERROR",
        "limit must be a whole number between 1 and 100.",
      );
    }
    limit = parsed;
  }

  let offset = 0;
  if (rawOffset !== null && rawOffset !== "") {
    const parsed = Number(rawOffset);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new ApiHttpError(
        400,
        "VALIDATION_ERROR",
        "offset must be 0 or a positive whole number.",
      );
    }
    offset = parsed;
  }

  return { limit, offset };
}

export function paginate<T>(
  items: T[],
  params: PaginationParams,
): PaginatedResult<T> {
  const slice = items.slice(params.offset, params.offset + params.limit);
  const hasMore = params.offset + slice.length < items.length;
  return {
    data: slice,
    pagination: {
      total: items.length,
      limit: params.limit,
      offset: params.offset,
      hasMore,
      nextOffset: hasMore ? params.offset + params.limit : null,
    },
  };
}

export function formatApiPassStatus(st: PassStatus) {
  return {
    active: st.active,
    status: st.reason,
    plan: st.plan ?? null,
    expiresAt: st.expiresAt ?? null,
    requiresApproval: st.requiresApproval,
  };
}

export function buildApiMePayload(ctx: ApiV1Context) {
  const passes: Record<PassKind, ReturnType<typeof formatApiPassStatus>> = {
    publishing: formatApiPassStatus(ctx.user.passes.publishing),
    voice: formatApiPassStatus(ctx.user.passes.voice),
    certificates: formatApiPassStatus(ctx.user.passes.certificates),
    builder: formatApiPassStatus(ctx.user.passes.builder),
  };
  return {
    user: {
      email: ctx.user.email,
      name: ctx.user.name,
      isAdmin: ctx.user.isAdmin,
      creatorStatus: ctx.user.creatorStatus,
      publishingPaid: ctx.user.publishingPaid,
      canPublish: ctx.user.canPublish,
      passes,
    },
    token: summarizeApiToken(ctx.token),
  };
}

export function resolveApiUser(db: Database, email: string): {
  user: ApiUserContext;
  accountCreated: boolean;
} {
  const norm = email.trim().toLowerCase();
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === norm,
  );
  const existingName =
    student?.displayName || db.accounts?.[norm]?.name || "Scholar";
  const { account, created } = ensureAccount(db, norm, existingName);
  const isAdmin = account.role === "admin" || isAdminEmail(norm);
  const passes = getAllPassStatuses(db, norm);
  const publishingPaid = isAdmin || isPaidPublisher(db, norm);
  const isApproved = isApprovedCreator(db, norm);
  const prefLang =
    student?.preferredLanguage ||
    account.preferredLanguage ||
    db.preferences?.[norm]?.preferredLanguage;

  return {
    accountCreated: created,
    user: {
      email: norm,
      name: student?.displayName || account.name,
      isAdmin,
      isApproved,
      publishingPaid,
      canPublish: canPublishUniversity(db, norm),
      passes,
      creatorStatus: account.status,
      preferredLanguage: prefLang,
    },
  };
}

function mapKnownError(err: unknown): {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  if (err instanceof ApiHttpError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  if (err instanceof ApiTokenError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  if (err instanceof PublishError) {
    return { status: err.status, code: err.code, message: err.message };
  }
  if (
    err instanceof CourseError ||
    err instanceof StudentError ||
    err instanceof QuizError ||
    err instanceof DiscussionError ||
    err instanceof StudyCircleError ||
    err instanceof CertificateError ||
    err instanceof LearningPathError ||
    err instanceof ScheduleError
  ) {
    const code =
      err.status === 401
        ? "UNAUTHORIZED"
        : err.status === 403
          ? "FORBIDDEN"
          : err.status === 404
            ? "NOT_FOUND"
            : err.status === 409
              ? "CONFLICT"
              : err.status === 429
                ? "RATE_LIMITED"
                : "VALIDATION_ERROR";
    return { status: err.status, code, message: err.message };
  }
  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Something went wrong while processing your request.",
  };
}

export interface ApiV1HandlerOptions {
  route: string;
  requiredScope?: ApiScope;
  idempotent?: boolean;
}

export interface ApiV1HandlerResult {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
}

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export async function handleApiV1(
  req: Request,
  options: ApiV1HandlerOptions,
  handler: (
    ctx: ApiV1Context,
    parsedBody: Record<string, unknown> | null,
  ) => Promise<ApiV1HandlerResult | Response> | ApiV1HandlerResult | Response,
): Promise<Response> {
  const method = req.method.toUpperCase();
  const isWrite = WRITE_METHODS.has(method);
  const url = new URL(req.url);
  const pathname = url.pathname;

  try {
    assertNoTokenInUrl(req);
  } catch (err) {
    const mapped = mapKnownError(err);
    return apiErrorResponse(mapped.status, mapped.code, mapped.message);
  }

  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    return apiErrorResponse(
      401,
      "UNAUTHORIZED",
      "Missing API token. Send Authorization: Bearer <your-token>.",
    );
  }

  const db = readDb();
  const verification = verifyApiToken(db, rawToken);
  if (!verification.ok) {
    return apiErrorResponse(
      verification.status,
      verification.code,
      verification.message,
    );
  }

  const { user, accountCreated } = resolveApiUser(
    db,
    verification.record.userEmail,
  );
  let dbDirty = verification.lastUsedUpdated || accountCreated;

  // Build tokens minted by Prompt-to-Build enforce the same Builder Pass check on every request.
  if (verification.record.buildId) {
    const builderStatus = getPassStatus(db, user.email, "builder");
    if (!builderStatus.active) {
      if (dbDirty) writeDb(db);
      return apiErrorResponse(
        403,
        "BUILDER_PASS_REQUIRED",
        builderStatus.reason === "expired"
          ? "Your Builder Pass has ended. Renew your Builder Pass to run Prompt to Build."
          : "An active Builder Pass is required for Prompt to Build.",
      );
    }
  }

  const rate = consumeApiRateLimit({
    tokenId: verification.record.id,
    userEmail: user.email,
  });

  if (!rate.allowed) {
    if (dbDirty) writeDb(db);
    return apiErrorResponse(
      429,
      "RATE_LIMITED",
      `Too many API requests (${rate.scope} limit). Wait ${rate.retryAfterSeconds} second${rate.retryAfterSeconds === 1 ? "" : "s"} and try again.`,
      {
        scope: rate.scope,
        retryAfterSeconds: rate.retryAfterSeconds,
      },
      {
        "Retry-After": String(rate.retryAfterSeconds),
        "X-RateLimit-Limit": String(rate.limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(rate.resetAtEpochSeconds),
      },
    );
  }

  const rateHeaders: Record<string, string> = {
    "X-RateLimit-Limit": String(rate.limit),
    "X-RateLimit-Remaining": String(rate.remaining),
    "X-RateLimit-Reset": String(rate.resetAtEpochSeconds),
  };

  let auditMeta: {
    targetType?: string;
    targetId?: string;
    summary?: string;
    skipAudit?: boolean;
  } = {};

  const ctx: ApiV1Context = {
    db,
    user,
    token: verification.record,
    isBuildToken: Boolean(verification.record.buildId),
    hasScope: (scope) => hasApiScope(verification.record, scope),
    requireScope: (scope, actionDescription) => {
      if (!hasApiScope(verification.record, scope)) {
        const suffix = actionDescription
          ? ` to ${actionDescription}`
          : "";
        throw new ApiHttpError(
          403,
          "INSUFFICIENT_SCOPE",
          `This token does not have the "${scope}" scope required${suffix}.`,
          { requiredScope: scope },
        );
      }
    },
    assertBuildAllowed: (allowed, message) => {
      if (verification.record.buildId && !allowed) {
        throw new ApiHttpError(403, "BUILD_ACTION_FORBIDDEN", message, {
          buildId: verification.record.buildId,
        });
      }
    },
    recordBuildCreatedId: (resourceId) => {
      if (verification.record.buildId && resourceId) {
        allowBuildTokenDelete(verification.record, resourceId);
        dbDirty = true;
      }
    },
    assertBuildCanDelete: (resourceId, resourceLabel = "item") => {
      if (
        verification.record.buildId &&
        !canBuildTokenDelete(verification.record, resourceId)
      ) {
        throw new ApiHttpError(
          403,
          "BUILD_ACTION_FORBIDDEN",
          `This build token cannot delete a ${resourceLabel} that was not created in this build.`,
          { buildId: verification.record.buildId, resourceId },
        );
      }
    },
    setAudit: (info) => {
      auditMeta = { ...auditMeta, ...info };
    },
    markDirty: () => {
      dbDirty = true;
    },
  };

  // Parse JSON body for JSON write requests so idempotency hashing & handlers share it cleanly
  let parsedBody: Record<string, unknown> | null = null;
  const contentType = req.headers.get("content-type") ?? "";
  if (
    isWrite &&
    contentType.toLowerCase().includes("application/json")
  ) {
    const raw = await req.json().catch(() => "__INVALID_JSON__");
    if (raw === "__INVALID_JSON__") {
      if (dbDirty) writeDb(db);
      return apiErrorResponse(
        400,
        "INVALID_JSON",
        "Request body must be valid JSON.",
        undefined,
        rateHeaders,
      );
    }
    if (raw !== null && (typeof raw !== "object" || Array.isArray(raw))) {
      if (dbDirty) writeDb(db);
      return apiErrorResponse(
        400,
        "VALIDATION_ERROR",
        "Request body must be a JSON object.",
        undefined,
        rateHeaders,
      );
    }
    parsedBody = (raw as Record<string, unknown> | null) ?? {};
  }

  // Idempotency key support for create endpoints
  let idempotencyKey: string | null = null;
  let idempotencyHash: string | null = null;
  if (options.idempotent) {
    try {
      idempotencyKey = normalizeIdempotencyKey(
        req.headers.get("idempotency-key"),
      );
    } catch (err) {
      if (dbDirty) writeDb(db);
      return apiErrorResponse(
        400,
        "VALIDATION_ERROR",
        err instanceof Error ? err.message : "Invalid Idempotency-Key header.",
        undefined,
        rateHeaders,
      );
    }
  }

  try {
    if (options.requiredScope) {
      ctx.requireScope(options.requiredScope);
    }

    if (idempotencyKey) {
      idempotencyHash = hashIdempotencyPayload({
        query: url.search,
        body: parsedBody,
      });
      const existing = lookupIdempotency(db, {
        userEmail: user.email,
        method,
        path: pathname,
        key: idempotencyKey,
        requestHash: idempotencyHash,
      });
      if (existing.state === "conflict") {
        throw new ApiHttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "This Idempotency-Key was already used with a different request payload.",
        );
      }
      if (existing.state === "replay") {
        if (dbDirty) writeDb(db);
        return Response.json(existing.record.body, {
          status: existing.record.status,
          headers: {
            ...rateHeaders,
            "Idempotency-Replayed": "true",
          },
        });
      }
    }

    const result = await handler(ctx, parsedBody);

    if (result instanceof Response) {
      for (const [k, v] of Object.entries(rateHeaders)) {
        result.headers.set(k, v);
      }
      if (isWrite && !auditMeta.skipAudit) {
        recordApiAudit(db, {
          userEmail: user.email,
          tokenId: verification.record.id,
          tokenName: verification.record.name,
          tokenLast4: verification.record.last4,
          method,
          route: options.route,
          path: pathname,
          targetType: auditMeta.targetType,
          targetId: auditMeta.targetId,
          status: result.status,
          summary: auditMeta.summary,
        });
        dbDirty = true;
      }
      if (dbDirty) writeDb(db);
      return result;
    }

    const status = result.status ?? 200;
    if (idempotencyKey && idempotencyHash && status >= 200 && status < 300) {
      saveIdempotency(db, {
        userEmail: user.email,
        method,
        path: pathname,
        key: idempotencyKey,
        requestHash: idempotencyHash,
        status,
        body: result.body,
      });
      dbDirty = true;
    }

    if (isWrite && !auditMeta.skipAudit) {
      recordApiAudit(db, {
        userEmail: user.email,
        tokenId: verification.record.id,
        tokenName: verification.record.name,
        tokenLast4: verification.record.last4,
        method,
        route: options.route,
        path: pathname,
        targetType: auditMeta.targetType,
        targetId: auditMeta.targetId,
        status,
        summary: auditMeta.summary,
      });
      dbDirty = true;
    }

    if (dbDirty) writeDb(db);

    return Response.json(result.body, {
      status,
      headers: {
        ...rateHeaders,
        ...(result.headers ?? {}),
      },
    });
  } catch (err) {
    const mapped = mapKnownError(err);
    if (isWrite && !auditMeta.skipAudit) {
      recordApiAudit(db, {
        userEmail: user.email,
        tokenId: verification.record.id,
        tokenName: verification.record.name,
        tokenLast4: verification.record.last4,
        method,
        route: options.route,
        path: pathname,
        targetType: auditMeta.targetType,
        targetId: auditMeta.targetId,
        status: mapped.status,
        summary: auditMeta.summary || mapped.code,
      });
      dbDirty = true;
    }
    if (dbDirty) writeDb(db);
    return apiErrorResponse(
      mapped.status,
      mapped.code,
      mapped.message,
      mapped.details,
      rateHeaders,
    );
  }
}
