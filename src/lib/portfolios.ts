import crypto from "node:crypto";
import {
  canStudentPortfolioBePublic,
  canViewPortfolioInsideUniversity,
  effectiveAllowSearchIndexing,
  findUniversityStudentAccount,
  getStudentUniversity,
  isMemberOfUniversity,
  isPortfolioEffectivelyPublic,
} from "./portfolioAccess.ts";
import {
  appendPortfolioTokenToUrl,
  type AvailablePortfolioSources,
  type HydratedPortfolioItem,
  type LearnerPortfolioView,
  type PublicPortfolioItem,
  type PublicPortfolioView,
  type UniversitySharedPortfolioView,
} from "./portfoliosShared.ts";
import {
  checkRateLimit,
  getTrustedClientIp,
  type HeaderSource,
} from "./rateLimit.ts";
import type {
  Database,
  Portfolio,
  PortfolioItem,
  PortfolioItemKind,
  StudentDisplayNameRule,
} from "./types.ts";
import { validatePortfolioFileUrl } from "./uploads.ts";

export const MAX_PORTFOLIO_ITEMS = 100;
export const DEFAULT_PORTFOLIO_LOOKUP_RATE_LIMIT_MAX = 120;
export const DEFAULT_PORTFOLIO_LOOKUP_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

export class PortfolioError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Generates an unguessable share token (~192 bits of cryptographic entropy).
 */
export function generatePortfolioToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

function getStudentDisplayNameRule(
  db: Database,
  ownerEmail: string,
): StudentDisplayNameRule {
  const student = findUniversityStudentAccount(db, ownerEmail);
  if (!student) return "learner-choice";
  const uni = getStudentUniversity(db, student);
  return uni?.studentDisplayNameRule === "university-managed"
    ? "university-managed"
    : "learner-choice";
}

export function canLearnerChooseDisplayName(
  db: Database,
  ownerEmail: string,
): boolean {
  return getStudentDisplayNameRule(db, ownerEmail) !== "university-managed";
}

function looksLikePersonalIdentifier(
  value: string,
  forbiddenStudentId?: string,
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.includes("@")) return true;
  if (/^student:/i.test(trimmed)) return true;
  if (
    forbiddenStudentId &&
    trimmed.toLowerCase().includes(forbiddenStudentId.trim().toLowerCase())
  ) {
    return true;
  }
  return false;
}

export function resolvePortfolioDisplayName(
  db: Database,
  ownerEmail: string,
  portfolio?: Portfolio | null,
): string {
  const norm = ownerEmail.trim().toLowerCase();
  const student = findUniversityStudentAccount(db, norm);
  if (student) {
    const uni = getStudentUniversity(db, student);
    const managed = uni?.studentDisplayNameRule === "university-managed";
    const candidate = managed
      ? student.displayName
      : portfolio?.displayName?.trim() || student.displayName;
    if (!looksLikePersonalIdentifier(candidate, student.id)) {
      return candidate.trim();
    }
    if (!looksLikePersonalIdentifier(student.displayName, student.id)) {
      return student.displayName.trim();
    }
    return "Learner";
  }

  const acc = db.accounts?.[norm];
  const candidate = portfolio?.displayName?.trim() || acc?.name?.trim() || "";
  if (!looksLikePersonalIdentifier(candidate)) {
    return candidate;
  }
  if (acc?.name && !looksLikePersonalIdentifier(acc.name)) {
    return acc.name.trim();
  }
  return "Learner";
}

/**
 * Returns the learner's portfolio, initializing it private-by-default if absent.
 */
export function getOrInitPortfolio(
  db: Database,
  ownerEmail: string,
  now: Date | number = Date.now(),
): Portfolio {
  const norm = ownerEmail.trim().toLowerCase();
  if (!norm) {
    throw new PortfolioError("Sign in first.", 401);
  }
  db.portfolios ??= {};
  if (!db.portfolios[norm]) {
    const nowIso = new Date(now).toISOString();
    db.portfolios[norm] = {
      ownerEmail: norm,
      isPublic: false,
      shareInUniversity: false,
      allowSearchIndexing: false,
      items: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }
  return db.portfolios[norm];
}

function normalizeItemOrders(items: PortfolioItem[]): void {
  items.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
  items.forEach((item, idx) => {
    item.order = idx;
  });
}

function cleanShortText(value: unknown, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new PortfolioError("Expected text.");
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new PortfolioError(`Use text up to ${max} characters.`);
  }
  return trimmed;
}

function validateExternalUrl(raw: unknown): string | undefined {
  const url = cleanShortText(raw, 2048);
  if (!url) return undefined;
  if (
    !URL.canParse(url) ||
    !["http:", "https:"].includes(new URL(url).protocol)
  ) {
    throw new PortfolioError("Use an http or https link.");
  }
  return url;
}

function generateUniqueShareToken(db: Database, previousToken?: string): string {
  const existing = new Set(
    Object.values(db.portfolios ?? {})
      .map((p) => p.shareToken)
      .filter((t): t is string => Boolean(t)),
  );
  if (previousToken) existing.add(previousToken);
  let token = generatePortfolioToken();
  while (existing.has(token)) {
    token = generatePortfolioToken();
  }
  return token;
}

export function updatePortfolioSettings(
  db: Database,
  params: {
    ownerEmail: string;
    displayName?: string;
    bio?: string;
    isPublic?: boolean;
    shareInUniversity?: boolean;
    allowSearchIndexing?: boolean;
    revokeLink?: boolean;
    regenerateLink?: boolean;
    now?: Date | number;
  },
): Portfolio {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  const student = findUniversityStudentAccount(db, norm);
  const nowIso = new Date(params.now ?? Date.now()).toISOString();

  if (params.displayName !== undefined) {
    if (!canLearnerChooseDisplayName(db, norm)) {
      throw new PortfolioError(
        "Your university manages display names for student accounts.",
        403,
      );
    }
    const nextName = cleanShortText(params.displayName, 80);
    if (!nextName) {
      throw new PortfolioError("Enter a display name for your portfolio.", 400);
    }
    if (looksLikePersonalIdentifier(nextName, student?.id)) {
      throw new PortfolioError(
        "Use a display name only — never an email address or student ID.",
        400,
      );
    }
    portfolio.displayName = nextName;
  }

  if (params.bio !== undefined) {
    portfolio.bio = cleanShortText(params.bio, 400) || undefined;
  }

  if (params.shareInUniversity !== undefined) {
    portfolio.shareInUniversity = Boolean(params.shareInUniversity);
  }

  if (params.allowSearchIndexing !== undefined) {
    const wantIndex = Boolean(params.allowSearchIndexing);
    if (wantIndex && student) {
      throw new PortfolioError(
        "Public portfolios for university-made student accounts are never listed in search engines.",
        403,
      );
    }
    portfolio.allowSearchIndexing = student ? false : wantIndex;
  }

  if (params.revokeLink) {
    portfolio.shareToken = undefined;
    portfolio.isPublic = false;
    portfolio.updatedAt = nowIso;
    return portfolio;
  }

  if (params.regenerateLink) {
    if (!canStudentPortfolioBePublic(db, norm)) {
      throw new PortfolioError(
        "Your university has not enabled public portfolios for student accounts yet. You can still build your portfolio and share it inside your university.",
        403,
      );
    }
    portfolio.shareToken = generateUniqueShareToken(db, portfolio.shareToken);
    if (params.isPublic !== undefined) {
      portfolio.isPublic = Boolean(params.isPublic);
    } else {
      portfolio.isPublic = true;
    }
    portfolio.updatedAt = nowIso;
    return portfolio;
  }

  if (params.isPublic !== undefined) {
    const wantPublic = Boolean(params.isPublic);
    if (wantPublic && !canStudentPortfolioBePublic(db, norm)) {
      throw new PortfolioError(
        "Your university has not enabled public portfolios for student accounts yet. You can still build your portfolio and share it inside your university.",
        403,
      );
    }
    portfolio.isPublic = wantPublic;
    if (wantPublic && !portfolio.shareToken) {
      portfolio.shareToken = generateUniqueShareToken(db);
    }
  }

  // Enforce invariant: student accounts can never have search indexing enabled
  if (student) {
    portfolio.allowSearchIndexing = false;
  }

  portfolio.updatedAt = nowIso;
  return portfolio;
}

export function addPortfolioItem(
  db: Database,
  params: {
    ownerEmail: string;
    kind: PortfolioItemKind;
    sourceId?: string;
    title?: string;
    note?: string;
    projectSummary?: string;
    externalUrl?: string;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    now?: Date | number;
  },
): PortfolioItem {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  if (portfolio.items.length >= MAX_PORTFOLIO_ITEMS) {
    throw new PortfolioError(
      `A portfolio can hold up to ${MAX_PORTFOLIO_ITEMS} items.`,
      400,
    );
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const note = cleanShortText(params.note, 2000) || undefined;

  let item: PortfolioItem;

  if (params.kind === "project") {
    const title = cleanShortText(params.title, 160);
    if (!title) {
      throw new PortfolioError("Enter a short title for this project.", 400);
    }
    const projectSummary =
      cleanShortText(params.projectSummary, 4000) || undefined;
    const externalUrl = validateExternalUrl(params.externalUrl);
    let fileUrl: string | undefined;
    let fileName: string | undefined;
    let fileSize: number | undefined;
    let mimeType: string | undefined;
    if (params.fileUrl && params.fileUrl.trim()) {
      const check = validatePortfolioFileUrl(db, norm, params.fileUrl);
      if (!check.ok) {
        throw new PortfolioError(check.error, check.status);
      }
      fileUrl = params.fileUrl.trim();
      fileName = cleanShortText(params.fileName, 200) || check.record.filename;
      fileSize = check.record.size;
      mimeType = check.record.mimeType;
    }

    item = {
      id: `pitem-${crypto.randomUUID().slice(0, 12)}`,
      kind: "project",
      title,
      note,
      projectSummary,
      externalUrl,
      fileUrl,
      fileName,
      fileSize,
      mimeType,
      isPublic: false, // ALWAYS starts private!
      order: portfolio.items.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } else if (params.kind === "submission") {
    const sourceId = cleanShortText(params.sourceId, 120);
    if (!sourceId) {
      throw new PortfolioError("Choose a hand-in to add.", 400);
    }
    const sub = (db.submissions ?? []).find(
      (s) => s.id === sourceId && s.learnerEmail.trim().toLowerCase() === norm,
    );
    if (!sub) {
      throw new PortfolioError(
        "Only your own hand-ins can be added to your portfolio.",
        403,
      );
    }
    const uni = db.universities.find((u) => u.id === sub.universityId);
    const course = uni?.courses.find((c) => c.id === sub.courseId);
    const courseItem = course?.items.find((i) => i.id === sub.itemId);
    const defaultTitle = courseItem?.title || course?.title || "Course hand-in";
    const title = cleanShortText(params.title, 160) || defaultTitle;

    item = {
      id: `pitem-${crypto.randomUUID().slice(0, 12)}`,
      kind: "submission",
      sourceId: sub.id,
      universityId: sub.universityId,
      courseId: sub.courseId,
      itemId: sub.itemId,
      title,
      note,
      isPublic: false, // ALWAYS starts private!
      order: portfolio.items.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } else if (params.kind === "teachback") {
    const sourceId = cleanShortText(params.sourceId, 120);
    if (!sourceId) {
      throw new PortfolioError("Choose a teach-back to add.", 400);
    }
    const tb = (db.teachBacks ?? []).find(
      (t) =>
        t.id === sourceId &&
        t.authorEmail.trim().toLowerCase() === norm &&
        t.status !== "removed" &&
        t.status !== "hidden",
    );
    if (!tb) {
      throw new PortfolioError(
        "Only your own available teach-backs can be added to your portfolio.",
        403,
      );
    }
    const title = cleanShortText(params.title, 160) || tb.title;

    item = {
      id: `pitem-${crypto.randomUUID().slice(0, 12)}`,
      kind: "teachback",
      sourceId: tb.id,
      universityId: tb.universityId,
      courseId: tb.courseId,
      itemId: tb.itemId,
      title,
      note,
      isPublic: false, // ALWAYS starts private!
      order: portfolio.items.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } else if (params.kind === "certificate") {
    const sourceId = cleanShortText(params.sourceId, 120);
    if (!sourceId) {
      throw new PortfolioError("Choose a certificate to add.", 400);
    }
    const cert = (db.certificates ?? []).find(
      (c) => c.id === sourceId && c.learnerEmail.trim().toLowerCase() === norm,
    );
    if (!cert) {
      throw new PortfolioError(
        "Only your own certificates can be added to your portfolio.",
        403,
      );
    }
    const title = cleanShortText(params.title, 160) || cert.courseTitle;

    item = {
      id: `pitem-${crypto.randomUUID().slice(0, 12)}`,
      kind: "certificate",
      sourceId: cert.id,
      universityId: cert.universityId,
      courseId: cert.courseId,
      title,
      note,
      isPublic: false, // ALWAYS starts private!
      order: portfolio.items.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } else {
    throw new PortfolioError("Invalid portfolio item type.", 400);
  }

  portfolio.items.push(item);
  normalizeItemOrders(portfolio.items);
  portfolio.updatedAt = nowIso;
  return item;
}

export function updatePortfolioItem(
  db: Database,
  params: {
    ownerEmail: string;
    itemId: string;
    title?: string;
    note?: string;
    projectSummary?: string;
    externalUrl?: string | null;
    fileUrl?: string | null;
    fileName?: string | null;
    isPublic?: boolean;
    now?: Date | number;
  },
): PortfolioItem {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  const item = portfolio.items.find((i) => i.id === params.itemId);
  if (!item) {
    throw new PortfolioError("Portfolio item not found.", 404);
  }

  if (params.title !== undefined) {
    const nextTitle = cleanShortText(params.title, 160);
    if (!nextTitle) {
      throw new PortfolioError("Enter a short title for this item.", 400);
    }
    item.title = nextTitle;
  }

  if (params.note !== undefined) {
    item.note = cleanShortText(params.note, 2000) || undefined;
  }

  if (item.kind === "project") {
    if (params.projectSummary !== undefined) {
      item.projectSummary =
        cleanShortText(params.projectSummary, 4000) || undefined;
    }
    if (params.externalUrl !== undefined) {
      item.externalUrl =
        params.externalUrl === null || params.externalUrl === ""
          ? undefined
          : validateExternalUrl(params.externalUrl);
    }
    if (params.fileUrl !== undefined) {
      if (params.fileUrl === null || params.fileUrl === "") {
        item.fileUrl = undefined;
        item.fileName = undefined;
        item.fileSize = undefined;
        item.mimeType = undefined;
      } else {
        const check = validatePortfolioFileUrl(db, norm, params.fileUrl);
        if (!check.ok) {
          throw new PortfolioError(check.error, check.status);
        }
        item.fileUrl = params.fileUrl.trim();
        item.fileName =
          cleanShortText(params.fileName, 200) || check.record.filename;
        item.fileSize = check.record.size;
        item.mimeType = check.record.mimeType;
      }
    }
  }

  if (params.isPublic !== undefined) {
    item.isPublic = Boolean(params.isPublic);
  }

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  item.updatedAt = nowIso;
  portfolio.updatedAt = nowIso;
  return item;
}

export function movePortfolioItem(
  db: Database,
  params: {
    ownerEmail: string;
    itemId: string;
    direction: "up" | "down";
    now?: Date | number;
  },
): PortfolioItem[] {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  normalizeItemOrders(portfolio.items);
  const idx = portfolio.items.findIndex((i) => i.id === params.itemId);
  if (idx === -1) {
    throw new PortfolioError("Portfolio item not found.", 404);
  }
  const target = params.direction === "up" ? idx - 1 : idx + 1;
  if (target < 0 || target >= portfolio.items.length) {
    throw new PortfolioError("Already at the end of the list.", 400);
  }
  const [entry] = portfolio.items.splice(idx, 1);
  portfolio.items.splice(target, 0, entry);
  normalizeItemOrders(portfolio.items);
  portfolio.updatedAt = new Date(params.now ?? Date.now()).toISOString();
  return portfolio.items;
}

export function reorderPortfolioItems(
  db: Database,
  params: {
    ownerEmail: string;
    orderedIds: string[];
    now?: Date | number;
  },
): PortfolioItem[] {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  const byId = new Map(portfolio.items.map((i) => [i.id, i]));
  const next: PortfolioItem[] = [];
  const seen = new Set<string>();
  for (const id of params.orderedIds) {
    const match = byId.get(id);
    if (match && !seen.has(id)) {
      next.push(match);
      seen.add(id);
    }
  }
  for (const item of portfolio.items) {
    if (!seen.has(item.id)) next.push(item);
  }
  next.forEach((item, idx) => {
    item.order = idx;
  });
  portfolio.items = next;
  portfolio.updatedAt = new Date(params.now ?? Date.now()).toISOString();
  return portfolio.items;
}

export function removePortfolioItem(
  db: Database,
  params: {
    ownerEmail: string;
    itemId: string;
    now?: Date | number;
  },
): void {
  const norm = params.ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = getOrInitPortfolio(db, norm, params.now);
  const idx = portfolio.items.findIndex((i) => i.id === params.itemId);
  if (idx === -1) {
    throw new PortfolioError("Portfolio item not found.", 404);
  }
  portfolio.items.splice(idx, 1);
  normalizeItemOrders(portfolio.items);
  portfolio.updatedAt = new Date(params.now ?? Date.now()).toISOString();
}

function hydratePortfolioItem(
  db: Database,
  ownerEmail: string,
  item: PortfolioItem,
  options?: { publicToken?: string },
): HydratedPortfolioItem {
  const norm = ownerEmail.trim().toLowerCase();
  const base: HydratedPortfolioItem = {
    id: item.id,
    kind: item.kind,
    sourceId: item.sourceId,
    universityId: item.universityId,
    courseId: item.courseId,
    itemId: item.itemId,
    title: item.title,
    note: item.note,
    isPublic: item.isPublic,
    order: item.order,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };

  if (item.kind === "project") {
    return {
      ...base,
      projectSummary: item.projectSummary,
      externalUrl: item.externalUrl,
      fileUrl: appendPortfolioTokenToUrl(item.fileUrl, options?.publicToken),
      fileName: item.fileName,
      mimeType: item.mimeType,
      fileSize: item.fileSize,
    };
  }

  if (item.kind === "submission") {
    const sub = (db.submissions ?? []).find(
      (s) =>
        s.id === item.sourceId && s.learnerEmail.trim().toLowerCase() === norm,
    );
    if (!sub) {
      return { ...base, sourceUnavailable: true };
    }
    const uni = db.universities.find((u) => u.id === sub.universityId);
    const course = uni?.courses.find((c) => c.id === sub.courseId);
    const courseItem = course?.items.find((i) => i.id === sub.itemId);
    const uploadFn = sub.attachmentUrl?.startsWith("/api/uploads/")
      ? decodeURIComponent(sub.attachmentUrl.slice("/api/uploads/".length))
      : undefined;
    const uploadRec = uploadFn ? db.uploads?.[uploadFn] : undefined;

    // Deliberately excludes teacherComment, status (review/grade), reviewedBy, reviewedAt, learnerEmail
    return {
      ...base,
      courseTitle: course?.title,
      universityName: uni?.name,
      itemTitle: courseItem?.title,
      answerText: sub.answerText,
      fileUrl: appendPortfolioTokenToUrl(
        sub.attachmentUrl,
        options?.publicToken,
      ),
      fileName: sub.attachmentName,
      mimeType: uploadRec?.mimeType,
      fileSize: uploadRec?.size,
    };
  }

  if (item.kind === "teachback") {
    const tb = (db.teachBacks ?? []).find(
      (t) =>
        t.id === item.sourceId && t.authorEmail.trim().toLowerCase() === norm,
    );
    if (!tb || tb.status === "hidden" || tb.status === "removed") {
      return { ...base, sourceUnavailable: true };
    }
    const uni = db.universities.find((u) => u.id === tb.universityId);
    const course = uni?.courses.find((c) => c.id === tb.courseId);

    // Deliberately excludes authorEmail, teacherComment, reviewStatus, reviewedBy, approvedBy, reports
    return {
      ...base,
      courseTitle: course?.title,
      universityName: uni?.name,
      teachBackTitle: tb.title,
      teachBackBody: tb.body,
      teachBackLanguage: tb.language,
      teachBackPhotos: (tb.photos ?? []).map((p) => ({
        fileUrl:
          appendPortfolioTokenToUrl(p.fileUrl, options?.publicToken) ??
          p.fileUrl,
        fileName: p.fileName,
        altText: p.altText,
        fileSize: p.fileSize,
        mimeType: p.mimeType,
      })),
      teachBackAudio: tb.audio
        ? {
            fileUrl:
              appendPortfolioTokenToUrl(tb.audio.fileUrl, options?.publicToken) ??
              tb.audio.fileUrl,
            fileName: tb.audio.fileName,
            fileSize: tb.audio.fileSize,
            mimeType: tb.audio.mimeType,
            durationSeconds: tb.audio.durationSeconds,
          }
        : undefined,
      teachBackAudioTranscript: tb.audioTranscript,
      teachBackTranslations: tb.translations,
    };
  }

  if (item.kind === "certificate") {
    const cert = (db.certificates ?? []).find(
      (c) =>
        c.id === item.sourceId && c.learnerEmail.trim().toLowerCase() === norm,
    );
    if (!cert) {
      return { ...base, sourceUnavailable: true };
    }

    // Deliberately excludes learnerEmail, issuedBy, issuedByName (links to /verify?id=...)
    return {
      ...base,
      courseTitle: cert.courseTitle,
      universityName: cert.universityName,
      certificateId: cert.id,
      completionDate: cert.completionDate,
      certificateSummary: cert.summary,
      certificateLanguage: cert.language,
      certificateWithdrawn: Boolean(cert.withdrawnAt),
      verifyPath: `/verify?id=${encodeURIComponent(cert.id)}`,
      universityBrandPrimary: cert.universityBrandPrimary,
      universityBrandAccent: cert.universityBrandAccent,
    };
  }

  return base;
}

function toPublicPortfolioItem(item: HydratedPortfolioItem): PublicPortfolioItem {
  // Explicitly whitelist ONLY safe public fields — never owner/internal IDs or feedback
  const out: PublicPortfolioItem = {
    id: item.id,
    kind: item.kind,
    title: item.title,
    order: item.order,
    createdAt: item.createdAt,
  };
  if (item.note) out.note = item.note;
  if (item.courseTitle) out.courseTitle = item.courseTitle;
  if (item.universityName) out.universityName = item.universityName;
  if (item.itemTitle) out.itemTitle = item.itemTitle;
  if (item.projectSummary) out.projectSummary = item.projectSummary;
  if (item.externalUrl) out.externalUrl = item.externalUrl;
  if (item.answerText) out.answerText = item.answerText;
  if (item.fileUrl) out.fileUrl = item.fileUrl;
  if (item.fileName) out.fileName = item.fileName;
  if (item.mimeType) out.mimeType = item.mimeType;
  if (item.fileSize !== undefined) out.fileSize = item.fileSize;
  if (item.teachBackTitle) out.teachBackTitle = item.teachBackTitle;
  if (item.teachBackBody) out.teachBackBody = item.teachBackBody;
  if (item.teachBackLanguage) out.teachBackLanguage = item.teachBackLanguage;
  if (item.teachBackPhotos && item.teachBackPhotos.length > 0) {
    out.teachBackPhotos = item.teachBackPhotos;
  }
  if (item.teachBackAudio) out.teachBackAudio = item.teachBackAudio;
  if (item.teachBackAudioTranscript) {
    out.teachBackAudioTranscript = item.teachBackAudioTranscript;
  }
  if (item.teachBackTranslations) {
    out.teachBackTranslations = item.teachBackTranslations;
  }
  if (item.certificateId) out.certificateId = item.certificateId;
  if (item.completionDate) out.completionDate = item.completionDate;
  if (item.certificateSummary) out.certificateSummary = item.certificateSummary;
  if (item.certificateLanguage) {
    out.certificateLanguage = item.certificateLanguage;
  }
  if (item.certificateWithdrawn) {
    out.certificateWithdrawn = true;
  }
  if (item.verifyPath) out.verifyPath = item.verifyPath;
  if (item.universityBrandPrimary) {
    out.universityBrandPrimary = item.universityBrandPrimary;
  }
  if (item.universityBrandAccent) {
    out.universityBrandAccent = item.universityBrandAccent;
  }
  return out;
}

export function getAvailablePortfolioSources(
  db: Database,
  ownerEmail: string,
): AvailablePortfolioSources {
  const norm = ownerEmail.trim().toLowerCase();
  if (!norm) {
    return { submissions: [], teachBacks: [], certificates: [] };
  }

  const uniMap = new Map(db.universities.map((u) => [u.id, u]));

  const submissions = (db.submissions ?? [])
    .filter((s) => s.learnerEmail.trim().toLowerCase() === norm)
    .map((s) => {
      const uni = uniMap.get(s.universityId);
      const course = uni?.courses.find((c) => c.id === s.courseId);
      const item = course?.items.find((i) => i.id === s.itemId);
      return {
        id: s.id,
        universityId: s.universityId,
        universityName: uni?.name ?? "University",
        courseId: s.courseId,
        courseTitle: course?.title ?? "Course",
        itemId: s.itemId,
        itemTitle: item?.title ?? "Project",
        answerText: s.answerText,
        attachmentName: s.attachmentName,
        createdAt: s.createdAt,
      };
    });

  const teachBacks = (db.teachBacks ?? [])
    .filter(
      (t) =>
        t.authorEmail.trim().toLowerCase() === norm &&
        t.status !== "removed" &&
        t.status !== "hidden",
    )
    .map((t) => {
      const uni = uniMap.get(t.universityId);
      const course = uni?.courses.find((c) => c.id === t.courseId);
      return {
        id: t.id,
        universityId: t.universityId,
        universityName: uni?.name ?? "University",
        courseId: t.courseId,
        courseTitle: course?.title ?? "Course",
        itemId: t.itemId,
        title: t.title,
        body: t.body,
        photoCount: (t.photos ?? []).length,
        hasAudio: Boolean(t.audio),
        createdAt: t.createdAt,
      };
    });

  const certificates = (db.certificates ?? [])
    .filter((c) => c.learnerEmail.trim().toLowerCase() === norm)
    .map((c) => ({
      id: c.id,
      universityId: c.universityId,
      universityName: c.universityName,
      courseId: c.courseId,
      courseTitle: c.courseTitle,
      completionDate: c.completionDate,
      summary: c.summary,
      withdrawn: Boolean(c.withdrawnAt),
    }));

  return { submissions, teachBacks, certificates };
}

export function getLearnerPortfolioView(
  db: Database,
  ownerEmail: string,
): LearnerPortfolioView {
  const norm = ownerEmail.trim().toLowerCase();
  if (!norm) throw new PortfolioError("Sign in first.", 401);

  const portfolio = db.portfolios?.[norm] ?? {
    ownerEmail: norm,
    isPublic: false,
    shareInUniversity: false,
    allowSearchIndexing: false,
    items: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const student = findUniversityStudentAccount(db, norm);
  const studentUni = getStudentUniversity(db, student);
  const universityAllowsPublicPortfolios = student
    ? Boolean(studentUni?.allowStudentPublicPortfolios)
    : true;
  const studentDisplayNameRule = getStudentDisplayNameRule(db, norm);
  const effectivelyPublic = isPortfolioEffectivelyPublic(db, portfolio);
  const sortedItems = [...(portfolio.items ?? [])].sort(
    (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
  );

  return {
    displayName: resolvePortfolioDisplayName(db, norm, portfolio),
    bio: portfolio.bio ?? "",
    isPublic: Boolean(portfolio.isPublic),
    effectivelyPublic,
    shareInUniversity: Boolean(portfolio.shareInUniversity),
    shareToken: effectivelyPublic ? portfolio.shareToken : undefined,
    sharePath:
      effectivelyPublic && portfolio.shareToken
        ? `/p/${encodeURIComponent(portfolio.shareToken)}`
        : undefined,
    allowSearchIndexing: student ? false : Boolean(portfolio.allowSearchIndexing),
    isUniversityManagedStudent: Boolean(student),
    studentUniversityId: studentUni?.id,
    studentUniversityName: studentUni?.name,
    universityAllowsPublicPortfolios,
    studentDisplayNameRule,
    canChooseDisplayName: canLearnerChooseDisplayName(db, norm),
    canEnableSearchIndexing: !student,
    items: sortedItems.map((it) => hydratePortfolioItem(db, norm, it)),
    sources: getAvailablePortfolioSources(db, norm),
    updatedAt: portfolio.updatedAt,
  };
}

export type PublicPortfolioLookupResult =
  | { status: "rate-limited"; error: string }
  | { status: "not-found" }
  | { status: "ok"; portfolio: PublicPortfolioView };

/**
 * Looks up a public portfolio by its unguessable share token.
 * - Returns ONLY display name, optional bio, search-engine preference, and
 *   items explicitly marked `isPublic: true` (never private items, never
 *   emails, student IDs, PINs, age, school class, or teacher feedback/grades).
 * - Immediately returns `not-found` if the link was revoked/rotated, the
 *   portfolio was turned off, or (for university-made student accounts) the
 *   university turned off `allowStudentPublicPortfolios`.
 */
export function lookupPublicPortfolioByToken(
  db: Database,
  params: {
    token: string;
    headers?: HeaderSource;
    env?: Record<string, string | undefined>;
    nowMs?: number;
    skipRateLimit?: boolean;
  },
): PublicPortfolioLookupResult {
  const token = params.token.trim();
  if (!token || token.length < 16) {
    return { status: "not-found" };
  }

  if (!params.skipRateLimit) {
    const env = params.env ?? process.env;
    const nowMs = params.nowMs ?? Date.now();
    const ip = getTrustedClientIp(params.headers, env.YTY_TRUSTED_PROXY);
    if (
      !checkRateLimit(
        `portfolio-public:${ip}`,
        DEFAULT_PORTFOLIO_LOOKUP_RATE_LIMIT_MAX,
        DEFAULT_PORTFOLIO_LOOKUP_RATE_LIMIT_WINDOW_MS,
        nowMs,
      ).allowed
    ) {
      return {
        status: "rate-limited",
        error: "Too many portfolio requests. Please wait a few minutes and try again.",
      };
    }
  }

  const portfolio = Object.values(db.portfolios ?? {}).find(
    (p) => p.shareToken === token,
  );
  if (!portfolio || !isPortfolioEffectivelyPublic(db, portfolio)) {
    return { status: "not-found" };
  }

  const sortedPublic = [...(portfolio.items ?? [])]
    .filter((i) => i.isPublic)
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
    .map((item) =>
      hydratePortfolioItem(db, portfolio.ownerEmail, item, {
        publicToken: token,
      }),
    )
    .filter((item) => !item.sourceUnavailable)
    .map(toPublicPortfolioItem);

  return {
    status: "ok",
    portfolio: {
      displayName: resolvePortfolioDisplayName(
        db,
        portfolio.ownerEmail,
        portfolio,
      ),
      bio: portfolio.bio || undefined,
      allowSearchIndexing: effectiveAllowSearchIndexing(db, portfolio),
      items: sortedPublic,
    },
  };
}

/**
 * Lists portfolios shared inside a university for a signed-in member/teacher
 * of that university. Shows display names and chosen items only — never
 * emails, student IDs, PINs, or private items.
 */
export function getUniversitySharedPortfolios(
  db: Database,
  params: {
    universityId: string;
    viewerEmail: string;
    viewerIsAdmin?: boolean;
  },
): UniversitySharedPortfolioView[] {
  const viewer = params.viewerEmail.trim().toLowerCase();
  if (!viewer) return [];
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) return [];
  if (!params.viewerIsAdmin && !isMemberOfUniversity(db, uni, viewer)) {
    return [];
  }

  const results: UniversitySharedPortfolioView[] = [];
  for (const portfolio of Object.values(db.portfolios ?? {})) {
    if (!portfolio.shareInUniversity) continue;
    const owner = portfolio.ownerEmail.trim().toLowerCase();
    const visibleInThisUni = params.viewerIsAdmin
      ? (() => {
          const student = findUniversityStudentAccount(db, owner);
          return student
            ? student.universityId === uni.id
            : isMemberOfUniversity(db, uni, owner);
        })()
      : canViewPortfolioInsideUniversity(db, portfolio, viewer, uni.id);
    if (!visibleInThisUni) continue;

    const chosenItems = [...(portfolio.items ?? [])]
      .filter((i) => i.isPublic)
      .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
      .map((item) => hydratePortfolioItem(db, owner, item))
      .filter((item) => !item.sourceUnavailable)
      .map(toPublicPortfolioItem);

    // Derive an opaque ID that never exposes the owner's email or student ID
    const portfolioId = crypto
      .createHash("sha256")
      .update(`${uni.id}:${owner}`)
      .digest("hex")
      .slice(0, 16);

    results.push({
      portfolioId,
      displayName: resolvePortfolioDisplayName(db, owner, portfolio),
      bio: portfolio.bio || undefined,
      items: chosenItems,
    });
  }

  return results.sort((a, b) => a.displayName.localeCompare(b.displayName));
}
