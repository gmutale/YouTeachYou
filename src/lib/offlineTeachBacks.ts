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
import {
  enqueueSubmission,
  type QueuedSubmission,
} from "./offlineQueue.ts";
import type { TeachBackTranslation, TeachBackVisibility } from "./types.ts";

export interface OfflineTeachBackDraftPhoto {
  fileName: string;
  altText?: string;
  file?: Blob;
  fileUrl?: string;
}

export interface OfflineTeachBackDraftAudio {
  fileName: string;
  file?: Blob;
  fileUrl?: string;
  durationSeconds?: number;
}

export interface OfflineTeachBackDraft {
  draftId: string;
  storageKey?: string;
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  title: string;
  body: string;
  language?: string;
  photos: OfflineTeachBackDraftPhoto[];
  audio?: OfflineTeachBackDraftAudio;
  audioTranscript?: string;
  translations?: Record<string, TeachBackTranslation>;
  visibility: TeachBackVisibility;
  submitForReview: boolean;
  creditOnCertificate: boolean;
  creditOnLearningPath: boolean;
  updatedAt: string;
}

interface SerializedDraftPhoto {
  fileName: string;
  altText?: string;
  fileUrl?: string;
  dataBase64?: string;
  mimeType?: string;
}

interface SerializedDraftAudio {
  fileName: string;
  fileUrl?: string;
  dataBase64?: string;
  mimeType?: string;
  durationSeconds?: number;
}

interface SerializedOfflineTeachBackDraft {
  draftId: string;
  ownerEmail: string;
  universityId: string;
  courseId: string;
  itemId: string;
  title: string;
  body: string;
  language?: string;
  photos: SerializedDraftPhoto[];
  audio?: SerializedDraftAudio;
  audioTranscript?: string;
  translations?: Record<string, TeachBackTranslation>;
  visibility: TeachBackVisibility;
  submitForReview: boolean;
  creditOnCertificate: boolean;
  creditOnLearningPath: boolean;
  updatedAt: string;
}

export interface EncryptedTeachBackDraftRecord extends EncryptedEnvelope {
  storageKey: string;
  ownerEmail: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  updatedAt?: string;
}

export interface OfflineTeachBackDraftsLoadResult {
  drafts: OfflineTeachBackDraft[];
  unreadableCount: number;
  unreadableKeys: string[];
}

export function teachBackDraftStorageKey(ownerEmail: string, draftId: string) {
  return `${ownerEmail.toLowerCase()}::${draftId}`;
}

async function serializeDraft(
  draft: OfflineTeachBackDraft,
): Promise<SerializedOfflineTeachBackDraft> {
  const photos: SerializedDraftPhoto[] = [];
  for (const p of draft.photos ?? []) {
    let dataBase64: string | undefined;
    let mimeType: string | undefined;
    if (p.file) {
      const ab = await p.file.arrayBuffer();
      dataBase64 = bytesToBase64(new Uint8Array(ab));
      mimeType = p.file.type || "image/jpeg";
    }
    photos.push({
      fileName: p.fileName,
      altText: p.altText,
      fileUrl: p.fileUrl,
      dataBase64,
      mimeType,
    });
  }

  let audio: SerializedDraftAudio | undefined;
  if (draft.audio) {
    let dataBase64: string | undefined;
    let mimeType: string | undefined;
    if (draft.audio.file) {
      const ab = await draft.audio.file.arrayBuffer();
      dataBase64 = bytesToBase64(new Uint8Array(ab));
      mimeType = draft.audio.file.type || "audio/webm";
    }
    audio = {
      fileName: draft.audio.fileName,
      fileUrl: draft.audio.fileUrl,
      dataBase64,
      mimeType,
      durationSeconds: draft.audio.durationSeconds,
    };
  }

  return {
    draftId: draft.draftId,
    ownerEmail: draft.ownerEmail,
    universityId: draft.universityId,
    courseId: draft.courseId,
    itemId: draft.itemId,
    title: draft.title,
    body: draft.body,
    language: draft.language,
    photos,
    audio,
    audioTranscript: draft.audioTranscript,
    translations: draft.translations,
    visibility: draft.visibility,
    submitForReview: draft.submitForReview,
    creditOnCertificate: draft.creditOnCertificate,
    creditOnLearningPath: draft.creditOnLearningPath,
    updatedAt: draft.updatedAt,
  };
}

function deserializeDraft(
  payload: SerializedOfflineTeachBackDraft,
  ownerEmail: string,
  storageKey: string,
): OfflineTeachBackDraft {
  const photos: OfflineTeachBackDraftPhoto[] = (payload.photos ?? []).map(
    (p) => {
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
    },
  );

  let audio: OfflineTeachBackDraftAudio | undefined;
  if (payload.audio) {
    let file: Blob | undefined;
    if (payload.audio.dataBase64) {
      const bytes = base64ToBytes(payload.audio.dataBase64);
      file = new Blob([bytes], {
        type: payload.audio.mimeType || "audio/webm",
      });
    }
    audio = {
      fileName: payload.audio.fileName,
      fileUrl: payload.audio.fileUrl,
      file,
      durationSeconds: payload.audio.durationSeconds,
    };
  }

  return {
    draftId: payload.draftId,
    storageKey,
    ownerEmail,
    universityId: payload.universityId,
    courseId: payload.courseId,
    itemId: payload.itemId,
    title: payload.title,
    body: payload.body,
    language: payload.language,
    photos,
    audio,
    audioTranscript: payload.audioTranscript,
    translations: payload.translations,
    visibility: payload.visibility,
    submitForReview: Boolean(payload.submitForReview),
    creditOnCertificate: Boolean(payload.creditOnCertificate),
    creditOnLearningPath: Boolean(payload.creditOnLearningPath),
    updatedAt: payload.updatedAt,
  };
}

export async function loadOfflineTeachBackDraftsWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineTeachBackDraftsLoadResult> {
  if (!ownerEmail) {
    return { drafts: [], unreadableCount: 0, unreadableKeys: [] };
  }
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    return { drafts: [], unreadableCount: 0, unreadableKeys: [] };
  }

  const all = await idbGetAll<EncryptedTeachBackDraftRecord>("teachbacks");
  const mine = all.filter((d) => d.ownerEmail?.toLowerCase() === norm);
  const drafts: OfflineTeachBackDraft[] = [];
  const unreadableKeys: string[] = [];

  for (const record of mine) {
    const storageKey = record.storageKey;
    if (!isEncryptedEnvelope(record)) {
      unreadableKeys.push(storageKey);
      continue;
    }
    try {
      const payload = await decryptJsonPayload<SerializedOfflineTeachBackDraft>(
        activeKey,
        record,
      );
      drafts.push(deserializeDraft(payload, norm, storageKey));
    } catch {
      unreadableKeys.push(storageKey);
    }
  }

  return {
    drafts: drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    unreadableCount: unreadableKeys.length,
    unreadableKeys,
  };
}

export async function loadOfflineTeachBackDrafts(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineTeachBackDraft[]> {
  const res = await loadOfflineTeachBackDraftsWithReport(ownerEmail, key);
  return res.drafts;
}

export async function saveOfflineTeachBackDraft(
  draft: Omit<OfflineTeachBackDraft, "draftId" | "updatedAt" | "storageKey"> & {
    draftId?: string;
  },
  key?: CryptoKey,
): Promise<OfflineTeachBackDraft> {
  const norm = draft.ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving teach-back drafts offline.",
    );
  }
  const draftId =
    draft.draftId ||
    `tbd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const storageKey = teachBackDraftStorageKey(norm, draftId);
  const fullDraft: OfflineTeachBackDraft = {
    ...draft,
    ownerEmail: norm,
    draftId,
    storageKey,
    updatedAt: new Date().toISOString(),
  };

  const serialized = await serializeDraft(fullDraft);
  const envelope = await encryptJsonPayload(activeKey, serialized);
  const stored: EncryptedTeachBackDraftRecord = {
    storageKey,
    ownerEmail: norm,
    universityId: fullDraft.universityId,
    courseId: fullDraft.courseId,
    itemId: fullDraft.itemId,
    updatedAt: fullDraft.updatedAt,
    ...envelope,
  };
  await idbPut("teachbacks", stored);
  return fullDraft;
}

export async function deleteOfflineTeachBackDraft(
  ownerEmail: string,
  draftId: string,
): Promise<void> {
  await idbDelete("teachbacks", teachBackDraftStorageKey(ownerEmail, draftId));
}

/**
 * Moves a saved encrypted offline teach-back draft into the encrypted outbound
 * sync queue so its photos, audio, and text upload automatically when online.
 */
export async function queueOfflineTeachBackDraftForSend(
  draft: OfflineTeachBackDraft,
  key?: CryptoKey,
): Promise<QueuedSubmission[]> {
  const norm = draft.ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before queueing teach-backs offline.",
    );
  }
  const queue = await enqueueSubmission(
    {
      kind: "teach-back",
      ownerEmail: norm,
      universityId: draft.universityId,
      courseId: draft.courseId,
      itemId: draft.itemId,
      teachBackTitle: draft.title,
      teachBackBody: draft.body,
      teachBackLanguage: draft.language,
      teachBackPhotos: draft.photos,
      teachBackAudio: draft.audio,
      teachBackAudioTranscript: draft.audioTranscript,
      teachBackTranslations: draft.translations,
      teachBackVisibility: draft.visibility,
      teachBackSubmitForReview: draft.submitForReview,
      teachBackCreditOnCertificate: draft.creditOnCertificate,
      teachBackCreditOnLearningPath: draft.creditOnLearningPath,
    },
    activeKey,
  );
  await deleteOfflineTeachBackDraft(norm, draft.draftId);
  return queue;
}
