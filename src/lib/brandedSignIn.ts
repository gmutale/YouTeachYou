import type {
  BrandFontId,
  Database,
  UniversityFooterLink,
} from "./types.ts";
import { universityView } from "./universities.ts";
import { canPublishUniversity, hasUniversityPass } from "./vetting.ts";

export interface BrandedSignInUniversity {
  id: string;
  name: string;
  motto?: string;
  logoUrl?: string;
  iconUrl?: string;
  brandPrimary?: string;
  brandAccent?: string;
  brandFont?: BrandFontId;
  footerText?: string;
  footerLinks?: UniversityFooterLink[];
}

/**
 * Extracts a university ID from a safe `next` path such as `/university?id=abc`
 * or `/university/abc/courses/...`.
 */
export function extractUniversityIdFromNext(
  next?: string,
): string | undefined {
  if (!next || typeof next !== "string") return undefined;
  const trimmed = next.trim();
  const queryMatch = trimmed.match(/^\/university\?(?:[^#]*&)?id=([a-zA-Z0-9-]+)/);
  if (queryMatch?.[1]) return queryMatch[1];
  const pathMatch = trimmed.match(/^\/university\/([a-zA-Z0-9-]+)(?:\/|$)/);
  if (pathMatch?.[1]) return pathMatch[1];
  return undefined;
}

/**
 * Resolves university branding for the student sign-in page strictly on the server.
 * - Requires an active Branding Pass for that university.
 * - Requires the university to either be publicly visible OR have student accounts
 *   configured (so private/invite-only schools with student ID & PIN logins can
 *   brand their student sign-in link without leaking unrelated private drafts).
 */
export function getBrandedSignInUniversity(
  db: Database,
  universityId: string | undefined,
  now: Date | number = Date.now(),
): BrandedSignInUniversity | null {
  const id = (universityId ?? "").trim();
  if (!id) return null;

  const uni = (db.universities ?? []).find((u) => u.id === id);
  if (!uni) return null;

  if (!hasUniversityPass(db, uni.id, "branding", now)) {
    return null;
  }

  const ownerApproved = canPublishUniversity(db, uni.ownerEmail, now);
  const publicView = universityView(uni, "", ownerApproved, now, {
    brandingActive: true,
  });
  const hasStudents = Object.values(db.students ?? {}).some(
    (s) => s.universityId === uni.id,
  );

  if (!publicView && !hasStudents) {
    return null;
  }

  return {
    id: uni.id,
    name: uni.name,
    ...(uni.motto ? { motto: uni.motto } : {}),
    ...(uni.logoUrl ? { logoUrl: uni.logoUrl } : {}),
    ...(uni.iconUrl ? { iconUrl: uni.iconUrl } : {}),
    ...(uni.brandPrimary ? { brandPrimary: uni.brandPrimary } : {}),
    ...(uni.brandAccent ? { brandAccent: uni.brandAccent } : {}),
    ...(uni.brandFont ? { brandFont: uni.brandFont } : {}),
    ...(uni.footerText ? { footerText: uni.footerText } : {}),
    ...(uni.footerLinks && uni.footerLinks.length > 0
      ? { footerLinks: uni.footerLinks }
      : {}),
  };
}
