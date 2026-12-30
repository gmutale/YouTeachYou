import crypto from "node:crypto";
import {
  checkRateLimit,
  getTrustedClientIp,
  type HeaderSource,
} from "./rateLimit.ts";
import {
  hasMutualProgressConsent,
  studentIdentifier,
} from "./students.ts";
import { getCreditedTeachBacksForCertificate } from "./teachBacks.ts";
import type {
  Certificate,
  CertificatePublicFields,
  CreditedTeachBackRef,
  Database,
} from "./types.ts";
import { universityView } from "./universities.ts";
import {
  canIssueCertificates,
  canPublishUniversity,
  getPassStatus,
  hasUniversityPass,
} from "./vetting.ts";

export const DEFAULT_CERT_VERIFY_RATE_LIMIT_MAX = 30;
export const DEFAULT_CERT_VERIFY_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

export class CertificateError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // Crockford-like, unambiguous

/**
 * Generates a hard-to-guess certificate ID (~95 bits of cryptographic entropy)
 * formatted cleanly for manual typing on the public lookup page.
 */
export function generateCertificateId(): string {
  const bytes = crypto.randomBytes(16);
  let chars = "";
  for (let i = 0; i < 16; i++) {
    chars += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `YTY-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

export function normalizeCertificateId(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleaned.startsWith("YTY") && cleaned.length === 19) {
    return `YTY-${cleaned.slice(3, 7)}-${cleaned.slice(7, 11)}-${cleaned.slice(11, 15)}-${cleaned.slice(15, 19)}`;
  }
  return raw.trim().toUpperCase();
}

export function getCertVerifyRateLimitConfig(
  env: Record<string, string | undefined> = process.env,
): { maxAttempts: number; windowMs: number } {
  const parsedMax = Number.parseInt(
    env.YTY_CERT_VERIFY_RATE_LIMIT_MAX ?? "",
    10,
  );
  const maxAttempts =
    Number.isFinite(parsedMax) && parsedMax > 0
      ? parsedMax
      : DEFAULT_CERT_VERIFY_RATE_LIMIT_MAX;

  const parsedSec = Number.parseInt(
    env.YTY_CERT_VERIFY_RATE_LIMIT_WINDOW_SECONDS ?? "",
    10,
  );
  const windowMs =
    Number.isFinite(parsedSec) && parsedSec > 0
      ? parsedSec * 1000
      : DEFAULT_CERT_VERIFY_RATE_LIMIT_WINDOW_MS;

  return { maxAttempts, windowMs };
}

function isUniversityStudentAccount(
  db: Database,
  universityId: string,
  learnerIdent: string,
): boolean {
  const norm = learnerIdent.trim().toLowerCase();
  return Object.values(db.students ?? {}).some(
    (s) => s.universityId === universityId && studentIdentifier(s) === norm,
  );
}

/**
 * Issues a certificate when a learner has completed a course and the teacher
 * confirms it. Describes what was built or done — never a grade.
 * Public verification starts OFF by default.
 */
export function issueCertificate(
  db: Database,
  params: {
    universityId: string;
    courseId: string;
    learnerEmail: string;
    summary: string;
    language?: string;
    completionDate?: string;
    actorEmail: string;
    actorName: string;
    actorIsAdmin?: boolean;
    now?: Date | number;
  },
): Certificate {
  const actor = params.actorEmail.trim().toLowerCase();
  const learner = params.learnerEmail.trim().toLowerCase();
  if (!actor) throw new CertificateError("Sign in first.", 401);
  if (!learner) {
    throw new CertificateError("Choose a learner to issue a certificate.", 400);
  }

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new CertificateError("University not found.", 404);
  const ownerCanPublishOrCertify =
    canPublishUniversity(db, uni.ownerEmail, params.now) ||
    canIssueCertificates(db, uni.ownerEmail, params.now);
  const view = universityView(
    uni,
    actor,
    ownerCanPublishOrCertify,
    params.now,
  );
  if (!view?.editor && !params.actorIsAdmin) {
    throw new CertificateError(
      "Only course teachers or university admins can confirm completion and issue certificates.",
      403,
    );
  }

  if (!params.actorIsAdmin) {
    const certPass = getPassStatus(
      db,
      uni.ownerEmail,
      "certificates",
      params.now,
    );
    if (!certPass.active) {
      if (certPass.reason === "not-approved") {
        throw new CertificateError(
          "The university owner must be vetted and approved by an administrator before issuing certificates.",
          403,
        );
      }
      if (certPass.reason === "expired") {
        throw new CertificateError(
          "This university's Certificate Pass has ended. Renew the Certificate Pass to issue new certificates.",
          403,
        );
      }
      throw new CertificateError(
        "Issuing certificates requires an active Certificate Pass for this university.",
        403,
      );
    }
  }

  const course = uni.courses.find((c) => c.id === params.courseId);
  if (!course) throw new CertificateError("Course not found.", 404);

  // Enforce mutual progress sharing so teachers cannot probe private completion
  if (!hasMutualProgressConsent(uni, learner)) {
    throw new CertificateError(
      "Completion is private until both teacher and learner agree to share progress.",
      403,
    );
  }

  // Verify the learner actually completed every material in the course
  const doneSet = new Set(uni.progress?.[learner] ?? []);
  if (
    course.items.length === 0 ||
    !course.items.every((item) => doneSet.has(item.id))
  ) {
    throw new CertificateError(
      "The learner must complete all materials in this course before a certificate can be issued.",
      400,
    );
  }

  const summary = params.summary.trim();
  if (!summary || summary.length > 1000) {
    throw new CertificateError(
      "Write a short summary of what the learner built or did (up to 1000 characters).",
      400,
    );
  }

  const rawLang = params.language?.trim() || "default";
  const tr =
    rawLang !== "default" ? course.translations?.[rawLang] : undefined;
  if (rawLang !== "default" && !tr) {
    throw new CertificateError(
      `Language "${rawLang}" is not configured in this course's translations.`,
      400,
    );
  }

  const stu = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === learner,
  );
  const acc = db.accounts?.[learner];
  const learnerDisplayName = stu?.displayName || acc?.name || learner;
  const isUniversityManagedStudent = isUniversityStudentAccount(
    db,
    uni.id,
    learner,
  );

  const nowIso = new Date(params.now ?? Date.now()).toISOString();
  const completionDate = params.completionDate?.trim() || nowIso;

  let id = generateCertificateId();
  db.certificates ??= [];
  while (db.certificates.some((c) => c.id === id)) {
    id = generateCertificateId();
  }

  const brandingActive = hasUniversityPass(db, uni.id, "branding", params.now);

  const cert: Certificate = {
    id,
    universityId: uni.id,
    universityName: uni.name,
    ...(brandingActive
      ? {
          universityLogoUrl: uni.logoUrl,
          universityBrandPrimary: uni.brandPrimary,
          universityBrandAccent: uni.brandAccent,
          universityBrandFont: uni.brandFont,
        }
      : {}),
    courseId: course.id,
    courseTitle: tr?.title || course.title,
    learnerEmail: learner,
    learnerDisplayName,
    isUniversityManagedStudent,
    completionDate,
    summary,
    language: rawLang,
    issuedBy: actor,
    issuedByName: params.actorName.trim() || actor,
    issuedAt: nowIso,
    publicVerificationEnabled: false,
    publicFields: {
      learnerName: true,
      courseTitle: true,
      universityName: true,
      completionDate: true,
      summary: true,
      teachBacks: false,
    },
    showTeachBacks: false,
  };

  db.certificates.unshift(cert);
  return hydrateCertificateTeachBacks(db, cert);
}

export function hydrateCertificateTeachBacks(
  db: Database,
  cert: Certificate,
): Certificate {
  const creditedTeachBacks = getCreditedTeachBacksForCertificate(db, {
    universityId: cert.universityId,
    courseId: cert.courseId,
    learnerEmail: cert.learnerEmail,
    certShowTeachBacks: Boolean(cert.showTeachBacks),
  });
  return {
    ...cert,
    publicFields: {
      ...cert.publicFields,
      teachBacks: Boolean(cert.publicFields.teachBacks),
    },
    showTeachBacks: Boolean(cert.showTeachBacks),
    creditedTeachBacks,
  };
}

/**
 * Updates public verification settings or withdraws a certificate.
 * - For regular learner accounts: learner controls turning public verification on
 *   and picking public fields; either learner or university can withdraw it.
 * - For university-made student accounts: the university controls turning public
 *   verification on and picking public fields; either learner or university can
 *   withdraw it.
 */
export function updateCertificateVerification(
  db: Database,
  params: {
    certificateId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
    publicVerificationEnabled?: boolean;
    publicFields?: Partial<CertificatePublicFields>;
    showTeachBacks?: boolean;
    withdraw?: boolean;
    now?: Date | number;
  },
): Certificate {
  const actor = params.actorEmail.trim().toLowerCase();
  if (!actor) throw new CertificateError("Sign in first.", 401);

  const normId = normalizeCertificateId(params.certificateId);
  const cert = (db.certificates ?? []).find((c) => c.id === normId);
  if (!cert) throw new CertificateError("Certificate not found.", 404);

  const uni = db.universities.find((u) => u.id === cert.universityId);
  const view = uni
    ? universityView(
        uni,
        actor,
        canPublishUniversity(db, uni.ownerEmail, params.now) ||
          canIssueCertificates(db, uni.ownerEmail, params.now),
        params.now,
      )
    : null;
  const isUniversityController = Boolean(view?.editor || params.actorIsAdmin);
  const isLearnerOwner = cert.learnerEmail.toLowerCase() === actor;

  if (!isLearnerOwner && !isUniversityController) {
    throw new CertificateError("Forbidden", 403);
  }

  // Either the learner OR the university can withdraw public verification at any time
  if (params.withdraw) {
    cert.withdrawnAt = new Date(params.now ?? Date.now()).toISOString();
    cert.withdrawnBy = actor;
    cert.publicVerificationEnabled = false;
    return hydrateCertificateTeachBacks(db, cert);
  }

  // Learner-controlled opt-in to list their published teach-backs on their own certificate
  if (params.showTeachBacks !== undefined) {
    if (!isLearnerOwner) {
      throw new CertificateError(
        "Only the learner can choose whether to list their teach-backs on their certificate.",
        403,
      );
    }
    const nextShow = Boolean(params.showTeachBacks);
    cert.showTeachBacks = nextShow;
    if (!nextShow) {
      // Turning off certificate credit also unchecks per-teach-back certificate credit for this course
      for (const tb of db.teachBacks ?? []) {
        if (
          tb.universityId === cert.universityId &&
          tb.courseId === cert.courseId &&
          tb.authorEmail.toLowerCase() === cert.learnerEmail.toLowerCase()
        ) {
          tb.creditOnCertificate = false;
        }
      }
      cert.publicFields.teachBacks = false;
    }
  }

  const updatingPublicSettings =
    params.publicVerificationEnabled !== undefined ||
    params.publicFields !== undefined;

  if (updatingPublicSettings) {
    // Turning public verification on or changing public fields:
    // university-made student accounts are controlled by the university;
    // independent learner accounts are controlled by the learner.
    if (cert.isUniversityManagedStudent && !isUniversityController) {
      throw new CertificateError(
        "For university-made student accounts, the university controls public certificate verification.",
        403,
      );
    }
    if (!cert.isUniversityManagedStudent && !isLearnerOwner) {
      throw new CertificateError(
        "Only the learner can enable or edit public verification fields for their certificate.",
        403,
      );
    }

    if (cert.withdrawnAt && params.publicVerificationEnabled) {
      throw new CertificateError(
        "A withdrawn certificate cannot be re-enabled.",
        400,
      );
    }

    if (params.publicFields) {
      if (cert.isUniversityManagedStudent && params.publicFields.teachBacks) {
        throw new CertificateError(
          "University-made student teach-backs can never be listed publicly.",
          400,
        );
      }
      cert.publicFields = {
        learnerName:
          params.publicFields.learnerName ?? cert.publicFields.learnerName,
        courseTitle:
          params.publicFields.courseTitle ?? cert.publicFields.courseTitle,
        universityName:
          params.publicFields.universityName ?? cert.publicFields.universityName,
        completionDate:
          params.publicFields.completionDate ?? cert.publicFields.completionDate,
        summary: params.publicFields.summary ?? cert.publicFields.summary,
        teachBacks: cert.isUniversityManagedStudent
          ? false
          : (params.publicFields.teachBacks ??
            Boolean(cert.publicFields.teachBacks)),
      };
    }

    if (params.publicVerificationEnabled !== undefined) {
      cert.publicVerificationEnabled = Boolean(params.publicVerificationEnabled);
    }
  }

  return hydrateCertificateTeachBacks(db, cert);
}

export type CertificateLookupResult =
  | {
      status: "rate-limited";
      error: string;
    }
  | {
      status: "not-found";
      message: string;
    }
  | {
      status: "withdrawn";
      issuer: "You Teach You";
      certificateId: string;
      withdrawnAt: string;
      message: string;
    }
  | {
      status: "valid";
      issuer: "You Teach You";
      certificateId: string;
      language?: string;
      fields: {
        learnerName?: string;
        courseTitle?: string;
        universityName?: string;
        completionDate?: string;
        summary?: string;
        teachBacks?: CreditedTeachBackRef[];
      };
      branding?: {
        logoUrl?: string;
        brandPrimary?: string;
        brandAccent?: string;
        brandFont?: Certificate["universityBrandFont"];
      };
    };

/**
 * Public certificate verification lookup.
 * - Rate-limited per trusted client IP.
 * - Shows ONLY fields marked public.
 * - Private (never-enabled) certificates return "not-found".
 * - Withdrawn certificates clearly report "withdrawn" without leaking fields.
 */
export function lookupCertificateById(
  db: Database,
  params: {
    certificateId: string;
    headers?: HeaderSource;
    env?: Record<string, string | undefined>;
    nowMs?: number;
  },
): CertificateLookupResult {
  const env = params.env ?? process.env;
  const nowMs = params.nowMs ?? Date.now();
  const ip = getTrustedClientIp(params.headers, env.YTY_TRUSTED_PROXY);
  const { maxAttempts, windowMs } = getCertVerifyRateLimitConfig(env);

  if (!checkRateLimit(`cert-verify:${ip}`, maxAttempts, windowMs, nowMs).allowed) {
    return {
      status: "rate-limited",
      error: "Too many certificate lookup requests. Please wait a few minutes and try again.",
    };
  }

  const normId = normalizeCertificateId(params.certificateId);
  if (!normId) {
    return {
      status: "not-found",
      message: "No publicly verifiable certificate matches that ID.",
    };
  }

  const cert = (db.certificates ?? []).find((c) => c.id === normId);
  if (!cert) {
    return {
      status: "not-found",
      message: "No publicly verifiable certificate matches that ID.",
    };
  }

  if (cert.withdrawnAt) {
    return {
      status: "withdrawn",
      issuer: "You Teach You",
      certificateId: cert.id,
      withdrawnAt: cert.withdrawnAt,
      message: "This certificate was issued by You Teach You and has been withdrawn.",
    };
  }

  if (!cert.publicVerificationEnabled) {
    return {
      status: "not-found",
      message: "No publicly verifiable certificate matches that ID.",
    };
  }

  const fields: {
    learnerName?: string;
    courseTitle?: string;
    universityName?: string;
    completionDate?: string;
    summary?: string;
    teachBacks?: CreditedTeachBackRef[];
  } = {};

  if (cert.publicFields.learnerName) {
    fields.learnerName = cert.learnerDisplayName;
  }
  if (cert.publicFields.courseTitle) {
    fields.courseTitle = cert.courseTitle;
  }
  if (cert.publicFields.universityName) {
    fields.universityName = cert.universityName;
  }
  if (cert.publicFields.completionDate) {
    fields.completionDate = cert.completionDate;
  }
  if (cert.publicFields.summary) {
    fields.summary = cert.summary;
  }
  if (cert.publicFields.teachBacks && !cert.isUniversityManagedStudent) {
    const publicTeachBacks = getCreditedTeachBacksForCertificate(db, {
      universityId: cert.universityId,
      courseId: cert.courseId,
      learnerEmail: cert.learnerEmail,
      certShowTeachBacks: Boolean(cert.showTeachBacks),
      forPublicVerification: true,
    });
    if (publicTeachBacks.length > 0) {
      fields.teachBacks = publicTeachBacks;
    }
  }

  return {
    status: "valid",
    issuer: "You Teach You",
    certificateId: cert.id,
    language: cert.language,
    fields,
    branding: cert.publicFields.universityName
      ? {
          logoUrl: cert.universityLogoUrl,
          brandPrimary: cert.universityBrandPrimary,
          brandAccent: cert.universityBrandAccent,
          ...(cert.universityBrandFont
            ? { brandFont: cert.universityBrandFont }
            : {}),
        }
      : undefined,
  };
}

export function getVisibleCertificates(
  db: Database,
  params: {
    viewerEmail: string;
    viewerIsAdmin?: boolean;
    universityId?: string;
    courseId?: string;
    now?: Date | number;
  },
): Certificate[] {
  const viewer = params.viewerEmail.trim().toLowerCase();
  if (!viewer) return [];

  return (db.certificates ?? []).filter((cert) => {
    if (params.universityId && cert.universityId !== params.universityId) {
      return false;
    }
    if (params.courseId && cert.courseId !== params.courseId) {
      return false;
    }
    if (cert.learnerEmail.toLowerCase() === viewer) return true;
    if (params.viewerIsAdmin) return true;
    const uni = db.universities.find((u) => u.id === cert.universityId);
    if (!uni) return false;
    const view = universityView(
      uni,
      viewer,
      canPublishUniversity(db, uni.ownerEmail, params.now) ||
        canIssueCertificates(db, uni.ownerEmail, params.now),
      params.now,
    );
    return Boolean(view?.editor);
  }).map((cert) => hydrateCertificateTeachBacks(db, cert));
}
