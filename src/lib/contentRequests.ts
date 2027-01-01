import crypto from "node:crypto";
import {
  computeRevenueSplit,
  CreditError,
  getSystemSettings,
  getUserCreditSummary,
} from "./credits.ts";
import type {
  ContentCreationRequest,
  ContentRequestAttachment,
  ContentRequestTargetType,
  CreditLedgerEntry,
  Database,
} from "./types";

export const MIN_CONTENT_REQUEST_AUD_CENTS = 5000; // AU$50.00 minimum

export class ContentRequestError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function normEmail(email: string | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

function displayNameForEmail(db: Database, email: string): string {
  const norm = normEmail(email);
  return (
    db.accounts?.[norm]?.name ||
    db.students?.[norm]?.displayName ||
    email.split("@")[0] ||
    norm
  );
}

function sanitizeFulfilledUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) return trimmed.slice(0, 500);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    return "";
  }
  return "";
}

export function listContentCreationRequests(
  db: Database,
  viewerEmail?: string,
  viewerIsAdmin = false,
): ContentCreationRequest[] {
  const norm = normEmail(viewerEmail);
  return [...(db.contentCreationRequests ?? [])]
    .filter((req) => {
      if (viewerIsAdmin) return true;
      if (req.status === "pending-payment" || req.status === "cancelled") {
        return Boolean(norm && req.sponsorEmail === norm);
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createContentCreationRequest(
  db: Database,
  params: {
    sponsorEmail: string;
    sponsorName?: string;
    targetType: string;
    title: string;
    description?: string;
    attachments?: Array<{ filename: string; originalName?: string }>;
    amountAudCents?: number;
    paymentProvider?: "stripe" | "manual" | "credits";
    paymentReference?: string;
    now?: number | Date;
  },
): ContentCreationRequest {
  const sponsorEmail = normEmail(params.sponsorEmail);
  if (!sponsorEmail) {
    throw new ContentRequestError("Sign in first.", 401);
  }

  if (params.targetType !== "course" && params.targetType !== "lecture") {
    throw new ContentRequestError(
      "You can sponsor a course or lecture (universities cannot be sponsored).",
      400,
    );
  }
  const targetType: ContentRequestTargetType = params.targetType;

  const title = (params.title ?? "").trim().slice(0, 200);
  if (title.length < 3) {
    throw new ContentRequestError(
      "Enter a title of at least 3 characters for your sponsored request.",
      400,
    );
  }
  const description = (params.description ?? "").trim().slice(0, 5000);

  const amountAudCents = Math.round(
    Number(params.amountAudCents ?? MIN_CONTENT_REQUEST_AUD_CENTS),
  );
  if (
    !Number.isInteger(amountAudCents) ||
    amountAudCents < MIN_CONTENT_REQUEST_AUD_CENTS
  ) {
    throw new ContentRequestError(
      "A Content Creation Request costs AU$50.00 minimum.",
      400,
    );
  }

  const paymentProvider = params.paymentProvider ?? "manual";
  if (
    paymentProvider !== "stripe" &&
    paymentProvider !== "manual" &&
    paymentProvider !== "credits"
  ) {
    throw new ContentRequestError("Unsupported payment method.", 400);
  }

  const validatedAttachments: ContentRequestAttachment[] = [];
  for (const att of params.attachments ?? []) {
    const filename = (att?.filename ?? "").trim();
    if (!filename) continue;
    const record = db.uploads?.[filename];
    if (!record || record.scope !== "content-request") {
      throw new ContentRequestError(
        `Attachment ${filename} must be uploaded as a Content Creation Request attachment.`,
        400,
      );
    }
    if (record.ownerEmail.toLowerCase() !== sponsorEmail) {
      throw new ContentRequestError(
        "You can only attach files you uploaded.",
        403,
      );
    }
    validatedAttachments.push({
      filename: record.filename,
      url: `/api/uploads/${encodeURIComponent(record.filename)}`,
      originalName:
        (att.originalName ?? record.originalFilename ?? record.filename).slice(
          0,
          200,
        ),
      mimeType: record.mimeType,
      size: record.size,
    });
  }

  const { platformSharePercent } = getSystemSettings(db);
  const { platformShareCents, sellerShareCents } = computeRevenueSplit(
    amountAudCents,
    platformSharePercent,
  );

  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const requestId = `ccr-${crypto.randomUUID().slice(0, 12)}`;

  let status: ContentCreationRequest["status"] = "pending-payment";
  if (paymentProvider === "credits") {
    const summary = getUserCreditSummary(db, sponsorEmail);
    if (summary.availableCents < amountAudCents) {
      throw new CreditError(
        "Insufficient University credits to fund this Content Creation Request.",
        400,
      );
    }
    db.creditLedger ??= [];
    db.creditLedger.push({
      id: `crd-${crypto.randomUUID().slice(0, 12)}`,
      userEmail: sponsorEmail,
      kind: "swap",
      deltaCents: -amountAudCents,
      note: `Sponsored ${targetType}: ${title}`,
      createdBy: sponsorEmail,
      createdAt: nowIso,
    });
    status = "open";
  }

  const request: ContentCreationRequest = {
    id: requestId,
    sponsorEmail,
    sponsorName:
      (params.sponsorName ?? "").trim() ||
      displayNameForEmail(db, sponsorEmail),
    targetType,
    title,
    description,
    attachments: validatedAttachments,
    amountAudCents,
    platformShareCents,
    creatorPayoutCents: sellerShareCents,
    paymentProvider,
    ...(params.paymentReference?.trim()
      ? { paymentReference: params.paymentReference.trim().slice(0, 120) }
      : {}),
    status,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.contentCreationRequests ??= [];
  db.contentCreationRequests.push(request);
  return request;
}

export function confirmContentRequestPayment(
  db: Database,
  params: {
    requestId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    stripeSessionId?: string;
    now?: number | Date;
  },
): ContentCreationRequest {
  const actor = normEmail(params.actorEmail);
  if (!actor) throw new ContentRequestError("Sign in first.", 401);
  const req = (db.contentCreationRequests ?? []).find(
    (r) => r.id === params.requestId,
  );
  if (!req) {
    throw new ContentRequestError("Content Creation Request not found.", 404);
  }
  if (!params.actorIsAdmin && !params.stripeSessionId) {
    throw new ContentRequestError(
      "Administrator confirmation or verified Stripe session is required.",
      403,
    );
  }
  if (req.status !== "pending-payment") {
    throw new ContentRequestError(
      `Request is already ${req.status}.`,
      409,
    );
  }
  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  req.status = "open";
  if (params.stripeSessionId) req.stripeSessionId = params.stripeSessionId;
  req.updatedAt = new Date(nowMs).toISOString();
  return req;
}

export function claimContentCreationRequest(
  db: Database,
  params: {
    requestId: string;
    creatorEmail: string;
    creatorName?: string;
    now?: number | Date;
  },
): ContentCreationRequest {
  const creatorEmail = normEmail(params.creatorEmail);
  if (!creatorEmail) throw new ContentRequestError("Sign in first.", 401);
  const req = (db.contentCreationRequests ?? []).find(
    (r) => r.id === params.requestId,
  );
  if (!req) {
    throw new ContentRequestError("Content Creation Request not found.", 404);
  }
  if (req.status !== "open") {
    throw new ContentRequestError(
      "Only open Content Creation Requests can be claimed.",
      409,
    );
  }
  if (req.sponsorEmail === creatorEmail) {
    throw new ContentRequestError(
      "You cannot claim your own Content Creation Request.",
      400,
    );
  }
  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();
  req.status = "claimed";
  req.claimedByEmail = creatorEmail;
  req.claimedByName =
    (params.creatorName ?? "").trim() || displayNameForEmail(db, creatorEmail);
  req.claimedAt = nowIso;
  req.updatedAt = nowIso;
  return req;
}

export function fulfillContentCreationRequest(
  db: Database,
  params: {
    requestId: string;
    actorEmail: string;
    actorName?: string;
    actorIsAdmin?: boolean;
    fulfilledUrl: string;
    fulfilledNote?: string;
    now?: number | Date;
  },
): { request: ContentCreationRequest; ledgerEntry: CreditLedgerEntry } {
  const actor = normEmail(params.actorEmail);
  if (!actor) throw new ContentRequestError("Sign in first.", 401);
  const req = (db.contentCreationRequests ?? []).find(
    (r) => r.id === params.requestId,
  );
  if (!req) {
    throw new ContentRequestError("Content Creation Request not found.", 404);
  }
  if (req.status !== "open" && req.status !== "claimed") {
    throw new ContentRequestError(
      `Cannot fulfill a request with status "${req.status}".`,
      409,
    );
  }
  if (req.status === "open" && req.sponsorEmail === actor && !params.actorIsAdmin) {
    throw new ContentRequestError(
      "You cannot fulfill your own Content Creation Request.",
      400,
    );
  }
  if (
    req.status === "claimed" &&
    req.claimedByEmail !== actor &&
    !params.actorIsAdmin
  ) {
    throw new ContentRequestError(
      "Only the creator who claimed this request (or an admin) can fulfill it.",
      403,
    );
  }

  const fulfilledUrl = sanitizeFulfilledUrl(params.fulfilledUrl);
  if (!fulfilledUrl) {
    throw new ContentRequestError(
      "Provide a valid link to the created course or lecture.",
      400,
    );
  }

  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();

  const recipientEmail = req.claimedByEmail || actor;
  if (!req.claimedByEmail) {
    req.claimedByEmail = recipientEmail;
    req.claimedByName =
      (params.actorName ?? "").trim() ||
      displayNameForEmail(db, recipientEmail);
    req.claimedAt = nowIso;
  }

  const ledgerEntry: CreditLedgerEntry = {
    id: `crd-${crypto.randomUUID().slice(0, 12)}`,
    userEmail: recipientEmail,
    kind: "monetary",
    deltaCents: req.creatorPayoutCents,
    counterpartyEmail: req.sponsorEmail,
    counterpartyName: req.sponsorName,
    note: `Fulfilled sponsored ${req.targetType} request: ${req.title}`,
    createdBy: actor,
    createdAt: nowIso,
  };

  db.creditLedger ??= [];
  db.creditLedger.push(ledgerEntry);

  req.status = "fulfilled";
  req.fulfilledUrl = fulfilledUrl;
  if (params.fulfilledNote?.trim()) {
    req.fulfilledNote = params.fulfilledNote.trim().slice(0, 1000);
  }
  req.fulfilledAt = nowIso;
  req.updatedAt = nowIso;
  req.payoutLedgerEntryId = ledgerEntry.id;

  return { request: req, ledgerEntry };
}

export function cancelContentCreationRequest(
  db: Database,
  params: {
    requestId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    now?: number | Date;
  },
): ContentCreationRequest {
  const actor = normEmail(params.actorEmail);
  if (!actor) throw new ContentRequestError("Sign in first.", 401);
  const req = (db.contentCreationRequests ?? []).find(
    (r) => r.id === params.requestId,
  );
  if (!req) {
    throw new ContentRequestError("Content Creation Request not found.", 404);
  }
  if (req.sponsorEmail !== actor && !params.actorIsAdmin) {
    throw new ContentRequestError("Only the sponsor or an admin can cancel.", 403);
  }
  if (req.status !== "pending-payment" && req.status !== "open") {
    throw new ContentRequestError(
      `Cannot cancel a request that is already ${req.status}.`,
      409,
    );
  }

  const nowMs =
    params.now instanceof Date
      ? params.now.getTime()
      : (params.now ?? Date.now());
  const nowIso = new Date(nowMs).toISOString();

  if (req.status === "open" && req.paymentProvider === "credits") {
    db.creditLedger ??= [];
    db.creditLedger.push({
      id: `crd-${crypto.randomUUID().slice(0, 12)}`,
      userEmail: req.sponsorEmail,
      kind: "swap",
      deltaCents: req.amountAudCents,
      note: `Refund cancelled Content Creation Request: ${req.title}`,
      createdBy: actor,
      createdAt: nowIso,
    });
  }

  req.status = "cancelled";
  req.updatedAt = nowIso;
  return req;
}
