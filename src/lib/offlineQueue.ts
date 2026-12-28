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

import type { TeachBackTranslation, TeachBackVisibility } from "./types.ts";

export type QueuedEntryKind =
  | "assignment"
  | "quiz"
  | "discussion"
  | "circle-post"
  | "teach-back"
  | "teach-back-comment";

export interface QueuedTeachBackPhotoInput {
  fileName: string;
  altText?: string;
  fileUrl?: string;
  file?: Blob;
}

export interface QueuedTeachBackAudioInput {
  fileName: string;
  fileUrl?: string;
  file?: Blob;
  durationSeconds?: number;
}

export interface QueuedQuizResponseInput {
  questionId: string;
  selectedOptionIndex?: number;
  shortAnswer?: string;
  openText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentFile?: Blob;
}

export interface QueuedSubmission {
  localId: string;
  kind?: QueuedEntryKind; // defaults to "assignment" for backwards compatibility
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  // Assignment fields:
  answerText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentFile?: Blob;
  // Quiz fields (when kind === "quiz"):
  quizId?: string;
  quizTitle?: string;
  quizResponses?: QueuedQuizResponseInput[];
  // Discussion fields (when kind === "discussion"):
  postBody?: string;
  parentPostId?: string;
  // Study circle post fields (when kind === "circle-post"):
  circleId?: string;
  circleName?: string;
  postKind?: "message" | "nudge";
  // Teach-back fields (when kind === "teach-back"):
  teachBackTitle?: string;
  teachBackBody?: string;
  teachBackLanguage?: string;
  teachBackPhotos?: QueuedTeachBackPhotoInput[];
  teachBackAudio?: QueuedTeachBackAudioInput;
  teachBackAudioTranscript?: string;
  teachBackTranslations?: Record<string, TeachBackTranslation>;
  teachBackVisibility?: TeachBackVisibility;
  teachBackSubmitForReview?: boolean;
  teachBackCreditOnCertificate?: boolean;
  teachBackCreditOnLearningPath?: boolean;
  // Teach-back comment fields (when kind === "teach-back-comment"):
  teachBackId?: string;
  queuedAt: string;
}

interface SerializedQueuedQuizResponse {
  questionId: string;
  selectedOptionIndex?: number;
  shortAnswer?: string;
  openText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentDataBase64?: string;
  attachmentMimeType?: string;
}

interface SerializedQueuedTeachBackPhoto {
  fileName: string;
  altText?: string;
  fileUrl?: string;
  dataBase64?: string;
  mimeType?: string;
}

interface SerializedQueuedTeachBackAudio {
  fileName: string;
  fileUrl?: string;
  dataBase64?: string;
  mimeType?: string;
  durationSeconds?: number;
}

interface SerializedQueuedSubmission {
  localId: string;
  kind?: QueuedEntryKind;
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  answerText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  attachmentDataBase64?: string;
  attachmentMimeType?: string;
  quizId?: string;
  quizTitle?: string;
  quizResponses?: SerializedQueuedQuizResponse[];
  postBody?: string;
  parentPostId?: string;
  circleId?: string;
  circleName?: string;
  postKind?: "message" | "nudge";
  teachBackTitle?: string;
  teachBackBody?: string;
  teachBackLanguage?: string;
  teachBackPhotos?: SerializedQueuedTeachBackPhoto[];
  teachBackAudio?: SerializedQueuedTeachBackAudio;
  teachBackAudioTranscript?: string;
  teachBackTranslations?: Record<string, TeachBackTranslation>;
  teachBackVisibility?: TeachBackVisibility;
  teachBackSubmitForReview?: boolean;
  teachBackCreditOnCertificate?: boolean;
  teachBackCreditOnLearningPath?: boolean;
  teachBackId?: string;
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
  let quizResponses: SerializedQueuedQuizResponse[] | undefined;
  if (record.quizResponses) {
    quizResponses = [];
    for (const r of record.quizResponses) {
      let rBase64: string | undefined;
      let rMime: string | undefined;
      if (r.attachmentFile) {
        const ab = await r.attachmentFile.arrayBuffer();
        rBase64 = bytesToBase64(new Uint8Array(ab));
        rMime = r.attachmentFile.type || "application/octet-stream";
      }
      quizResponses.push({
        questionId: r.questionId,
        selectedOptionIndex: r.selectedOptionIndex,
        shortAnswer: r.shortAnswer,
        openText: r.openText,
        attachmentName: r.attachmentName,
        attachmentUrl: r.attachmentUrl,
        attachmentDataBase64: rBase64,
        attachmentMimeType: rMime,
      });
    }
  }
  let teachBackPhotos: SerializedQueuedTeachBackPhoto[] | undefined;
  if (record.teachBackPhotos) {
    teachBackPhotos = [];
    for (const p of record.teachBackPhotos) {
      let dataBase64: string | undefined;
      let mimeType: string | undefined;
      if (p.file) {
        const ab = await p.file.arrayBuffer();
        dataBase64 = bytesToBase64(new Uint8Array(ab));
        mimeType = p.file.type || "image/jpeg";
      }
      teachBackPhotos.push({
        fileName: p.fileName,
        altText: p.altText,
        fileUrl: p.fileUrl,
        dataBase64,
        mimeType,
      });
    }
  }
  let teachBackAudio: SerializedQueuedTeachBackAudio | undefined;
  if (record.teachBackAudio) {
    let dataBase64: string | undefined;
    let mimeType: string | undefined;
    if (record.teachBackAudio.file) {
      const ab = await record.teachBackAudio.file.arrayBuffer();
      dataBase64 = bytesToBase64(new Uint8Array(ab));
      mimeType = record.teachBackAudio.file.type || "audio/webm";
    }
    teachBackAudio = {
      fileName: record.teachBackAudio.fileName,
      fileUrl: record.teachBackAudio.fileUrl,
      dataBase64,
      mimeType,
      durationSeconds: record.teachBackAudio.durationSeconds,
    };
  }
  return {
    localId: record.localId,
    kind: record.kind,
    ownerEmail: record.ownerEmail,
    universityId: record.universityId,
    courseId: record.courseId,
    itemId: record.itemId,
    answerText: record.answerText,
    attachmentName: record.attachmentName,
    attachmentUrl: record.attachmentUrl,
    attachmentDataBase64,
    attachmentMimeType,
    quizId: record.quizId,
    quizTitle: record.quizTitle,
    quizResponses,
    postBody: record.postBody,
    parentPostId: record.parentPostId,
    circleId: record.circleId,
    circleName: record.circleName,
    postKind: record.postKind,
    teachBackTitle: record.teachBackTitle,
    teachBackBody: record.teachBackBody,
    teachBackLanguage: record.teachBackLanguage,
    teachBackPhotos,
    teachBackAudio,
    teachBackAudioTranscript: record.teachBackAudioTranscript,
    teachBackTranslations: record.teachBackTranslations,
    teachBackVisibility: record.teachBackVisibility,
    teachBackSubmitForReview: record.teachBackSubmitForReview,
    teachBackCreditOnCertificate: record.teachBackCreditOnCertificate,
    teachBackCreditOnLearningPath: record.teachBackCreditOnLearningPath,
    teachBackId: record.teachBackId,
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
  const quizResponses = payload.quizResponses?.map((r) => {
    let file: Blob | undefined;
    if (r.attachmentDataBase64) {
      const bytes = base64ToBytes(r.attachmentDataBase64);
      file = new Blob([bytes], {
        type: r.attachmentMimeType || "application/octet-stream",
      });
    }
    return {
      questionId: r.questionId,
      selectedOptionIndex: r.selectedOptionIndex,
      shortAnswer: r.shortAnswer,
      openText: r.openText,
      attachmentName: r.attachmentName,
      attachmentUrl: r.attachmentUrl,
      attachmentFile: file,
    };
  });
  const teachBackPhotos = payload.teachBackPhotos?.map((p) => {
    let file: Blob | undefined;
    if (p.dataBase64) {
      const bytes = base64ToBytes(p.dataBase64);
      file = new Blob([bytes], { type: p.mimeType || "image/jpeg" });
    }
    return {
      fileName: p.fileName,
      altText: p.altText,
      fileUrl: p.fileUrl,
      file,
    };
  });
  let teachBackAudio: QueuedTeachBackAudioInput | undefined;
  if (payload.teachBackAudio) {
    let file: Blob | undefined;
    if (payload.teachBackAudio.dataBase64) {
      const bytes = base64ToBytes(payload.teachBackAudio.dataBase64);
      file = new Blob([bytes], {
        type: payload.teachBackAudio.mimeType || "audio/webm",
      });
    }
    teachBackAudio = {
      fileName: payload.teachBackAudio.fileName,
      fileUrl: payload.teachBackAudio.fileUrl,
      file,
      durationSeconds: payload.teachBackAudio.durationSeconds,
    };
  }
  return {
    localId,
    kind: payload.kind,
    ownerEmail,
    universityId: payload.universityId,
    courseId: payload.courseId,
    itemId: payload.itemId,
    answerText: payload.answerText,
    attachmentName: payload.attachmentName,
    attachmentUrl: payload.attachmentUrl,
    attachmentFile,
    quizId: payload.quizId,
    quizTitle: payload.quizTitle,
    quizResponses,
    postBody: payload.postBody,
    parentPostId: payload.parentPostId,
    circleId: payload.circleId,
    circleName: payload.circleName,
    postKind: payload.postKind,
    teachBackTitle: payload.teachBackTitle,
    teachBackBody: payload.teachBackBody,
    teachBackLanguage: payload.teachBackLanguage,
    teachBackPhotos,
    teachBackAudio,
    teachBackAudioTranscript: payload.teachBackAudioTranscript,
    teachBackTranslations: payload.teachBackTranslations,
    teachBackVisibility: payload.teachBackVisibility,
    teachBackSubmitForReview: payload.teachBackSubmitForReview,
    teachBackCreditOnCertificate: payload.teachBackCreditOnCertificate,
    teachBackCreditOnLearningPath: payload.teachBackCreditOnLearningPath,
    teachBackId: payload.teachBackId,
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
      const kind = item.kind ?? "assignment";

      if (kind === "quiz") {
        const uploadedResponses: Array<{
          questionId: string;
          selectedOptionIndex?: number;
          shortAnswer?: string;
          openText?: string;
          attachmentName?: string;
          attachmentUrl?: string;
        }> = [];
        let abortQuizItem = false;
        let updatedQuizResponses = item.quizResponses
          ? [...item.quizResponses]
          : [];

        for (let idx = 0; idx < updatedQuizResponses.length; idx++) {
          const qr = updatedQuizResponses[idx];
          let attachmentUrl = qr.attachmentUrl;
          if (!attachmentUrl && qr.attachmentFile) {
            const fd = new FormData();
            fd.append(
              "file",
              qr.attachmentFile,
              qr.attachmentName || "quiz-photo",
            );
            fd.append("scope", "submission");
            fd.append("universityId", item.universityId);
            fd.append("courseId", item.courseId);
            if (item.itemId) fd.append("itemId", item.itemId);
            fd.append("expectedOwnerEmail", norm);

            const upRes = await fetcher("/api/uploads", {
              method: "POST",
              body: fd,
            });
            if (upRes.status === 401 || upRes.status >= 500) {
              abortQuizItem = true;
              break;
            }
            if (!upRes.ok) {
              const err = (await upRes.json().catch(() => ({}))) as {
                error?: string;
              };
              droppedErrors.push(
                err.error ||
                  `Quiz attachment "${qr.attachmentName}" was rejected.`,
              );
              await idbDelete("queue", item.localId);
              abortQuizItem = true;
              break;
            }
            const upData = (await upRes.json()) as { url: string };
            attachmentUrl = upData.url;
            updatedQuizResponses = updatedQuizResponses.map((entry, j) =>
              j === idx
                ? { ...entry, attachmentUrl, attachmentFile: undefined }
                : entry,
            );
            await putEncryptedSubmission(
              { ...item, quizResponses: updatedQuizResponses },
              activeKey,
            );
          }
          uploadedResponses.push({
            questionId: qr.questionId,
            selectedOptionIndex: qr.selectedOptionIndex,
            shortAnswer: qr.shortAnswer,
            openText: qr.openText,
            attachmentName: qr.attachmentName,
            attachmentUrl,
          });
        }

        if (abortQuizItem) continue;

        const res = await fetcher("/api/quizzes/attempts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quizId: item.quizId,
            responses: uploadedResponses,
            expectedOwnerEmail: norm,
          }),
        });
        if (res.ok) {
          sent += 1;
          await idbDelete("queue", item.localId);
        } else if (res.status === 401 || res.status >= 500) {
          continue;
        } else {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error ||
              "A queued quiz answer was refused and removed from your queue.",
          );
          await idbDelete("queue", item.localId);
        }
        continue;
      }

      if (kind === "circle-post") {
        if (!item.circleId) {
          droppedErrors.push(
            "A queued study circle post was missing its circle ID and was removed.",
          );
          await idbDelete("queue", item.localId);
          continue;
        }
        const res = await fetcher(
          `/api/circles/${encodeURIComponent(item.circleId)}/posts`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              body: item.postBody,
              kind: item.postKind ?? "message",
              expectedOwnerEmail: norm,
            }),
          },
        );
        if (res.ok) {
          sent += 1;
          await idbDelete("queue", item.localId);
        } else if (res.status === 401 || res.status >= 500) {
          continue;
        } else {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error ||
              "A queued study circle post was refused and removed from your queue.",
          );
          await idbDelete("queue", item.localId);
        }
        continue;
      }

      if (kind === "teach-back") {
        let abortTb = false;
        let currentItem: QueuedSubmission = {
          ...item,
          teachBackPhotos: item.teachBackPhotos ? [...item.teachBackPhotos] : [],
          teachBackAudio: item.teachBackAudio ? { ...item.teachBackAudio } : undefined,
        };

        // 1. Upload any queued photos
        const uploadedPhotos: Array<{
          fileUrl: string;
          fileName: string;
          altText?: string;
        }> = [];
        for (let idx = 0; idx < (currentItem.teachBackPhotos?.length ?? 0); idx++) {
          const photo = currentItem.teachBackPhotos![idx];
          let fileUrl = photo.fileUrl;
          if (!fileUrl && photo.file) {
            const fd = new FormData();
            fd.append("file", photo.file, photo.fileName || `photo-${idx + 1}.jpg`);
            fd.append("scope", "teachback");
            fd.append("universityId", item.universityId);
            fd.append("courseId", item.courseId);
            if (item.itemId) fd.append("itemId", item.itemId);
            fd.append("expectedOwnerEmail", norm);

            const upRes = await fetcher("/api/uploads", {
              method: "POST",
              body: fd,
            });
            if (upRes.status === 401 || upRes.status >= 500) {
              abortTb = true;
              break;
            }
            if (!upRes.ok) {
              const err = (await upRes.json().catch(() => ({}))) as {
                error?: string;
              };
              droppedErrors.push(
                err.error ||
                  `Teach-back photo "${photo.fileName}" was rejected.`,
              );
              await idbDelete("queue", item.localId);
              abortTb = true;
              break;
            }
            const upData = (await upRes.json()) as { url: string };
            fileUrl = upData.url;
            const nextPhotos = currentItem.teachBackPhotos!.map((entry, j) =>
              j === idx ? { ...entry, fileUrl, file: undefined } : entry,
            );
            currentItem = { ...currentItem, teachBackPhotos: nextPhotos };
            await putEncryptedSubmission(currentItem, activeKey);
          }
          if (fileUrl) {
            uploadedPhotos.push({
              fileUrl,
              fileName: photo.fileName,
              altText: photo.altText,
            });
          }
        }
        if (abortTb) continue;

        // 2. Upload queued audio recording if present
        let uploadedAudio:
          | { fileUrl: string; fileName: string; durationSeconds?: number }
          | undefined;
        if (currentItem.teachBackAudio) {
          let audioUrl = currentItem.teachBackAudio.fileUrl;
          if (!audioUrl && currentItem.teachBackAudio.file) {
            const fd = new FormData();
            fd.append(
              "file",
              currentItem.teachBackAudio.file,
              currentItem.teachBackAudio.fileName || "teach-back-audio.webm",
            );
            fd.append("scope", "teachback");
            fd.append("universityId", item.universityId);
            fd.append("courseId", item.courseId);
            if (item.itemId) fd.append("itemId", item.itemId);
            fd.append("expectedOwnerEmail", norm);

            const upRes = await fetcher("/api/uploads", {
              method: "POST",
              body: fd,
            });
            if (upRes.status === 401 || upRes.status >= 500) {
              continue;
            }
            if (!upRes.ok) {
              const err = (await upRes.json().catch(() => ({}))) as {
                error?: string;
              };
              droppedErrors.push(
                err.error ||
                  `Teach-back audio "${currentItem.teachBackAudio.fileName}" was rejected.`,
              );
              await idbDelete("queue", item.localId);
              continue;
            }
            const upData = (await upRes.json()) as { url: string };
            audioUrl = upData.url;
            currentItem = {
              ...currentItem,
              teachBackAudio: {
                ...currentItem.teachBackAudio,
                fileUrl: audioUrl,
                file: undefined,
              },
            };
            await putEncryptedSubmission(currentItem, activeKey);
          }
          if (audioUrl) {
            uploadedAudio = {
              fileUrl: audioUrl,
              fileName: currentItem.teachBackAudio.fileName,
              durationSeconds: currentItem.teachBackAudio.durationSeconds,
            };
          }
        }

        // 3. Submit the teach-back record
        const res = await fetcher("/api/teach-backs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            universityId: item.universityId,
            courseId: item.courseId,
            itemId: item.itemId,
            title: item.teachBackTitle,
            body: item.teachBackBody,
            language: item.teachBackLanguage,
            photos: uploadedPhotos,
            audio: uploadedAudio,
            audioTranscript: item.teachBackAudioTranscript,
            translations: item.teachBackTranslations,
            visibility: item.teachBackVisibility ?? "class",
            submitForReview: item.teachBackSubmitForReview,
            creditOnCertificate: item.teachBackCreditOnCertificate,
            creditOnLearningPath: item.teachBackCreditOnLearningPath,
            expectedOwnerEmail: norm,
          }),
        });
        if (res.ok) {
          sent += 1;
          await idbDelete("queue", item.localId);
        } else if (res.status === 401 || res.status >= 500) {
          continue;
        } else {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error ||
              "A queued teach-back was refused and removed from your queue.",
          );
          await idbDelete("queue", item.localId);
        }
        continue;
      }

      if (kind === "teach-back-comment") {
        if (!item.teachBackId) {
          droppedErrors.push(
            "A queued teach-back comment was missing its teach-back ID and was removed.",
          );
          await idbDelete("queue", item.localId);
          continue;
        }
        const res = await fetcher(
          `/api/teach-backs/${encodeURIComponent(item.teachBackId)}/comments`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              body: item.postBody,
              parentCommentId: item.parentPostId,
              expectedOwnerEmail: norm,
            }),
          },
        );
        if (res.ok) {
          sent += 1;
          await idbDelete("queue", item.localId);
        } else if (res.status === 401 || res.status >= 500) {
          continue;
        } else {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error ||
              "A queued teach-back comment was refused and removed from your queue.",
          );
          await idbDelete("queue", item.localId);
        }
        continue;
      }

      if (kind === "discussion") {
        const res = await fetcher("/api/discussions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            universityId: item.universityId,
            courseId: item.courseId,
            itemId: item.itemId,
            body: item.postBody,
            parentPostId: item.parentPostId,
            expectedOwnerEmail: norm,
          }),
        });
        if (res.ok) {
          sent += 1;
          await idbDelete("queue", item.localId);
        } else if (res.status === 401 || res.status >= 500) {
          continue;
        } else {
          const err = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          droppedErrors.push(
            err.error ||
              "A queued discussion post was refused and removed from your queue.",
          );
          await idbDelete("queue", item.localId);
        }
        continue;
      }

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
