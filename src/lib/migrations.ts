import fs from "node:fs";
import path from "node:path";
import { hasAnySavedBranding } from "./branding.ts";
import {
  computePassExpiry,
  getBrandingGraceDays,
  PASS_KINDS,
} from "./payments.ts";
import {
  SEED_AUTHORS,
  SEED_GOALS,
  SEED_STREAMS,
  SEED_UNIVERSITIES,
} from "./seed.ts";
import type { Database, PassKind, UploadScope, UserPassRecord } from "./types.ts";
import { extractUploadFilename } from "./uploads.ts";
import {
  getAdminEmails,
  isApprovedNgoAccount,
  isStudentPinIdentifier,
} from "./vetting.ts";

const EXT_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "video/webm",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".md": "text/markdown",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function inferMimeFromFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

export interface LegacyUploadMigrationResult {
  added: number;
  byScope: Record<UploadScope, number>;
  filenames: string[];
}

/**
 * Idempotent one-off migration: creates missing `db.uploads` access records for
 * existing files referenced by courses, university logos, assignment hand-ins,
 * and NGO applications uploaded before access-checked uploads were introduced.
 */
export function migrateLegacyUploads(
  db: Database,
  uploadDir?: string,
): LegacyUploadMigrationResult {
  db.uploads ??= {};
  const byScope: Record<UploadScope, number> = {
    course: 0,
    logo: 0,
    icon: 0,
    banner: 0,
    submission: 0,
    ngo: 0,
    teachback: 0,
    portfolio: 0,
    tts: 0,
    "content-request": 0,
  };
  const filenames: string[] = [];

  const fileSizeOnDisk = (filename: string, fallback?: number): number => {
    if (typeof fallback === "number" && fallback > 0) return fallback;
    if (uploadDir) {
      const fullPath = path.join(uploadDir, filename);
      if (fs.existsSync(fullPath)) {
        try {
          return fs.statSync(fullPath).size;
        } catch {
          return 0;
        }
      }
    }
    return 0;
  };

  const addRecord = (
    url: string | undefined,
    record: {
      ownerEmail: string;
      scope: UploadScope;
      universityId?: string;
      courseId?: string;
      mimeType?: string;
      size?: number;
      createdAt?: string;
    },
  ) => {
    const filename = extractUploadFilename(url);
    if (!filename || db.uploads[filename]) return;
    db.uploads[filename] = {
      filename,
      ownerEmail: record.ownerEmail.toLowerCase(),
      scope: record.scope,
      universityId: record.universityId,
      courseId: record.courseId,
      mimeType: record.mimeType || inferMimeFromFilename(filename),
      size: fileSizeOnDisk(filename, record.size),
      createdAt: record.createdAt || new Date().toISOString(),
    };
    byScope[record.scope] += 1;
    filenames.push(filename);
  };

  for (const uni of db.universities ?? []) {
    for (const course of uni.courses ?? []) {
      for (const item of course.items ?? []) {
        addRecord(item.fileUrl, {
          ownerEmail: uni.ownerEmail,
          scope: "course",
          universityId: uni.id,
          courseId: course.id,
          mimeType: item.mimeType,
          size: item.fileSize,
          createdAt: item.addedAt || uni.createdAt,
        });
        addRecord(item.teacherAudio?.fileUrl, {
          ownerEmail: uni.ownerEmail,
          scope: "course",
          universityId: uni.id,
          courseId: course.id,
          mimeType: item.teacherAudio?.mimeType,
          size: item.teacherAudio?.fileSize,
          createdAt: item.addedAt || uni.createdAt,
        });
      }
      for (const tr of Object.values(course.translations ?? {})) {
        for (const trItem of Object.values(tr.items ?? {})) {
          addRecord(trItem.teacherAudio?.fileUrl, {
            ownerEmail: uni.ownerEmail,
            scope: "course",
            universityId: uni.id,
            courseId: course.id,
            mimeType: trItem.teacherAudio?.mimeType,
            size: trItem.teacherAudio?.fileSize,
            createdAt: uni.createdAt,
          });
        }
      }
    }

    addRecord(uni.logoUrl, {
      ownerEmail: uni.ownerEmail,
      scope: "logo",
      universityId: uni.id,
      createdAt: uni.createdAt,
    });
    addRecord(uni.iconUrl, {
      ownerEmail: uni.ownerEmail,
      scope: "icon",
      universityId: uni.id,
      createdAt: uni.createdAt,
    });
    addRecord(uni.bannerUrl, {
      ownerEmail: uni.ownerEmail,
      scope: "banner",
      universityId: uni.id,
      createdAt: uni.createdAt,
    });
  }

  for (const sub of db.submissions ?? []) {
    addRecord(sub.attachmentUrl, {
      ownerEmail: sub.learnerEmail,
      scope: "submission",
      universityId: sub.universityId,
      courseId: sub.courseId,
      createdAt: sub.createdAt,
    });
  }

  for (const tb of db.teachBacks ?? []) {
    for (const photo of tb.photos ?? []) {
      addRecord(photo.fileUrl, {
        ownerEmail: tb.authorEmail,
        scope: "teachback",
        universityId: tb.universityId,
        courseId: tb.courseId,
        mimeType: photo.mimeType,
        size: photo.fileSize,
        createdAt: tb.createdAt,
      });
    }
    if (tb.audio?.fileUrl) {
      addRecord(tb.audio.fileUrl, {
        ownerEmail: tb.authorEmail,
        scope: "teachback",
        universityId: tb.universityId,
        courseId: tb.courseId,
        mimeType: tb.audio.mimeType,
        size: tb.audio.fileSize,
        createdAt: tb.createdAt,
      });
    }
  }

  for (const acc of Object.values(db.accounts ?? {})) {
    addRecord(acc.ngoProofUrl, {
      ownerEmail: acc.email,
      scope: "ngo",
      createdAt: acc.requestedAt,
    });
  }

  return {
    added: filenames.length,
    byScope,
    filenames,
  };
}

export interface PassMigrationResult {
  changed: boolean;
  migratedAccounts: number;
  byCategory: {
    admins: number;
    ngo: number;
    publisherHolders: number;
    builderHolders: number;
  };
  migratedSwapOffers: number;
  migratedSwapRequests: number;
  accountEmails: string[];
}

/**
 * Idempotent migration from the two-pass schema (`publishingPaid` / `builderPaid`)
 * to the four-pass schema (`account.passes.{publishing,voice,certificates,builder}`):
 * - Current Publisher Pass holders receive Publishing, Enhanced Voice, and Certificate
 *   passes with their existing plan and expiry date.
 * - Approved not-for-profit pass holders receive all four passes (Builder included).
 * - Current Builder Pass holders keep Builder with expiry set to one full plan length
 *   from the migration date (preserving any already-recorded expiry).
 * - Site admins keep all four passes.
 * - Existing `publisher-pass` credit swap offers and requests migrate to `publishing-pass`.
 */
export function migratePasses(
  db: Database,
  options?: {
    now?: Date | number;
    adminEmails?: string[];
  },
): PassMigrationResult {
  const nowMs =
    typeof options?.now === "number"
      ? options.now
      : options?.now instanceof Date
        ? options.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const adminSet = new Set(
    (options?.adminEmails ?? getAdminEmails()).map((e) => e.trim().toLowerCase()),
  );

  const byCategory = {
    admins: 0,
    ngo: 0,
    publisherHolders: 0,
    builderHolders: 0,
  };
  const accountEmails: string[] = [];

  for (const [key, acc] of Object.entries(db.accounts ?? {})) {
    const email = (acc.email || key).trim().toLowerCase();
    if (!email || isStudentPinIdentifier(email)) continue;

    const isAdmin = acc.role === "admin" || adminSet.has(email);
    const isNgo =
      (acc.ngoStatus === "approved" || acc.publisherPlan === "ngo-free") &&
      acc.publishingPaid !== false;
    const hasLegacyPublisher = Boolean(acc.publishingPaid) && !isNgo;
    const hasLegacyBuilder = Boolean(acc.builderPaid);

    let accountChanged = false;
    const ensurePassesMap = (): Partial<Record<PassKind, UserPassRecord>> => {
      if (!acc.passes) {
        acc.passes = {};
      }
      return acc.passes;
    };

    if (isAdmin) {
      let adminAdded = false;
      const passes = ensurePassesMap();
      for (const kind of PASS_KINDS) {
        if (!passes[kind]) {
          passes[kind] = {
            active: true,
            paidAt:
              kind === "builder"
                ? acc.builderPaidAt || acc.paidAt || nowIso
                : acc.paidAt || nowIso,
          };
          adminAdded = true;
          accountChanged = true;
        }
      }
      if (adminAdded) byCategory.admins += 1;
    } else if (isNgo) {
      let ngoAdded = false;
      const passes = ensurePassesMap();
      for (const kind of PASS_KINDS) {
        if (!passes[kind]) {
          passes[kind] = {
            active: true,
            plan: "ngo-free",
            ...(acc.paidAt ? { paidAt: acc.paidAt } : {}),
            ...(acc.publisherPassExpiresAt
              ? { expiresAt: acc.publisherPassExpiresAt }
              : {}),
            ...(acc.paymentMethod ? { paymentMethod: acc.paymentMethod } : {}),
            paymentRef: acc.paymentRef || "ngo-free",
          };
          ngoAdded = true;
          accountChanged = true;
        }
      }
      if (!acc.builderPaid) {
        acc.builderPaid = true;
        acc.builderPlan = acc.builderPlan ?? "ngo-free";
        accountChanged = true;
      }
      if (ngoAdded) byCategory.ngo += 1;
    } else {
      if (hasLegacyPublisher) {
        let pubAdded = false;
        const passes = ensurePassesMap();
        const plan = acc.publisherPlan ?? "monthly";
        for (const kind of ["publishing", "voice", "certificates"] as const) {
          if (!passes[kind]) {
            passes[kind] = {
              active: true,
              plan,
              ...(acc.paidAt ? { paidAt: acc.paidAt } : {}),
              ...(acc.publisherPassExpiresAt
                ? { expiresAt: acc.publisherPassExpiresAt }
                : {}),
              ...(acc.paymentMethod ? { paymentMethod: acc.paymentMethod } : {}),
              ...(acc.paymentRef ? { paymentRef: acc.paymentRef } : {}),
            };
            pubAdded = true;
            accountChanged = true;
          }
        }
        if (pubAdded) byCategory.publisherHolders += 1;
      }

      if (hasLegacyBuilder) {
        const passes = ensurePassesMap();
        if (!passes.builder) {
          const plan = acc.builderPlan === "annual" ? "annual" : "monthly";
          const expiresAt =
            acc.builderPassExpiresAt || computePassExpiry(plan, nowMs);
          passes.builder = {
            active: true,
            plan,
            ...(acc.builderPaidAt ? { paidAt: acc.builderPaidAt } : {}),
            expiresAt,
            ...(acc.builderPaymentMethod
              ? { paymentMethod: acc.builderPaymentMethod }
              : {}),
            ...(acc.builderPaymentRef
              ? { paymentRef: acc.builderPaymentRef }
              : {}),
          };
          acc.builderPassExpiresAt = expiresAt;
          byCategory.builderHolders += 1;
          accountChanged = true;
        } else if (passes.builder.active && !passes.builder.expiresAt && passes.builder.plan !== "ngo-free") {
          const plan = passes.builder.plan === "annual" ? "annual" : "monthly";
          const expiresAt =
            acc.builderPassExpiresAt || computePassExpiry(plan, nowMs);
          passes.builder.expiresAt = expiresAt;
          acc.builderPassExpiresAt = expiresAt;
          byCategory.builderHolders += 1;
          accountChanged = true;
        }
      }
    }

    if (accountChanged) {
      accountEmails.push(email);
    }
  }

  let migratedSwapOffers = 0;
  for (const offer of db.creditSwapOffers ?? []) {
    if (offer.category === "publisher-pass") {
      offer.category = "publishing-pass";
      migratedSwapOffers += 1;
    }
  }

  let migratedSwapRequests = 0;
  for (const req of db.creditSwapRequests ?? []) {
    if (req.category === "publisher-pass") {
      req.category = "publishing-pass";
      migratedSwapRequests += 1;
    }
  }

  return {
    changed:
      accountEmails.length > 0 ||
      migratedSwapOffers > 0 ||
      migratedSwapRequests > 0,
    migratedAccounts: accountEmails.length,
    byCategory,
    migratedSwapOffers,
    migratedSwapRequests,
    accountEmails,
  };
}

export interface BrandingGraceMigrationResult {
  changed: boolean;
  graceDays: number;
  graceExpiresAt: string;
  migratedUniversities: number;
  universityIds: string[];
  byCategory: {
    grantedGrace: number;
    alreadyCoveredFree: number;
    alreadyHasPass: number;
    unbranded: number;
  };
}

/**
 * Idempotent migration granting a configurable grace period (default 30 days,
 * `YTY_BRANDING_GRACE_DAYS`) to universities that already configured branding
 * while it was free.
 * - Universities already covered free (site admin or approved NGO owners) are skipped.
 * - Universities that already have a `brandingPass` record are untouched.
 * - Running a second time makes zero changes.
 */
export function migrateBrandingGracePeriod(
  db: Database,
  options?: {
    now?: Date | number;
    graceDays?: number;
    env?: Record<string, string | undefined>;
    adminEmails?: string[];
  },
): BrandingGraceMigrationResult {
  const nowMs =
    typeof options?.now === "number"
      ? options.now
      : options?.now instanceof Date
        ? options.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const graceDays =
    typeof options?.graceDays === "number" &&
    Number.isFinite(options.graceDays) &&
    options.graceDays >= 1
      ? Math.round(options.graceDays)
      : getBrandingGraceDays(options?.env);
  const graceExpiresAt = new Date(
    nowMs + graceDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const adminSet = new Set(
    (options?.adminEmails ?? getAdminEmails()).map((e) => e.trim().toLowerCase()),
  );

  const byCategory = {
    grantedGrace: 0,
    alreadyCoveredFree: 0,
    alreadyHasPass: 0,
    unbranded: 0,
  };
  const universityIds: string[] = [];

  for (const uni of db.universities ?? []) {
    if (!hasAnySavedBranding(uni)) {
      byCategory.unbranded += 1;
      continue;
    }

    const ownerEmail = (uni.ownerEmail ?? "").trim().toLowerCase();
    if (!ownerEmail || isStudentPinIdentifier(ownerEmail)) {
      continue;
    }

    const ownerAcc = db.accounts?.[ownerEmail];
    const isAdminOwner =
      ownerAcc?.role === "admin" || adminSet.has(ownerEmail);
    const isNgoOwner = isApprovedNgoAccount(db, ownerEmail);

    if (isAdminOwner || isNgoOwner) {
      byCategory.alreadyCoveredFree += 1;
      continue;
    }

    if (uni.brandingPass) {
      byCategory.alreadyHasPass += 1;
      continue;
    }

    uni.brandingPass = {
      active: true,
      plan: "grace",
      paidAt: nowIso,
      expiresAt: graceExpiresAt,
      paymentRef: "branding-grace-migration",
    };
    byCategory.grantedGrace += 1;
    universityIds.push(uni.id);
  }

  return {
    changed: universityIds.length > 0,
    graceDays,
    graceExpiresAt,
    migratedUniversities: universityIds.length,
    universityIds,
    byCategory,
  };
}

const SEED_UNIVERSITY_IDS = new Set(SEED_UNIVERSITIES.map((u) => u.id));
const SEED_AUTHOR_IDS = new Set(SEED_AUTHORS.map((a) => a.id));
const SEED_STREAM_IDS = new Set(SEED_STREAMS.map((s) => s.id));
const SEED_GOAL_IDS = new Set(SEED_GOALS.map((g) => g.id));
const SEED_DEMO_EMAILS = new Set([
  "scholar@youteachyou.edu",
  "evance@youteachyou.edu",
  "aokafor@youteachyou.edu",
]);

export interface DemoCleanupResult {
  removedUniversities: number;
  removedAuthors: number;
  removedStreams: number;
  removedGoals: number;
  removedDemoAccounts: number;
  removedDemoPreferences: number;
  kept: {
    universities: number;
    authors: number;
    streams: number;
    goals: number;
    accounts: number;
  };
}

/**
 * Safely removes only the seeded demo universities, authors, lectures, goals,
 * and unused `@youteachyou.edu` demo accounts from an existing database,
 * leaving all real user data untouched.
 */
export function removeDemoContent(db: Database): DemoCleanupResult {
  const removedUniIds = new Set<string>();

  const nextUniversities = (db.universities ?? []).filter((u) => {
    const isSeedDemo =
      SEED_UNIVERSITY_IDS.has(u.id) &&
      u.ownerEmail.toLowerCase().endsWith("@youteachyou.edu");
    if (isSeedDemo) {
      removedUniIds.add(u.id);
      return false;
    }
    return true;
  });
  const removedUniversities =
    (db.universities?.length ?? 0) - nextUniversities.length;
  db.universities = nextUniversities;

  const removedAuthorIds = new Set<string>();
  const nextAuthors = (db.authors ?? []).filter((a) => {
    if (SEED_AUTHOR_IDS.has(a.id)) {
      removedAuthorIds.add(a.id);
      return false;
    }
    return true;
  });
  const removedAuthors = (db.authors?.length ?? 0) - nextAuthors.length;
  db.authors = nextAuthors;

  const nextStreams = (db.streams ?? []).filter((s) => {
    const isSeedDemo =
      SEED_STREAM_IDS.has(s.id) &&
      (!s.ownerEmail || s.ownerEmail.toLowerCase().endsWith("@youteachyou.edu"));
    return !isSeedDemo;
  });
  const removedStreams = (db.streams?.length ?? 0) - nextStreams.length;
  db.streams = nextStreams;

  const nextGoals = (db.goals ?? []).filter((g) => {
    const isSeedDemo =
      SEED_GOAL_IDS.has(g.id) &&
      g.ownerEmail.toLowerCase().endsWith("@youteachyou.edu");
    return !isSeedDemo;
  });
  const removedGoals = (db.goals?.length ?? 0) - nextGoals.length;
  db.goals = nextGoals;

  // Remove seeded @youteachyou.edu demo accounts only if they own no remaining real records.
  let removedDemoAccounts = 0;
  let removedDemoPreferences = 0;
  for (const demoEmail of SEED_DEMO_EMAILS) {
    const ownsRealData =
      db.universities.some((u) => u.ownerEmail.toLowerCase() === demoEmail) ||
      db.streams.some((s) => s.ownerEmail?.toLowerCase() === demoEmail) ||
      db.goals.some((g) => g.ownerEmail.toLowerCase() === demoEmail) ||
      Object.values(db.students ?? {}).some(
        (st) => st.email?.toLowerCase() === demoEmail,
      );
    if (ownsRealData) continue;

    if (db.accounts?.[demoEmail]) {
      delete db.accounts[demoEmail];
      removedDemoAccounts += 1;
    }
    if (db.preferences?.[demoEmail]) {
      delete db.preferences[demoEmail];
      removedDemoPreferences += 1;
    }
  }

  // Clean dangling references to removed demo authors or demo universities in real users' preferences.
  for (const pref of Object.values(db.preferences ?? {})) {
    if (Array.isArray(pref.trackedAuthorIds)) {
      pref.trackedAuthorIds = pref.trackedAuthorIds.filter(
        (id) => !removedAuthorIds.has(id),
      );
    }
    if (pref.activeUniversityId && removedUniIds.has(pref.activeUniversityId)) {
      pref.activeUniversityId = db.universities.find(
        (u) => u.ownerEmail === pref.email,
      )?.id;
    }
  }

  return {
    removedUniversities,
    removedAuthors,
    removedStreams,
    removedGoals,
    removedDemoAccounts,
    removedDemoPreferences,
    kept: {
      universities: db.universities.length,
      authors: db.authors.length,
      streams: db.streams.length,
      goals: db.goals.length,
      accounts: Object.keys(db.accounts ?? {}).length,
    },
  };
}
