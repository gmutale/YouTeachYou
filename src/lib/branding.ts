import type { CSSProperties } from "react";

export interface BrandableUniversity {
  logoUrl?: string;
  brandPrimary?: string;
  brandAccent?: string;
}

export function hasUniversityBranding(
  uni: BrandableUniversity | undefined,
): boolean {
  return Boolean(uni?.logoUrl || uni?.brandPrimary || uni?.brandAccent);
}

export function universityBrandStyle(
  uni: BrandableUniversity | undefined,
): CSSProperties | undefined {
  if (!uni?.brandPrimary && !uni?.brandAccent) return undefined;
  return {
    ...(uni.brandPrimary ? { "--uni-primary": uni.brandPrimary } : {}),
    ...(uni.brandAccent ? { "--uni-accent": uni.brandAccent } : {}),
  } as CSSProperties;
}
