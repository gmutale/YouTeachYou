import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Isolate YTY_DATA_DIR before importing store/apiV1 modules
const isolatedDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-branding-test-"));
process.env.YTY_DATA_DIR = isolatedDataDir;

const { readDb, writeDb } = await import("../src/lib/store.ts");
const { createApiToken } = await import("../src/lib/apiTokens.ts");
const { ApiHttpError, handleApiV1 } = await import("../src/lib/apiV1.ts");
import {
  BRAND_FONTS,
  evaluateBrandColorContrast,
  hasBrandingFieldsInPayload,
  hasReadableBrandContrast,
  hasUniversityBranding,
  isValidHttpsFooterUrl,
  parseFooterLinksInput,
  parseFooterTextInput,
  universityBrandStyle,
} from "../src/lib/branding.ts";
import {
  extractUniversityIdFromNext,
  getBrandedSignInUniversity,
} from "../src/lib/brandedSignIn.ts";
import {
  getBrandingUiStrings,
  resolveBrandingUiLanguage,
} from "../src/lib/brandingI18n.ts";
import {
  issueCertificate,
  lookupCertificateById,
  updateCertificateVerification,
} from "../src/lib/certificates.ts";
import { buildOfflineCoursePackage } from "../src/lib/coursePackageServer.ts";
import {
  createSwapOffer,
  CreditError,
  executeDirectAdminSwap,
  grantEngagementCredit,
  requestCreditSwap,
  settleCreditSwapRequest,
} from "../src/lib/credits.ts";
import {
  CREDIT_SWAP_CATEGORIES,
  passKindForSwapCategory,
} from "../src/lib/creditsShared.ts";
import { migrateBrandingGracePeriod } from "../src/lib/migrations.ts";
import {
  CheckoutFlowError,
  confirmPassCheckout,
  startPassCheckout,
} from "../src/lib/passCheckout.ts";
import {
  getAllPassPricing,
  getBrandingGraceDays,
  getPassPricing,
  isPassPriceConfigured,
} from "../src/lib/payments.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createStudentAccount } from "../src/lib/students.ts";
import {
  catalogue,
  changeUniversity,
  cloneUniversity,
  CourseError,
  createUniversity,
  universityView,
} from "../src/lib/universities.ts";
import {
  canAccessUpload,
  cloneUniversityBrandingUploads,
  validateUniversityBannerUrl,
  validateUniversityIconUrl,
  validateUniversityLogoUrl,
  validateUploadRequest,
} from "../src/lib/uploads.ts";
import {
  canBuyUniversityPass,
  extendUniversityPass,
  getUniversityPassStatus,
  grantNgoFreePasses,
  grantUniversityPass,
  hasUniversityPass,
  revokeUniversityPass,
} from "../src/lib/vetting.ts";
import { migrateBrandingGracePeriodCore } from "../scripts/migrations-core.mjs";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function addApprovedMember(db, email, name) {
  db.accounts[email] = {
    email,
    name,
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00.000Z",
    passes: {
      publishing: {
        active: true,
        plan: "annual",
        paidAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2027-12-01T00:00:00.000Z",
      },
      certificates: {
        active: true,
        plan: "annual",
        paidAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2027-12-01T00:00:00.000Z",
      },
    },
  };
}

test("per-university Branding Pass check covers no pass, active, expired, NGO owner, admin owner, grace period, and student account", () => {
  const db = freshDb();
  const now = Date.parse("2026-12-31T00:00:00.000Z");

  const owner = "owner@example.org";
  const ngoOwner = "ngo@example.org";
  const adminOwner = "siteadmin@example.org";
  addApprovedMember(db, owner, "Owner");
  addApprovedMember(db, ngoOwner, "NGO Director");
  grantNgoFreePasses(db, ngoOwner, now);
  db.accounts[adminOwner] = {
    email: adminOwner,
    name: "Site Admin",
    status: "approved",
    role: "admin",
    requestedAt: "2026-12-01T00:00:00.000Z",
  };

  // Owner with three universities: buying a pass for uni1 brands ONLY uni1
  const uni1 = createUniversity(owner, "Owner", { name: "Uni One", visibility: "public" });
  const uni2 = createUniversity(owner, "Owner", { name: "Uni Two", visibility: "public" });
  const uni3 = createUniversity(owner, "Owner", { name: "Uni Three", visibility: "public" });
  db.universities.push(uni1, uni2, uni3);

  // No pass initially
  assert.equal(hasUniversityPass(db, uni1.id, "branding", now), false);
  assert.equal(getUniversityPassStatus(db, uni1.id, "branding", now).reason, "no-pass");

  // Grant active paid pass to uni1 only
  grantUniversityPass(db, uni1.id, {
    kind: "branding",
    plan: "monthly",
    boughtBy: owner,
    now,
  });
  assert.equal(hasUniversityPass(db, uni1.id, "branding", now), true);
  assert.equal(hasUniversityPass(db, uni2.id, "branding", now), false);
  assert.equal(hasUniversityPass(db, uni3.id, "branding", now), false);
  const st1 = getUniversityPassStatus(db, uni1.id, "branding", now);
  assert.equal(st1.active, true);
  assert.equal(st1.plan, "monthly");
  assert.equal(st1.boughtBy, owner);
  assert.equal(st1.coveredBy, "university-pass");

  // Expired pass on uni1
  const afterExpiry = Date.parse("2027-02-15T00:00:00.000Z");
  assert.equal(hasUniversityPass(db, uni1.id, "branding", afterExpiry), false);
  assert.equal(
    getUniversityPassStatus(db, uni1.id, "branding", afterExpiry).reason,
    "expired",
  );

  // Extending re-activates pass
  extendUniversityPass(db, uni1.id, { plan: "annual", now: afterExpiry });
  assert.equal(hasUniversityPass(db, uni1.id, "branding", afterExpiry), true);

  // Revoking deactivates pass immediately
  revokeUniversityPass(db, uni1.id, "branding");
  assert.equal(hasUniversityPass(db, uni1.id, "branding", afterExpiry), false);

  // Grace period pass on uni2
  grantUniversityPass(db, uni2.id, {
    kind: "branding",
    plan: "grace",
    expiresAt: "2027-01-30T00:00:00.000Z",
    now,
  });
  const graceStatus = getUniversityPassStatus(db, uni2.id, "branding", now);
  assert.equal(graceStatus.active, true);
  assert.equal(graceStatus.isGracePeriod, true);
  assert.equal(graceStatus.coveredBy, "grace");
  assert.equal(
    hasUniversityPass(db, uni2.id, "branding", Date.parse("2027-02-01T00:00:00.000Z")),
    false,
  );
  const expiredGrace = getUniversityPassStatus(
    db,
    uni2.id,
    "branding",
    Date.parse("2027-02-01T00:00:00.000Z"),
  );
  assert.equal(expiredGrace.reason, "expired");
  assert.equal(expiredGrace.isGracePeriod, true);

  // Approved not-for-profit owner gets Branding Pass free for EVERY university they own
  const ngoUniA = createUniversity(ngoOwner, "NGO Director", { name: "NGO School A" });
  const ngoUniB = createUniversity(ngoOwner, "NGO Director", { name: "NGO School B" });
  db.universities.push(ngoUniA, ngoUniB);
  assert.equal(hasUniversityPass(db, ngoUniA.id, "branding", now), true);
  assert.equal(hasUniversityPass(db, ngoUniB.id, "branding", now), true);
  assert.equal(
    getUniversityPassStatus(db, ngoUniB.id, "branding", now).coveredBy,
    "ngo-free",
  );

  // Site admin owner's universities are covered free
  const adminUni = createUniversity(adminOwner, "Site Admin", { name: "Admin Academy" });
  db.universities.push(adminUni);
  assert.equal(hasUniversityPass(db, adminUni.id, "branding", now), true);
  assert.equal(
    getUniversityPassStatus(db, adminUni.id, "branding", now).coveredBy,
    "admin",
  );

  // Student ID & PIN account can never hold or buy a Branding Pass
  const stuUni = createUniversity("student:stu-9001", "Student 9001", {
    name: "Student Uni",
  });
  stuUni.brandingPass = { active: true, plan: "monthly" };
  db.universities.push(stuUni);
  assert.equal(hasUniversityPass(db, stuUni.id, "branding", now), false);
  assert.equal(
    getUniversityPassStatus(db, stuUni.id, "branding", now).reason,
    "student-account",
  );
  assert.equal(
    canBuyUniversityPass(db, uni1.id, "student:stu-9001").allowed,
    false,
  );
});

test("branding saves are refused without a Branding Pass, default look shows when missing/ended, and saved settings return on renewal", () => {
  const db = freshDb();
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  const owner = "creator@example.org";
  addApprovedMember(db, owner, "Creator");

  const uni = createUniversity(owner, "Creator", {
    name: "Craft Guild",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);

  // Non-branding settings STILL save without a Branding Pass
  changeUniversity(
    uni,
    owner,
    { action: "updateSettings", motto: "Learn with care" },
    { ownerApproved: true, brandingActive: false, now },
  );
  assert.equal(uni.motto, "Learn with care");

  // Website & API branding saves are refused with 403 without a Branding Pass
  assert.equal(hasBrandingFieldsInPayload({ brandPrimary: "#174B41" }), true);
  assert.throws(
    () =>
      changeUniversity(
        uni,
        owner,
        { action: "updateSettings", brandPrimary: "#174B41" },
        { ownerApproved: true, brandingActive: false, now },
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );
  assert.throws(
    () =>
      changeUniversity(
        uni,
        owner,
        { action: "updateSettings", brandFont: "editorial" },
        { ownerApproved: true, brandingActive: false, now },
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );
  assert.throws(
    () =>
      changeUniversity(
        uni,
        owner,
        { action: "updateSettings", footerText: "Craft Guild · Lusaka" },
        { ownerApproved: true, brandingActive: false, now },
      ),
    (err) => err instanceof CourseError && err.status === 403,
  );

  // Uploading branding images (logo, icon, banner) is refused without a Branding Pass
  for (const scope of ["logo", "icon", "banner"]) {
    const check = validateUploadRequest(db, {
      uploaderEmail: owner,
      rawScope: scope,
      universityId: uni.id,
      mimeType: "image/png",
      now,
    });
    assert.equal(check.ok, false);
    if (!check.ok) assert.equal(check.status, 403);
  }

  // Activate Branding Pass -> uploads and branding saves succeed
  grantUniversityPass(db, uni.id, {
    kind: "branding",
    plan: "monthly",
    boughtBy: owner,
    now,
  });
  for (const scope of ["logo", "icon", "banner"]) {
    const check = validateUploadRequest(db, {
      uploaderEmail: owner,
      rawScope: scope,
      universityId: uni.id,
      mimeType: "image/png",
      now,
    });
    assert.equal(check.ok, true);
    db.uploads[`${scope}-1.png`] = {
      filename: `${scope}-1.png`,
      ownerEmail: owner,
      scope,
      universityId: uni.id,
      mimeType: "image/png",
      size: 1200,
      createdAt: new Date(now).toISOString(),
    };
  }

  assert.equal(validateUniversityLogoUrl(db, uni.id, "/api/uploads/logo-1.png").ok, true);
  assert.equal(validateUniversityIconUrl(db, uni.id, "/api/uploads/icon-1.png").ok, true);
  assert.equal(validateUniversityBannerUrl(db, uni.id, "/api/uploads/banner-1.png").ok, true);
  // Cross-scope upload rejected (cannot pass banner as logo)
  assert.equal(validateUniversityLogoUrl(db, uni.id, "/api/uploads/banner-1.png").ok, false);

  changeUniversity(
    uni,
    owner,
    {
      action: "updateSettings",
      logoUrl: "/api/uploads/logo-1.png",
      iconUrl: "/api/uploads/icon-1.png",
      bannerUrl: "/api/uploads/banner-1.png",
      brandPrimary: "#174B41",
      brandAccent: "#8F2D19",
      brandFont: "editorial",
      footerText: "Craft Guild · Community Campus",
      footerLinks: [
        { kind: "website", label: "Website", url: "https://craftguild.example.org" },
        { kind: "privacy", label: "Privacy", url: "https://craftguild.example.org/privacy" },
      ],
    },
    { ownerApproved: true, brandingActive: true, now },
  );

  // Active pass: universityView, catalogue, and branded sign-in show full branding
  const activeView = universityView(uni, "", true, now, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", now),
  });
  assert.equal(activeView.logoUrl, "/api/uploads/logo-1.png");
  assert.equal(activeView.iconUrl, "/api/uploads/icon-1.png");
  assert.equal(activeView.bannerUrl, "/api/uploads/banner-1.png");
  assert.equal(activeView.brandPrimary, "#174B41");
  assert.equal(activeView.brandAccent, "#8F2D19");
  assert.equal(activeView.brandFont, "editorial");
  assert.equal(activeView.footerText, "Craft Guild · Community Campus");
  assert.equal(activeView.footerLinks?.length, 2);
  assert.equal(activeView.brandingPass.active, true);
  assert.ok(getBrandedSignInUniversity(db, uni.id, now));
  assert.equal(extractUniversityIdFromNext(`/university?id=${uni.id}&course=c1`), uni.id);

  // Pass expires: default look shows everywhere, saved settings are KEPT untouched
  const afterEnd = Date.parse("2027-02-15T00:00:00.000Z");
  const expiredPublicView = universityView(uni, "", true, afterEnd, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", afterEnd),
  });
  assert.equal(expiredPublicView.logoUrl, undefined);
  assert.equal(expiredPublicView.iconUrl, undefined);
  assert.equal(expiredPublicView.bannerUrl, undefined);
  assert.equal(expiredPublicView.brandPrimary, undefined);
  assert.equal(expiredPublicView.brandAccent, undefined);
  assert.equal(expiredPublicView.brandFont, undefined);
  assert.equal(expiredPublicView.footerText, undefined);
  assert.equal(expiredPublicView.footerLinks, undefined);
  assert.equal(hasUniversityBranding(expiredPublicView), false);
  assert.equal(expiredPublicView.brandingPass.active, false);
  assert.equal(expiredPublicView.brandingPass.reason, "expired");
  assert.equal(getBrandedSignInUniversity(db, uni.id, afterEnd), null);

  // Discover catalogue also shows default look
  const listed = catalogue(
    db.universities,
    "",
    () => true,
    afterEnd,
    (u) => getUniversityPassStatus(db, u.id, "branding", afterEnd),
  ).find((u) => u.id === uni.id);
  assert.equal(listed.logoUrl, undefined);
  assert.equal(listed.brandPrimary, undefined);

  // Owner still sees saved settings in `savedBranding` while locked
  const expiredOwnerView = universityView(uni, owner, true, afterEnd, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", afterEnd),
  });
  assert.equal(expiredOwnerView.logoUrl, undefined);
  assert.equal(expiredOwnerView.savedBranding?.logoUrl, "/api/uploads/logo-1.png");
  assert.equal(expiredOwnerView.savedBranding?.brandPrimary, "#174B41");
  assert.equal(expiredOwnerView.savedBranding?.footerText, "Craft Guild · Community Campus");

  // Renew pass -> saved branding immediately comes back!
  grantUniversityPass(db, uni.id, {
    kind: "branding",
    plan: "annual",
    boughtBy: owner,
    now: afterEnd,
  });
  const renewedView = universityView(uni, "", true, afterEnd, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", afterEnd),
  });
  assert.equal(renewedView.logoUrl, "/api/uploads/logo-1.png");
  assert.equal(renewedView.brandPrimary, "#174B41");
  assert.equal(renewedView.brandFont, "editorial");
  assert.equal(renewedView.footerLinks?.length, 2);
});

test("certificates and offline packages keep the look they were made with after pass ends, while new ones use default look", () => {
  const db = freshDb();
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  const owner = "teacher@example.org";
  const learner = "learner@example.org";
  addApprovedMember(db, owner, "Dr. Teacher");
  addApprovedMember(db, learner, "Ada Learner");

  const uni = createUniversity(owner, "Dr. Teacher", {
    name: "River Craft College",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);
  grantUniversityPass(db, uni.id, {
    kind: "branding",
    plan: "monthly",
    boughtBy: owner,
    now,
  });
  uni.logoUrl = "/api/uploads/river-logo.png";
  uni.iconUrl = "/api/uploads/river-icon.png";
  uni.brandPrimary = "#174B41";
  uni.brandAccent = "#8F2D19";
  uni.brandFont = "editorial";
  uni.footerText = "River Craft College";
  uni.footerLinks = [{ kind: "website", label: "Website", url: "https://river.example.org" }];
  db.uploads["river-logo.png"] = {
    filename: "river-logo.png",
    ownerEmail: owner,
    scope: "logo",
    universityId: uni.id,
    mimeType: "image/png",
    size: 500,
    createdAt: new Date(now).toISOString(),
  };

  changeUniversity(uni, owner, {
    action: "addCourse",
    courseTitle: "Timber Joinery",
    visibilityOverride: "public",
  });
  const course = uni.courses[0];
  changeUniversity(uni, owner, {
    action: "addItem",
    courseId: course.id,
    item: { type: "project", title: "Build a mortise joint" },
  });
  uni.learners = [learner];
  uni.progress = { [learner]: [course.items[0].id] };
  uni.progressSharing = {
    [learner]: { teacherRequested: true, learnerApproved: true },
  };

  // Issue certificate & build offline package WHILE Branding Pass is active
  const brandedCert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: learner,
    summary: "Built a solid mortise and tenon joint.",
    actorEmail: owner,
    actorName: "Dr. Teacher",
    now,
  });
  assert.equal(brandedCert.universityBrandPrimary, "#174B41");
  assert.equal(brandedCert.universityLogoUrl, "/api/uploads/river-logo.png");
  assert.equal(brandedCert.universityBrandFont, "editorial");
  updateCertificateVerification(db, {
    certificateId: brandedCert.id,
    actorEmail: learner,
    publicVerificationEnabled: true,
    now,
  });

  const viewActive = universityView(uni, learner, true, now, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", now),
  });
  const brandedPkg = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse: course,
    viewCourse: viewActive.courses[0],
    viewerEmail: learner,
    now,
  });
  assert.equal(brandedPkg.universityBrandPrimary, "#174B41");
  assert.equal(brandedPkg.universityLogoUrl, "/api/uploads/river-logo.png");
  assert.equal(brandedPkg.universityIconUrl, "/api/uploads/river-icon.png");
  assert.equal(brandedPkg.universityBrandFont, "editorial");
  assert.equal(brandedPkg.universityFooterText, "River Craft College");
  assert.equal(brandedPkg.universityFooterLinks?.length, 1);

  // Pass expires!
  const afterExpiry = Date.parse("2027-02-20T00:00:00.000Z");
  assert.equal(hasUniversityPass(db, uni.id, "branding", afterExpiry), false);

  // Already-issued certificate STILL verifies with the look it was issued with!
  const lookup = lookupCertificateById(db, {
    certificateId: brandedCert.id,
    nowMs: afterExpiry,
  });
  assert.equal(lookup.status, "valid");
  if (lookup.status === "valid") {
    assert.equal(lookup.branding?.brandPrimary, "#174B41");
    assert.equal(lookup.branding?.logoUrl, "/api/uploads/river-logo.png");
    assert.equal(lookup.branding?.brandFont, "editorial");
  }
  // And the logo file remains readable for that publicly verifiable certificate!
  assert.equal(
    canAccessUpload(db, db.uploads["river-logo.png"], "", false, afterExpiry),
    true,
  );
  // Already-downloaded package still has its look intact
  assert.equal(brandedPkg.universityBrandPrimary, "#174B41");

  // NEW certificate issued after pass ends uses the default look!
  const unbrandedCert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: learner,
    summary: "Second certificate after branding pass ended.",
    actorEmail: owner,
    actorName: "Dr. Teacher",
    now: afterExpiry,
  });
  assert.equal(unbrandedCert.universityBrandPrimary, undefined);
  assert.equal(unbrandedCert.universityBrandAccent, undefined);
  assert.equal(unbrandedCert.universityLogoUrl, undefined);
  assert.equal(unbrandedCert.universityBrandFont, undefined);

  // NEW offline package downloaded after pass ends uses the default look!
  const viewExpired = universityView(uni, learner, true, afterExpiry, {
    brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding", afterExpiry),
  });
  const unbrandedPkg = buildOfflineCoursePackage({
    db,
    uni,
    rawCourse: course,
    viewCourse: viewExpired.courses[0],
    viewerEmail: learner,
    now: afterExpiry,
  });
  assert.equal(unbrandedPkg.universityBrandPrimary, undefined);
  assert.equal(unbrandedPkg.universityLogoUrl, undefined);
  assert.equal(unbrandedPkg.universityIconUrl, undefined);
  assert.equal(unbrandedPkg.universityBrandFont, undefined);
  assert.equal(unbrandedPkg.universityFooterText, undefined);
  assert.equal(unbrandedPkg.universityFooterLinks, undefined);
});

test("cloning copies branding settings but not the pass, and owner transfer keeps the pass on the university", () => {
  const db = freshDb();
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  const owner = "alice@example.org";
  const cloner = "bob@example.org";
  const newOwner = "carol@example.org";
  addApprovedMember(db, owner, "Alice");
  addApprovedMember(db, cloner, "Bob");
  addApprovedMember(db, newOwner, "Carol");

  const source = createUniversity(owner, "Alice", {
    name: "Alice Academy",
    visibility: "public",
    collabMode: "solo",
  });
  source.clonePolicy = "everyone";
  db.universities.push(source);
  grantUniversityPass(db, source.id, {
    kind: "branding",
    plan: "annual",
    boughtBy: owner,
    now,
  });
  source.logoUrl = "/api/uploads/alice-logo.png";
  source.iconUrl = "/api/uploads/alice-icon.png";
  source.bannerUrl = "/api/uploads/alice-banner.png";
  source.brandPrimary = "#1E2D5A";
  source.brandAccent = "#7A2E62";
  source.brandFont = "modern";
  source.footerText = "Alice Academy Footer";
  source.footerLinks = [{ kind: "website", label: "Site", url: "https://alice.example.org" }];
  db.uploads["alice-logo.png"] = {
    filename: "alice-logo.png",
    ownerEmail: owner,
    scope: "logo",
    universityId: source.id,
    mimeType: "image/png",
    size: 200,
    createdAt: new Date(now).toISOString(),
  };

  const cloned = cloneUniversity(source, cloner, "Bob", { name: "Bob Copy" }, true, now);
  cloneUniversityBrandingUploads(db, source, cloned, cloner);
  db.universities.push(cloned);

  // Settings copied, pass NOT copied
  assert.equal(cloned.brandPrimary, "#1E2D5A");
  assert.equal(cloned.brandAccent, "#7A2E62");
  assert.equal(cloned.brandFont, "modern");
  assert.equal(cloned.footerText, "Alice Academy Footer");
  assert.equal(cloned.footerLinks?.length, 1);
  assert.ok(cloned.logoUrl && cloned.logoUrl !== source.logoUrl);
  assert.equal(cloned.brandingPass, undefined);

  // Clone shows default look until it gets its own pass
  assert.equal(hasUniversityPass(db, cloned.id, "branding", now), false);
  const cloneViewBefore = universityView(cloned, cloner, true, now, {
    brandingPassStatus: getUniversityPassStatus(db, cloned.id, "branding", now),
  });
  assert.equal(cloneViewBefore.brandPrimary, undefined);
  assert.equal(cloneViewBefore.savedBranding?.brandPrimary, "#1E2D5A");

  // Once clone buys its own Branding Pass, copied settings appear!
  grantUniversityPass(db, cloned.id, {
    kind: "branding",
    plan: "monthly",
    boughtBy: cloner,
    now,
  });
  const cloneViewAfter = universityView(cloned, cloner, true, now, {
    brandingPassStatus: getUniversityPassStatus(db, cloned.id, "branding", now),
  });
  assert.equal(cloneViewAfter.brandPrimary, "#1E2D5A");
  assert.equal(cloneViewAfter.brandFont, "modern");

  // Owner transfer on source: pass stays with the university!
  source.ownerEmail = newOwner;
  source.ownerName = "Carol";
  assert.equal(hasUniversityPass(db, source.id, "branding", now), true);
  assert.equal(
    getUniversityPassStatus(db, source.id, "branding", now).plan,
    "annual",
  );
});

test("Stripe checkout & confirm check buyer at both steps, pass universityId in metadata, and hide Buy button when price is unset", async () => {
  const db = freshDb();
  const now = Date.parse("2026-12-31T00:00:00.000Z");
  const owner = "owner@example.org";
  const collab = "editor@example.org";
  const stranger = "stranger@example.org";
  addApprovedMember(db, owner, "Owner");
  addApprovedMember(db, collab, "Editor");
  addApprovedMember(db, stranger, "Stranger");

  const uni1 = createUniversity(owner, "Owner", {
    name: "Primary School",
    visibility: "public",
    collabMode: "invite",
  });
  uni1.collaborators = [collab];
  const uni2 = createUniversity(owner, "Owner", {
    name: "Second School",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni1, uni2);

  // Default pricing is configured ($9/mo, $79/yr); explicitly unsetting hides the Buy button
  const defaultPricing = getAllPassPricing({});
  assert.equal(defaultPricing.branding.hasAnyPrice, true);
  assert.equal(defaultPricing.branding.monthlyCents, 900);
  assert.equal(defaultPricing.branding.annualCents, 7900);
  assert.equal(isPassPriceConfigured("branding", {}), true);

  const unsetEnv = {
    STRIPE_SECRET_KEY: "sk_test_mock",
    YTY_PASS_BRANDING_MONTHLY_CENTS: "unset",
    YTY_PASS_BRANDING_ANNUAL_CENTS: "unset",
  };
  assert.equal(isPassPriceConfigured("branding", unsetEnv), false);
  assert.equal(getPassPricing("branding", unsetEnv).plans.monthly, null);
  assert.equal(getPassPricing("branding", unsetEnv).plans.annual, null);

  await assert.rejects(
    () =>
      startPassCheckout(db, {
        buyerEmail: owner,
        pass: "branding",
        plan: "monthly",
        universityId: uni1.id,
        origin: "https://youteachyou.com",
        env: unsetEnv,
      }),
    (err) => err instanceof CheckoutFlowError && err.code === "PASS_PRICE_NOT_SET",
  );

  const pricedEnv = {
    STRIPE_SECRET_KEY: "sk_test_mock",
    YTY_PASS_BRANDING_MONTHLY_CENTS: "900",
    YTY_PASS_BRANDING_ANNUAL_CENTS: "8900",
  };
  assert.equal(isPassPriceConfigured("branding", pricedEnv), true);

  // Stranger and student accounts are refused at checkout
  await assert.rejects(
    () =>
      startPassCheckout(db, {
        buyerEmail: stranger,
        pass: "branding",
        plan: "monthly",
        universityId: uni1.id,
        origin: "https://youteachyou.com",
        env: pricedEnv,
      }),
    (err) => err instanceof CheckoutFlowError && err.status === 403,
  );
  await assert.rejects(
    () =>
      startPassCheckout(db, {
        buyerEmail: "student:stu-100",
        buyerIsStudentPin: true,
        pass: "branding",
        plan: "monthly",
        universityId: uni1.id,
        origin: "https://youteachyou.com",
        env: pricedEnv,
      }),
    (err) => err instanceof CheckoutFlowError && err.status === 403,
  );

  // Collaborator CAN start Stripe checkout for uni1, sending universityId in metadata
  let capturedBody = "";
  const mockCreateFetch = async (_url, init) => {
    capturedBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({
        id: "cs_test_branding_1",
        url: "https://checkout.stripe.test/session/cs_test_branding_1",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const started = await startPassCheckout(db, {
    buyerEmail: collab,
    pass: "branding",
    plan: "annual",
    universityId: uni1.id,
    origin: "https://youteachyou.com",
    env: pricedEnv,
    fetchImpl: mockCreateFetch,
  });
  assert.equal(started.mode, "stripe");
  const sentParams = new URLSearchParams(capturedBody);
  assert.equal(sentParams.get("metadata[pass]"), "branding");
  assert.equal(sentParams.get("metadata[universityId]"), uni1.id);
  assert.equal(sentParams.get("metadata[email]"), collab);
  assert.equal(sentParams.get("metadata[plan]"), "annual");
  assert.equal(sentParams.get("line_items[0][price_data][unit_amount]"), "8900");

  // Mock Stripe verify response
  const mockVerifyFetch = async () =>
    new Response(
      JSON.stringify({
        payment_status: "paid",
        customer_email: collab,
        metadata: {
          email: collab,
          pass: "branding",
          plan: "annual",
          universityId: uni1.id,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  // If collaborator was removed BEFORE confirmation, confirm refuses with 403!
  uni1.collaborators = [];
  await assert.rejects(
    () =>
      confirmPassCheckout(db, {
        sessionId: "cs_test_branding_1",
        actorEmail: collab,
        env: pricedEnv,
        fetchImpl: mockVerifyFetch,
        now,
      }),
    (err) => err instanceof CheckoutFlowError && err.status === 403,
  );
  assert.equal(hasUniversityPass(db, uni1.id, "branding", now), false);

  // Restore collaborator -> confirm succeeds and activates ONLY uni1 (uni2 remains unbranded!)
  uni1.collaborators = [collab];
  const confirmed = await confirmPassCheckout(db, {
    sessionId: "cs_test_branding_1",
    actorEmail: collab,
    env: pricedEnv,
    fetchImpl: mockVerifyFetch,
    now,
  });
  assert.equal(confirmed.paid, true);
  assert.equal(confirmed.pass, "branding");
  assert.equal(confirmed.universityId, uni1.id);
  assert.equal(hasUniversityPass(db, uni1.id, "branding", now), true);
  assert.equal(hasUniversityPass(db, uni2.id, "branding", now), false);
  assert.equal(uni1.brandingPass?.boughtBy, collab);
  assert.equal(uni1.brandingPass?.paymentRef, "cs_test_branding_1");
});

test("University credit swaps can grant a Branding Pass for a chosen university only", () => {
  const db = freshDb();
  const admin = "gmutale@gmail.com";
  const teacher = "teacher@example.org";
  const granter = "granter@example.org";
  addApprovedMember(db, teacher, "Teacher");
  addApprovedMember(db, granter, "Granter");

  const uniA = createUniversity(teacher, "Teacher", { name: "School A" });
  const uniB = createUniversity(teacher, "Teacher", { name: "School B" });
  const granterUni = createUniversity(granter, "Granter", { name: "Granter U" });
  db.universities.push(uniA, uniB, granterUni);

  // Verify swap category mapping
  assert.ok(CREDIT_SWAP_CATEGORIES.some((c) => c.value === "branding-pass"));
  assert.equal(passKindForSwapCategory("branding-pass"), "branding");

  // Grant 10 credits to teacher
  for (let i = 1; i <= 10; i++) {
    grantEngagementCredit(db, {
      universityId: granterUni.id,
      actorEmail: granter,
      recipientEmail: teacher,
      engagementKind: "lesson",
      engagementRefId: `l-${i}`,
    });
  }

  const offer = createSwapOffer(db, {
    adminEmail: admin,
    title: "1-Month Branding Pass",
    description: "Swap 5 credits for one university Branding Pass",
    category: "branding-pass",
    creditsRequiredCents: 500,
    variableAmount: false,
  });

  // Missing universityId is rejected
  assert.throws(
    () =>
      requestCreditSwap(db, {
        userEmail: teacher,
        offerId: offer.id,
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );

  // Cannot request Branding Pass for someone else's university
  assert.throws(
    () =>
      requestCreditSwap(db, {
        userEmail: teacher,
        offerId: offer.id,
        universityId: granterUni.id,
      }),
    (err) => err instanceof CreditError && err.status === 403,
  );

  // Request for uniA and settle -> grants Branding Pass to uniA ONLY
  const req = requestCreditSwap(db, {
    userEmail: teacher,
    offerId: offer.id,
    universityId: uniA.id,
  });
  assert.equal(req.universityId, uniA.id);
  assert.equal(req.universityName, "School A");

  settleCreditSwapRequest(db, {
    swapId: req.id,
    adminEmail: admin,
    passPlan: "monthly",
  });
  assert.equal(hasUniversityPass(db, uniA.id, "branding"), true);
  assert.equal(hasUniversityPass(db, uniB.id, "branding"), false);

  // Direct admin swap can also grant Branding Pass to uniB
  executeDirectAdminSwap(db, {
    adminEmail: admin,
    userEmail: teacher,
    creditsCents: 500,
    category: "branding-pass",
    offerTitle: "Direct Branding Pass for School B",
    universityId: uniB.id,
    passPlan: "annual",
  });
  assert.equal(hasUniversityPass(db, uniB.id, "branding"), true);
  assert.equal(uniB.brandingPass?.plan, "annual");
});

test("contrast check across all surfaces, bundled fonts, https-only footer links, and branded student sign-in", () => {
  // Contrast checks on every surface (white, ivory #FAF9F4, panel #EEEFE6, hero #EEEADD, white button text)
  assert.equal(hasReadableBrandContrast("#174B41"), true);
  assert.equal(hasReadableBrandContrast("#B6421E"), true);
  assert.equal(hasReadableBrandContrast("#F0F0F0"), false);
  assert.equal(hasReadableBrandContrast("#DF6131"), false);
  // Medium colour that passes ivory alone (~4.7:1) but fails hero surface #EEEADD (< 4.5:1)
  const borderline = evaluateBrandColorContrast("#8C6D00");
  assert.equal(borderline.ok, false);
  assert.ok(borderline.failedSurfaces.length > 0);

  // Render-time fallback ignores unreadable colours
  const styleUnsafe = universityBrandStyle({
    brandPrimary: "#F0F0F0",
    brandAccent: "#174B41",
    brandFont: "modern",
  });
  assert.equal(styleUnsafe["--uni-primary"], undefined);
  assert.equal(styleUnsafe["--uni-accent"], "#174B41");
  assert.ok(styleUnsafe["--uni-title-font"]);

  // Bundled fonts cover all 7 languages with zero external font URLs
  assert.equal(BRAND_FONTS.length, 5);
  for (const font of BRAND_FONTS) {
    for (const lang of ["en", "es", "fr", "pt", "sw", "ny", "bem"]) {
      assert.ok(font.supportedLanguages.includes(lang));
    }
  }

  // Footer text & https-only links validation
  assert.equal(parseFooterTextInput("Short footer line").ok, true);
  assert.equal(parseFooterTextInput("x".repeat(161)).ok, false);
  assert.equal(isValidHttpsFooterUrl("https://school.example.org"), true);
  assert.equal(isValidHttpsFooterUrl("http://school.example.org"), false);
  assert.equal(isValidHttpsFooterUrl("javascript:alert(1)"), false);
  assert.equal(isValidHttpsFooterUrl("data:text/html,hi"), false);

  assert.equal(
    parseFooterLinksInput([
      { kind: "website", label: "Web", url: "http://insecure.example.org" },
    ]).ok,
    false,
  );
  assert.equal(
    parseFooterLinksInput([
      { label: "1", url: "https://a.example.org" },
      { label: "2", url: "https://b.example.org" },
      { label: "3", url: "https://c.example.org" },
      { label: "4", url: "https://d.example.org" },
    ]).ok,
    false,
  );
  const okLinks = parseFooterLinksInput([
    { kind: "website", label: "Website", url: "https://a.example.org" },
    { kind: "contact", label: "Contact", url: "https://a.example.org/contact" },
    { kind: "privacy", label: "Privacy", url: "https://a.example.org/privacy" },
  ]);
  assert.equal(okLinks.ok, true);
  if (okLinks.ok) assert.equal(okLinks.links?.length, 3);

  // Branded student sign-in works for invite-only schools that have student accounts + Branding Pass
  const db = freshDb();
  const owner = "head@example.org";
  addApprovedMember(db, owner, "Head");
  const school = createUniversity(owner, "Head", {
    name: "Kabwe Learning Centre",
    visibility: "invite-only",
  });
  school.logoUrl = "/api/uploads/kabwe-logo.png";
  school.brandPrimary = "#174B41";
  db.uploads["kabwe-logo.png"] = {
    filename: "kabwe-logo.png",
    ownerEmail: owner,
    scope: "logo",
    universityId: school.id,
    mimeType: "image/png",
    size: 400,
    createdAt: "2026-12-31T00:00:00.000Z",
  };
  db.universities.push(school);
  createStudentAccount(db, {
    universityId: school.id,
    displayName: "Chanda",
    pin: "123456",
    studentId: "STU-5501",
    consentConfirmed: true,
    createdBy: owner,
  });

  // Without pass -> null (default look)
  assert.equal(getBrandedSignInUniversity(db, school.id), null);
  // With pass -> branded sign-in context returned AND guest can load logo on sign-in page
  grantUniversityPass(db, school.id, { kind: "branding", plan: "monthly", boughtBy: owner });
  const signInBrand = getBrandedSignInUniversity(db, school.id);
  assert.equal(signInBrand?.name, "Kabwe Learning Centre");
  assert.equal(signInBrand?.logoUrl, "/api/uploads/kabwe-logo.png");
  assert.equal(canAccessUpload(db, db.uploads["kabwe-logo.png"], "", false), true);

  // 7-language i18n check
  for (const lang of ["en", "es", "fr", "pt", "sw", "ny", "bem"]) {
    assert.equal(resolveBrandingUiLanguage(lang), lang);
    const strings = getBrandingUiStrings(lang);
    assert.ok(strings.passName.length > 0);
    assert.ok(strings.lockedNotice.length > 0);
  }
});

test("branding grace-period migration script supports dry run, --apply with backup, env YTY_BRANDING_GRACE_DAYS, and is idempotent", () => {
  assert.equal(getBrandingGraceDays({}), 30);
  assert.equal(getBrandingGraceDays({ YTY_BRANDING_GRACE_DAYS: "45" }), 45);
  assert.equal(getBrandingGraceDays({ YTY_BRANDING_GRACE_DAYS: "invalid" }), 30);

  const now = Date.parse("2026-12-31T00:00:00.000Z");
  const db = freshDb();
  const owner = "legacy@example.org";
  const ngo = "ngo@example.org";
  addApprovedMember(db, owner, "Legacy Owner");
  addApprovedMember(db, ngo, "NGO Owner");
  grantNgoFreePasses(db, ngo, now);

  const brandedLegacy = createUniversity(owner, "Legacy Owner", {
    name: "Legacy Branded U",
  });
  brandedLegacy.brandPrimary = "#174B41";

  const unbranded = createUniversity(owner, "Legacy Owner", {
    name: "Unbranded U",
  });

  const ngoBranded = createUniversity(ngo, "NGO Owner", {
    name: "NGO Branded U",
  });
  ngoBranded.logoUrl = "/api/uploads/ngo-logo.png";

  db.universities.push(brandedLegacy, unbranded, ngoBranded);

  // In-memory TS + MJS core parity
  const dbClone = JSON.parse(JSON.stringify(db));
  const r1 = migrateBrandingGracePeriod(db, { now, env: { YTY_BRANDING_GRACE_DAYS: "45" } });
  assert.equal(r1.changed, true);
  assert.equal(r1.graceDays, 45);
  assert.equal(r1.migratedUniversities, 1);
  assert.deepEqual(r1.universityIds, [brandedLegacy.id]);
  assert.equal(r1.byCategory.alreadyCoveredFree, 1);
  assert.equal(brandedLegacy.brandingPass?.plan, "grace");
  assert.equal(brandedLegacy.brandingPass?.active, true);
  assert.equal(unbranded.brandingPass, undefined);
  assert.equal(ngoBranded.brandingPass, undefined);

  // Second run changes nothing (idempotent)
  const r2 = migrateBrandingGracePeriod(db, { now, env: { YTY_BRANDING_GRACE_DAYS: "45" } });
  assert.equal(r2.changed, false);
  assert.equal(r2.migratedUniversities, 0);

  // CLI script: dry run -> --apply (with timestamped backup) -> second --apply changes nothing
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-branding-mig-"));
  try {
    const dbPath = path.join(tmpDir, "db.json");
    const originalRaw = JSON.stringify(dbClone, null, 2);
    fs.writeFileSync(dbPath, originalRaw, "utf8");

    const scriptPath = path.resolve(process.cwd(), "scripts/migrate-branding.mjs");
    const dryOut = execFileSync(
      process.execPath,
      [scriptPath, "--data-dir", tmpDir],
      {
        env: { ...process.env, YTY_BRANDING_GRACE_DAYS: "45" },
        encoding: "utf8",
      },
    );
    assert.match(dryOut, /Mode: DRY-RUN/);
    assert.match(dryOut, /Universities to receive grace period: 1/);
    assert.equal(fs.readFileSync(dbPath, "utf8"), originalRaw);
    assert.equal(
      fs.readdirSync(tmpDir).filter((f) => f.startsWith("db.json.bak-")).length,
      0,
    );

    const applyOut = execFileSync(
      process.execPath,
      [scriptPath, "--apply", "--data-dir", tmpDir],
      {
        env: { ...process.env, YTY_BRANDING_GRACE_DAYS: "45" },
        encoding: "utf8",
      },
    );
    assert.match(applyOut, /Mode: APPLY/);
    assert.match(applyOut, /Backup written to/);
    const backupsAfterFirst = fs
      .readdirSync(tmpDir)
      .filter((f) => f.startsWith("db.json.bak-"));
    assert.equal(backupsAfterFirst.length, 1);

    const writtenDb = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    const migratedUni = writtenDb.universities.find((u) => u.id === brandedLegacy.id);
    assert.equal(migratedUni.brandingPass?.plan, "grace");
    assert.equal(migratedUni.brandingPass?.active, true);

    // Run twice -> changes nothing and writes no extra backup!
    const secondOut = execFileSync(
      process.execPath,
      [scriptPath, "--apply", "--data-dir", tmpDir],
      {
        env: { ...process.env, YTY_BRANDING_GRACE_DAYS: "45" },
        encoding: "utf8",
      },
    );
    assert.match(secondOut, /No changes needed/);
    const backupsAfterSecond = fs
      .readdirSync(tmpDir)
      .filter((f) => f.startsWith("db.json.bak-"));
    assert.equal(backupsAfterSecond.length, 1);

    // Also confirm MJS core directly matches
    const coreAgain = migrateBrandingGracePeriodCore(writtenDb, { now });
    assert.equal(coreAgain.changed, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v1 university API returns Branding Pass status/expiry and refuses branding writes without a pass with clear JSON error", async () => {
  const db = freshDb();
  const owner = "apiowner@example.org";
  addApprovedMember(db, owner, "API Owner");
  const uni = createUniversity(owner, "API Owner", {
    name: "API Brand School",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);
  const { rawToken: token } = createApiToken(db, {
    userEmail: owner,
    name: "Branding test token",
    scopes: ["read", "content:write"],
  });
  writeDb(db);

  // PATCH branding without a pass -> 403 BRANDING_PASS_REQUIRED JSON error
  const patchRefusedReq = new Request(
    `http://localhost:3000/api/v1/universities/${uni.id}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        brandPrimary: "#174B41",
        brandFont: "editorial",
      }),
    },
  );
  const refusedRes = await handleApiV1(
    patchRefusedReq,
    { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const target = ctx.db.universities.find((u) => u.id === uni.id);
      const status = getUniversityPassStatus(ctx.db, target.id, "branding");
      if (hasBrandingFieldsInPayload(body ?? {}) && !status.active) {
        throw new ApiHttpError(
          403,
          "BRANDING_PASS_REQUIRED",
          "Branding settings require an active Branding Pass for this university.",
          { universityId: target.id, brandingPass: status },
        );
      }
      return { status: 200, body: { university: target } };
    },
  );
  assert.equal(refusedRes.status, 403);
  const refusedJson = await refusedRes.json();
  assert.equal(refusedJson.error, "BRANDING_PASS_REQUIRED");
  assert.match(refusedJson.message ?? "", /Branding Pass/i);

  // Grant pass on this university -> GET returns active status & expiry, PATCH saves branding
  const liveDb = readDb();
  grantUniversityPass(liveDb, uni.id, {
    kind: "branding",
    plan: "annual",
    boughtBy: owner,
  });
  writeDb(liveDb);

  const patchOkReq = new Request(
    `http://localhost:3000/api/v1/universities/${uni.id}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        brandPrimary: "#174B41",
        brandAccent: "#8F2D19",
        brandFont: "editorial",
        footerText: "API Brand School",
        footerLinks: [
          { kind: "website", label: "Website", url: "https://api-brand.example.org" },
        ],
      }),
    },
  );
  const okRes = await handleApiV1(
    patchOkReq,
    { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const target = ctx.db.universities.find((u) => u.id === uni.id);
      const status = getUniversityPassStatus(ctx.db, target.id, "branding");
      changeUniversity(
        target,
        ctx.user.email,
        { action: "updateSettings", ...(body ?? {}) },
        { ownerApproved: true, brandingActive: status.active },
      );
      ctx.markDirty();
      return {
        status: 200,
        body: {
          university: universityView(target, ctx.user.email, true, Date.now(), {
            brandingPassStatus: status,
          }),
        },
      };
    },
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.university.brandingPass.active, true);
  assert.equal(okJson.university.brandingPass.plan, "annual");
  assert.ok(okJson.university.brandingPass.expiresAt);
  assert.equal(okJson.university.brandPrimary, "#174B41");
  assert.equal(okJson.university.brandFont, "editorial");
  assert.equal(okJson.university.footerLinks.length, 1);

  fs.rmSync(isolatedDataDir, { recursive: true, force: true });
});
