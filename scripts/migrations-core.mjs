import fs from "node:fs";
import path from "node:path";

export const SEED_UNIVERSITY_IDS = new Set([
  "uni-sovereign-default",
  "uni-public-commons",
]);

export const SEED_AUTHOR_IDS = new Set([
  "auth-elena",
  "auth-marcus",
  "auth-soren",
  "auth-amara",
  "auth-kenji",
  "auth-clara",
]);

export const SEED_STREAM_IDS = new Set([
  "str-raft-impromptu",
  "str-polyphony-live",
  "str-crispr-live",
  "str-cat-theory-sched",
  "str-jazz-sched",
  "str-macro-sched",
  "str-compilers-rec",
  "str-phil-rec",
]);

export const SEED_GOAL_IDS = new Set([
  "goal-consensus-mastery",
  "goal-sovereign-jazz",
  "goal-inspire-bio",
]);

export const SEED_DEMO_EMAILS = new Set([
  "scholar@youteachyou.edu",
  "evance@youteachyou.edu",
  "aokafor@youteachyou.edu",
]);

const EXT_TO_MIME = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".md": "text/markdown",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function inferMimeFromFilename(filename) {
  const ext = path.extname(filename).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

function extractFilename(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/api/uploads/")) return null;
  const raw = trimmed.slice("/api/uploads/".length);
  if (!raw || raw.includes("?") || raw.includes("#") || raw.includes("/")) {
    return null;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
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
}

export function migrateLegacyUploadsCore(db, uploadDir) {
  db.uploads ??= {};
  const byScope = {
    course: 0,
    logo: 0,
    icon: 0,
    banner: 0,
    submission: 0,
    ngo: 0,
  };
  const filenames = [];

  const fileSizeOnDisk = (filename, fallback) => {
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

  const addRecord = (url, record) => {
    const filename = extractFilename(url);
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

  for (const acc of Object.values(db.accounts ?? {})) {
    addRecord(acc.ngoProofUrl, {
      ownerEmail: acc.email,
      scope: "ngo",
      createdAt: acc.requestedAt,
    });
  }

  return { added: filenames.length, byScope, filenames };
}

export function removeDemoContentCore(db) {
  const removedUniIds = new Set();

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

  const removedAuthorIds = new Set();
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

const DEFAULT_ADMINS = ["gmutale@gmail.com", "scholar@youteachyou.edu"];
const PASS_KINDS = ["publishing", "voice", "certificates", "builder"];

function getAdminEmailsCore(env = process.env) {
  const raw = env?.YTY_ADMIN_EMAILS;
  if (!raw || !raw.trim()) return DEFAULT_ADMINS;
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function computePassExpiryCore(plan, fromMs) {
  const base = new Date(fromMs);
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const day = base.getUTCDate();
  const targetYear = plan === "annual" ? year + 1 : year;
  const targetMonth = plan === "annual" ? month : month + 1;
  const lastDayOfTarget = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTarget);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds(),
    ),
  ).toISOString();
}

export function migratePassesCore(db, options = {}) {
  const nowMs =
    typeof options.now === "number"
      ? options.now
      : options.now instanceof Date
        ? options.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const adminSet = new Set(
    (options.adminEmails ?? getAdminEmailsCore(options.env)).map((e) =>
      e.trim().toLowerCase(),
    ),
  );

  const byCategory = {
    admins: 0,
    ngo: 0,
    publisherHolders: 0,
    builderHolders: 0,
  };
  const accountEmails = [];

  for (const [key, acc] of Object.entries(db.accounts ?? {})) {
    const email = String(acc.email || key).trim().toLowerCase();
    if (!email || email.startsWith("student:")) continue;

    const isAdmin = acc.role === "admin" || adminSet.has(email);
    const isNgo =
      (acc.ngoStatus === "approved" || acc.publisherPlan === "ngo-free") &&
      acc.publishingPaid !== false;
    const hasLegacyPublisher = Boolean(acc.publishingPaid) && !isNgo;
    const hasLegacyBuilder = Boolean(acc.builderPaid);

    let accountChanged = false;
    const ensurePassesMap = () => {
      if (!acc.passes) acc.passes = {};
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
        for (const kind of ["publishing", "voice", "certificates"]) {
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
            acc.builderPassExpiresAt || computePassExpiryCore(plan, nowMs);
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
        } else if (
          passes.builder.active &&
          !passes.builder.expiresAt &&
          passes.builder.plan !== "ngo-free"
        ) {
          const plan = passes.builder.plan === "annual" ? "annual" : "monthly";
          const expiresAt =
            acc.builderPassExpiresAt || computePassExpiryCore(plan, nowMs);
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

function getBrandingGraceDaysCore(env = process.env) {
  const raw = env?.YTY_BRANDING_GRACE_DAYS;
  if (!raw || !raw.trim()) return 30;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 3650) return 30;
  return parsed;
}

function hasAnySavedBrandingCore(uni) {
  if (!uni) return false;
  return Boolean(
    uni.logoUrl ||
      uni.iconUrl ||
      uni.bannerUrl ||
      uni.brandPrimary ||
      uni.brandAccent ||
      (uni.brandFont && uni.brandFont !== "classic") ||
      uni.footerText ||
      (Array.isArray(uni.footerLinks) && uni.footerLinks.length > 0),
  );
}

export function migrateBrandingGracePeriodCore(db, options = {}) {
  const nowMs =
    typeof options.now === "number"
      ? options.now
      : options.now instanceof Date
        ? options.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const graceDays =
    typeof options.graceDays === "number" &&
    Number.isFinite(options.graceDays) &&
    options.graceDays >= 1
      ? Math.round(options.graceDays)
      : getBrandingGraceDaysCore(options.env);
  const graceExpiresAt = new Date(
    nowMs + graceDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  const adminSet = new Set(
    (options.adminEmails ?? getAdminEmailsCore(options.env)).map((e) =>
      e.trim().toLowerCase(),
    ),
  );

  const byCategory = {
    grantedGrace: 0,
    alreadyCoveredFree: 0,
    alreadyHasPass: 0,
    unbranded: 0,
  };
  const universityIds = [];

  for (const uni of db.universities ?? []) {
    if (!hasAnySavedBrandingCore(uni)) {
      byCategory.unbranded += 1;
      continue;
    }

    const ownerEmail = String(uni.ownerEmail || "").trim().toLowerCase();
    if (!ownerEmail || ownerEmail.startsWith("student:")) continue;

    const ownerAcc = db.accounts?.[ownerEmail];
    const isAdminOwner =
      ownerAcc?.role === "admin" || adminSet.has(ownerEmail);
    const isNgoOwner =
      ownerAcc?.ngoStatus === "approved" ||
      (ownerAcc?.ngoStatus !== "rejected" &&
        ownerAcc?.publisherPlan === "ngo-free" &&
        ownerAcc?.publishingPaid !== false);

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
