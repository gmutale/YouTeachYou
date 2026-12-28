"use client";

/**
 * Global single-speaker coordinator for on-device read-aloud.
 *
 * Guarantees:
 * - Only one read-aloud block speaks at a time across the page.
 * - Speech stops immediately when the learner leaves the page (pagehide,
 *   beforeunload, visibilitychange hidden), presses Escape, plays another
 *   audio/video element, or moves keyboard/screen-reader focus outside the
 *   active read-aloud controls (so read-aloud never talks over a screen reader).
 */

export interface ActiveReaderRegistration {
  id: string;
  stop: (reason?: string) => void;
  containsElement?: (el: Element | null) => boolean;
}

let activeReader: ActiveReaderRegistration | null = null;
let listenersInstalled = false;
let lastPointerDownAt = 0;

function cancelBrowserSpeech() {
  if (typeof window === "undefined") return;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // Ignore browser speech cancellation errors
  }
}

export function stopActiveReadAloud(reason = "stopped") {
  const current = activeReader;
  activeReader = null;
  cancelBrowserSpeech();
  if (current) {
    current.stop(reason);
  }
}

export function registerActiveReadAloud(reader: ActiveReaderRegistration) {
  if (activeReader && activeReader.id !== reader.id) {
    const prev = activeReader;
    activeReader = null;
    cancelBrowserSpeech();
    prev.stop("replaced");
  }
  activeReader = reader;
  installGlobalGuards();
}

export function unregisterActiveReadAloud(id: string) {
  if (activeReader?.id === id) {
    activeReader = null;
    cancelBrowserSpeech();
  }
}

export function isActiveReadAloud(id: string): boolean {
  return activeReader?.id === id;
}

function installGlobalGuards() {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;

  const onPageLeave = () => {
    if (activeReader) {
      stopActiveReadAloud("page-leave");
    } else {
      cancelBrowserSpeech();
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden" && activeReader) {
      stopActiveReadAloud("page-hidden");
    }
  };

  const onPointerDown = () => {
    lastPointerDownAt = Date.now();
  };

  // When focus moves outside the active read-aloud controls without a pointer
  // click (e.g. screen-reader virtual cursor or keyboard Tab navigating to
  // another element to read), stop read-aloud so it does not speak over the
  // screen reader.
  const onFocusIn = (event: FocusEvent) => {
    if (!activeReader) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (activeReader.containsElement?.(target)) return;
    const isPointerTriggered = Date.now() - lastPointerDownAt < 450;
    if (!isPointerTriggered) {
      stopActiveReadAloud("screen-reader-focus");
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && activeReader) {
      stopActiveReadAloud("escape");
    }
  };

  // Stop speech synthesis if an HTML audio/video element begins playing
  const onMediaPlay = (event: Event) => {
    if (!activeReader) return;
    const target = event.target;
    if (
      target instanceof HTMLMediaElement &&
      !activeReader.containsElement?.(target)
    ) {
      stopActiveReadAloud("media-play");
    }
  };

  window.addEventListener("pagehide", onPageLeave);
  window.addEventListener("beforeunload", onPageLeave);
  document.addEventListener("visibilitychange", onVisibilityChange);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("play", onMediaPlay, true);
}
