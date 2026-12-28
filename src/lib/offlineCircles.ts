import { idbDelete, idbGetAll, idbPut } from "./idb.ts";
import {
  decryptJsonPayload,
  type EncryptedEnvelope,
  encryptJsonPayload,
  getUnlockedOfflineKey,
  isEncryptedEnvelope,
} from "./offlineAuth.ts";
import type { OfflineStudyCircle } from "./types.ts";

export interface EncryptedCircleRecord extends EncryptedEnvelope {
  storageKey: string;
  ownerEmail: string;
}

export interface OfflineCirclesLoadResult {
  circles: OfflineStudyCircle[];
  unreadableCount: number;
  unreadableKeys: string[];
}

export function circleStorageKey(ownerEmail: string, circleId: string): string {
  return `${ownerEmail.toLowerCase()}::circle::${circleId}`;
}

export async function loadOfflineCirclesWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineCirclesLoadResult> {
  if (!ownerEmail) {
    return { circles: [], unreadableCount: 0, unreadableKeys: [] };
  }
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    return { circles: [], unreadableCount: 0, unreadableKeys: [] };
  }

  const all = await idbGetAll<EncryptedCircleRecord>("circles");
  const mine = all.filter((c) => c.ownerEmail?.toLowerCase() === norm);
  const decrypted: OfflineStudyCircle[] = [];
  const unreadableKeys: string[] = [];

  for (const record of mine) {
    const storageKey = record.storageKey;
    if (!isEncryptedEnvelope(record)) {
      unreadableKeys.push(storageKey);
      continue;
    }
    try {
      const circle = await decryptJsonPayload<OfflineStudyCircle>(
        activeKey,
        record,
      );
      decrypted.push(circle);
    } catch {
      unreadableKeys.push(storageKey);
    }
  }

  return {
    circles: decrypted.sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
    unreadableCount: unreadableKeys.length,
    unreadableKeys,
  };
}

export async function loadOfflineCircles(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineStudyCircle[]> {
  const report = await loadOfflineCirclesWithReport(ownerEmail, key);
  return report.circles;
}

export async function saveOfflineCircle(
  circle: OfflineStudyCircle,
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflineStudyCircle[]> {
  const norm = ownerEmail.toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving study circles offline.",
    );
  }
  const storageKey = circleStorageKey(norm, circle.circleId);
  const envelope = await encryptJsonPayload(activeKey, circle);
  const stored: EncryptedCircleRecord = {
    storageKey,
    ownerEmail: norm,
    ...envelope,
  };
  await idbPut("circles", stored);
  return loadOfflineCircles(norm, activeKey);
}

export async function removeOfflineCircle(
  ownerEmail: string,
  circleId: string,
  key?: CryptoKey,
): Promise<OfflineStudyCircle[]> {
  const norm = ownerEmail.toLowerCase();
  await idbDelete("circles", circleStorageKey(norm, circleId));
  return loadOfflineCircles(norm, key);
}

/**
 * Merges standalone saved circles with circles embedded in downloaded course
 * packages, keeping the freshest saved snapshot per circleId.
 */
export function mergeOfflineCircles(
  standalone: OfflineStudyCircle[],
  fromPackages: OfflineStudyCircle[],
): OfflineStudyCircle[] {
  const byId = new Map<string, OfflineStudyCircle>();
  for (const c of [...fromPackages, ...standalone]) {
    const prev = byId.get(c.circleId);
    if (!prev || c.savedAt.localeCompare(prev.savedAt) >= 0) {
      byId.set(c.circleId, c);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    b.savedAt.localeCompare(a.savedAt),
  );
}
