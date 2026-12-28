"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_READ_ALOUD_SPEED,
  isOnDeviceVoice,
  isSpeechSynthesisSupported,
  normalizeReadAloudSpeed,
  READ_ALOUD_PREFS_EVENT,
  READ_ALOUD_SPEED_STORAGE_KEY,
  readSavedReadAloudSpeed,
  readSavedVoicesByLanguage,
  saveReadAloudSpeed,
  saveVoiceForLanguage,
} from "./readAloud";

let memorySpeed: number | null = null;
let memoryVoicesJson: string | null = null;

function subscribePrefs(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(READ_ALOUD_PREFS_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(READ_ALOUD_PREFS_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getSpeedSnapshot(): number {
  if (memorySpeed !== null) return memorySpeed;
  return readSavedReadAloudSpeed();
}

function getVoicesMapSnapshot(): string {
  if (memoryVoicesJson !== null) return memoryVoicesJson;
  return JSON.stringify(readSavedVoicesByLanguage());
}

function notifyPrefsChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(READ_ALOUD_PREFS_EVENT));
}

export function useReadAloudPreferences(options?: {
  initialSpeed?: number;
  initialVoices?: Record<string, string>;
  isGuest?: boolean;
}) {
  const isGuest = options?.isGuest ?? true;
  const storedSpeed = useSyncExternalStore(
    subscribePrefs,
    getSpeedSnapshot,
    () =>
      options?.initialSpeed
        ? normalizeReadAloudSpeed(options.initialSpeed)
        : DEFAULT_READ_ALOUD_SPEED,
  );
  const storedVoicesJson = useSyncExternalStore(
    subscribePrefs,
    getVoicesMapSnapshot,
    () => JSON.stringify(options?.initialVoices ?? {}),
  );

  let voicesByLang: Record<string, string> = {};
  try {
    voicesByLang = JSON.parse(storedVoicesJson) as Record<string, string>;
  } catch {
    voicesByLang = {};
  }

  // Hydrate initial server speed once if no local override is stored yet
  const initialSpeed = options?.initialSpeed;
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      memorySpeed !== null ||
      !initialSpeed
    ) {
      return;
    }
    try {
      if (!window.localStorage.getItem(READ_ALOUD_SPEED_STORAGE_KEY)) {
        const normalized = saveReadAloudSpeed(initialSpeed);
        memorySpeed = normalized;
        notifyPrefsChange();
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialSpeed]);

  const setSpeed = useCallback(
    async (nextSpeed: number) => {
      const normalized = saveReadAloudSpeed(nextSpeed);
      memorySpeed = normalized;
      notifyPrefsChange();
      if (!isGuest && typeof navigator !== "undefined" && navigator.onLine) {
        await fetch("/api/account/read-aloud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ speed: normalized }),
        }).catch(() => {
          // Offline or unauthenticated — local preference already saved
        });
      }
    },
    [isGuest],
  );

  const setVoiceForLanguage = useCallback(
    async (languageTag: string, voiceUri: string) => {
      const next = saveVoiceForLanguage(languageTag, voiceUri);
      memoryVoicesJson = JSON.stringify(next);
      notifyPrefsChange();
      if (!isGuest && typeof navigator !== "undefined" && navigator.onLine) {
        await fetch("/api/account/read-aloud", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            language: languageTag,
            voiceURI: voiceUri,
          }),
        }).catch(() => {
          // Offline or unauthenticated — local preference already saved
        });
      }
    },
    [isGuest],
  );

  return {
    speed: storedSpeed,
    voicesByLang,
    setSpeed,
    setVoiceForLanguage,
  };
}

// Shared reactive store for browser on-device speech synthesis voices
const EMPTY_VOICES: SpeechSynthesisVoice[] = [];
let cachedVoices: SpeechSynthesisVoice[] = EMPTY_VOICES;
let cachedVoicesSig = "";
const voiceListeners = new Set<() => void>();
let voiceStoreBound = false;

function refreshVoiceCache(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) {
    cachedVoices = EMPTY_VOICES;
    cachedVoicesSig = "";
    return cachedVoices;
  }
  try {
    const all = window.speechSynthesis.getVoices() ?? [];
    const localOnly = all.filter((v) => isOnDeviceVoice(v));
    const sig = localOnly
      .map((v) => `${v.voiceURI}|${v.lang}|${v.name}|${v.default ? 1 : 0}`)
      .join(";");
    if (sig !== cachedVoicesSig) {
      cachedVoicesSig = sig;
      cachedVoices = localOnly;
    }
  } catch {
    cachedVoices = EMPTY_VOICES;
    cachedVoicesSig = "";
  }
  return cachedVoices;
}

function notifyVoiceListeners() {
  refreshVoiceCache();
  for (const listener of voiceListeners) {
    listener();
  }
}

function ensureVoiceStoreBound() {
  if (voiceStoreBound || typeof window === "undefined") return;
  voiceStoreBound = true;
  if (!isSpeechSynthesisSupported()) return;

  refreshVoiceCache();
  const synth = window.speechSynthesis;
  if (typeof synth.addEventListener === "function") {
    synth.addEventListener("voiceschanged", notifyVoiceListeners);
  } else {
    const prev = synth.onvoiceschanged;
    synth.onvoiceschanged = (ev) => {
      if (typeof prev === "function") prev.call(synth, ev);
      notifyVoiceListeners();
    };
  }
  // Some browsers populate voices asynchronously without firing voiceschanged right away
  window.setTimeout(notifyVoiceListeners, 300);
}

function subscribeVoices(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  ensureVoiceStoreBound();
  voiceListeners.add(callback);
  return () => {
    voiceListeners.delete(callback);
  };
}

function getVoicesSnapshot(): SpeechSynthesisVoice[] {
  ensureVoiceStoreBound();
  return refreshVoiceCache();
}

function getServerVoicesSnapshot(): SpeechSynthesisVoice[] {
  return EMPTY_VOICES;
}

function subscribeSupport(): () => void {
  return () => {};
}

function getSupportSnapshot(): boolean {
  return isSpeechSynthesisSupported();
}

function getServerSupportSnapshot(): boolean {
  return false;
}

/**
 * Feature-detects Web Speech API synthesis and reactively tracks the device's
 * local (on-device) voices, listening for `voiceschanged`.
 */
export function useSpeechSynthesisVoices() {
  const supported = useSyncExternalStore(
    subscribeSupport,
    getSupportSnapshot,
    getServerSupportSnapshot,
  );
  const voices = useSyncExternalStore(
    subscribeVoices,
    getVoicesSnapshot,
    getServerVoicesSnapshot,
  );

  return { supported, voices };
}
