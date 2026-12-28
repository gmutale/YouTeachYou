"use client";

import { useCallback, useEffect, useState } from "react";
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

function readNavigatorConnection(): NetworkConditions | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & {
    connection?: NavigatorConnection;
    mozConnection?: NavigatorConnection;
    webkitConnection?: NavigatorConnection;
  };
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!conn) return null;
  return {
    saveData: Boolean(conn.saveData),
    effectiveType:
      typeof conn.effectiveType === "string" ? conn.effectiveType : undefined,
    downlink: typeof conn.downlink === "number" ? conn.downlink : undefined,
  };
}

export function useNetworkInfo(): NetworkConditions | null {
  const [conditions, setConditions] = useState<NetworkConditions | null>(null);

  useEffect(() => {
    const update = () => setConditions(readNavigatorConnection());
    update();
    const nav = navigator as Navigator & {
      connection?: NavigatorConnection;
      mozConnection?: NavigatorConnection;
      webkitConnection?: NavigatorConnection;
    };
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    if (!conn || typeof conn.addEventListener !== "function") return;
    conn.addEventListener("change", update);
    return () => {
      conn.removeEventListener("change", update);
    };
  }, []);

  return conditions;
}

const STORAGE_KEY = "yty-data-mode";
const EVENT_NAME = "yty-data-mode-change";

export function useLearnerDataMode(
  initialMode: DataModePreference = "auto",
  isGuest = false,
): {
  dataMode: DataModePreference;
  saving: boolean;
  updateDataMode: (next: DataModePreference) => Promise<void>;
} {
  const [dataMode, setDataMode] = useState<DataModePreference>(
    normalizeDataMode(initialMode),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isGuest) {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) setDataMode(normalizeDataMode(stored));
      } catch {
        // Ignore storage errors
      }
    } else {
      setDataMode(normalizeDataMode(initialMode));
    }

    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<DataModePreference>).detail;
      if (detail) setDataMode(normalizeDataMode(detail));
    };
    window.addEventListener(EVENT_NAME, onChange);
    return () => {
      window.removeEventListener(EVENT_NAME, onChange);
    };
  }, [initialMode, isGuest]);

  const updateDataMode = useCallback(
    async (next: DataModePreference) => {
      const normalized = normalizeDataMode(next);
      setDataMode(normalized);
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
