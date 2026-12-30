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
let memoryEnhanced: boolean | null = null;

export const READ_ALOUD_ENHANCED_STORAGE_KEY = "yty-read-aloud-enhanced";

function readSavedEnhancedVoice(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(READ_ALOUD_ENHANCED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveEnhancedVoice(enabled: boolean): boolean {
  if (typeof window !== "undefined") {
    try {
      if (enabled) {
        window.localStorage.setItem(READ_ALOUD_ENHANCED_STORAGE_KEY, "1");
      } else {
        window.localStorage.removeItem(READ_ALOUD_ENHANCED_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return enabled;
}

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

function getEnhancedSnapshot(): boolean {
  if (memoryEnhanced !== null) return memoryEnhanced;
  return readSavedEnhancedVoice();
}

function notifyPrefsChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(READ_ALOUD_PREFS_EVENT));
}

export function useReadAloudPreferences(options?: {
  initialSpeed?: number;
  initialVoices?: Record<string, string>;
  initialEnhanced?: boolean;
  isGuest?: boolean;
  hasPass?: boolean;
  enhancedAudioAvailable?: boolean;
}) {
  const isGuest = options?.isGuest ?? true;
  const hasPass = options?.hasPass ?? false;
  const enhancedAudioAvailable = options?.enhancedAudioAvailable ?? false;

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
  const storedEnhanced = useSyncExternalStore(
    subscribePrefs,
    getEnhancedSnapshot,
    () => Boolean(options?.initialEnhanced && hasPass && enhancedAudioAvailable),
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

  // Hydrate initial server enhanced setting, or force off when pass has ended
  const initialEnhanced = options?.initialEnhanced;
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!hasPass || !enhancedAudioAvailable) {
      if (memoryEnhanced === true || readSavedEnhancedVoice()) {
        memoryEnhanced = saveEnhancedVoice(false);
        notifyPrefsChange();
      }
      return;
    }
    if (memoryEnhanced === null && initialEnhanced !== undefined) {
      try {
        if (
          window.localStorage.getItem(READ_ALOUD_ENHANCED_STORAGE_KEY) === null
        ) {
          memoryEnhanced = saveEnhancedVoice(Boolean(initialEnhanced));
          notifyPrefsChange();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [hasPass, enhancedAudioAvailable, initialEnhanced]);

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

  const setEnhancedVoiceEnabled = useCallback(
    async (
      nextEnabled: boolean,
    ): Promise<{ ok: boolean; error?: string; code?: string }> => {
      if (nextEnabled && (!hasPass || !enhancedAudioAvailable)) {
        memoryEnhanced = saveEnhancedVoice(false);
        notifyPrefsChange();
        return {
          ok: false,
          code: "TTS_PASS_REQUIRED",
          error: "An active pass is required to use the enhanced voice.",
        };
      }
      if (
        !isGuest &&
        typeof navigator !== "undefined" &&
        navigator.onLine
      ) {
        try {
          const res = await fetch("/api/account/read-aloud", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ enhancedVoiceEnabled: nextEnabled }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            readAloudEnhanced?: boolean;
            error?: string;
            code?: string;
          };
          if (!res.ok) {
            memoryEnhanced = saveEnhancedVoice(false);
            notifyPrefsChange();
            return {
              ok: false,
              code: data.code,
              error: data.error || "Could not update enhanced voice setting.",
            };
          }
          const finalVal = Boolean(data.readAloudEnhanced);
          memoryEnhanced = saveEnhancedVoice(finalVal);
          notifyPrefsChange();
          return { ok: true };
        } catch {
          // Offline fallback
        }
      }
      memoryEnhanced = saveEnhancedVoice(nextEnabled);
      notifyPrefsChange();
      return { ok: true };
    },
    [isGuest, hasPass, enhancedAudioAvailable],
  );

  return {
    speed: storedSpeed,
    voicesByLang,
    enhancedVoiceEnabled: Boolean(
      hasPass && enhancedAudioAvailable && storedEnhanced,
    ),
    setSpeed,
    setVoiceForLanguage,
    setEnhancedVoiceEnabled,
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
