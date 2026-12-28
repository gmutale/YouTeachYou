import { studentIdentifier } from "./students.ts";
import type {
  Database,
  Portfolio,
  PortfolioItem,
  StudentAccount,
  University,
  UploadRecord,
} from "./types.ts";

/**
 * Lightweight portfolio access helpers shared by `uploads.ts` and `portfolios.ts`
 * with zero circular dependencies.
 */

function extractFilenameFromUrl(url: string | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/api/uploads/")) return null;
  const withoutPrefix = trimmed.slice("/api/uploads/".length);
  const raw = withoutPrefix.split(/[?#]/)[0] ?? "";
  if (!raw || raw.includes("/")) return null;
  try {
    const decoded = decodeURIComponent(raw);
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\")
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function findUniversityStudentAccount(
  db: Database,
  learnerIdent: string,
): StudentAccount | null {
  const norm = learnerIdent.trim().toLowerCase();
  if (!norm) return null;
  return (
    Object.values(db.students ?? {}).find(
      (s) => studentIdentifier(s) === norm,
    ) ?? null
  );
}

export function getStudentUniversity(
  db: Database,
  student: StudentAccount | null,
): University | null {
  if (!student) return null;
  return db.universities.find((u) => u.id === student.universityId) ?? null;
}

/**
 * For student accounts created by a university, public portfolios are allowed
 * ONLY while that university has `allowStudentPublicPortfolios` turned on.
 * Turning it off hides every such public portfolio immediately.
 */
export function canStudentPortfolioBePublic(
  db: Database,
  ownerEmail: string,
): boolean {
  const student = findUniversityStudentAccount(db, ownerEmail);
  if (!student) return true;
  const uni = getStudentUniversity(db, student);
  return Boolean(uni?.allowStudentPublicPortfolios);
}

export function isPortfolioEffectivelyPublic(
  db: Database,
  portfolio: Portfolio | undefined | null,
): boolean {
  if (!portfolio) return false;
  if (!portfolio.isPublic || !portfolio.shareToken) return false;
  return canStudentPortfolioBePublic(db, portfolio.ownerEmail);
}

/**
 * Public portfolios are never indexed by search engines unless the learner
 * explicitly opts in — and NEVER for university-made student accounts.
 */
export function effectiveAllowSearchIndexing(
  db: Database,
  portfolio: Portfolio | undefined | null,
): boolean {
  if (!portfolio) return false;
  if (findUniversityStudentAccount(db, portfolio.ownerEmail)) {
    return false;
  }
  return Boolean(
    portfolio.allowSearchIndexing && isPortfolioEffectivelyPublic(db, portfolio),
  );
}

export function isMemberOfUniversity(
  db: Database,
  uni: University,
  ident: string,
): boolean {
  const norm = ident.trim().toLowerCase();
  if (!norm) return false;
  if (uni.ownerEmail.toLowerCase() === norm) return true;
  if (uni.collaborators.some((c) => c.toLowerCase() === norm)) return true;
  if ((uni.learners ?? []).some((l) => l.toLowerCase() === norm)) return true;
  if (
    uni.courses.some((c) =>
      (c.learners ?? []).some((l) => l.toLowerCase() === norm),
    )
  ) {
    return true;
  }
  const student = findUniversityStudentAccount(db, norm);
  return Boolean(student && student.universityId === uni.id);
}

/**
 * Returns true if `viewerEmail` is a signed-in member of a university where
 * `portfolio` is shared inside the university.
 * For university-made student accounts, university sharing is strictly scoped
 * to their own university (`student.universityId`).
 */
export function canViewPortfolioInsideUniversity(
  db: Database,
  portfolio: Portfolio,
  viewerEmail: string,
  universityId?: string,
): boolean {
  const viewer = viewerEmail.trim().toLowerCase();
  if (!viewer || !portfolio.shareInUniversity) return false;

  const owner = portfolio.ownerEmail.trim().toLowerCase();
  const student = findUniversityStudentAccount(db, owner);
  if (student) {
    if (universityId && student.universityId !== universityId) return false;
    const uni = getStudentUniversity(db, student);
    if (!uni) return false;
    return isMemberOfUniversity(db, uni, viewer);
  }

  const candidateUnis = universityId
    ? db.universities.filter((u) => u.id === universityId)
    : db.universities;

  return candidateUnis.some(
    (uni) =>
      isMemberOfUniversity(db, uni, owner) &&
      isMemberOfUniversity(db, uni, viewer),
  );
}

function itemReferencesUpload(
  db: Database,
  ownerEmail: string,
  item: PortfolioItem,
  targetNames: Set<string>,
): boolean {
  const normOwner = ownerEmail.trim().toLowerCase();

  if (item.kind === "project") {
    const fn = extractFilenameFromUrl(item.fileUrl);
    return Boolean(fn && targetNames.has(fn));
  }

  if (item.kind === "submission" && item.sourceId) {
    const sub = (db.submissions ?? []).find(
      (s) =>
        s.id === item.sourceId &&
        s.learnerEmail.trim().toLowerCase() === normOwner,
    );
    const fn = extractFilenameFromUrl(sub?.attachmentUrl);
    return Boolean(fn && targetNames.has(fn));
  }

  if (item.kind === "teachback" && item.sourceId) {
    const tb = (db.teachBacks ?? []).find(
      (t) =>
        t.id === item.sourceId &&
        t.authorEmail.trim().toLowerCase() === normOwner,
    );
    if (!tb || tb.status === "hidden" || tb.status === "removed") {
      return false;
    }
    if (
      (tb.photos ?? []).some((p) => {
        const fn = extractFilenameFromUrl(p.fileUrl);
        return Boolean(fn && targetNames.has(fn));
      })
    ) {
      return true;
    }
    const audioFn = extractFilenameFromUrl(tb.audio?.fileUrl);
    return Boolean(audioFn && targetNames.has(audioFn));
  }

  return false;
}

/**
 * Checks whether an upload (`portfolio`, `submission`, or `teachback` scope) is
 * currently accessible because it is referenced by a visible item on its owner's
 * portfolio (either via an active public portfolio or via university-internal
 * sharing).
 *
 * When `portfolioToken` is provided (for example `?portfolio=<token>` from
 * `/p/[token]`), it MUST match the portfolio's active `shareToken` so revoked or
 * rotated tokens immediately lose access.
 */
export function canAccessUploadViaPortfolio(
  db: Database,
  record: UploadRecord,
  viewerEmail: string,
  options?: { portfolioToken?: string },
): boolean {
  if (
    record.scope !== "portfolio" &&
    record.scope !== "submission" &&
    record.scope !== "teachback"
  ) {
    return false;
  }

  const ownerKey = record.ownerEmail.trim().toLowerCase();
  const portfolio = db.portfolios?.[ownerKey];
  if (!portfolio) return false;

  const targetNames = new Set<string>([record.filename]);
  if (record.originalFilename) targetNames.add(record.originalFilename);

  const matchingPublicItems = (portfolio.items ?? []).filter(
    (item) =>
      item.isPublic &&
      itemReferencesUpload(db, ownerKey, item, targetNames),
  );
  if (matchingPublicItems.length === 0) return false;

  // 1. Public access check (must be effectively public + active shareToken)
  if (isPortfolioEffectivelyPublic(db, portfolio)) {
    const providedToken = options?.portfolioToken?.trim();
    if (!providedToken || providedToken === portfolio.shareToken) {
      return true;
    }
  }

  // 2. Signed-in university-internal access check (never grants access on a bad explicit token)
  const viewer = viewerEmail.trim().toLowerCase();
  if (viewer && !options?.portfolioToken) {
    if (canViewPortfolioInsideUniversity(db, portfolio, viewer)) {
      return true;
    }
  }

  return false;
}
