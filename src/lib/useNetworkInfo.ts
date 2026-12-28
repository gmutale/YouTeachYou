"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import {
  type NetworkConditions,
  normalizeDataMode,
} from "./mediaVariants";
import type { DataModePreference } from "./types";

interface NavigatorConnection extends EventTarget {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
}

function getNavigatorConnection(): NavigatorConnection | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    connection?: NavigatorConnection;
    mozConnection?: NavigatorConnection;
    webkitConnection?: NavigatorConnection;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function getNetworkSnapshotKey(): string {
  const conn = getNavigatorConnection();
  if (!conn) return "";
  const saveData = conn.saveData ? "1" : "0";
  const eff = typeof conn.effectiveType === "string" ? conn.effectiveType : "";
  const dl = typeof conn.downlink === "number" ? String(conn.downlink) : "";
  return `${saveData}|${eff}|${dl}`;
}

function subscribeNetwork(callback: () => void): () => void {
  const conn = getNavigatorConnection();
  if (!conn || typeof conn.addEventListener !== "function") {
    return () => {};
  }
  conn.addEventListener("change", callback);
  return () => {
    conn.removeEventListener("change", callback);
  };
}

export function useNetworkInfo(): NetworkConditions | null {
  const key = useSyncExternalStore(
    subscribeNetwork,
    getNetworkSnapshotKey,
    () => "",
  );

  return useMemo(() => {
    if (!key) return null;
    const [saveData, effectiveType, downlink] = key.split("|");
    return {
      saveData: saveData === "1",
      effectiveType: effectiveType || undefined,
      downlink: downlink ? Number(downlink) : undefined,
    };
  }, [key]);
}

const STORAGE_KEY = "yty-data-mode";
const EVENT_NAME = "yty-data-mode-change";
let overrideMemoryMode: DataModePreference | null = null;

function subscribeDataMode(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT_NAME, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT_NAME, callback);
    window.removeEventListener("storage", callback);
  };
}

function readStoredDataMode(): string {
  if (overrideMemoryMode) return overrideMemoryMode;
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function useLearnerDataMode(
  initialMode: DataModePreference = "auto",
  isGuest = false,
): {
  dataMode: DataModePreference;
  saving: boolean;
  updateDataMode: (next: DataModePreference) => Promise<void>;
} {
  const storedRaw = useSyncExternalStore(
    subscribeDataMode,
    readStoredDataMode,
    () => "",
  );
  const [saving, setSaving] = useState(false);

  const dataMode: DataModePreference = overrideMemoryMode
    ? overrideMemoryMode
    : isGuest && storedRaw
      ? normalizeDataMode(storedRaw)
      : normalizeDataMode(initialMode);

  const updateDataMode = useCallback(
    async (next: DataModePreference) => {
      const normalized = normalizeDataMode(next);
      overrideMemoryMode = normalized;
      try {
        localStorage.setItem(STORAGE_KEY, normalized);
      } catch {
        // Ignore storage errors
      }
      window.dispatchEvent(
        new CustomEvent<DataModePreference>(EVENT_NAME, { detail: normalized }),
      );
      if (!isGuest) {
        setSaving(true);
        try {
          await fetch("/api/account/data-mode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dataMode: normalized }),
          });
        } finally {
          setSaving(false);
        }
      }
    },
    [isGuest],
  );

  return { dataMode, saving, updateDataMode };
}
