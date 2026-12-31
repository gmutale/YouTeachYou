"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Landmark,
  Lock,
  ShieldAlert,
  Upload,
} from "lucide-react";
import {
  BRAND_FONTS,
  evaluateBrandColorContrast,
  hasAnySavedBranding,
  isValidHttpsFooterUrl,
  MAX_FOOTER_TEXT_LENGTH,
  universityBrandStyle,
  type BrandableUniversity,
} from "@/lib/branding";
import {
  formatBrandingPlanLabel,
  formatBrandingStatusLabel,
  formatBrandingString,
  getBrandingUiStrings,
} from "@/lib/brandingI18n";
import { formatPassDate } from "@/lib/passesI18n";
import { PassEmblem } from "./PassBadge";
import type {
  BrandFontId,
  UniversityFooterLink,
  UniversityFooterLinkKind,
} from "@/lib/types";
import type { UniversityPassStatus } from "@/lib/vetting";

export interface BrandingEditorValues {
  logoUrl: string;
  iconUrl: string;
  bannerUrl: string;
  brandPrimary: string;
  brandAccent: string;
  brandFont: BrandFontId;
  footerText: string;
  footerLinks: UniversityFooterLink[];
}

interface LinkSlotState {
  kind: UniversityFooterLinkKind;
  label: string;
  url: string;
}

const DEFAULT_SLOTS: UniversityFooterLinkKind[] = [
  "website",
  "contact",
  "privacy",
];

function initialLinkSlots(
  links: UniversityFooterLink[] | undefined,
): LinkSlotState[] {
  const existing = links ?? [];
  const slots: LinkSlotState[] = DEFAULT_SLOTS.map((kind) => ({
    kind,
    label: "",
    url: "",
  }));
  const unassigned: UniversityFooterLink[] = [];
  for (const link of existing.slice(0, 3)) {
    const idx = link.kind ? DEFAULT_SLOTS.indexOf(link.kind) : -1;
    if (idx !== -1 && !slots[idx].url) {
      slots[idx] = {
        kind: DEFAULT_SLOTS[idx],
        label: link.label || "",
        url: link.url || "",
      };
    } else {
      unassigned.push(link);
    }
  }
  for (const link of unassigned) {
    const emptySlot = slots.find((s) => !s.url);
    if (emptySlot) {
      emptySlot.label = link.label || "";
      emptySlot.url = link.url || "";
    }
  }
  return slots;
}

interface UniversityBrandingSectionProps {
  universityId: string;
  universityName: string;
  universityMotto?: string;
  brandingPass?: UniversityPassStatus;
  initialBranding?: BrandableUniversity;
  brandingPriceConfigured: boolean;
  isStudentAccount?: boolean;
  languageTag?: string;
  onChangeValues?: (values: BrandingEditorValues) => void;
}

export function UniversityBrandingSection({
  universityId,
  universityName,
  universityMotto,
  brandingPass,
  initialBranding,
  brandingPriceConfigured,
  isStudentAccount = false,
  languageTag,
  onChangeValues,
}: UniversityBrandingSectionProps) {
  const s = getBrandingUiStrings(languageTag);
  const isActive = Boolean(brandingPass?.active);
  const isGrace = Boolean(brandingPass?.isGracePeriod);
  const isExpired = brandingPass?.reason === "expired";
  const hasSaved = hasAnySavedBranding(initialBranding);

  const [logoUrl, setLogoUrl] = useState(initialBranding?.logoUrl ?? "");
  const [iconUrl, setIconUrl] = useState(initialBranding?.iconUrl ?? "");
  const [bannerUrl, setBannerUrl] = useState(initialBranding?.bannerUrl ?? "");
  const [brandPrimary, setBrandPrimary] = useState(
    initialBranding?.brandPrimary ?? "",
  );
  const [brandAccent, setBrandAccent] = useState(
    initialBranding?.brandAccent ?? "",
  );
  const [brandFont, setBrandFont] = useState<BrandFontId>(
    initialBranding?.brandFont ?? "classic",
  );
  const [footerText, setFooterText] = useState(
    initialBranding?.footerText ?? "",
  );
  const [linkSlots, setLinkSlots] = useState<LinkSlotState[]>(() =>
    initialLinkSlots(initialBranding?.footerLinks),
  );
  const [uploadingScope, setUploadingScope] = useState<
    "logo" | "icon" | "banner" | null
  >(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const emitChange = (next: Partial<BrandingEditorValues>) => {
    const merged: BrandingEditorValues = {
      logoUrl: next.logoUrl ?? logoUrl,
      iconUrl: next.iconUrl ?? iconUrl,
      bannerUrl: next.bannerUrl ?? bannerUrl,
      brandPrimary: next.brandPrimary ?? brandPrimary,
      brandAccent: next.brandAccent ?? brandAccent,
      brandFont: next.brandFont ?? brandFont,
      footerText: next.footerText ?? footerText,
      footerLinks:
        next.footerLinks ??
        linkSlots
          .filter((slot) => slot.url.trim() || slot.label.trim())
          .map((slot) => ({
            kind: slot.kind,
            label: slot.label.trim(),
            url: slot.url.trim(),
          })),
    };
    onChangeValues?.(merged);
  };

  async function handleImageUpload(
    scope: "logo" | "icon" | "banner",
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file || !isActive) return;
    setUploadingScope(scope);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", scope);
      fd.append("universityId", universityId);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setUploadError(data.error || "Could not upload image.");
        return;
      }
      if (scope === "logo") {
        setLogoUrl(data.url);
        emitChange({ logoUrl: data.url });
      } else if (scope === "icon") {
        setIconUrl(data.url);
        emitChange({ iconUrl: data.url });
      } else {
        setBannerUrl(data.url);
        emitChange({ bannerUrl: data.url });
      }
    } catch {
      setUploadError("Could not upload image. Check your connection.");
    } finally {
      setUploadingScope(null);
      e.target.value = "";
    }
  }

  const primaryContrast = brandPrimary.trim()
    ? evaluateBrandColorContrast(brandPrimary.trim())
    : null;
  const accentContrast = brandAccent.trim()
    ? evaluateBrandColorContrast(brandAccent.trim())
    : null;

  const activeFooterLinks: UniversityFooterLink[] = linkSlots
    .filter((slot) => slot.url.trim() || slot.label.trim())
    .map((slot) => ({
      kind: slot.kind,
      label:
        slot.label.trim() ||
        (slot.kind === "website"
          ? s.footerWebsiteLabel
          : slot.kind === "contact"
            ? s.footerContactLabel
            : s.footerPrivacyLabel),
      url: slot.url.trim(),
    }));

  const previewBrand: BrandableUniversity = {
    logoUrl: logoUrl || undefined,
    iconUrl: iconUrl || undefined,
    bannerUrl: bannerUrl || undefined,
    brandPrimary: primaryContrast?.ok ? brandPrimary.trim() : undefined,
    brandAccent: accentContrast?.ok ? brandAccent.trim() : undefined,
    brandFont,
    footerText: footerText.trim() || undefined,
    footerLinks: activeFooterLinks.filter((l) => isValidHttpsFooterUrl(l.url)),
  };

  const serializedFooterLinks = JSON.stringify(activeFooterLinks);
  const buyHref = `/passes?pass=branding&university=${encodeURIComponent(universityId)}`;

  return (
    <section
      className="w-full pt-4 mt-2 border-t border-[#d9ded6] space-y-4"
      aria-labelledby="uni-branding-heading"
    >
      <div className="row between flow items-start gap-2">
        <div className="flex items-start gap-3">
          <PassEmblem kind="branding" size="md" className="mt-0.5" />
          <div>
            <div className="kicker">{s.sectionKicker}</div>
            <h3 id="uni-branding-heading" className="!m-0 text-base font-semibold">
              {s.sectionHeading}
            </h3>
            <p className="text-xs opacity-80 !mt-1 !mb-0">
              {s.perUniversityNote}{" "}
              <Link
                href="/passes/guide#branding-pass"
                className="underline font-medium"
              >
                Step-by-step Branding guide →
              </Link>
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
            isActive
              ? isGrace
                ? "bg-[#fff4e5] text-[#8c3517]"
                : "bg-[#edf6f1] text-[#1F6F54]"
              : isExpired
                ? "bg-[#fdf3ef] text-[#8A1F11]"
                : "bg-[#f0eee6] text-[#506763]"
          }`}
        >
          {isActive ? (
            isGrace ? (
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            )
          ) : (
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>
            {formatBrandingStatusLabel(
              s,
              brandingPass?.reason ?? "no-pass",
              isGrace,
            )}
            {brandingPass?.coveredBy
              ? ` · ${formatBrandingPlanLabel(s, brandingPass.plan, brandingPass.coveredBy)}`
              : ""}
          </span>
        </span>
      </div>

      {/* Status & grace period notices */}
      {isActive && isGrace && brandingPass?.expiresAt && (
        <div
          role="status"
          className="rounded-lg border border-[#d69e66] bg-[#fff4e5] p-3 text-xs text-[#733213] space-y-2"
        >
          <p className="!m-0">
            {formatBrandingString(s.graceNotice, {
              date: formatPassDate(brandingPass.expiresAt, languageTag),
            })}
          </p>
          {!isStudentAccount && brandingPriceConfigured && (
            <Link href={buyHref} className="btn compact">
              {s.buyForUniversityButton}
            </Link>
          )}
        </div>
      )}

      {isActive && brandingPass?.coveredBy === "ngo-free" && (
        <p className="text-xs text-[#1F6F54] !m-0" role="status">
          {s.ngoCoveredNotice}
        </p>
      )}

      {isActive && brandingPass?.coveredBy === "admin" && (
        <p className="text-xs text-[#1F6F54] !m-0" role="status">
          {s.adminCoveredNotice}
        </p>
      )}

      {!isActive && (
        <div
          role="status"
          className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-3 text-xs space-y-2"
        >
          <p className="!m-0 font-medium text-[#172f31]">
            {isExpired && isGrace && brandingPass?.expiresAt
              ? formatBrandingString(s.graceEndedNotice, {
                  date: formatPassDate(brandingPass.expiresAt, languageTag),
                })
              : isExpired && hasSaved
                ? s.expiredSavedNotice
                : s.lockedNotice}
          </p>
          {!isStudentAccount && (
            <div>
              {brandingPriceConfigured ? (
                <Link href={buyHref} className="btn compact">
                  {isExpired
                    ? s.renewForUniversityButton
                    : s.buyForUniversityButton}
                </Link>
              ) : (
                <span className="opacity-75">{s.priceNotSetNote}</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Hidden inputs only submitted when Branding Pass is active so non-branding settings save cleanly while locked */}
      {isActive && (
        <>
          <input type="hidden" name="logoUrl" value={logoUrl} />
          <input type="hidden" name="iconUrl" value={iconUrl} />
          <input type="hidden" name="bannerUrl" value={bannerUrl} />
          <input
            type="hidden"
            name="footerLinks"
            value={serializedFooterLinks}
          />
        </>
      )}

      <fieldset
        disabled={!isActive}
        className={`w-full space-y-4 border-0 p-0 m-0 ${
          !isActive ? "opacity-70" : ""
        }`}
      >
        <legend className="sr-only">{s.sectionHeading}</legend>

        {uploadError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {uploadError}
          </div>
        )}

        {/* Logo */}
        <div className="space-y-1.5">
          <div className="text-sm font-semibold">{s.logoLabel}</div>
          <div className="row flow">
            {logoUrl && (
              <Image
                src={logoUrl}
                alt="University logo preview"
                width={40}
                height={40}
                unoptimized
                className="uni-logo h-10 w-10 border border-[#d9ded6]"
              />
            )}
            <label
              className={`btn compact pale ${isActive ? "cursor-pointer" : "pointer-events-none opacity-60"}`}
            >
              <Upload size={14} aria-hidden="true" />
              {uploadingScope === "logo"
                ? s.uploadingLabel
                : logoUrl
                  ? s.logoReplaceButton
                  : s.logoUploadButton}
              <input
                type="file"
                disabled={!isActive || uploadingScope !== null}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleImageUpload("logo", e)}
                className="hidden"
              />
            </label>
            {logoUrl && isActive && (
              <button
                type="button"
                className="text-link text-xs"
                onClick={() => {
                  setLogoUrl("");
                  emitChange({ logoUrl: "" });
                }}
              >
                {s.logoRemoveButton}
              </button>
            )}
          </div>
          <small>{s.logoHint}</small>
        </div>

        {/* Small Icon */}
        <div className="space-y-1.5">
          <div className="text-sm font-semibold">{s.iconLabel}</div>
          <div className="row flow">
            {iconUrl && (
              <Image
                src={iconUrl}
                alt="University icon preview"
                width={32}
                height={32}
                unoptimized
                className="uni-logo h-8 w-8 border border-[#d9ded6]"
              />
            )}
            <label
              className={`btn compact pale ${isActive ? "cursor-pointer" : "pointer-events-none opacity-60"}`}
            >
              <Upload size={14} aria-hidden="true" />
              {uploadingScope === "icon"
                ? s.uploadingLabel
                : iconUrl
                  ? s.iconReplaceButton
                  : s.iconUploadButton}
              <input
                type="file"
                disabled={!isActive || uploadingScope !== null}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleImageUpload("icon", e)}
                className="hidden"
              />
            </label>
            {iconUrl && isActive && (
              <button
                type="button"
                className="text-link text-xs"
                onClick={() => {
                  setIconUrl("");
                  emitChange({ iconUrl: "" });
                }}
              >
                {s.iconRemoveButton}
              </button>
            )}
          </div>
          <small>{s.iconHint}</small>
        </div>

        {/* Banner Image */}
        <div className="space-y-1.5">
          <div className="text-sm font-semibold">{s.bannerLabel}</div>
          {bannerUrl && (
            <div className="rounded-lg overflow-hidden border border-[#d9ded6] max-w-md">
              <Image
                src={bannerUrl}
                alt="University banner preview"
                width={640}
                height={180}
                unoptimized
                className="w-full h-24 object-cover"
              />
            </div>
          )}
          <div className="row flow">
            <label
              className={`btn compact pale ${isActive ? "cursor-pointer" : "pointer-events-none opacity-60"}`}
            >
              <Upload size={14} aria-hidden="true" />
              {uploadingScope === "banner"
                ? s.uploadingLabel
                : bannerUrl
                  ? s.bannerReplaceButton
                  : s.bannerUploadButton}
              <input
                type="file"
                disabled={!isActive || uploadingScope !== null}
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => void handleImageUpload("banner", e)}
                className="hidden"
              />
            </label>
            {bannerUrl && isActive && (
              <button
                type="button"
                className="text-link text-xs"
                onClick={() => {
                  setBannerUrl("");
                  emitChange({ bannerUrl: "" });
                }}
              >
                {s.bannerRemoveButton}
              </button>
            )}
          </div>
          <small>{s.bannerHint}</small>
        </div>

        {/* Colours + live contrast check */}
        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label>
                {s.primaryColorLabel}
                <div className="row mt-1">
                  <input
                    type="color"
                    aria-label={`${s.primaryColorLabel} swatch`}
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(brandPrimary)
                        ? brandPrimary
                        : "#164a43"
                    }
                    onChange={(e) => {
                      setBrandPrimary(e.target.value);
                      emitChange({ brandPrimary: e.target.value });
                    }}
                    className="!w-12 !p-1 !mt-0 h-10 shrink-0"
                  />
                  <input
                    name={isActive ? "brandPrimary" : undefined}
                    placeholder="#174B41"
                    value={brandPrimary}
                    onChange={(e) => {
                      setBrandPrimary(e.target.value);
                      emitChange({ brandPrimary: e.target.value });
                    }}
                    className="!mt-0"
                  />
                </div>
              </label>
              {primaryContrast && (
                <div
                  className={`mt-1 text-xs flex items-center gap-1 ${
                    primaryContrast.ok ? "text-[#1F6F54]" : "text-[#8A1F11]"
                  }`}
                  role={primaryContrast.ok ? undefined : "alert"}
                >
                  {primaryContrast.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {formatBrandingString(
                      primaryContrast.ok ? s.contrastPass : s.contrastFail,
                      { ratio: primaryContrast.minRatio.toFixed(1) },
                    )}
                  </span>
                </div>
              )}
            </div>

            <div>
              <label>
                {s.accentColorLabel}
                <div className="row mt-1">
                  <input
                    type="color"
                    aria-label={`${s.accentColorLabel} swatch`}
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(brandAccent)
                        ? brandAccent
                        : "#b6421e"
                    }
                    onChange={(e) => {
                      setBrandAccent(e.target.value);
                      emitChange({ brandAccent: e.target.value });
                    }}
                    className="!w-12 !p-1 !mt-0 h-10 shrink-0"
                  />
                  <input
                    name={isActive ? "brandAccent" : undefined}
                    placeholder="#B6421E"
                    value={brandAccent}
                    onChange={(e) => {
                      setBrandAccent(e.target.value);
                      emitChange({ brandAccent: e.target.value });
                    }}
                    className="!mt-0"
                  />
                </div>
              </label>
              {accentContrast && (
                <div
                  className={`mt-1 text-xs flex items-center gap-1 ${
                    accentContrast.ok ? "text-[#1F6F54]" : "text-[#8A1F11]"
                  }`}
                  role={accentContrast.ok ? undefined : "alert"}
                >
                  {accentContrast.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {formatBrandingString(
                      accentContrast.ok ? s.contrastPass : s.contrastFail,
                      { ratio: accentContrast.minRatio.toFixed(1) },
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>
          <small>{s.contrastHint}</small>
        </div>

        {/* Bundled Font */}
        <div className="space-y-1">
          <label>
            {s.fontLabel}
            <select
              name={isActive ? "brandFont" : undefined}
              value={brandFont}
              onChange={(e) => {
                const nextFont = e.target.value as BrandFontId;
                setBrandFont(nextFont);
                emitChange({ brandFont: nextFont });
              }}
            >
              {BRAND_FONTS.map((font) => (
                <option key={font.id} value={font.id}>
                  {s.fontLabels[font.id]} — {font.description}
                </option>
              ))}
            </select>
          </label>
          <small>{s.fontHint}</small>
        </div>

        {/* Footer */}
        <div className="space-y-3">
          <div className="text-sm font-semibold">{s.footerHeading}</div>
          <label>
            {s.footerTextLabel}
            <input
              name={isActive ? "footerText" : undefined}
              maxLength={MAX_FOOTER_TEXT_LENGTH}
              placeholder={s.footerTextPlaceholder}
              value={footerText}
              onChange={(e) => {
                setFooterText(e.target.value);
                emitChange({ footerText: e.target.value });
              }}
            />
          </label>
          <div className="space-y-2">
            <div className="text-xs font-semibold">{s.footerLinksLabel}</div>
            {linkSlots.map((slot, idx) => {
              const kindTitle =
                slot.kind === "website"
                  ? s.footerWebsiteLabel
                  : slot.kind === "contact"
                    ? s.footerContactLabel
                    : s.footerPrivacyLabel;
              const urlInvalid =
                slot.url.trim().length > 0 &&
                !isValidHttpsFooterUrl(slot.url.trim());
              return (
                <div
                  key={slot.kind}
                  className="grid gap-2 sm:grid-cols-[1fr_2fr] items-start"
                >
                  <input
                    type="text"
                    maxLength={40}
                    aria-label={`${kindTitle} ${s.footerLinkLabelPlaceholder}`}
                    placeholder={kindTitle}
                    value={slot.label}
                    onChange={(e) => {
                      const next = linkSlots.map((item, i) =>
                        i === idx ? { ...item, label: e.target.value } : item,
                      );
                      setLinkSlots(next);
                    }}
                  />
                  <div>
                    <input
                      type="url"
                      maxLength={500}
                      aria-label={`${kindTitle} URL`}
                      placeholder={s.footerLinkUrlPlaceholder}
                      value={slot.url}
                      onChange={(e) => {
                        const next = linkSlots.map((item, i) =>
                          i === idx ? { ...item, url: e.target.value } : item,
                        );
                        setLinkSlots(next);
                      }}
                    />
                    {urlInvalid && (
                      <div className="text-[11px] text-[#8A1F11] mt-0.5" role="alert">
                        Use an https:// web address.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <small>{s.footerLinksHint}</small>
          </div>
        </div>
      </fieldset>

      {/* Live Preview */}
      <div
        className="w-full rounded-xl border border-[#d9ded6] bg-[#faf9f4] p-4 space-y-3"
        aria-label={s.previewHeading}
      >
        <div className="row between flow">
          <div>
            <div className="kicker">{s.previewHeading}</div>
            <p className="text-xs opacity-75 !m-0">{s.previewSubtitle}</p>
          </div>
          {iconUrl && (
            <div className="row text-xs opacity-80">
              <Image
                src={iconUrl}
                alt=""
                width={18}
                height={18}
                unoptimized
                className="uni-logo h-[18px] w-[18px] border border-[#d9ded6]"
              />
              <span>{universityName}</span>
            </div>
          )}
        </div>

        <div
          className="uni-branded rounded-xl border border-[#d9ded6] bg-[#eeeadd] overflow-hidden"
          style={universityBrandStyle(previewBrand)}
        >
          {bannerUrl && (
            <Image
              src={bannerUrl}
              alt=""
              width={640}
              height={160}
              unoptimized
              className="w-full h-24 object-cover border-b border-[#d9ded6]"
            />
          )}
          <div
            className="p-4 space-y-2"
            style={{
              borderTop: bannerUrl
                ? undefined
                : "4px solid var(--uni-primary, #164a43)",
              borderLeft:
                "4px solid var(--uni-accent, var(--uni-primary, #164a43))",
            }}
          >
            <div className="kicker">
              {logoUrl ? (
                <Image
                  src={logoUrl}
                  alt=""
                  width={22}
                  height={22}
                  unoptimized
                  className="uni-logo h-[22px] w-[22px]"
                />
              ) : (
                <Landmark size={15} aria-hidden="true" />
              )}
              <span>{universityName}</span>
            </div>
            <div
              className="text-xl font-medium"
              style={{ fontFamily: "var(--title)" }}
            >
              {universityName}
            </div>
            {universityMotto && (
              <p className="text-xs !m-0 opacity-90">{universityMotto}</p>
            )}
            <div className="row flow pt-1">
              <span className="btn compact pointer-events-none">
                {s.previewSampleButton}
              </span>
              <span className="text-xs course-offer-accent font-medium">
                {s.previewSampleCourse}
              </span>
            </div>
          </div>

          {(previewBrand.footerText ||
            (previewBrand.footerLinks &&
              previewBrand.footerLinks.length > 0)) && (
            <div className="px-4 py-2.5 bg-[#eeefe6] border-t border-[#d9ded6] text-xs row between flow">
              {previewBrand.footerText && (
                <span>{previewBrand.footerText}</span>
              )}
              {previewBrand.footerLinks &&
                previewBrand.footerLinks.length > 0 && (
                  <div className="row flow">
                    {previewBrand.footerLinks.map((link, idx) => (
                      <span
                        key={`${link.url}-${idx}`}
                        className="underline font-semibold"
                        style={{ color: "var(--uni-primary, #164a43)" }}
                      >
                        {link.label}
                      </span>
                    ))}
                  </div>
                )}
            </div>
          )}
        </div>

        {!isActive && (
          <p className="text-[11px] opacity-75 !m-0">
            {s.previewDefaultLookNote}
          </p>
        )}
      </div>
    </section>
  );
}
