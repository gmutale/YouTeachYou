const DB_NAME = "yty_offline_db";
const DB_VERSION = 6;

export type OfflineStoreName =
  | "courses"
  | "circles"
  | "paths"
  | "teachbacks"
  | "portfolios"
  | "queue"
  | "prefs"
  | "accounts";

// Optional in-memory backend for unit tests in Node (no browser IndexedDB).
let memoryBackend: Record<OfflineStoreName, Map<string, unknown>> | null = null;

const KEY_PATHS: Record<OfflineStoreName, string> = {
  courses: "storageKey",
  circles: "storageKey",
  paths: "storageKey",
  teachbacks: "storageKey",
  portfolios: "storageKey",
  queue: "localId",
  prefs: "key",
  accounts: "email",
};

export function useMemoryIdbForTest(enable = true): void {
  if (!enable) {
    memoryBackend = null;
    return;
  }
  memoryBackend = {
    courses: new Map(),
    circles: new Map(),
    paths: new Map(),
    teachbacks: new Map(),
    portfolios: new Map(),
    queue: new Map(),
    prefs: new Map(),
    accounts: new Map(),
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("courses")) {
        db.createObjectStore("courses", { keyPath: "storageKey" });
      }
      if (!db.objectStoreNames.contains("circles")) {
        db.createObjectStore("circles", { keyPath: "storageKey" });
      }
      if (!db.objectStoreNames.contains("paths")) {
        db.createObjectStore("paths", { keyPath: "storageKey" });
      }
      if (!db.objectStoreNames.contains("teachbacks")) {
        db.createObjectStore("teachbacks", { keyPath: "storageKey" });
      }
      if (!db.objectStoreNames.contains("portfolios")) {
        db.createObjectStore("portfolios", { keyPath: "storageKey" });
      }
      if (!db.objectStoreNames.contains("queue")) {
        db.createObjectStore("queue", { keyPath: "localId" });
      }
      if (!db.objectStoreNames.contains("prefs")) {
        db.createObjectStore("prefs", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("accounts")) {
        db.createObjectStore("accounts", { keyPath: "email" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGetAll<T>(storeName: OfflineStoreName): Promise<T[]> {
  if (memoryBackend) {
    return Array.from(memoryBackend[storeName].values()) as T[];
  }
  if (typeof indexedDB === "undefined") return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(
  storeName: OfflineStoreName,
  key: string,
): Promise<T | undefined> {
  if (memoryBackend) {
    return memoryBackend[storeName].get(key) as T | undefined;
  }
  if (typeof indexedDB === "undefined") return undefined;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut<T>(
  storeName: OfflineStoreName,
  value: T,
): Promise<void> {
  if (memoryBackend) {
    const keyField = KEY_PATHS[storeName];
    const key = String((value as Record<string, unknown>)[keyField] ?? "");
    memoryBackend[storeName].set(key, value);
    return;
  }
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(
  storeName: OfflineStoreName,
  key: string,
): Promise<void> {
  if (memoryBackend) {
    memoryBackend[storeName].delete(key);
    return;
  }
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
