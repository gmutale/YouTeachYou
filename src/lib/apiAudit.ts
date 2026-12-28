import crypto from "node:crypto";
import type { ApiAuditEntry, Database } from "./types.ts";

export const MAX_API_AUDIT_ENTRIES = 5000;

export function recordApiAudit(
  db: Database,
  entry: Omit<ApiAuditEntry, "id" | "timestamp"> & { timestamp?: string },
): ApiAuditEntry {
  db.apiAuditLogs ??= [];
  const saved: ApiAuditEntry = {
    id: `aud_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    userEmail: entry.userEmail.trim().toLowerCase(),
    tokenId: entry.tokenId,
    tokenName: entry.tokenName,
    tokenLast4: entry.tokenLast4,
    method: entry.method.toUpperCase(),
    route: entry.route,
    path: entry.path,
    ...(entry.targetType ? { targetType: entry.targetType } : {}),
    ...(entry.targetId ? { targetId: entry.targetId } : {}),
    status: entry.status,
    ...(entry.summary ? { summary: entry.summary } : {}),
  };
  db.apiAuditLogs.unshift(saved);
  if (db.apiAuditLogs.length > MAX_API_AUDIT_ENTRIES) {
    db.apiAuditLogs.length = MAX_API_AUDIT_ENTRIES;
  }
  return saved;
}

export function listApiAuditLogs(
  db: Database,
  params: {
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    all?: boolean;
    limit?: number;
    offset?: number;
  },
): {
  entries: ApiAuditEntry[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
} {
  const email = params.viewerEmail.trim().toLowerCase();
  const showAll = Boolean(params.viewerIsAdmin && params.all);
  const allEntries = (db.apiAuditLogs ?? []).filter(
    (e) => showAll || e.userEmail === email,
  );
  const limit = Math.max(1, Math.min(100, params.limit ?? 20));
  const offset = Math.max(0, params.offset ?? 0);
  const entries = allEntries.slice(offset, offset + limit);
  const hasMore = offset + entries.length < allEntries.length;
  return {
    entries,
    total: allEntries.length,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
  };
}
