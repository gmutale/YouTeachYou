import { idbGetAll } from "./idb.ts";
import {
  type EncryptedCourseRecord,
  loadOfflineCoursesWithReport,
  parseCourseStorageKey,
} from "./offline.ts";
import {
  getUnlockedOfflineKey,
  type OfflineAccountSummary,
  resetOfflineAccountPin,
} from "./offlineAuth.ts";
import {
  type EncryptedQueueRecord,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
} from "./offlineQueue.ts";

export interface CourseRemovalItem {
  storageKey: string;
  universityId?: string;
  courseId?: string;
  title: string;
  universityName?: string;
  readable: boolean;
}

export interface UnsentHandInRemovalItem {
  localId: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  courseTitle?: string;
  itemTitle?: string;
  queuedAt?: string;
  readable: boolean;
  reason: string;
}

export interface ForgottenPinResetPlanOk {
  ok: true;
  email: string;
  displayName: string;
  studentId?: string;
  sentCount: number;
  droppedErrors: string[];
  coursesToRemove: CourseRemovalItem[];
  unsentSubmissionsToRemove: UnsentHandInRemovalItem[];
  unreadableCourseCount: number;
  unreadableQueueCount: number;
  lockedQueueCount: number;
}

export type ForgottenPinResetPlan =
  | ForgottenPinResetPlanOk
  | {
      ok: false;
      error: string;
      requiresOnlineSignIn?: boolean;
    };

export type ConfirmForgottenPinResetResult =
  | {
      ok: true;
      account: OfflineAccountSummary;
      key: CryptoKey;
      removedCourses: number;
      removedQueue: number;
    }
  | {
      ok: false;
      error: string;
      requiresOnlineSignIn?: boolean;
    };

interface OnlineProfileResponse {
  signedIn?: boolean;
  email?: string;
  displayName?: string;
  studentId?: string;
}

interface ServerUniversitySummary {
  id?: string;
  name?: string;
  courses?: Array<{
    id?: string;
    title?: string;
    items?: Array<{ id?: string; title?: string }>;
  }>;
}

async function verifyOnlineSessionForEmail(
  targetEmail: string,
  fetcher: typeof fetch,
): Promise<
  | { ok: true; displayName: string; studentId?: string }
  | { ok: false; error: string }
> {
  try {
    const res = await fetcher("/api/account/offline-profile", {
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        ok: false,
        error:
          "Sign in online as this account first to reset a forgotten offline PIN.",
      };
    }
    const profile = (await res.json()) as OnlineProfileResponse;
    if (
      !profile.signedIn ||
      !profile.email ||
      profile.email.trim().toLowerCase() !== targetEmail
    ) {
      return {
        ok: false,
        error:
          "Sign in online as this exact account before resetting its forgotten offline PIN.",
      };
    }
    return {
      ok: true,
      displayName: profile.displayName?.trim() || targetEmail,
      studentId: profile.studentId?.trim() || undefined,
    };
  } catch {
    return {
      ok: false,
      error:
        "You must be online and signed in as this account to reset a forgotten offline PIN.",
    };
  }
}

async function fetchServerTitleLookups(fetcher: typeof fetch): Promise<{
  courses: Map<string, { title: string; universityName?: string }>;
  items: Map<string, string>;
}> {
  const courses = new Map<string, { title: string; universityName?: string }>();
  const items = new Map<string, string>();
  try {
    const res = await fetcher("/api/universities", { cache: "no-store" });
    if (!res.ok) return { courses, items };
    const data = (await res.json()) as {
      universities?: ServerUniversitySummary[];
    };
    for (const uni of data.universities ?? []) {
      if (!uni.id) continue;
      for (const course of uni.courses ?? []) {
        if (!course.id) continue;
        const cKey = `${uni.id}::${course.id}`;
        if (course.title) {
          courses.set(cKey, {
            title: course.title,
            universityName: uni.name,
          });
        }
        for (const item of course.items ?? []) {
          if (item.id && item.title) {
            items.set(`${cKey}::${item.id}`, item.title);
          }
        }
      }
    }
  } catch {
    // Title lookup is best-effort only; fall back to stored IDs if unavailable
  }
  return { courses, items };
}

/**
 * Step 1 of a forgotten offline PIN reset:
 * 1. Verifies the student is signed in online as the matching account.
 * 2. Tries to send any decryptable queued hand-ins while signed in online.
 * 3. Builds a plain inventory of every offline course and unsent hand-in that
 *    would be removed if the student confirms the reset.
 */
export async function prepareForgottenOfflinePinReset(params: {
  email: string;
  fetcher?: typeof fetch;
  key?: CryptoKey | null;
}): Promise<ForgottenPinResetPlan> {
  const email = params.email.trim().toLowerCase();
  const fetcher = params.fetcher ?? fetch;
  if (!email) {
    return { ok: false, error: "Choose an account first." };
  }

  const verified = await verifyOnlineSessionForEmail(email, fetcher);
  if (!verified.ok) {
    return { ok: false, error: verified.error, requiresOnlineSignIn: true };
  }

  const activeKey = params.key ?? getUnlockedOfflineKey(email);
  const flush = await flushSubmissionQueue(
    email,
    fetcher,
    activeKey ?? undefined,
  );

  const rawCourses = (
    await idbGetAll<EncryptedCourseRecord>("courses")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const rawQueue = (await idbGetAll<EncryptedQueueRecord>("queue")).filter(
    (q) => q.ownerEmail?.toLowerCase() === email,
  );

  const needsServerLookup =
    (!activeKey && (rawCourses.length > 0 || rawQueue.length > 0)) ||
    rawQueue.length > 0;
  const lookups = needsServerLookup
    ? await fetchServerTitleLookups(fetcher)
    : {
        courses: new Map<string, { title: string; universityName?: string }>(),
        items: new Map<string, string>(),
      };

  const coursesToRemove: CourseRemovalItem[] = [];
  const unsentSubmissionsToRemove: UnsentHandInRemovalItem[] = [];
  let unreadableCourseCount = 0;
  let unreadableQueueCount = 0;

  if (activeKey) {
    const courseReport = await loadOfflineCoursesWithReport(email, activeKey);
    const decryptedByKey = new Map(
      courseReport.courses.map((c) => [c.storageKey ?? "", c]),
    );
    unreadableCourseCount = courseReport.unreadableCount;

    for (const raw of rawCourses) {
      const dec = decryptedByKey.get(raw.storageKey);
      const parsed = parseCourseStorageKey(raw.storageKey);
      if (dec) {
        coursesToRemove.push({
          storageKey: raw.storageKey,
          universityId: dec.universityId,
          courseId: dec.courseId,
          title: dec.title,
          universityName: dec.universityName,
          readable: true,
        });
      } else {
        const lookedUp =
          parsed.universityId && parsed.courseId
            ? lookups.courses.get(`${parsed.universityId}::${parsed.courseId}`)
            : undefined;
        coursesToRemove.push({
          storageKey: raw.storageKey,
          universityId: parsed.universityId,
          courseId: parsed.courseId,
          title:
            lookedUp?.title ||
            (parsed.courseId
              ? `Unreadable offline course (${parsed.courseId})`
              : "Unreadable offline course"),
          universityName: lookedUp?.universityName,
          readable: false,
        });
      }
    }

    const queueReport = await loadSubmissionQueueWithReport(email, activeKey);
    const decryptedQueueById = new Map(
      queueReport.submissions.map((q) => [q.localId, q]),
    );
    unreadableQueueCount = queueReport.unreadableCount;

    for (const raw of rawQueue) {
      const dec = decryptedQueueById.get(raw.localId);
      const uniId = dec?.universityId ?? raw.universityId;
      const courseId = dec?.courseId ?? raw.courseId;
      const itemId = dec?.itemId ?? raw.itemId;
      const cLookup =
        uniId && courseId
          ? lookups.courses.get(`${uniId}::${courseId}`)
          : undefined;
      const iTitle =
        uniId && courseId && itemId
          ? lookups.items.get(`${uniId}::${courseId}::${itemId}`)
          : undefined;
      unsentSubmissionsToRemove.push({
        localId: raw.localId,
        universityId: uniId,
        courseId,
        itemId,
        courseTitle: cLookup?.title,
        itemTitle: iTitle,
        queuedAt: dec?.queuedAt ?? raw.queuedAt,
        readable: Boolean(dec),
        reason: dec
          ? "Could not be sent right now (will be lost if you reset before it uploads)"
          : "Encrypted record could not be decrypted",
      });
    }
  } else {
    unreadableCourseCount = rawCourses.length;
    unreadableQueueCount = rawQueue.length;

    for (const raw of rawCourses) {
      const parsed = parseCourseStorageKey(raw.storageKey);
      const lookedUp =
        parsed.universityId && parsed.courseId
          ? lookups.courses.get(`${parsed.universityId}::${parsed.courseId}`)
          : undefined;
      coursesToRemove.push({
        storageKey: raw.storageKey,
        universityId: parsed.universityId,
        courseId: parsed.courseId,
        title:
          lookedUp?.title ||
          (parsed.courseId
            ? `Saved offline course (${parsed.courseId})`
            : "Saved offline course"),
        universityName: lookedUp?.universityName,
        readable: false,
      });
    }

    for (const raw of rawQueue) {
      const cLookup =
        raw.universityId && raw.courseId
          ? lookups.courses.get(`${raw.universityId}::${raw.courseId}`)
          : undefined;
      const iTitle =
        raw.universityId && raw.courseId && raw.itemId
          ? lookups.items.get(
              `${raw.universityId}::${raw.courseId}::${raw.itemId}`,
            )
          : undefined;
      unsentSubmissionsToRemove.push({
        localId: raw.localId,
        universityId: raw.universityId,
        courseId: raw.courseId,
        itemId: raw.itemId,
        courseTitle: cLookup?.title,
        itemTitle: iTitle,
        queuedAt: raw.queuedAt,
        readable: false,
        reason:
          "Encrypted with your forgotten offline PIN, so it could not be sent automatically",
      });
    }
  }

  return {
    ok: true,
    email,
    displayName: verified.displayName,
    studentId: verified.studentId,
    sentCount: flush.sent,
    droppedErrors: flush.droppedErrors,
    coursesToRemove,
    unsentSubmissionsToRemove,
    unreadableCourseCount,
    unreadableQueueCount,
    lockedQueueCount: flush.locked ? (flush.lockedCount ?? rawQueue.length) : 0,
  };
}

/**
 * Step 2 of a forgotten offline PIN reset:
 * Re-verifies the online session, enforces explicit confirmation whenever any
 * offline courses or unsent hand-ins will be deleted, removes all old
 * encrypted records (leaving zero undecryptable leftovers), and sets the new
 * offline PIN.
 */
export async function confirmForgottenOfflinePinReset(params: {
  email: string;
  newOfflinePin: string;
  confirmed: boolean;
  fetcher?: typeof fetch;
}): Promise<ConfirmForgottenPinResetResult> {
  const email = params.email.trim().toLowerCase();
  const fetcher = params.fetcher ?? fetch;
  if (!email) {
    return { ok: false, error: "Choose an account first." };
  }

  const verified = await verifyOnlineSessionForEmail(email, fetcher);
  if (!verified.ok) {
    return { ok: false, error: verified.error, requiresOnlineSignIn: true };
  }

  const rawCourses = (
    await idbGetAll<EncryptedCourseRecord>("courses")
  ).filter((c) => c.ownerEmail?.toLowerCase() === email);
  const rawQueue = (await idbGetAll<EncryptedQueueRecord>("queue")).filter(
    (q) => q.ownerEmail?.toLowerCase() === email,
  );

  if ((rawCourses.length > 0 || rawQueue.length > 0) && !params.confirmed) {
    return {
      ok: false,
      error:
        "Review and confirm the list of offline courses and unsent hand-ins that will be removed before resetting your offline PIN.",
    };
  }

  try {
    const res = await resetOfflineAccountPin({
      email,
      displayName: verified.displayName,
      studentId: verified.studentId,
      newOfflinePin: params.newOfflinePin,
    });
    return {
      ok: true,
      account: res.account,
      key: res.key,
      removedCourses: res.removedCourses,
      removedQueue: res.removedQueue,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : "Could not reset offline PIN.",
    };
  }
}
