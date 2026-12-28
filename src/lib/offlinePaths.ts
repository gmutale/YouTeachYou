import { idbDelete, idbGetAll, idbPut } from "./idb.ts";
import {
  decryptJsonPayload,
  type EncryptedEnvelope,
  encryptJsonPayload,
  getUnlockedOfflineKey,
  isEncryptedEnvelope,
} from "./offlineAuth.ts";
import type { OfflineLearningPath } from "./types.ts";

export interface EncryptedPathRecord extends EncryptedEnvelope {
  storageKey: string;
  ownerEmail: string;
}

export interface OfflinePathsLoadResult {
  paths: OfflineLearningPath[];
  unreadableCount: number;
  unreadableKeys: string[];
}

export function pathStorageKey(ownerEmail: string, goalId: string): string {
  return `${ownerEmail.toLowerCase()}::path::${goalId}`;
}

export async function loadOfflineLearningPathsWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflinePathsLoadResult> {
  if (!ownerEmail) {
    return { paths: [], unreadableCount: 0, unreadableKeys: [] };
  }
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    return { paths: [], unreadableCount: 0, unreadableKeys: [] };
  }

  const all = await idbGetAll<EncryptedPathRecord>("paths");
  const mine = all.filter((p) => p.ownerEmail?.toLowerCase() === norm);
  const decrypted: OfflineLearningPath[] = [];
  const unreadableKeys: string[] = [];

  for (const record of mine) {
    const storageKey = record.storageKey;
    if (!isEncryptedEnvelope(record)) {
      unreadableKeys.push(storageKey);
      continue;
    }
    try {
      const parsed = await decryptJsonPayload<OfflineLearningPath>(
        activeKey,
        record,
      );
      decrypted.push(parsed);
    } catch {
      unreadableKeys.push(storageKey);
    }
  }

  return {
    paths: decrypted.sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
    unreadableCount: unreadableKeys.length,
    unreadableKeys,
  };
}

export async function loadOfflineLearningPaths(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineLearningPath[]> {
  const report = await loadOfflineLearningPathsWithReport(ownerEmail, key);
  return report.paths;
}

export async function saveOfflineLearningPath(
  path: OfflineLearningPath,
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineLearningPath[]> {
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving learning paths offline.",
    );
  }
  const storageKey = pathStorageKey(norm, path.goalId);
  const envelope = await encryptJsonPayload(activeKey, path);
  const stored: EncryptedPathRecord = {
    storageKey,
    ownerEmail: norm,
    ...envelope,
  };
  await idbPut("paths", stored);
  return loadOfflineLearningPaths(norm, activeKey);
}

/**
 * Replaces the account's encrypted offline learning paths snapshot with `paths`,
 * removing any previously saved paths that the learner has since deleted.
 */
export async function syncOfflineLearningPaths(
  paths: OfflineLearningPath[],
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineLearningPath[]> {
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving learning paths offline.",
    );
  }

  const nextKeys = new Set<string>();
  for (const path of paths) {
    const storageKey = pathStorageKey(norm, path.goalId);
    nextKeys.add(storageKey);
    const envelope = await encryptJsonPayload(activeKey, path);
    const stored: EncryptedPathRecord = {
      storageKey,
      ownerEmail: norm,
      ...envelope,
    };
    await idbPut("paths", stored);
  }

  const existing = await idbGetAll<EncryptedPathRecord>("paths");
  for (const rec of existing) {
    if (rec.ownerEmail?.toLowerCase() === norm && !nextKeys.has(rec.storageKey)) {
      await idbDelete("paths", rec.storageKey);
    }
  }

  return loadOfflineLearningPaths(norm, activeKey);
}

export async function removeOfflineLearningPath(
  ownerEmail: string,
  goalId: string,
  key?: CryptoKey,
): Promise<OfflineLearningPath[]> {
  const norm = ownerEmail.toLowerCase();
  await idbDelete("paths", pathStorageKey(norm, goalId));
  return loadOfflineLearningPaths(norm, key);
}
