import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatioHex } from "../src/lib/branding.ts";
import {
  canAccessPassGuide,
  getPassGuideImageUrl,
  getPassGuideScreenshot,
  PASS_GUIDE_SCREENSHOTS,
} from "../src/lib/passGuide.ts";
import { ALL_PASS_KINDS } from "../src/lib/payments.ts";
import {
  getPassVisualTheme,
  PASS_VISUAL_THEMES,
} from "../src/lib/passVisuals.ts";
import {
  computeAnnualSavingsPercent,
  getPublicPricingCards,
} from "../src/lib/pricing.ts";
import {
  formatPricingString,
  getPricingUiStrings,
  resolvePricingUiLanguage,
} from "../src/lib/pricingI18n.ts";

test("anonymous visitor sees all five passes with default live pricing and sign-in CTAs", () => {
  const cards = getPublicPricingCards({}, { isGuest: true });
  assert.equal(cards.length, 5);

  const byKind = Object.fromEntries(cards.map((c) => [c.kind, c]));

  assert.equal(byKind.publishing.monthlyLabel, "$7 / month");
  assert.equal(byKind.publishing.annualLabel, "$59 / year");
  assert.equal(byKind.publishing.annualSavingsPercent, 30);
  assert.equal(byKind.publishing.requiresApproval, true);
  assert.equal(byKind.publishing.ctaKind, "sign-in");
  assert.equal(
    byKind.publishing.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dpublishing",
  );

  assert.equal(byKind.voice.monthlyLabel, "$10 / month");
  assert.equal(byKind.voice.annualLabel, "$89 / year");
  assert.equal(byKind.voice.annualSavingsPercent, 26);
  assert.equal(byKind.voice.ctaKind, "sign-in");
  assert.equal(
    byKind.voice.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dvoice",
  );

  assert.equal(byKind.certificates.monthlyLabel, "$5 / month");
  assert.equal(byKind.certificates.annualLabel, "$42 / year");
  assert.equal(byKind.certificates.annualSavingsPercent, 30);
  assert.equal(byKind.certificates.requiresApproval, true);
  assert.equal(byKind.certificates.ctaKind, "sign-in");
  assert.equal(
    byKind.certificates.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dcertificates",
  );

  assert.equal(byKind.builder.monthlyLabel, "$12 / month");
  assert.equal(byKind.builder.annualLabel, "$99 / year");
  assert.equal(byKind.builder.annualSavingsPercent, 31);
  assert.equal(byKind.builder.ctaKind, "sign-in");
  assert.equal(
    byKind.builder.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dbuilder",
  );

  assert.equal(byKind.branding.monthlyLabel, "$9 / month");
  assert.equal(byKind.branding.annualLabel, "$79 / year");
  assert.equal(byKind.branding.annualSavingsPercent, 27);
  assert.equal(byKind.branding.perUniversity, true);
  assert.equal(byKind.branding.ctaKind, "sign-in");
  assert.equal(
    byKind.branding.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dbranding",
  );

  assert.equal(byKind.publishing.perUniversity, false);
});

test("env overrides immediately publish prices and hide unset passes", () => {
  const cards = getPublicPricingCards(
    {
      YTY_PASS_PUBLISHING_MONTHLY_CENTS: "unset",
      YTY_PASS_PUBLISHING_ANNUAL_CENTS: "none",
      YTY_PASS_BRANDING_MONTHLY_CENTS: "1500",
      YTY_PASS_BRANDING_ANNUAL_CENTS: "15000",
      YTY_PASS_VOICE_MONTHLY_CENTS: "500",
      YTY_PASS_VOICE_ANNUAL_CENTS: "unset",
    },
    { isGuest: true },
  );
  const byKind = Object.fromEntries(cards.map((c) => [c.kind, c]));

  assert.equal(byKind.publishing.hasAnyPrice, false);
  assert.equal(byKind.publishing.ctaKind, "coming-soon");
  assert.equal(byKind.publishing.ctaHref, null);

  assert.equal(byKind.branding.hasAnyPrice, true);
  assert.equal(byKind.branding.monthlyLabel, "$15 / month");
  assert.equal(byKind.branding.annualLabel, "$150 / year");
  assert.equal(byKind.branding.annualSavingsPercent, 17);
  assert.equal(byKind.branding.ctaKind, "sign-in");
  assert.equal(
    byKind.branding.ctaHref,
    "/signin?next=%2Fpasses%3Fpass%3Dbranding",
  );

  assert.equal(byKind.voice.hasAnyPrice, true);
  assert.equal(byKind.voice.monthlyLabel, "$5 / month");
  assert.equal(byKind.voice.annualLabel, null);
  assert.equal(byKind.voice.annualSavingsPercent, null);
});

test("signed-in member sees buy or manage CTAs and student PIN accounts never see buy buttons", () => {
  const memberCards = getPublicPricingCards(
    { YTY_PASS_BRANDING_MONTHLY_CENTS: "1000" },
    {
      isGuest: false,
      isStudentPinAccount: false,
      passes: {
        publishing: {
          kind: "publishing",
          active: true,
          reason: "active",
          plan: "annual",
          requiresApproval: true,
          isApproved: true,
          hasPassRecord: true,
          isNgo: false,
          isAdmin: false,
        },
      },
    },
  );
  const memberByKind = Object.fromEntries(memberCards.map((c) => [c.kind, c]));

  assert.equal(memberByKind.publishing.isActiveForUser, true);
  assert.equal(memberByKind.publishing.ctaKind, "manage");
  assert.equal(memberByKind.publishing.ctaHref, "/passes?pass=publishing");

  assert.equal(memberByKind.builder.isActiveForUser, false);
  assert.equal(memberByKind.builder.ctaKind, "buy");
  assert.equal(memberByKind.builder.ctaHref, "/passes?pass=builder");

  assert.equal(memberByKind.branding.ctaKind, "buy");
  assert.equal(memberByKind.branding.ctaHref, "/passes?pass=branding");

  const studentCards = getPublicPricingCards(
    { YTY_PASS_BRANDING_MONTHLY_CENTS: "1000" },
    { isGuest: false, isStudentPinAccount: true },
  );
  for (const card of studentCards) {
    assert.equal(card.ctaKind, "student-free");
    assert.equal(card.ctaHref, null);
  }
});

test("annual savings calculation and 7-language pricing i18n", () => {
  assert.equal(computeAnnualSavingsPercent(700, 5900), 30);
  assert.equal(computeAnnualSavingsPercent(1000, 12000), null);
  assert.equal(computeAnnualSavingsPercent(null, 5900), null);

  for (const lang of ["en", "es", "fr", "pt", "sw", "ny", "bem"]) {
    assert.equal(resolvePricingUiLanguage(lang), lang);
    const s = getPricingUiStrings(lang);
    assert.ok(s.heading.length > 0);
    assert.ok(s.faqs.length >= 4);
  }
  assert.equal(resolvePricingUiLanguage("es-MX"), "es");
  assert.equal(resolvePricingUiLanguage("unknown"), "en");
  assert.equal(formatPricingString("Save {pct}%", { pct: 30 }), "Save 30%");
});

test("every pass has a unique visual motif, distinct colour palette, and WCAG AA contrast", () => {
  const motifs = new Set();
  const primaries = new Set();
  const surfaces = new Set();

  for (const kind of ALL_PASS_KINDS) {
    const theme = getPassVisualTheme(kind);
    assert.equal(theme.kind, kind);
    assert.equal(PASS_VISUAL_THEMES[kind], theme);
    assert.ok(theme.altDescription.length > 10);

    motifs.add(theme.motif);
    primaries.add(theme.primary);
    surfaces.add(theme.surface);

    const ratioOnSurface = contrastRatioHex(theme.primary, theme.surface);
    const ratioOnPaper = contrastRatioHex(theme.primary, "#FAF9F4");
    assert.ok(
      ratioOnSurface >= 4.5,
      `${kind} primary ${theme.primary} on ${theme.surface} must be >= 4.5:1 (got ${ratioOnSurface.toFixed(2)})`,
    );
    assert.ok(
      ratioOnPaper >= 4.5,
      `${kind} primary ${theme.primary} on #FAF9F4 must be >= 4.5:1 (got ${ratioOnPaper.toFixed(2)})`,
    );
  }

  assert.equal(motifs.size, ALL_PASS_KINDS.length);
  assert.equal(primaries.size, ALL_PASS_KINDS.length);
  assert.equal(surfaces.size, ALL_PASS_KINDS.length);
});

test("Pass User Guide is strictly logged-in-only and all 12 PNG screenshots exist behind auth-gated URLs", () => {
  assert.equal(canAccessPassGuide({ isGuest: true }), false);
  assert.equal(canAccessPassGuide({ isGuest: false }), true);

  // Path traversal and unknown slugs are rejected
  assert.equal(getPassGuideScreenshot("../package.json"), null);
  assert.equal(getPassGuideScreenshot("nonexistent"), null);
  assert.equal(getPassGuideScreenshot(""), null);

  assert.equal(PASS_GUIDE_SCREENSHOTS.length, 12);

  const assetDir = path.join(process.cwd(), "src", "assets", "pass-guide");
  const coveredPasses = new Set();
  let brandingShotCount = 0;

  for (const shot of PASS_GUIDE_SCREENSHOTS) {
    assert.equal(getPassGuideScreenshot(shot.slug), shot);
    assert.ok(shot.alt.length > 20);
    assert.ok(shot.caption.length > 20);

    const url = getPassGuideImageUrl(shot.slug);
    assert.ok(
      url.startsWith("/api/passes/guide/images/"),
      `Expected auth-gated image URL, got ${url}`,
    );

    const fullPath = path.join(assetDir, shot.file);
    assert.ok(fs.existsSync(fullPath), `Missing guide screenshot ${shot.file}`);
    const buf = fs.readFileSync(fullPath);
    assert.ok(buf.length > 5000, `Screenshot ${shot.file} unexpectedly small`);
    // Verify PNG magic signature
    assert.deepEqual(
      [buf[0], buf[1], buf[2], buf[3]],
      [0x89, 0x50, 0x4e, 0x47],
      `Expected PNG bytes for ${shot.file}`,
    );

    if (shot.pass) coveredPasses.add(shot.pass);
    if (shot.pass === "branding") brandingShotCount += 1;
  }

  for (const kind of ALL_PASS_KINDS) {
    assert.ok(coveredPasses.has(kind), `Missing guide screenshot for ${kind}`);
  }
  assert.ok(
    brandingShotCount >= 5,
    `Expected at least 5 Branding Pass screenshots, got ${brandingShotCount}`,
  );
});
