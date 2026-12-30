import type { CSSProperties } from "react";
import type {
  BrandFontId,
  UniversityFooterLink,
  UniversityFooterLinkKind,
} from "./types.ts";

export interface BrandFontOption {
  id: BrandFontId;
  label: string;
  description: string;
  titleFont: string;
  bodyFont: string;
  supportedLanguages: readonly string[];
}

/**
 * Curated list of locally bundled / built-in font pairings.
 * Zero external font loading; every option supports all 7 platform languages
 * (en, es, fr, pt, sw, ny, bem), including Latin-Extended diacritics.
 */
export const BRAND_FONTS: readonly BrandFontOption[] = [
  {
    id: "classic",
    label: "Classic Serif & Sans (Default)",
    description: "Source Serif 4 headings with DM Sans body text",
    titleFont: '"Source Serif 4 Variable", Georgia, serif',
    bodyFont: '"DM Sans Variable", system-ui, sans-serif',
    supportedLanguages: ["en", "es", "fr", "pt", "sw", "ny", "bem"],
  },
  {
    id: "modern",
    label: "Modern Sans",
    description: "Clean DM Sans for both headings and body text",
    titleFont: '"DM Sans Variable", system-ui, sans-serif',
    bodyFont: '"DM Sans Variable", system-ui, sans-serif',
    supportedLanguages: ["en", "es", "fr", "pt", "sw", "ny", "bem"],
  },
  {
    id: "editorial",
    label: "Editorial Serif",
    description: "Source Serif 4 for headings and long-form reading",
    titleFont: '"Source Serif 4 Variable", Georgia, serif',
    bodyFont: '"Source Serif 4 Variable", Georgia, serif',
    supportedLanguages: ["en", "es", "fr", "pt", "sw", "ny", "bem"],
  },
  {
    id: "humanist",
    label: "Friendly System Sans",
    description: "DM Sans headings with crisp device UI body text",
    titleFont: '"DM Sans Variable", system-ui, sans-serif',
    bodyFont: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
    supportedLanguages: ["en", "es", "fr", "pt", "sw", "ny", "bem"],
  },
  {
    id: "technical",
    label: "Technical Mono Headings",
    description: "Monospace headings with readable DM Sans body text",
    titleFont:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    bodyFont: '"DM Sans Variable", system-ui, sans-serif',
    supportedLanguages: ["en", "es", "fr", "pt", "sw", "ny", "bem"],
  },
] as const;

export const VALID_BRAND_FONT_IDS: readonly BrandFontId[] = BRAND_FONTS.map(
  (f) => f.id,
);

export const VALID_FOOTER_LINK_KINDS: readonly UniversityFooterLinkKind[] = [
  "website",
  "contact",
  "privacy",
] as const;

export const MAX_FOOTER_TEXT_LENGTH = 160;
export const MAX_FOOTER_LINKS = 3;
export const MAX_FOOTER_LINK_LABEL_LENGTH = 40;
export const MAX_FOOTER_LINK_URL_LENGTH = 500;

export function getBrandFontOption(
  id: string | undefined,
): BrandFontOption | undefined {
  if (!id) return undefined;
  return BRAND_FONTS.find((f) => f.id === id);
}

export function normalizeBrandFont(value: unknown): BrandFontId | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim().toLowerCase();
  if (!cleaned) return undefined;
  return VALID_BRAND_FONT_IDS.find((id) => id === cleaned);
}

/**
 * Surfaces where brand primary and accent colours are used across the platform:
 * - White cards / sign-in / pale buttons (#FFFFFF)
 * - Ivory page background & certificates (#FAF9F4)
 * - Panel / Discover cards (#EEEFE6)
 * - University hero / landscape surface (#EEEADD)
 * - White text rendered on top of solid brand-coloured buttons (#FFFFFF)
 */
export const BRAND_CONTRAST_SURFACES = [
  { id: "white", label: "white surfaces", hex: "#FFFFFF" },
  { id: "ivory", label: "ivory paper", hex: "#FAF9F4" },
  { id: "panel", label: "cards and panels", hex: "#EEEFE6" },
  { id: "hero", label: "university hero banners", hex: "#EEEADD" },
] as const;

export const MIN_BRAND_CONTRAST_RATIO = 4.5;

export function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatioHex(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface BrandColorContrastResult {
  validHex: boolean;
  ok: boolean;
  minRatio: number;
  ratios: {
    onWhite: number;
    onIvory: number;
    onPanel: number;
    onHero: number;
    whiteTextOnColor: number;
  };
  failedSurfaces: string[];
}

/**
 * Checks WCAG AA normal-text contrast (>= 4.5:1) on EVERY surface where
 * brand colours appear (white cards, ivory paper, panels, hero banners,
 * and white button text on the brand colour).
 */
export function evaluateBrandColorContrast(
  hex: string | undefined,
): BrandColorContrastResult {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return {
      validHex: false,
      ok: false,
      minRatio: 0,
      ratios: {
        onWhite: 0,
        onIvory: 0,
        onPanel: 0,
        onHero: 0,
        whiteTextOnColor: 0,
      },
      failedSurfaces: ["invalid hex"],
    };
  }
  const clean = hex.trim();
  const onWhite = contrastRatioHex(clean, "#FFFFFF");
  const onIvory = contrastRatioHex(clean, "#FAF9F4");
  const onPanel = contrastRatioHex(clean, "#EEEFE6");
  const onHero = contrastRatioHex(clean, "#EEEADD");
  const whiteTextOnColor = onWhite;

  const checks: Array<{ name: string; ratio: number }> = [
    { name: "white surfaces & button text", ratio: onWhite },
    { name: "ivory paper", ratio: onIvory },
    { name: "cards and panels", ratio: onPanel },
    { name: "university hero banners", ratio: onHero },
  ];
  const failedSurfaces = checks
    .filter((c) => c.ratio < MIN_BRAND_CONTRAST_RATIO)
    .map((c) => c.name);
  const minRatio = Math.min(onWhite, onIvory, onPanel, onHero, whiteTextOnColor);

  return {
    validHex: true,
    ok: failedSurfaces.length === 0,
    minRatio,
    ratios: {
      onWhite,
      onIvory,
      onPanel,
      onHero,
      whiteTextOnColor,
    },
    failedSurfaces,
  };
}

export function hasReadableBrandContrast(hex: string | undefined): boolean {
  return evaluateBrandColorContrast(hex).ok;
}

export function isValidHttpsFooterUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FOOTER_LINK_URL_LENGTH) return false;
  if (!URL.canParse(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function parseFooterTextInput(
  value: unknown,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "string") {
    return { ok: false, error: "Footer text must be plain text." };
  }
  const singleLine = value.replace(/\s+/g, " ").trim();
  if (!singleLine) return { ok: true, value: undefined };
  if (singleLine.length > MAX_FOOTER_TEXT_LENGTH) {
    return {
      ok: false,
      error: `Footer text must be ${MAX_FOOTER_TEXT_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, value: singleLine };
}

const DEFAULT_KIND_LABELS: Record<UniversityFooterLinkKind, string> = {
  website: "Website",
  contact: "Contact",
  privacy: "Privacy",
};

export function parseFooterLinksInput(
  value: unknown,
):
  | { ok: true; links: UniversityFooterLink[] | undefined }
  | { ok: false; error: string } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, links: undefined };
  }
  let rawList: unknown = value;
  if (typeof value === "string") {
    try {
      rawList = JSON.parse(value);
    } catch {
      return { ok: false, error: "Footer links must be a valid list." };
    }
  }
  if (!Array.isArray(rawList)) {
    return { ok: false, error: "Footer links must be a list of up to 3 links." };
  }

  const parsed: UniversityFooterLink[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "Each footer link must have a label and https URL." };
    }
    const obj = entry as Record<string, unknown>;
    const rawUrl = typeof obj.url === "string" ? obj.url.trim() : "";
    const rawLabel = typeof obj.label === "string" ? obj.label.replace(/\s+/g, " ").trim() : "";
    const rawKind = typeof obj.kind === "string" ? obj.kind.trim().toLowerCase() : "";

    // Skip completely blank slots submitted by forms
    if (!rawUrl && !rawLabel) continue;

    const kind = VALID_FOOTER_LINK_KINDS.find((k) => k === rawKind);
    if (rawKind && !kind) {
      return {
        ok: false,
        error: "Footer link kind must be website, contact, or privacy.",
      };
    }

    if (!isValidHttpsFooterUrl(rawUrl)) {
      return {
        ok: false,
        error: "Footer links must use https:// web addresses (up to 500 characters).",
      };
    }

    const label = rawLabel || (kind ? DEFAULT_KIND_LABELS[kind] : "");
    if (!label) {
      return {
        ok: false,
        error: "Enter a short label for each footer link.",
      };
    }
    if (label.length > MAX_FOOTER_LINK_LABEL_LENGTH) {
      return {
        ok: false,
        error: `Footer link labels must be ${MAX_FOOTER_LINK_LABEL_LENGTH} characters or fewer.`,
      };
    }

    parsed.push({
      ...(kind ? { kind } : {}),
      label,
      url: rawUrl,
    });
  }

  if (parsed.length > MAX_FOOTER_LINKS) {
    return {
      ok: false,
      error: `Add at most ${MAX_FOOTER_LINKS} footer links (website, contact, privacy).`,
    };
  }

  return { ok: true, links: parsed.length > 0 ? parsed : undefined };
}

export interface BrandableUniversity {
  logoUrl?: string;
  iconUrl?: string;
  bannerUrl?: string;
  brandPrimary?: string;
  brandAccent?: string;
  brandFont?: BrandFontId;
  footerText?: string;
  footerLinks?: UniversityFooterLink[];
}

export function hasAnySavedBranding(
  uni: BrandableUniversity | undefined,
): boolean {
  if (!uni) return false;
  return Boolean(
    uni.logoUrl ||
      uni.iconUrl ||
      uni.bannerUrl ||
      uni.brandPrimary ||
      uni.brandAccent ||
      (uni.brandFont && uni.brandFont !== "classic") ||
      uni.footerText ||
      (uni.footerLinks && uni.footerLinks.length > 0),
  );
}

export function hasUniversityBranding(
  uni: BrandableUniversity | undefined,
): boolean {
  return hasAnySavedBranding(uni);
}

/**
 * Builds scoped CSS custom properties for `.uni-branded`.
 * Re-validates contrast at render time as defense-in-depth so low-contrast
 * colours never make text unreadable on any surface.
 */
export function universityBrandStyle(
  uni: BrandableUniversity | undefined,
): CSSProperties | undefined {
  if (!uni) return undefined;
  const safePrimary =
    uni.brandPrimary && hasReadableBrandContrast(uni.brandPrimary)
      ? uni.brandPrimary
      : undefined;
  const safeAccent =
    uni.brandAccent && hasReadableBrandContrast(uni.brandAccent)
      ? uni.brandAccent
      : undefined;
  const fontOpt =
    uni.brandFont && uni.brandFont !== "classic"
      ? getBrandFontOption(uni.brandFont)
      : undefined;

  if (!safePrimary && !safeAccent && !fontOpt) return undefined;

  return {
    ...(safePrimary ? { "--uni-primary": safePrimary } : {}),
    ...(safeAccent ? { "--uni-accent": safeAccent } : {}),
    ...(fontOpt
      ? {
          "--uni-title-font": fontOpt.titleFont,
          "--uni-body-font": fontOpt.bodyFont,
        }
      : {}),
  } as CSSProperties;
}

export const BRANDING_SETTINGS_FIELDS = [
  "logoUrl",
  "iconUrl",
  "bannerUrl",
  "brandPrimary",
  "brandAccent",
  "brandFont",
  "footerText",
  "footerLinks",
] as const;

export function hasBrandingFieldsInPayload(
  payload: Record<string, unknown>,
): boolean {
  return BRANDING_SETTINGS_FIELDS.some((key) => payload[key] !== undefined);
}
