"use client";

import { useEffect } from "react";

interface UniversityHeadIconSyncProps {
  universityId?: string;
  iconUrl?: string;
  brandingActive: boolean;
}

const DEFAULT_ICON = "/book.svg";
const DEFAULT_MANIFEST = "/manifest.webmanifest";

/**
 * Synchronizes the browser tab icon and offline shortcut manifest link when
 * navigating between universities client-side, reverting to platform defaults
 * whenever the viewed university has no active Branding Pass.
 */
export function UniversityHeadIconSync({
  universityId,
  iconUrl,
  brandingActive,
}: UniversityHeadIconSyncProps) {
  useEffect(() => {
    const targetIcon = brandingActive && iconUrl ? iconUrl : DEFAULT_ICON;
    const targetManifest =
      brandingActive && universityId
        ? `/api/universities/${encodeURIComponent(universityId)}/manifest`
        : DEFAULT_MANIFEST;

    const setLink = (rel: string, href: string) => {
      let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!el) {
        el = document.createElement("link");
        el.rel = rel;
        document.head.appendChild(el);
      }
      el.href = href;
    };

    setLink("icon", targetIcon);
    setLink("apple-touch-icon", targetIcon);
    setLink("manifest", targetManifest);

    return () => {
      setLink("icon", DEFAULT_ICON);
      setLink("apple-touch-icon", DEFAULT_ICON);
      setLink("manifest", DEFAULT_MANIFEST);
    };
  }, [universityId, iconUrl, brandingActive]);

  return null;
}
