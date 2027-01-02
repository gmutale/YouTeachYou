import crypto from "node:crypto";
import {
  computeAudCentsFromAmount,
  CREDIT_UNIT_CENTS,
  DEFAULT_FX_RATES_TO_AUD,
  normalizeSwapCategory,
  passKindForSwapCategory,
} from "./creditsShared.ts";
import { isChildStudentAccount, studentIdentifier } from "./students.ts";
import type {
  AnyPassKind,
  CreditFxRate,
  CreditLedgerEntry,
  CreditSwapCategory,
  CreditSwapOffer,
  CreditSwapRequest,
  Database,
  EngagementCreditKind,
  MonetaryPaymentProvider,
  MonetaryTransaction,
  PaidPassPlan,
  PassKind,
  SystemSettings,
  University,
} from "./types";
import {
  canBuyUniversityPass,
  grantPass,
  grantUniversityPass,
  isStudentPinIdentifier,
} from "./vetting.ts";

export class CreditError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const DEFAULT_PLATFORM_SHARE_PERCENT = 20;
export const DEFAULT_MIN_ADMIN_SCORES_FOR_CONTENT_REQUEST = 1;

export function getSystemSettings(db: Database): SystemSettings {
  const raw = db.systemSettings?.platformSharePercent;
  const pct =
    typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 100
      ? Number(raw.toFixed(2))
      : DEFAULT_PLATFORM_SHARE_PERCENT;
  const rawMinScores = db.systemSettings?.minAdminScoresForContentRequest;
  const minScores =
    typeof rawMinScores === "number" &&
    Number.isInteger(rawMinScores) &&
    rawMinScores >= 1
      ? rawMinScores
      : DEFAULT_MIN_ADMIN_SCORES_FOR_CONTENT_REQUEST;
  return {
    platformSharePercent: pct,
    minAdminScoresForContentRequest: minScores,
    ...(db.systemSettings?.paymentGateways
      ? { paymentGateways: db.systemSettings.paymentGateways }
      : {}),
    ...(db.systemSettings?.updatedAt
      ? { updatedAt: db.systemSettings.updatedAt }
      : {}),
    ...(db.systemSettings?.updatedBy
      ? { updatedBy: db.systemSettings.updatedBy }
      : {}),
  };
}

export function updateSystemSettings(
  db: Database,
  params: {
    adminEmail: string;
    platformSharePercent?: number;
    minAdminScoresForContentRequest?: number;
  },
): SystemSettings {
  const admin = normEmail(params.adminEmail);
  if (!admin) throw new CreditError("Administrator email is required.", 401);
  const current = getSystemSettings(db);
  const pct =
    params.platformSharePercent !== undefined
      ? Number(params.platformSharePercent)
      : current.platformSharePercent;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new CreditError(
      "Platform share percentage must be between 0 and 100.",
      400,
    );
  }
  const minScores =
    params.minAdminScoresForContentRequest !== undefined
      ? Number(params.minAdminScoresForContentRequest)
      : (current.minAdminScoresForContentRequest ??
        DEFAULT_MIN_ADMIN_SCORES_FOR_CONTENT_REQUEST);
  if (!Number.isInteger(minScores) || minScores < 1 || minScores > 50) {
    throw new CreditError(
      "Minimum admin scores must be a whole number between 1 and 50.",
      400,
    );
  }
  const next: SystemSettings = {
    platformSharePercent: Number(pct.toFixed(2)),
    minAdminScoresForContentRequest: minScores,
    ...(current.paymentGateways
      ? { paymentGateways: current.paymentGateways }
      : {}),
    updatedAt: new Date().toISOString(),
    updatedBy: admin,
  };
  db.systemSettings = next;
  return next;
}

export function computeRevenueSplit(
  audCents: number,
  platformSharePercent: number,
): {
  platformSharePercent: number;
  platformShareCents: number;
  sellerShareCents: number;
} {
  const pct = Math.max(0, Math.min(100, Number(platformSharePercent) || 0));
  const platformShareCents = Math.round((audCents * pct) / 100);
  const sellerShareCents = Math.max(0, audCents - platformShareCents);
  return {
    platformSharePercent: Number(pct.toFixed(2)),
    platformShareCents,
    sellerShareCents,
  };
}

const VALID_ENGAGEMENT_KINDS: readonly EngagementCreditKind[] = [
  "lesson",
  "assignment",
  "teachback",
  "discussion",
  "review",
  "circle",
  "enrolment",
  "other",
];

const VALID_PROVIDERS: readonly MonetaryPaymentProvider[] = [
  "paypal",
  "bank-transfer",
  "stripe",
  "wise",
  "mobile-money",
  "cash",
  "other",
];

const VALID_SWAP_CATEGORIES: readonly CreditSwapCategory[] = [
  "cash",
  "service",
  "publishing-pass",
  "voice-pass",
  "certificates-pass",
  "builder-pass",
  "branding-pass",
  "publisher-pass",
  "custom",
];

export interface UserCreditSummary {
  email: string;
  name: string;
  /** Total settled University credits in credit-cents (100 = 1.00 credit = AU$1.00). */
  balanceCents: number;
  /** Credits currently held by open swap requests. */
  reservedCents: number;
  /** Available balance that can be swapped right now. */
  availableCents: number;
  engagementEarnedCents: number;
  monetaryEarnedCents: number;
  swappedCents: number;
  engagementCount: number;
  verifiedMonetaryCount: number;
  pendingMonetarySellerCents: number;
  pendingMonetaryCount: number;
}

export interface GrantableEngagementCandidate {
  engagementKind: EngagementCreditKind;
  engagementRefId: string;
  recipientEmail: string;
  recipientName: string;
  courseId?: string;
  courseTitle?: string;
  summary: string;
  occurredAt?: string;
  alreadyGranted: boolean;
}

function normEmail(email: string | undefined | null): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function isValidUserIdentifier(value: string): boolean {
  return (
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ||
    /^student:[a-z0-9][a-z0-9_-]{1,64}$/i.test(value)
  );
}

function ensureCreditStores(db: Database): void {
  db.creditLedger ??= [];
  db.monetaryTransactions ??= [];
  db.creditFxRates ??= {};
  db.creditSwapOffers ??= [];
  db.creditSwapRequests ??= [];
}

function displayNameForEmail(db: Database, email: string): string {
  const norm = normEmail(email);
  if (!norm) return "Unknown user";
  const account = db.accounts?.[norm];
  if (account?.name) return account.name;
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === norm,
  );
  if (student?.displayName) return student.displayName;
  return norm.split("@")[0] || norm;
}

function canEditUniversity(uni: University, actorEmail: string): boolean {
  const norm = normEmail(actorEmail);
  if (!norm) return false;
  if (uni.ownerEmail.toLowerCase() === norm) return true;
  if (
    uni.collabMode !== "solo" &&
    uni.collaborators.some((c) => c.toLowerCase() === norm)
  ) {
    return true;
  }
  return false;
}

export function normalizeEngagementKey(
  universityId: string,
  recipientEmail: string,
  engagementKind: EngagementCreditKind,
  engagementRefId: string,
): string {
  return [
    universityId.trim(),
    normEmail(recipientEmail),
    engagementKind,
    engagementRefId.trim().toLowerCase(),
  ].join("|");
}

export function normalizeExternalReferenceKey(
  provider: MonetaryPaymentProvider,
  externalReference: string,
): string {
  return `${provider}:${externalReference.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

export function isChildCreditPrivacyProtected(
  db: Database,
  email: string,
): boolean {
  const norm = normEmail(email);
  if (!norm) return true;
  if (isChildStudentAccount(db, norm)) return true;
  return Object.values(db.students ?? {}).some(
    (s) => studentIdentifier(s) === norm,
  );
}

export function getEffectiveFxRates(db: Database): Record<string, CreditFxRate> {
  ensureCreditStores(db);
  const result: Record<string, CreditFxRate> = {};
  for (const [currency, rate] of Object.entries(DEFAULT_FX_RATES_TO_AUD)) {
    result[currency] = {
      currency,
      rateToAud: rate,
      updatedAt: "",
      updatedBy: "default",
    };
  }
  for (const [rawCode, entry] of Object.entries(db.creditFxRates ?? {})) {
    const code = rawCode.trim().toUpperCase();
    if (!code || code === "AUD") continue;
    if (Number.isFinite(entry.rateToAud) && entry.rateToAud > 0) {
      result[code] = { ...entry, currency: code };
    }
  }
  result.AUD = {
    currency: "AUD",
    rateToAud: 1,
    updatedAt: "",
    updatedBy: "fixed",
  };
  return result;
}

export function upsertFxRate(
  db: Database,
  params: {
    adminEmail: string;
    currency: string;
    rateToAud: number;
  },
): CreditFxRate {
  ensureCreditStores(db);
  const code = (params.currency || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new CreditError("Use a 3-letter currency code such as USD or EUR.");
  }
  if (code === "AUD") {
    throw new CreditError("AUD is fixed at 1.00 (AU$1 = 1 University credit).");
  }
  const rate = Number(params.rateToAud);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) {
    throw new CreditError("Enter a valid positive exchange rate to AUD.");
  }
  const rounded = Number(rate.toFixed(6));
  const record: CreditFxRate = {
    currency: code,
    rateToAud: rounded,
    updatedAt: new Date().toISOString(),
    updatedBy: normEmail(params.adminEmail),
  };
  db.creditFxRates![code] = record;
  return record;
}

export function getUserCreditSummary(
  db: Database,
  email: string,
): UserCreditSummary {
  ensureCreditStores(db);
  const norm = normEmail(email);
  let balanceCents = 0;
  let engagementEarnedCents = 0;
  let monetaryEarnedCents = 0;
  let swappedCents = 0;
  let engagementCount = 0;
  let verifiedMonetaryCount = 0;

  for (const entry of db.creditLedger ?? []) {
    if (normEmail(entry.userEmail) !== norm) continue;
    balanceCents += entry.deltaCents;
    if (entry.kind === "engagement") {
      engagementEarnedCents += entry.deltaCents;
      engagementCount += 1;
    } else if (entry.kind === "monetary") {
      monetaryEarnedCents += entry.deltaCents;
      verifiedMonetaryCount += 1;
    } else if (entry.kind === "swap") {
      swappedCents += Math.abs(entry.deltaCents);
    }
  }

  let reservedCents = 0;
  for (const req of db.creditSwapRequests ?? []) {
    if (normEmail(req.userEmail) === norm && req.status === "requested") {
      reservedCents += req.creditsCents;
    }
  }

  let pendingMonetarySellerCents = 0;
  let pendingMonetaryCount = 0;
  for (const tx of db.monetaryTransactions ?? []) {
    const isPending =
      tx.status === "pending-buyer" || tx.status === "pending-seller";
    if (!isPending) continue;
    if (normEmail(tx.sellerEmail) === norm) {
      pendingMonetarySellerCents += tx.creditsCents;
      pendingMonetaryCount += 1;
    } else if (normEmail(tx.buyerEmail) === norm) {
      pendingMonetaryCount += 1;
    }
  }

  return {
    email: norm,
    name: displayNameForEmail(db, norm),
    balanceCents,
    reservedCents,
    availableCents: Math.max(0, balanceCents - reservedCents),
    engagementEarnedCents,
    monetaryEarnedCents,
    swappedCents,
    engagementCount,
    verifiedMonetaryCount,
    pendingMonetarySellerCents,
    pendingMonetaryCount,
  };
}

export function getPublicUserCreditBalanceCents(
  db: Database,
  email: string,
): number | null {
  const norm = normEmail(email);
  if (!norm) return null;
  if (isChildCreditPrivacyProtected(db, norm)) return null;
  return getUserCreditSummary(db, norm).balanceCents;
}

export function listLedgerForUser(
  db: Database,
  email: string,
  limit = 100,
): CreditLedgerEntry[] {
  ensureCreditStores(db);
  const norm = normEmail(email);
  return (db.creditLedger ?? [])
    .filter((entry) => normEmail(entry.userEmail) === norm)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export function listEngagementGrantsForUniversity(
  db: Database,
  universityId: string,
  limit = 100,
): CreditLedgerEntry[] {
  ensureCreditStores(db);
  return (db.creditLedger ?? [])
    .filter(
      (entry) =>
        entry.kind === "engagement" && entry.universityId === universityId,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export function listGrantableEngagementsForUniversity(
  db: Database,
  universityId: string,
  limit = 40,
): GrantableEngagementCandidate[] {
  ensureCreditStores(db);
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) return [];

  const ownerNorm = normEmail(uni.ownerEmail);
  const grantedKeys = new Set(
    (db.creditLedger ?? [])
      .filter((e) => e.kind === "engagement" && e.universityId === universityId)
      .map(
        (e) =>
          e.engagementKey ||
          normalizeEngagementKey(
            universityId,
            e.userEmail,
            e.engagementKind ?? "other",
            e.engagementRefId ?? e.id,
          ),
      ),
  );

  const courseById = new Map(uni.courses.map((c) => [c.id, c]));
  const candidates: GrantableEngagementCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (c: Omit<GrantableEngagementCandidate, "alreadyGranted">) => {
    const recipientNorm = normEmail(c.recipientEmail);
    if (!recipientNorm || recipientNorm === ownerNorm) return;
    const key = normalizeEngagementKey(
      universityId,
      recipientNorm,
      c.engagementKind,
      c.engagementRefId,
    );
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({
      ...c,
      recipientEmail: recipientNorm,
      alreadyGranted: grantedKeys.has(key),
    });
  };

  for (const sub of db.submissions ?? []) {
    if (sub.universityId !== universityId) continue;
    const course = courseById.get(sub.courseId);
    const item = course?.items.find((i) => i.id === sub.itemId);
    pushCandidate({
      engagementKind: "assignment",
      engagementRefId: `sub:${sub.id}`,
      recipientEmail: sub.learnerEmail,
      recipientName: sub.learnerName || displayNameForEmail(db, sub.learnerEmail),
      courseId: sub.courseId,
      courseTitle: course?.title,
      summary: `Assignment hand-in: ${item?.title || sub.itemId}`,
      occurredAt: sub.createdAt,
    });
  }

  for (const tb of db.teachBacks ?? []) {
    if (tb.universityId !== universityId) continue;
    if (tb.status === "removed" || tb.status === "hidden") continue;
    const course = courseById.get(tb.courseId);
    pushCandidate({
      engagementKind: "teachback",
      engagementRefId: `tb:${tb.id}`,
      recipientEmail: tb.authorEmail,
      recipientName: tb.authorDisplayName || displayNameForEmail(db, tb.authorEmail),
      courseId: tb.courseId,
      courseTitle: course?.title,
      summary: `Teach-back: ${tb.title}`,
      occurredAt: tb.createdAt,
    });
  }

  for (const review of db.courseReviews ?? []) {
    if (review.universityId !== universityId) continue;
    if (review.status === "hidden") continue;
    const course = courseById.get(review.courseId);
    pushCandidate({
      engagementKind: "review",
      engagementRefId: `rev:${review.id}`,
      recipientEmail: review.reviewerEmail,
      recipientName:
        review.reviewerDisplayName || displayNameForEmail(db, review.reviewerEmail),
      courseId: review.courseId,
      courseTitle: course?.title,
      summary: `Course review on ${course?.title || review.courseId}`,
      occurredAt: review.createdAt,
    });
  }

  for (const post of db.discussionPosts ?? []) {
    if (post.universityId !== universityId) continue;
    if (post.status !== "visible") continue;
    const course = courseById.get(post.courseId);
    pushCandidate({
      engagementKind: "discussion",
      engagementRefId: `disc:${post.id}`,
      recipientEmail: post.authorEmail,
      recipientName:
        post.authorDisplayName || displayNameForEmail(db, post.authorEmail),
      courseId: post.courseId,
      courseTitle: course?.title,
      summary: `Discussion post: ${post.body.slice(0, 72)}`,
      occurredAt: post.createdAt,
    });
  }

  for (const post of db.studyCirclePosts ?? []) {
    if (post.universityId !== universityId) continue;
    if (post.status !== "visible") continue;
    const course = courseById.get(post.courseId);
    pushCandidate({
      engagementKind: "circle",
      engagementRefId: `circle:${post.id}`,
      recipientEmail: post.authorEmail,
      recipientName:
        post.authorDisplayName || displayNameForEmail(db, post.authorEmail),
      courseId: post.courseId,
      courseTitle: course?.title,
      summary: `Study circle post: ${post.body.slice(0, 72)}`,
      occurredAt: post.createdAt,
    });
  }

  for (const [learnerEmail, completedItemIds] of Object.entries(
    uni.progress ?? {},
  )) {
    for (const itemId of completedItemIds) {
      const course = uni.courses.find((c) =>
        c.items.some((i) => i.id === itemId),
      );
      const item = course?.items.find((i) => i.id === itemId);
      pushCandidate({
        engagementKind: "lesson",
        engagementRefId: `item:${itemId}`,
        recipientEmail: learnerEmail,
        recipientName: displayNameForEmail(db, learnerEmail),
        courseId: course?.id,
        courseTitle: course?.title,
        summary: `Completed lesson: ${item?.title || itemId}`,
      });
    }
  }

  for (const learnerEmail of uni.learners ?? []) {
    pushCandidate({
      engagementKind: "enrolment",
      engagementRefId: `uni:${uni.id}`,
      recipientEmail: learnerEmail,
      recipientName: displayNameForEmail(db, learnerEmail),
      summary: `Enrolled in ${uni.name}`,
    });
  }

  for (const course of uni.courses) {
    for (const learnerEmail of course.learners ?? []) {
      pushCandidate({
        engagementKind: "enrolment",
        engagementRefId: `course:${course.id}`,
        recipientEmail: learnerEmail,
        recipientName: displayNameForEmail(db, learnerEmail),
        courseId: course.id,
        courseTitle: course.title,
        summary: `Enrolled in ${course.title}`,
      });
    }
  }

  return candidates
    .sort((a, b) => {
      if (a.alreadyGranted !== b.alreadyGranted) {
        return a.alreadyGranted ? 1 : -1;
      }
      return (b.occurredAt ?? "").localeCompare(a.occurredAt ?? "");
    })
    .slice(0, limit);
}

/**
 * Each university can grant exactly 1 University credit (100 credit-cents)
 * to an engaging user for any unique piece of engagement.
 */
export function grantEngagementCredit(
  db: Database,
  params: {
    actorEmail: string;
    universityId: string;
    recipientEmail: string;
    engagementKind: EngagementCreditKind;
    engagementRefId: string;
    courseId?: string;
    summary?: string;
    note?: string;
  },
): CreditLedgerEntry {
  ensureCreditStores(db);
  const actor = normEmail(params.actorEmail);
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    throw new CreditError("University not found.", 404);
  }
  if (!canEditUniversity(uni, actor)) {
    throw new CreditError(
      "Only this university's owner or collaborators can grant engagement credits.",
      403,
    );
  }

  const recipient = normEmail(params.recipientEmail);
  if (!recipient || !isValidUserIdentifier(recipient)) {
    throw new CreditError("Enter a valid recipient email or student account identifier.");
  }
  if (recipient === actor || recipient === normEmail(uni.ownerEmail)) {
    throw new CreditError(
      "A university cannot grant engagement credits to its own owner or the grantor.",
      400,
    );
  }

  if (!VALID_ENGAGEMENT_KINDS.includes(params.engagementKind)) {
    throw new CreditError("Choose a valid engagement type.");
  }

  const refId = (params.engagementRefId || "").trim();
  if (refId.length < 2 || refId.length > 160) {
    throw new CreditError(
      "Provide a unique engagement reference (2 to 160 characters).",
    );
  }

  let courseTitle: string | undefined;
  let courseId: string | undefined;
  if (params.courseId) {
    const course = uni.courses.find((c) => c.id === params.courseId);
    if (!course) {
      throw new CreditError("Selected course was not found in this university.", 404);
    }
    courseId = course.id;
    courseTitle = course.title;
  }

  const engagementKey = normalizeEngagementKey(
    uni.id,
    recipient,
    params.engagementKind,
    refId,
  );
  const duplicate = (db.creditLedger ?? []).some(
    (entry) =>
      entry.kind === "engagement" &&
      (entry.engagementKey === engagementKey ||
        (entry.universityId === uni.id &&
          normEmail(entry.userEmail) === recipient &&
          entry.engagementKind === params.engagementKind &&
          (entry.engagementRefId || "").trim().toLowerCase() ===
            refId.toLowerCase())),
  );
  if (duplicate) {
    throw new CreditError(
      "This university has already granted 1 University credit for that unique piece of engagement.",
      409,
    );
  }

  const summary = (params.summary || "").trim().slice(0, 240);
  const note = (params.note || "").trim().slice(0, 400);
  const now = new Date().toISOString();

  const entry: CreditLedgerEntry = {
    id: `crd-${crypto.randomUUID().slice(0, 12)}`,
    userEmail: recipient,
    kind: "engagement",
    deltaCents: CREDIT_UNIT_CENTS, // Strictly 1 University credit
    universityId: uni.id,
    universityName: uni.name,
    ...(courseId ? { courseId, courseTitle } : {}),
    counterpartyEmail: normEmail(uni.ownerEmail),
    counterpartyName: uni.name,
    engagementKind: params.engagementKind,
    engagementRefId: refId,
    engagementKey,
    ...(summary ? { engagementSummary: summary } : {}),
    ...(note ? { note } : {}),
    createdBy: actor,
    createdAt: now,
  };

  db.creditLedger!.push(entry);
  return entry;
}

function sanitizeReceiptUrl(raw: string | undefined): string | undefined {
  const val = (raw || "").trim();
  if (!val) return undefined;
  if (val.length > 500) {
    throw new CreditError("Receipt link must be 500 characters or fewer.");
  }
  if (val.startsWith("/api/uploads/") && !val.includes("..")) {
    return val;
  }
  if (
    URL.canParse(val) &&
    ["http:", "https:"].includes(new URL(val).protocol)
  ) {
    return val;
  }
  throw new CreditError("Use a valid http(s) receipt URL or leave blank.");
}

/**
 * Initiates a monetary transaction for University credit recognition.
 * Enforces:
 * 1) Unique & verifiable external transaction reference + provider
 * 2) Dual confirmation by BOTH seller (university) and buyer (student)
 * 3) Full traceability to university, course/enrolment, currency, FX rate to AUD, and receipt
 *
 * Credits (AU$1 = 1 University credit) are NOT minted until BOTH sides confirm.
 */
export function recordMonetaryTransaction(
  db: Database,
  params: {
    actorEmail: string;
    universityId: string;
    courseId?: string;
    buyerEmail?: string;
    provider: MonetaryPaymentProvider;
    externalReference: string;
    currency: string;
    amountCents: number;
    fxRateToAud?: number;
    receiptNote?: string;
    receiptUrl?: string;
  },
): MonetaryTransaction {
  ensureCreditStores(db);
  const actor = normEmail(params.actorEmail);
  if (!actor) {
    throw new CreditError("Sign in first.", 401);
  }

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    throw new CreditError("University not found.", 404);
  }

  const sellerEmail = normEmail(uni.ownerEmail);
  const actorIsSeller = canEditUniversity(uni, actor);
  const initiatedBy: "seller" | "buyer" = actorIsSeller ? "seller" : "buyer";

  const buyerEmail = actorIsSeller ? normEmail(params.buyerEmail) : actor;
  if (!buyerEmail || !isValidUserIdentifier(buyerEmail)) {
    throw new CreditError("Enter a valid buyer email address.");
  }
  if (buyerEmail === sellerEmail) {
    throw new CreditError(
      "Seller and buyer must be different accounts for monetary credit recognition.",
      400,
    );
  }

  if (!VALID_PROVIDERS.includes(params.provider)) {
    throw new CreditError("Choose a valid external payment provider.");
  }

  const externalReference = (params.externalReference || "").trim();
  if (externalReference.length < 3 || externalReference.length > 160) {
    throw new CreditError(
      "Enter a verifiable external transaction reference (3 to 160 characters).",
    );
  }

  const normalizedReferenceKey = normalizeExternalReferenceKey(
    params.provider,
    externalReference,
  );
  const existingTx = (db.monetaryTransactions ?? []).find(
    (tx) =>
      tx.normalizedReferenceKey === normalizedReferenceKey &&
      tx.status !== "cancelled",
  );
  if (existingTx) {
    throw new CreditError(
      "That external payment reference is already recorded. Each monetary transaction must be unique.",
      409,
    );
  }

  let courseId: string | undefined;
  let courseTitle: string | undefined;
  let buyerEnrolledAtRecord = Boolean(
    uni.learners?.some((l) => l.toLowerCase() === buyerEmail),
  );
  if (params.courseId) {
    const course = uni.courses.find((c) => c.id === params.courseId);
    if (!course) {
      throw new CreditError("Course not found in this university.", 404);
    }
    courseId = course.id;
    courseTitle = course.title;
    buyerEnrolledAtRecord =
      buyerEnrolledAtRecord ||
      Boolean(course.learners?.some((l) => l.toLowerCase() === buyerEmail));
  }

  const currency = (params.currency || "AUD").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new CreditError("Use a 3-letter currency code such as AUD or USD.");
  }

  const amountCents = Math.round(Number(params.amountCents));
  if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > 100_000_000) {
    throw new CreditError("Enter a positive monetary amount.");
  }

  const fxTable = getEffectiveFxRates(db);
  let fxRateToAud = 1;
  if (currency !== "AUD") {
    const provided =
      params.fxRateToAud !== undefined && params.fxRateToAud !== null
        ? Number(params.fxRateToAud)
        : fxTable[currency]?.rateToAud;
    if (!Number.isFinite(provided) || (provided ?? 0) <= 0 || (provided ?? 0) > 100_000) {
      throw new CreditError(
        `Provide a valid AUD exchange rate for ${currency}.`,
      );
    }
    fxRateToAud = Number(provided!.toFixed(6));
  }

  const audCents = computeAudCentsFromAmount(amountCents, currency, fxRateToAud);
  if (audCents <= 0) {
    throw new CreditError(
      "Converted AUD amount must be at least AU$0.01 (0.01 University credits).",
    );
  }

  const { platformSharePercent } = getSystemSettings(db);
  const { platformShareCents, sellerShareCents } = computeRevenueSplit(
    audCents,
    platformSharePercent,
  );

  const receiptUrl = sanitizeReceiptUrl(params.receiptUrl);
  const receiptNote = (params.receiptNote || "").trim().slice(0, 500) || undefined;
  const now = new Date().toISOString();

  const tx: MonetaryTransaction = {
    id: `mtx-${crypto.randomUUID().slice(0, 12)}`,
    universityId: uni.id,
    universityName: uni.name,
    ...(courseId ? { courseId, courseTitle } : {}),
    sellerEmail,
    sellerName: uni.ownerName || displayNameForEmail(db, sellerEmail),
    buyerEmail,
    buyerName: displayNameForEmail(db, buyerEmail),
    provider: params.provider,
    externalReference,
    normalizedReferenceKey,
    currency,
    amountCents,
    fxRateToAud,
    audCents,
    platformSharePercent,
    platformShareCents,
    creditsCents: sellerShareCents, // Remaining share after platform fee (AU$1 = 1 credit)
    buyerEnrolledAtRecord,
    ...(receiptNote ? { receiptNote } : {}),
    ...(receiptUrl ? { receiptUrl } : {}),
    initiatedBy,
    initiatedByEmail: actor,
    ...(initiatedBy === "seller"
      ? { sellerConfirmedAt: now, sellerConfirmedBy: actor }
      : { buyerConfirmedAt: now, buyerConfirmedBy: actor }),
    status: initiatedBy === "seller" ? "pending-buyer" : "pending-seller",
    createdAt: now,
    updatedAt: now,
  };

  db.monetaryTransactions!.push(tx);
  return tx;
}

export function confirmMonetaryTransaction(
  db: Database,
  params: {
    txId: string;
    actorEmail: string;
    enrolBuyerInCourse?: boolean;
  },
): { transaction: MonetaryTransaction; ledgerEntry: CreditLedgerEntry } {
  ensureCreditStores(db);
  const actor = normEmail(params.actorEmail);
  if (!actor) throw new CreditError("Sign in first.", 401);

  const tx = (db.monetaryTransactions ?? []).find((t) => t.id === params.txId);
  if (!tx) {
    throw new CreditError("Monetary transaction not found.", 404);
  }
  if (tx.status === "verified") {
    throw new CreditError("This monetary transaction is already verified.", 409);
  }
  if (tx.status === "cancelled" || tx.status === "disputed") {
    throw new CreditError(
      `Cannot confirm a transaction with status "${tx.status}".`,
      400,
    );
  }

  const uni = db.universities.find((u) => u.id === tx.universityId);
  const isSellerActor =
    actor === normEmail(tx.sellerEmail) ||
    Boolean(uni && canEditUniversity(uni, actor));
  const isBuyerActor = actor === normEmail(tx.buyerEmail);

  const now = new Date().toISOString();
  if (tx.status === "pending-buyer") {
    if (!isBuyerActor) {
      throw new CreditError(
        "Only the buyer can confirm this payment transaction.",
        403,
      );
    }
    tx.buyerConfirmedAt = now;
    tx.buyerConfirmedBy = actor;
  } else if (tx.status === "pending-seller") {
    if (!isSellerActor) {
      throw new CreditError(
        "Only the seller university can confirm receipt of this payment.",
        403,
      );
    }
    tx.sellerConfirmedAt = now;
    tx.sellerConfirmedBy = actor;
  }

  if (!tx.sellerConfirmedAt || !tx.buyerConfirmedAt) {
    throw new CreditError(
      "Both seller and buyer confirmation are required before credits are recognised.",
      400,
    );
  }

  // Ensure another transaction did not verify the same reference in the meantime
  const dupVerified = (db.monetaryTransactions ?? []).some(
    (other) =>
      other.id !== tx.id &&
      other.normalizedReferenceKey === tx.normalizedReferenceKey &&
      other.status === "verified",
  );
  if (dupVerified) {
    throw new CreditError(
      "Another verified transaction already uses this external reference.",
      409,
    );
  }

  // Optionally enrol the buyer in the paid course when confirmed
  if (params.enrolBuyerInCourse && uni && tx.courseId) {
    const course = uni.courses.find((c) => c.id === tx.courseId);
    if (course) {
      course.learners ??= [];
      if (!course.learners.some((l) => l.toLowerCase() === tx.buyerEmail)) {
        course.learners.push(tx.buyerEmail);
      }
      tx.buyerEnrolledAtRecord = true;
    }
  }

  const ledgerEntry: CreditLedgerEntry = {
    id: `crd-${crypto.randomUUID().slice(0, 12)}`,
    userEmail: normEmail(tx.sellerEmail),
    kind: "monetary",
    deltaCents: tx.creditsCents,
    universityId: tx.universityId,
    universityName: tx.universityName,
    ...(tx.courseId ? { courseId: tx.courseId, courseTitle: tx.courseTitle } : {}),
    counterpartyEmail: tx.buyerEmail,
    counterpartyName: tx.buyerName,
    monetaryTxId: tx.id,
    externalProvider: tx.provider,
    externalReference: tx.externalReference,
    note: tx.receiptNote,
    createdBy: actor,
    createdAt: now,
  };

  tx.status = "verified";
  tx.verifiedAt = now;
  tx.updatedAt = now;
  tx.ledgerEntryId = ledgerEntry.id;

  db.creditLedger!.push(ledgerEntry);
  return { transaction: tx, ledgerEntry };
}

export function disputeOrCancelMonetaryTransaction(
  db: Database,
  params: {
    txId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    action: "dispute" | "cancel";
    reason?: string;
  },
): MonetaryTransaction {
  ensureCreditStores(db);
  const actor = normEmail(params.actorEmail);
  if (!actor) throw new CreditError("Sign in first.", 401);

  const tx = (db.monetaryTransactions ?? []).find((t) => t.id === params.txId);
  if (!tx) {
    throw new CreditError("Monetary transaction not found.", 404);
  }
  if (tx.status === "verified") {
    throw new CreditError(
      "Verified monetary transactions are permanently recorded in the credit ledger and cannot be cancelled.",
      400,
    );
  }

  const uni = db.universities.find((u) => u.id === tx.universityId);
  const isSellerActor =
    actor === normEmail(tx.sellerEmail) ||
    Boolean(uni && canEditUniversity(uni, actor));
  const isBuyerActor = actor === normEmail(tx.buyerEmail);

  if (!isSellerActor && !isBuyerActor && !params.actorIsAdmin) {
    throw new CreditError("You do not have access to this transaction.", 403);
  }

  const now = new Date().toISOString();
  if (params.action === "cancel") {
    const canCancel =
      params.actorIsAdmin ||
      actor === normEmail(tx.initiatedByEmail) ||
      (tx.initiatedBy === "seller" && isSellerActor);
    if (!canCancel) {
      throw new CreditError(
        "Only the party who recorded the transaction can cancel it. Use dispute to contest it.",
        403,
      );
    }
    tx.status = "cancelled";
    tx.cancelledBy = actor;
    tx.cancelledAt = now;
    tx.updatedAt = now;
    return tx;
  }

  const reason = (params.reason || "").trim().slice(0, 400);
  if (reason.length < 3) {
    throw new CreditError("Please include a short reason for the dispute.");
  }
  tx.status = "disputed";
  tx.disputeReason = reason;
  tx.disputedBy = actor;
  tx.disputedAt = now;
  tx.updatedAt = now;
  return tx;
}

export function listMonetaryTransactionsForUser(
  db: Database,
  email: string,
  options?: { universityId?: string; isAdmin?: boolean },
): MonetaryTransaction[] {
  ensureCreditStores(db);
  const norm = normEmail(email);
  return (db.monetaryTransactions ?? [])
    .filter((tx) => {
      if (options?.universityId && tx.universityId !== options.universityId) {
        return false;
      }
      if (options?.isAdmin) return true;
      if (normEmail(tx.sellerEmail) === norm || normEmail(tx.buyerEmail) === norm) {
        return true;
      }
      const uni = db.universities.find((u) => u.id === tx.universityId);
      return Boolean(uni && canEditUniversity(uni, norm));
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createSwapOffer(
  db: Database,
  params: {
    adminEmail: string;
    title: string;
    description: string;
    category: CreditSwapCategory;
    creditsRequiredCents: number;
    variableAmount?: boolean;
    payoutDescription?: string;
    active?: boolean;
  },
): CreditSwapOffer {
  ensureCreditStores(db);
  const title = (params.title || "").trim();
  if (title.length < 2 || title.length > 140) {
    throw new CreditError("Enter an offer title (2 to 140 characters).");
  }
  const description = (params.description || "").trim().slice(0, 800);
  if (!VALID_SWAP_CATEGORIES.includes(params.category)) {
    throw new CreditError("Choose a valid swap category.");
  }
  const creditsRequiredCents = Math.round(Number(params.creditsRequiredCents));
  if (
    !Number.isInteger(creditsRequiredCents) ||
    creditsRequiredCents < 100 ||
    creditsRequiredCents > 100_000_000
  ) {
    throw new CreditError("Enter at least 1 University credit (100 credit-cents).");
  }

  const now = new Date().toISOString();
  const offer: CreditSwapOffer = {
    id: `swo-${crypto.randomUUID().slice(0, 10)}`,
    title,
    description,
    category: normalizeSwapCategory(params.category),
    creditsRequiredCents,
    variableAmount: Boolean(params.variableAmount),
    payoutDescription: (params.payoutDescription || "").trim().slice(0, 240) || undefined,
    active: params.active !== false,
    createdBy: normEmail(params.adminEmail),
    createdAt: now,
    updatedAt: now,
  };
  db.creditSwapOffers!.push(offer);
  return offer;
}

export function updateSwapOffer(
  db: Database,
  params: {
    offerId: string;
    active?: boolean;
    title?: string;
    description?: string;
    creditsRequiredCents?: number;
    variableAmount?: boolean;
    payoutDescription?: string;
  },
): CreditSwapOffer {
  ensureCreditStores(db);
  const offer = (db.creditSwapOffers ?? []).find((o) => o.id === params.offerId);
  if (!offer) {
    throw new CreditError("Swap offer not found.", 404);
  }
  if (params.title !== undefined) {
    const title = params.title.trim();
    if (title.length < 2 || title.length > 140) {
      throw new CreditError("Enter an offer title (2 to 140 characters).");
    }
    offer.title = title;
  }
  if (params.description !== undefined) {
    offer.description = params.description.trim().slice(0, 800);
  }
  if (params.creditsRequiredCents !== undefined) {
    const cents = Math.round(Number(params.creditsRequiredCents));
    if (!Number.isInteger(cents) || cents < 100 || cents > 100_000_000) {
      throw new CreditError("Enter at least 1 University credit.");
    }
    offer.creditsRequiredCents = cents;
  }
  if (params.variableAmount !== undefined) {
    offer.variableAmount = Boolean(params.variableAmount);
  }
  if (params.payoutDescription !== undefined) {
    offer.payoutDescription =
      params.payoutDescription.trim().slice(0, 240) || undefined;
  }
  if (params.active !== undefined) {
    offer.active = Boolean(params.active);
  }
  offer.updatedAt = new Date().toISOString();
  return offer;
}

export function requestCreditSwap(
  db: Database,
  params: {
    userEmail: string;
    offerId: string;
    creditsCents?: number;
    payoutDetails?: string;
    universityId?: string;
  },
): CreditSwapRequest {
  ensureCreditStores(db);
  const userEmail = normEmail(params.userEmail);
  if (!userEmail) throw new CreditError("Sign in first.", 401);

  const offer = (db.creditSwapOffers ?? []).find((o) => o.id === params.offerId);
  if (!offer || !offer.active) {
    throw new CreditError("This swap offer is no longer active.", 404);
  }
  const offerPassKind = passKindForSwapCategory(offer.category);
  if (offerPassKind && isStudentPinIdentifier(userEmail)) {
    throw new CreditError(
      "Student ID and PIN accounts cannot hold passes.",
      403,
    );
  }

  let targetUniversity: University | undefined;
  if (offerPassKind === "branding") {
    const uniId = (params.universityId ?? "").trim();
    if (!uniId) {
      throw new CreditError(
        "Choose the university that should receive this Branding Pass.",
        400,
      );
    }
    const authz = canBuyUniversityPass(db, uniId, userEmail);
    if (!authz.allowed || !authz.university) {
      throw new CreditError(
        authz.error || "You cannot request a Branding Pass for that university.",
        authz.status,
      );
    }
    targetUniversity = authz.university;
  }

  let creditsCents = offer.creditsRequiredCents;
  if (offer.variableAmount && params.creditsCents !== undefined) {
    creditsCents = Math.round(Number(params.creditsCents));
    if (
      !Number.isInteger(creditsCents) ||
      creditsCents < offer.creditsRequiredCents
    ) {
      throw new CreditError(
        `Enter at least ${(offer.creditsRequiredCents / 100).toFixed(2)} University credits for this swap.`,
      );
    }
  } else if (!offer.variableAmount && params.creditsCents !== undefined) {
    const requested = Math.round(Number(params.creditsCents));
    if (requested !== offer.creditsRequiredCents) {
      throw new CreditError("This offer requires a fixed credit amount.");
    }
  }

  const summary = getUserCreditSummary(db, userEmail);
  if (creditsCents > summary.availableCents) {
    throw new CreditError(
      `Insufficient available University credits (available: ${(summary.availableCents / 100).toFixed(2)}).`,
      400,
    );
  }

  const now = new Date().toISOString();
  const req: CreditSwapRequest = {
    id: `swr-${crypto.randomUUID().slice(0, 10)}`,
    offerId: offer.id,
    offerTitle: offer.title,
    category: offer.category,
    userEmail,
    userName: displayNameForEmail(db, userEmail),
    creditsCents,
    audEquivalentCents: creditsCents,
    payoutDetails: (params.payoutDetails || "").trim().slice(0, 400) || undefined,
    ...(targetUniversity
      ? {
          universityId: targetUniversity.id,
          universityName: targetUniversity.name,
        }
      : {}),
    status: "requested",
    initiatedBy: "user",
    createdAt: now,
    updatedAt: now,
  };
  db.creditSwapRequests!.push(req);
  return req;
}

export function cancelCreditSwapRequest(
  db: Database,
  params: { swapId: string; actorEmail: string; actorIsAdmin?: boolean },
): CreditSwapRequest {
  ensureCreditStores(db);
  const actor = normEmail(params.actorEmail);
  const req = (db.creditSwapRequests ?? []).find((r) => r.id === params.swapId);
  if (!req) throw new CreditError("Swap request not found.", 404);
  if (req.status !== "requested") {
    throw new CreditError("Only open swap requests can be cancelled.", 400);
  }
  if (!params.actorIsAdmin && normEmail(req.userEmail) !== actor) {
    throw new CreditError("You can only cancel your own swap requests.", 403);
  }
  req.status = "cancelled";
  req.updatedAt = new Date().toISOString();
  return req;
}

export function settleCreditSwapRequest(
  db: Database,
  params: {
    swapId: string;
    adminEmail: string;
    settlementReference?: string;
    adminNote?: string;
    activatePass?: AnyPassKind | null;
    passPlan?: PaidPassPlan;
    universityId?: string;
    activatePublisherPass?: boolean;
    activateVoicePass?: boolean;
    activateCertificatesPass?: boolean;
    activateBuilderPass?: boolean;
    activateBrandingPass?: boolean;
  },
): { swapRequest: CreditSwapRequest; ledgerEntry: CreditLedgerEntry } {
  ensureCreditStores(db);
  const admin = normEmail(params.adminEmail);
  const req = (db.creditSwapRequests ?? []).find((r) => r.id === params.swapId);
  if (!req) throw new CreditError("Swap request not found.", 404);
  if (req.status !== "requested") {
    throw new CreditError(
      `Cannot settle a swap request with status "${req.status}".`,
      400,
    );
  }

  const summary = getUserCreditSummary(db, req.userEmail);
  if (req.creditsCents > summary.balanceCents) {
    throw new CreditError(
      "User no longer has enough University credits to settle this swap.",
      400,
    );
  }

  const categoryPass = passKindForSwapCategory(req.category);
  const passesToGrant = new Set<PassKind>();
  let shouldGrantBranding = false;
  if (params.activatePass === "branding") {
    shouldGrantBranding = true;
  } else if (params.activatePass) {
    passesToGrant.add(params.activatePass);
  } else if (params.activatePass !== null) {
    if (
      params.activatePublisherPass ||
      (params.activatePublisherPass !== false && categoryPass === "publishing")
    ) {
      passesToGrant.add("publishing");
    }
    if (
      params.activateVoicePass ||
      (params.activateVoicePass !== false && categoryPass === "voice")
    ) {
      passesToGrant.add("voice");
    }
    if (
      params.activateCertificatesPass ||
      (params.activateCertificatesPass !== false &&
        categoryPass === "certificates")
    ) {
      passesToGrant.add("certificates");
    }
    if (
      params.activateBuilderPass ||
      (params.activateBuilderPass !== false && categoryPass === "builder")
    ) {
      passesToGrant.add("builder");
    }
    if (
      params.activateBrandingPass ||
      (params.activateBrandingPass !== false && categoryPass === "branding")
    ) {
      shouldGrantBranding = true;
    }
  }

  if (
    (passesToGrant.size > 0 || shouldGrantBranding) &&
    isStudentPinIdentifier(req.userEmail)
  ) {
    throw new CreditError(
      "Student ID and PIN accounts cannot hold passes.",
      400,
    );
  }

  let brandingUni: University | undefined;
  if (shouldGrantBranding) {
    const targetUniId = (params.universityId ?? req.universityId ?? "").trim();
    if (!targetUniId) {
      throw new CreditError(
        "Choose a university to receive this Branding Pass.",
        400,
      );
    }
    brandingUni = db.universities.find((u) => u.id === targetUniId);
    if (!brandingUni) {
      throw new CreditError("Target university not found.", 404);
    }
  }

  const now = new Date().toISOString();
  const settlementReference =
    (params.settlementReference || "").trim().slice(0, 160) || undefined;
  const adminNote = (params.adminNote || "").trim().slice(0, 400) || undefined;

  const ledgerEntry: CreditLedgerEntry = {
    id: `crd-${crypto.randomUUID().slice(0, 12)}`,
    userEmail: normEmail(req.userEmail),
    kind: "swap",
    deltaCents: -req.creditsCents,
    ...(brandingUni
      ? { universityId: brandingUni.id, universityName: brandingUni.name }
      : {}),
    counterpartyEmail: admin,
    counterpartyName: "Platform owner",
    swapRequestId: req.id,
    ...(settlementReference ? { externalReference: settlementReference } : {}),
    note: adminNote || req.offerTitle,
    createdBy: admin,
    createdAt: now,
  };

  req.status = "settled";
  req.settlementReference = settlementReference;
  req.adminNote = adminNote;
  req.settledBy = admin;
  req.settledAt = now;
  req.updatedAt = now;
  req.ledgerEntryId = ledgerEntry.id;
  if (brandingUni) {
    req.universityId = brandingUni.id;
    req.universityName = brandingUni.name;
  }

  const plan: PaidPassPlan = params.passPlan === "annual" ? "annual" : "monthly";
  for (const kind of passesToGrant) {
    grantPass(db, req.userEmail, {
      kind,
      plan,
      name: req.userName,
      paidAt: now,
      paymentRef: settlementReference || `credit-swap:${req.id}`,
    });
  }
  if (shouldGrantBranding && brandingUni) {
    grantUniversityPass(db, brandingUni.id, {
      kind: "branding",
      plan,
      boughtBy: req.userEmail,
      paidAt: now,
      paymentRef: settlementReference || `credit-swap:${req.id}`,
    });
  }

  db.creditLedger!.push(ledgerEntry);
  return { swapRequest: req, ledgerEntry };
}

export function rejectCreditSwapRequest(
  db: Database,
  params: { swapId: string; adminEmail: string; adminNote?: string },
): CreditSwapRequest {
  ensureCreditStores(db);
  const req = (db.creditSwapRequests ?? []).find((r) => r.id === params.swapId);
  if (!req) throw new CreditError("Swap request not found.", 404);
  if (req.status !== "requested") {
    throw new CreditError("Only open swap requests can be rejected.", 400);
  }
  const now = new Date().toISOString();
  req.status = "rejected";
  req.adminNote = (params.adminNote || "").trim().slice(0, 400) || undefined;
  req.settledBy = normEmail(params.adminEmail);
  req.settledAt = now;
  req.updatedAt = now;
  return req;
}

export function executeDirectAdminSwap(
  db: Database,
  params: {
    adminEmail: string;
    userEmail: string;
    creditsCents: number;
    category: CreditSwapCategory;
    offerTitle: string;
    settlementReference?: string;
    adminNote?: string;
    activatePass?: AnyPassKind | null;
    passPlan?: PaidPassPlan;
    universityId?: string;
    activatePublisherPass?: boolean;
    activateVoicePass?: boolean;
    activateCertificatesPass?: boolean;
    activateBuilderPass?: boolean;
    activateBrandingPass?: boolean;
  },
): { swapRequest: CreditSwapRequest; ledgerEntry: CreditLedgerEntry } {
  ensureCreditStores(db);
  const admin = normEmail(params.adminEmail);
  const userEmail = normEmail(params.userEmail);
  if (!userEmail || !isValidUserIdentifier(userEmail)) {
    throw new CreditError("Enter a valid user email address.");
  }
  if (!VALID_SWAP_CATEGORIES.includes(params.category)) {
    throw new CreditError("Choose a valid swap category.");
  }
  const normalizedCategory = normalizeSwapCategory(params.category);
  const title = (params.offerTitle || "").trim().slice(0, 140);
  if (title.length < 2) {
    throw new CreditError("Enter a short description of what is being swapped.");
  }
  const creditsCents = Math.round(Number(params.creditsCents));
  if (!Number.isInteger(creditsCents) || creditsCents <= 0) {
    throw new CreditError("Enter a positive amount of University credits to swap.");
  }

  const summary = getUserCreditSummary(db, userEmail);
  if (creditsCents > summary.availableCents) {
    throw new CreditError(
      `User only has ${(summary.availableCents / 100).toFixed(2)} available University credits.`,
      400,
    );
  }

  const categoryPass = passKindForSwapCategory(normalizedCategory);
  const passesToGrant = new Set<PassKind>();
  let shouldGrantBranding = false;
  if (params.activatePass === "branding") {
    shouldGrantBranding = true;
  } else if (params.activatePass) {
    passesToGrant.add(params.activatePass);
  } else if (params.activatePass !== null) {
    if (
      params.activatePublisherPass ||
      (params.activatePublisherPass !== false && categoryPass === "publishing")
    ) {
      passesToGrant.add("publishing");
    }
    if (
      params.activateVoicePass ||
      (params.activateVoicePass !== false && categoryPass === "voice")
    ) {
      passesToGrant.add("voice");
    }
    if (
      params.activateCertificatesPass ||
      (params.activateCertificatesPass !== false &&
        categoryPass === "certificates")
    ) {
      passesToGrant.add("certificates");
    }
    if (
      params.activateBuilderPass ||
      (params.activateBuilderPass !== false && categoryPass === "builder")
    ) {
      passesToGrant.add("builder");
    }
    if (
      params.activateBrandingPass ||
      (params.activateBrandingPass !== false && categoryPass === "branding")
    ) {
      shouldGrantBranding = true;
    }
  }

  if (
    (passesToGrant.size > 0 || shouldGrantBranding) &&
    isStudentPinIdentifier(userEmail)
  ) {
    throw new CreditError(
      "Student ID and PIN accounts cannot hold passes.",
      400,
    );
  }

  let brandingUni: University | undefined;
  if (shouldGrantBranding) {
    const targetUniId = (params.universityId ?? "").trim();
    if (!targetUniId) {
      throw new CreditError(
        "Choose a university to receive this Branding Pass.",
        400,
      );
    }
    brandingUni = db.universities.find((u) => u.id === targetUniId);
    if (!brandingUni) {
      throw new CreditError("Target university not found.", 404);
    }
  }

  const now = new Date().toISOString();
  const settlementReference =
    (params.settlementReference || "").trim().slice(0, 160) || undefined;
  const adminNote = (params.adminNote || "").trim().slice(0, 400) || undefined;

  const swapId = `swr-${crypto.randomUUID().slice(0, 10)}`;
  const ledgerEntry: CreditLedgerEntry = {
    id: `crd-${crypto.randomUUID().slice(0, 12)}`,
    userEmail,
    kind: "swap",
    deltaCents: -creditsCents,
    ...(brandingUni
      ? { universityId: brandingUni.id, universityName: brandingUni.name }
      : {}),
    counterpartyEmail: admin,
    counterpartyName: "Platform owner",
    swapRequestId: swapId,
    ...(settlementReference ? { externalReference: settlementReference } : {}),
    note: adminNote || title,
    createdBy: admin,
    createdAt: now,
  };

  const swapRequest: CreditSwapRequest = {
    id: swapId,
    offerTitle: title,
    category: normalizedCategory,
    userEmail,
    userName: displayNameForEmail(db, userEmail),
    creditsCents,
    audEquivalentCents: creditsCents,
    ...(brandingUni
      ? { universityId: brandingUni.id, universityName: brandingUni.name }
      : {}),
    status: "settled",
    settlementReference,
    adminNote,
    initiatedBy: "admin",
    settledBy: admin,
    settledAt: now,
    ledgerEntryId: ledgerEntry.id,
    createdAt: now,
    updatedAt: now,
  };

  const plan: PaidPassPlan = params.passPlan === "annual" ? "annual" : "monthly";
  for (const kind of passesToGrant) {
    grantPass(db, userEmail, {
      kind,
      plan,
      name: swapRequest.userName,
      paidAt: now,
      paymentRef: settlementReference || `credit-swap:${swapRequest.id}`,
    });
  }
  if (shouldGrantBranding && brandingUni) {
    grantUniversityPass(db, brandingUni.id, {
      kind: "branding",
      plan,
      boughtBy: userEmail,
      paidAt: now,
      paymentRef: settlementReference || `credit-swap:${swapRequest.id}`,
    });
  }

  db.creditSwapRequests!.push(swapRequest);
  db.creditLedger!.push(ledgerEntry);
  return { swapRequest, ledgerEntry };
}

export function listAllUserCreditSummaries(db: Database): UserCreditSummary[] {
  ensureCreditStores(db);
  const emails = new Set<string>();
  for (const email of Object.keys(db.accounts ?? {})) {
    emails.add(normEmail(email));
  }
  for (const entry of db.creditLedger ?? []) {
    emails.add(normEmail(entry.userEmail));
  }
  for (const tx of db.monetaryTransactions ?? []) {
    emails.add(normEmail(tx.sellerEmail));
    emails.add(normEmail(tx.buyerEmail));
  }
  for (const req of db.creditSwapRequests ?? []) {
    emails.add(normEmail(req.userEmail));
  }

  return Array.from(emails)
    .filter(Boolean)
    .map((email) => getUserCreditSummary(db, email))
    .sort((a, b) => {
      if (b.balanceCents !== a.balanceCents) {
        return b.balanceCents - a.balanceCents;
      }
      return a.name.localeCompare(b.name);
    });
}
