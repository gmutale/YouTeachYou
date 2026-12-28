import { idbDelete, idbGetAll, idbPut } from "./idb.ts";
import {
  base64ToBytes,
  bytesToBase64,
  decryptJsonPayload,
  type EncryptedEnvelope,
  encryptJsonPayload,
  getUnlockedOfflineKey,
  isEncryptedEnvelope,
} from "./offlineAuth.ts";

export interface QueuedSubmission {
  localId: string;
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  answerText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentFile?: Blob;
  queuedAt: string;
}

interface SerializedQueuedSubmission {
  localId: string;
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  answerText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentDataBase64?: string;
  attachmentMimeType?: string;
  queuedAt: string;
}

export interface EncryptedQueueRecord extends EncryptedEnvelope {
  localId: string;
  ownerEmail: string;
  // Non-sensitive identifiers so forgotten-PIN warnings can tell the student
  // which course/assignment an encrypted hand-in belongs to without exposing
  // answers, filenames, or attachment bytes.
  universityId?: string;
  courseId?: string;
  itemId?: string;
  queuedAt?: string;
}

export interface SubmissionQueueLoadResult {
  submissions: QueuedSubmission[];
  unreadableCount: number;
  unreadableIds: string[];
}

export const MAX_OFFLINE_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

async function serializeSubmission(
  record: QueuedSubmission,
): Promise<SerializedQueuedSubmission> {
  let attachmentDataBase64: string | undefined;
  let attachmentMimeType: string | undefined;
  if (record.attachmentFile) {
    const ab = await record.attachmentFile.arrayBuffer();
    attachmentDataBase64 = bytesToBase64(new Uint8Array(ab));
    attachmentMimeType = record.attachmentFile.type || "application/octet-stream";
  }
  return {
    localId: record.localId,
    ownerEmail: record.ownerEmail,
    universityId: record.universityId,
    courseId: record.courseId,
    itemId: record.itemId,
    answerText: record.answerText,
    attachmentName: record.attachmentName,
    attachmentUrl: record.attachmentUrl,
    attachmentDataBase64,
    attachmentMimeType,
    queuedAt: record.queuedAt,
  };
}

function deserializeSubmission(
  payload: SerializedQueuedSubmission,
  ownerEmail: string,
  localId: string,
): QueuedSubmission {
  let attachmentFile: Blob | undefined;
  if (payload.attachmentDataBase64) {
    const bytes = base64ToBytes(payload.attachmentDataBase64);
    attachmentFile = new Blob([bytes], {
      type: payload.attachmentMimeType || "application/octet-stream",
    });
  }
  return {
    localId,
    ownerEmail,
    universityId: payload.universityId,
    courseId: payload.courseId,
    itemId: payload.itemId,
    answerText: payload.answerText,
    attachmentName: payload.attachmentName,
    attachmentUrl: payload.attachmentUrl,
    attachmentFile,
    queuedAt: payload.queuedAt,
  };
}

async function putEncryptedSubmission(
  record: QueuedSubmission,
  key: CryptoKey,
): Promise<void> {
  const serialized = await serializeSubmission(record);
  const envelope = await encryptJsonPayload(key, serialized);
  const stored: EncryptedQueueRecord = {
    localId: record.localId,
    ownerEmail: record.ownerEmail,
    universityId: record.universityId,
    courseId: record.courseId,
    itemId: record.itemId,
    queuedAt: record.queuedAt,
    ...envelope,
  };
  await idbPut("queue", stored);
}

export async function loadSubmissionQueueWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<SubmissionQueueLoadResult> {
  if (!ownerEmail) {
    return { submissions: [], unreadableCount: 0, unreadableIds: [] };
  }
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    return { submissions: [], unreadableCount: 0, unreadableIds: [] };
  }

  const all = await idbGetAll<EncryptedQueueRecord>("queue");
  const mine = all.filter((q) => q.ownerEmail?.toLowerCase() === norm);
  const decrypted: QueuedSubmission[] = [];
  const unreadableIds: string[] = [];

  for (const record of mine) {
    const localId = record.localId;
    if (!isEncryptedEnvelope(record)) {
      unreadableIds.push(localId);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<SerializedQueuedSubmission>(
        activeKey,
        record,
      );
      decrypted.push(deserializeSubmission(payload, norm, localId));
    } catch {
      // Wrong key or tampered ciphertext — count and report instead of skipping silently
      unreadableIds.push(localId);
    }
  }

  return {
    submissions: decrypted.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)),
    unreadableCount: unreadableIds.length,
    unreadableIds,
  };
}

export async function loadSubmissionQueue(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<QueuedSubmission[]> {
  const result = await loadSubmissionQueueWithReport(ownerEmail, key);
  return result.submissions;
}

export async function enqueueSubmission(
  entry: Omit<QueuedSubmission, "localId" | "queuedAt">,
  key?: CryptoKey,
): Promise<QueuedSubmission[]> {
  const norm = entry.ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before queueing hand-ins offline.",
    );
  }
  const record: QueuedSubmission = {
    ...entry,
    ownerEmail: norm,
    localId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    queuedAt: new Date().toISOString(),
  };
  await putEncryptedSubmission(record, activeKey);
  return loadSubmissionQueue(norm, activeKey);
}

export interface FlushResult {
  sent: number;
  remaining: QueuedSubmission[];
  droppedErrors: string[];
  unreadableCount: number;
  locked?: boolean;
  lockedCount?: number;
}

export async function flushSubmissionQueue(
  currentOwnerEmail: string,
  fetcher: typeof fetch = fetch,
  key?: CryptoKey,
): Promise<FlushResult> {
  if (!currentOwnerEmail) {
    return { sent: 0, remaining: [], droppedErrors: [], unreadableCount: 0 };
  }
  const norm = currentOwnerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    const raw = await idbGetAll<EncryptedQueueRecord>("queue");
    const lockedCount = raw.filter(
      (q) => q.ownerEmail?.toLowerCase() === norm,
    ).length;
    return {
      sent: 0,
      remaining: [],
      droppedErrors: [],
      unreadableCount: 0,
      locked: true,
      lockedCount,
    };
  }

  const initial = await loadSubmissionQueueWithReport(norm, activeKey);
  const mine = initial.submissions;
  if (!mine.length) {
    return {
      sent: 0,
      remaining: [],
      droppedErrors: [],
      unreadableCount: initial.unreadableCount,
    };
  }

  let sent = 0;
  const droppedErrors: string[] = [];

  for (const item of mine) {
    try {
      let attachmentUrl = item.attachmentUrl;
      const attachmentName = item.attachmentName;

      // Upload queued Blob first if not yet uploaded
      if (!attachmentUrl && item.attachmentFile) {
        const fd = new FormData();
        fd.append(
          "file",
          item.attachmentFile,
          attachmentName || "attachment",
        );
        fd.append("scope", "submission");
        fd.append("universityId", item.universityId);
        fd.append("courseId", item.courseId);
        fd.append("itemId", item.itemId);
        fd.append("expectedOwnerEmail", norm);

        const upRes = await fetcher("/api/uploads", {
          method: "POST",
          body: fd,
        });
        if (upRes.status === 401 || upRes.status >= 500) {
          continue; // Keep in queue until signed in as matching owner or server recovers
        }
        if (!upRes.ok) {
          const err = (await upRes.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error || `Attachment "${attachmentName}" was rejected.`,
          );
          await idbDelete("queue", item.localId);
          continue;
        }
        const upData = (await upRes.json()) as { url: string };
        attachmentUrl = upData.url;
        // Persist uploaded URL (encrypted) immediately so we never re-upload on retry
        await putEncryptedSubmission(
          {
            ...item,
            attachmentUrl,
            attachmentFile: undefined,
          },
          activeKey,
        );
      }

      const res = await fetcher("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId: item.universityId,
          courseId: item.courseId,
          itemId: item.itemId,
          answerText: item.answerText,
          attachmentName,
          attachmentUrl,
          expectedOwnerEmail: norm,
        }),
      });

      if (res.ok) {
        sent += 1;
        await idbDelete("queue", item.localId);
      } else if (res.status === 401 || res.status >= 500) {
        // Keep queued: 401 means not signed in / wrong account on shared device; 5xx is transient
        continue;
      } else {
        // 403 (e.g. not enrolled) or permanent 4xx: remove from queue and tell the learner
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        droppedErrors.push(
          err.error ||
            "A queued hand-in was refused and removed from your queue.",
        );
        await idbDelete("queue", item.localId);
      }
    } catch {
      // Network error: keep queued
      continue;
    }
  }

  const after = await loadSubmissionQueueWithReport(norm, activeKey);
  return {
    sent,
    remaining: after.submissions,
    droppedErrors,
    unreadableCount: after.unreadableCount,
  };
}
