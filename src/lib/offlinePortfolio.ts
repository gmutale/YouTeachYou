import { idbDelete, idbGet, idbPut } from "./idb.ts";
import {
  decryptJsonPayload,
  type EncryptedEnvelope,
  encryptJsonPayload,
  getUnlockedOfflineKey,
  isEncryptedEnvelope,
} from "./offlineAuth.ts";
import type { OfflinePortfolioSnapshot } from "./types.ts";

export interface EncryptedPortfolioRecord extends EncryptedEnvelope {
  storageKey: string;
  ownerEmail: string;
}

export interface OfflinePortfolioLoadResult {
  portfolio: OfflinePortfolioSnapshot | null;
  unreadable: boolean;
}

export function portfolioStorageKey(ownerEmail: string): string {
  return `${ownerEmail.trim().toLowerCase()}::portfolio`;
}

export async function loadOfflinePortfolioWithReport(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflinePortfolioLoadResult> {
  if (!ownerEmail) return { portfolio: null, unreadable: false };
  const norm = ownerEmail.trim().toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) return { portfolio: null, unreadable: false };

  const record = await idbGet<EncryptedPortfolioRecord>(
    "portfolios",
    portfolioStorageKey(norm),
  );
  if (!record) return { portfolio: null, unreadable: false };
  if (!isEncryptedEnvelope(record)) {
    return { portfolio: null, unreadable: true };
  }
  try {
    const parsed = await decryptJsonPayload<OfflinePortfolioSnapshot>(
      activeKey,
      record,
    );
    return { portfolio: parsed, unreadable: false };
  } catch {
    return { portfolio: null, unreadable: true };
  }
}

export async function loadOfflinePortfolio(
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflinePortfolioSnapshot | null> {
  const res = await loadOfflinePortfolioWithReport(ownerEmail, key);
  return res.portfolio;
}

export async function saveOfflinePortfolio(
  snapshot: OfflinePortfolioSnapshot,
  ownerEmail: string,
  key?: CryptoKey,
): Promise<OfflinePortfolioSnapshot> {
  const norm = ownerEmail.trim().toLowerCase();
  const activeKey = key ?? getUnlockedOfflineKey(norm);
  if (!activeKey) {
    throw new Error(
      "Unlock your separate device offline PIN before saving your portfolio offline.",
    );
  }
  const storageKey = portfolioStorageKey(norm);
  const envelope = await encryptJsonPayload(activeKey, snapshot);
  const stored: EncryptedPortfolioRecord = {
    storageKey,
    ownerEmail: norm,
    ...envelope,
  };
  await idbPut("portfolios", stored);
  return snapshot;
}

export async function removeOfflinePortfolio(
  ownerEmail: string,
): Promise<void> {
  const norm = ownerEmail.trim().toLowerCase();
  if (!norm) return;
  await idbDelete("portfolios", portfolioStorageKey(norm));
}
