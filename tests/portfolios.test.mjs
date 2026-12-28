import assert from "node:assert/strict";
import test from "node:test";
import {
  issueCertificate,
  lookupCertificateById,
  updateCertificateVerification,
} from "../src/lib/certificates.ts";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import {
  changeOfflinePin,
  lockAllOfflineKeys,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  loadOfflinePortfolio,
  saveOfflinePortfolio,
} from "../src/lib/offlinePortfolio.ts";
import { createPortfolioTranslator } from "../src/lib/portfolioI18n.ts";
import { generatePortfolioPdfBytes } from "../src/lib/portfolioPdf.ts";
import {
  effectiveAllowSearchIndexing,
  isPortfolioEffectivelyPublic,
} from "../src/lib/portfolioAccess.ts";
import {
  addPortfolioItem,
  getLearnerPortfolioView,
  getUniversitySharedPortfolios,
  lookupPublicPortfolioByToken,
  movePortfolioItem,
  PortfolioError,
  removePortfolioItem,
  reorderPortfolioItems,
  updatePortfolioItem,
  updatePortfolioSettings,
} from "../src/lib/portfolios.ts";
import {
  getPortfolioRobotsMetadata,
  portfolioViewToOfflineSnapshot,
} from "../src/lib/portfoliosShared.ts";
import { clearRateLimitsForTest } from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  studentIdentifier,
} from "../src/lib/students.ts";
import { createTeachBack, reviewTeachBack } from "../src/lib/teachBacks.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";
import {
  canAccessUpload,
  validatePortfolioFileUrl,
  validateUploadRequest,
} from "../src/lib/uploads.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function registerUpload(
  db,
  { filename, ownerEmail, scope, universityId, courseId, mimeType = "image/png", size = 2048 },
) {
  db.uploads[filename] = {
    filename,
    ownerEmail: ownerEmail.toLowerCase(),
    scope,
    universityId,
    courseId,
    mimeType,
    size,
    createdAt: "2026-12-20T00:00:00Z",
    variant: "original",
    processingStatus: "none",
  };
  return `/api/uploads/${encodeURIComponent(filename)}`;
}

function setupScenario(db) {
  const teacher = "teacher@example.org";
  const adult = "ada@example.org";
  const otherLearner = "ben@example.org";
  const outsider = "outsider@example.org";

  for (const [email, name] of [
    [teacher, "Dr. Teacher"],
    [adult, "Ada Lovelace"],
    [otherLearner, "Ben Classmate"],
    [outsider, "Ollie Outsider"],
  ]) {
    db.accounts[email] = {
      email,
      name,
      status: "approved",
      role: "member",
      publishingPaid: true,
      requestedAt: "2026-12-01T00:00:00Z",
    };
  }

  const uni = createUniversity(
    teacher,
    "Dr. Teacher",
    { name: "River School", visibility: "public", collabMode: "solo" },
    true,
  );
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Solar Engineering",
    department: "Applied Science",
    visibilityOverride: "public",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: {
      type: "project",
      title: "Build a Solar Oven",
      notes: "Document materials and temperature test.",
      teachBackTask: { enabled: true, prompt: "Explain how reflectors focus heat." },
    },
  });
  const item = course.items[0];
  db.universities.push(uni);

  // Enrol adult and classmate
  changeUniversity(uni, adult, { action: "enrolUniversity" });
  changeUniversity(uni, otherLearner, { action: "enrolUniversity" });
  changeUniversity(uni, adult, {
    action: "toggleItem",
    courseId: course.id,
    itemId: item.id,
  });

  // Mutual progress sharing so teacher can issue certificate
  uni.progressSharing = {
    [adult]: { teacherRequested: true, learnerApproved: true },
  };

  // Adult hand-in with teacher feedback & grade-like comment
  const subFileUrl = registerUpload(db, {
    filename: "ada-oven-photo.png",
    ownerEmail: adult,
    scope: "submission",
    universityId: uni.id,
    courseId: course.id,
  });
  const submission = {
    id: "sub-ada-1",
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    learnerEmail: adult,
    learnerName: "Ada Lovelace",
    answerText: "Reached 118C using recycled cardboard and foil reflectors.",
    attachmentName: "solar-oven.png",
    attachmentUrl: subFileUrl,
    status: "reviewed",
    teacherComment: "PRIVATE TEACHER FEEDBACK: Score 98/100 Grade A+",
    reviewedBy: teacher,
    reviewedAt: "2026-12-21T00:00:00Z",
    createdAt: "2026-12-20T10:00:00Z",
  };
  db.submissions.push(submission);

  // Adult teach-back (class-only) with private photo & teacher review note
  const tbPhotoUrl = registerUpload(db, {
    filename: "ada-tb-diagram.png",
    ownerEmail: adult,
    scope: "teachback",
    universityId: uni.id,
    courseId: course.id,
  });
  const teachBack = createTeachBack(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    authorEmail: adult,
    authorDisplayName: "Ada Lovelace",
    title: "How Parabolic Reflectors Focus Sunlight",
    body: "Angle each foil flap at 60 degrees toward the central pot.",
    visibility: "class",
    photos: [{ fileUrl: tbPhotoUrl, fileName: "diagram.png", altText: "Angle diagram" }],
    submitForReview: true,
  });
  reviewTeachBack(db, {
    teachBackId: teachBack.id,
    actorEmail: teacher,
    status: "reviewed",
    teacherComment: "PRIVATE TEACH-BACK TEACHER NOTE: 95%",
  });

  // Adult certificate
  const cert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: adult,
    summary: "Designed and tested a working solar oven and taught heat reflection.",
    actorEmail: teacher,
    actorName: "Dr. Teacher",
  });

  return {
    teacher,
    adult,
    otherLearner,
    outsider,
    uni,
    course,
    item,
    submission,
    subFileUrl,
    teachBack,
    tbPhotoUrl,
    cert,
  };
}

test("portfolio and every item start private, support per-item visibility, notes, ordering, and never leak teacher feedback or grades", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { adult, otherLearner, submission, teachBack, cert } = setupScenario(db);

  // Initial portfolio is private
  const initialView = getLearnerPortfolioView(db, adult);
  assert.equal(initialView.isPublic, false);
  assert.equal(initialView.effectivelyPublic, false);
  assert.equal(initialView.shareInUniversity, false);
  assert.equal(initialView.allowSearchIndexing, false);
  assert.equal(initialView.shareToken, undefined);

  // Cannot add someone else's submission, teach-back, or certificate
  assert.throws(
    () =>
      addPortfolioItem(db, {
        ownerEmail: otherLearner,
        kind: "submission",
        sourceId: submission.id,
      }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );
  assert.throws(
    () =>
      addPortfolioItem(db, {
        ownerEmail: otherLearner,
        kind: "teachback",
        sourceId: teachBack.id,
      }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );
  assert.throws(
    () =>
      addPortfolioItem(db, {
        ownerEmail: otherLearner,
        kind: "certificate",
        sourceId: cert.id,
      }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );

  // Learner adds a project, a hand-in, a teach-back, and a certificate
  const projItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "project",
    title: "Rainwater Sensor",
    note: "Built from salvaged copper wire and a microcontroller.",
    projectSummary: "Measures tank water level and blinks an LED when full.",
  });
  const subItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "submission",
    sourceId: submission.id,
    title: "Solar Oven Hand-in",
    note: "My first thermal test reached 118C.",
  });
  const tbItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "teachback",
    sourceId: teachBack.id,
    title: "Reflector Geometry Mini-Lesson",
    note: "Explained for younger students.",
  });
  const certItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "certificate",
    sourceId: cert.id,
    title: "Solar Engineering Certificate",
    note: "Completed with hands-on oven build.",
  });

  // Every item starts private
  assert.equal(projItem.isPublic, false);
  assert.equal(subItem.isPublic, false);
  assert.equal(tbItem.isPublic, false);
  assert.equal(certItem.isPublic, false);

  // Reorder: move certificate to top, then explicit reorder
  movePortfolioItem(db, { ownerEmail: adult, itemId: certItem.id, direction: "up" });
  reorderPortfolioItems(db, {
    ownerEmail: adult,
    orderedIds: [certItem.id, projItem.id, tbItem.id, subItem.id],
  });

  // Turn portfolio public and make ONLY two items public (project + certificate)
  const pf = updatePortfolioSettings(db, { ownerEmail: adult, isPublic: true });
  assert.ok(pf.shareToken && pf.shareToken.length >= 32);

  updatePortfolioItem(db, { ownerEmail: adult, itemId: projItem.id, isPublic: true });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: certItem.id, isPublic: true });

  const pubRes = lookupPublicPortfolioByToken(db, { token: pf.shareToken });
  assert.equal(pubRes.status, "ok");
  assert.equal(pubRes.portfolio.items.length, 2);
  // Order matches learner's chosen order: certificate first, project second
  assert.deepEqual(
    pubRes.portfolio.items.map((i) => i.id),
    [certItem.id, projItem.id],
  );
  assert.equal(pubRes.portfolio.items[0].verifyPath, `/verify?id=${cert.id}`);
  assert.equal(pubRes.portfolio.items[0].certificateId, cert.id);

  // Now also make submission & teach-back public to verify teacher feedback & grades NEVER leak
  updatePortfolioItem(db, { ownerEmail: adult, itemId: subItem.id, isPublic: true });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: tbItem.id, isPublic: true });

  const pubAll = lookupPublicPortfolioByToken(db, { token: pf.shareToken });
  assert.equal(pubAll.status, "ok");
  const serialized = JSON.stringify(pubAll.portfolio);
  assert.ok(!serialized.includes("PRIVATE TEACHER FEEDBACK"));
  assert.ok(!serialized.includes("Grade A+"));
  assert.ok(!serialized.includes("98/100"));
  assert.ok(!serialized.includes("PRIVATE TEACH-BACK TEACHER NOTE"));
  assert.ok(!serialized.includes("95%"));
  assert.ok(!serialized.includes(adult));
  assert.ok(!serialized.includes("reviewedBy"));

  // Hiding an item hides it again immediately
  updatePortfolioItem(db, { ownerEmail: adult, itemId: subItem.id, isPublic: false });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: tbItem.id, isPublic: false });
  const pubAfterHide = lookupPublicPortfolioByToken(db, { token: pf.shareToken });
  assert.equal(pubAfterHide.status, "ok");
  assert.equal(pubAfterHide.portfolio.items.length, 2);

  // Removing an item works
  removePortfolioItem(db, { ownerEmail: adult, itemId: subItem.id });
  const afterRemove = getLearnerPortfolioView(db, adult);
  assert.equal(afterRemove.items.length, 3);
});

test("university-made student accounts cannot go public until the university allows it, and turning it off hides every public portfolio at once", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { teacher, otherLearner, outsider, uni } = setupScenario(db);

  const stu1 = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Chanda M.",
    studentId: "STU-4001",
    pin: "654321",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const stu2 = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Lombe K.",
    studentId: "STU-4002",
    pin: "789012",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const ident1 = studentIdentifier(stu1);
  const ident2 = studentIdentifier(stu2);

  // Student 1 builds portfolio & selects an item to show
  const p1 = addPortfolioItem(db, {
    ownerEmail: ident1,
    kind: "project",
    title: "Wooden Windmill Model",
    note: "Spins smoothly in a light breeze.",
  });
  updatePortfolioItem(db, { ownerEmail: ident1, itemId: p1.id, isPublic: true });

  const p2 = addPortfolioItem(db, {
    ownerEmail: ident2,
    kind: "project",
    title: "Clay Water Filter",
    note: "Tested with muddy river water.",
  });
  updatePortfolioItem(db, { ownerEmail: ident2, itemId: p2.id, isPublic: true });

  // By default, university has NOT allowed public portfolios for student accounts
  assert.throws(
    () => updatePortfolioSettings(db, { ownerEmail: ident1, isPublic: true }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );
  assert.throws(
    () =>
      updatePortfolioSettings(db, { ownerEmail: ident1, regenerateLink: true }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );

  // Until then, the student can still share inside their university
  updatePortfolioSettings(db, { ownerEmail: ident1, shareInUniversity: true });
  const insideForClassmate = getUniversitySharedPortfolios(db, {
    universityId: uni.id,
    viewerEmail: otherLearner,
  });
  assert.equal(insideForClassmate.length, 1);
  assert.equal(insideForClassmate[0].displayName, "Chanda M.");
  assert.equal(insideForClassmate[0].items.length, 1);
  assert.equal(insideForClassmate[0].items[0].title, "Wooden Windmill Model");

  // Outsider cannot see university-shared portfolios
  const insideForOutsider = getUniversitySharedPortfolios(db, {
    universityId: uni.id,
    viewerEmail: outsider,
  });
  assert.equal(insideForOutsider.length, 0);

  // University owner turns ON public portfolios for student accounts
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: true,
  });
  const pf1 = updatePortfolioSettings(db, { ownerEmail: ident1, isPublic: true });
  const pf2 = updatePortfolioSettings(db, { ownerEmail: ident2, isPublic: true });
  assert.ok(pf1.shareToken);
  assert.ok(pf2.shareToken);
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: pf1.shareToken }).status,
    "ok",
  );
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: pf2.shareToken }).status,
    "ok",
  );

  // University owner turns OFF public portfolios -> hides EVERY student public portfolio at once!
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: false,
  });
  assert.equal(isPortfolioEffectivelyPublic(db, pf1), false);
  assert.equal(isPortfolioEffectivelyPublic(db, pf2), false);
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: pf1.shareToken }).status,
    "not-found",
  );
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: pf2.shareToken }).status,
    "not-found",
  );

  // Inside-university view still works for Student 1!
  const stillInside = getUniversitySharedPortfolios(db, {
    universityId: uni.id,
    viewerEmail: teacher,
  });
  assert.equal(stillInside.length, 1);
  assert.equal(stillInside[0].displayName, "Chanda M.");
});

test("public and university views show display name only, never personal details, and respect university display-name rules", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { teacher, uni } = setupScenario(db);

  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Mwape S.",
    studentId: "STU-9090",
    pin: "998877",
    email: "mwape.private@example.org",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const ident = studentIdentifier(stu);

  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: true,
  });

  // Student cannot put their email or student ID as display name
  assert.throws(
    () =>
      updatePortfolioSettings(db, {
        ownerEmail: ident,
        displayName: "mwape.private@example.org",
      }),
    (err) => err instanceof PortfolioError && err.status === 400,
  );
  assert.throws(
    () =>
      updatePortfolioSettings(db, {
        ownerEmail: ident,
        displayName: "STU-9090 Mwape",
      }),
    (err) => err instanceof PortfolioError && err.status === 400,
  );

  // Under default "learner-choice", student CAN choose a clean display name
  updatePortfolioSettings(db, {
    ownerEmail: ident,
    displayName: "Mwape the Maker",
    isPublic: true,
    shareInUniversity: true,
  });
  const item = addPortfolioItem(db, {
    ownerEmail: ident,
    kind: "project",
    title: "Bridge Prototype",
  });
  updatePortfolioItem(db, { ownerEmail: ident, itemId: item.id, isPublic: true });

  const token = db.portfolios[ident].shareToken;
  const pub1 = lookupPublicPortfolioByToken(db, { token });
  assert.equal(pub1.status, "ok");
  assert.equal(pub1.portfolio.displayName, "Mwape the Maker");

  // Verify ZERO personal details in serialized public & university views
  const serializedPublic = JSON.stringify(pub1.portfolio);
  const serializedUni = JSON.stringify(
    getUniversitySharedPortfolios(db, { universityId: uni.id, viewerEmail: teacher }),
  );
  for (const blob of [serializedPublic, serializedUni]) {
    assert.ok(!blob.includes("STU-9090"));
    assert.ok(!blob.includes("998877"));
    assert.ok(!blob.includes("mwape.private@example.org"));
    assert.ok(!blob.includes(stu.pinHash));
    assert.ok(!blob.includes("ownerEmail"));
    assert.ok(!blob.includes("learnerEmail"));
    assert.ok(!blob.includes("studentId"));
  }

  // University switches to "university-managed" display name rule
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    studentDisplayNameRule: "university-managed",
  });
  assert.throws(
    () =>
      updatePortfolioSettings(db, {
        ownerEmail: ident,
        displayName: "Different Name",
      }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );
  const pubManaged = lookupPublicPortfolioByToken(db, { token });
  assert.equal(pubManaged.status, "ok");
  assert.equal(pubManaged.portfolio.displayName, "Mwape S.");
});

test("link creation, revocation, regeneration, and search-engine settings work strictly", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { teacher, adult, uni } = setupScenario(db);

  // Adult link creation -> unguessable token, noindex by default
  const pf1 = updatePortfolioSettings(db, { ownerEmail: adult, isPublic: true });
  const token1 = pf1.shareToken;
  assert.ok(token1 && token1.length >= 32);

  const lookup1 = lookupPublicPortfolioByToken(db, { token: token1 });
  assert.equal(lookup1.status, "ok");
  assert.equal(lookup1.portfolio.allowSearchIndexing, false);
  assert.equal(getPortfolioRobotsMetadata(lookup1.portfolio).index, false);
  assert.equal(
    getPortfolioRobotsMetadata(lookup1.portfolio).headerValue,
    "noindex, nofollow",
  );

  // Adult opts into search-engine listing
  updatePortfolioSettings(db, { ownerEmail: adult, allowSearchIndexing: true });
  const lookupIndexed = lookupPublicPortfolioByToken(db, { token: token1 });
  assert.equal(lookupIndexed.status, "ok");
  assert.equal(lookupIndexed.portfolio.allowSearchIndexing, true);
  assert.equal(getPortfolioRobotsMetadata(lookupIndexed.portfolio).index, true);
  assert.equal(
    getPortfolioRobotsMetadata(lookupIndexed.portfolio).headerValue,
    "index, follow",
  );

  // Regenerating link invalidates the old token immediately
  const pf2 = updatePortfolioSettings(db, {
    ownerEmail: adult,
    regenerateLink: true,
  });
  const token2 = pf2.shareToken;
  assert.ok(token2 && token2 !== token1);
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: token1 }).status,
    "not-found",
  );
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: token2 }).status,
    "ok",
  );

  // Revoking link turns off public access and clears token
  const pf3 = updatePortfolioSettings(db, { ownerEmail: adult, revokeLink: true });
  assert.equal(pf3.isPublic, false);
  assert.equal(pf3.shareToken, undefined);
  assert.equal(
    lookupPublicPortfolioByToken(db, { token: token2 }).status,
    "not-found",
  );
  assert.equal(effectiveAllowSearchIndexing(db, pf3), false);

  // University-made student accounts can NEVER be listed in search engines
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: true,
  });
  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Tandiwe N.",
    studentId: "STU-5555",
    pin: "123456",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const stuIdent = studentIdentifier(stu);
  const stuPf = updatePortfolioSettings(db, {
    ownerEmail: stuIdent,
    isPublic: true,
  });
  assert.throws(
    () =>
      updatePortfolioSettings(db, {
        ownerEmail: stuIdent,
        allowSearchIndexing: true,
      }),
    (err) => err instanceof PortfolioError && err.status === 403,
  );
  // Defense in depth: even if mutated in data, effectiveAllowSearchIndexing is ALWAYS false
  stuPf.allowSearchIndexing = true;
  assert.equal(effectiveAllowSearchIndexing(db, stuPf), false);
  const stuLookup = lookupPublicPortfolioByToken(db, {
    token: stuPf.shareToken,
  });
  assert.equal(stuLookup.status, "ok");
  assert.equal(stuLookup.portfolio.allowSearchIndexing, false);
  assert.equal(
    getPortfolioRobotsMetadata(stuLookup.portfolio).headerValue,
    "noindex, nofollow",
  );
});

test("file uploads (portfolio, submission, teach-back) are served publicly ONLY while the item and portfolio are public", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const {
    teacher,
    adult,
    otherLearner,
    uni,
    submission,
    subFileUrl,
    teachBack,
    tbPhotoUrl,
  } = setupScenario(db);

  // Upload request validation for portfolio scope
  assert.equal(
    validateUploadRequest(db, {
      uploaderEmail: "",
      rawScope: "portfolio",
      mimeType: "image/png",
    }).ok,
    false,
  );
  assert.equal(
    validateUploadRequest(db, {
      uploaderEmail: adult,
      rawScope: "portfolio",
      mimeType: "image/png",
    }).ok,
    true,
  );

  // Register a portfolio project upload belonging to adult
  const projFileUrl = registerUpload(db, {
    filename: "ada-windmill.png",
    ownerEmail: adult,
    scope: "portfolio",
    mimeType: "image/png",
  });
  assert.equal(validatePortfolioFileUrl(db, adult, projFileUrl).ok, true);
  assert.equal(validatePortfolioFileUrl(db, otherLearner, projFileUrl).ok, false);
  assert.equal(
    validatePortfolioFileUrl(db, adult, "https://evil.example/a.png").ok,
    false,
  );

  const projRec = db.uploads["ada-windmill.png"];
  const subRec = db.uploads["ada-oven-photo.png"];
  const tbRec = db.uploads["ada-tb-diagram.png"];
  assert.ok(subFileUrl && tbPhotoUrl);

  const projItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "project",
    title: "Windmill Blueprint",
    fileUrl: projFileUrl,
    fileName: "windmill.png",
  });
  const subItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "submission",
    sourceId: submission.id,
    title: "Solar Oven Submission",
  });
  const tbItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "teachback",
    sourceId: teachBack.id,
    title: "Reflector Teach-back",
  });

  // 1. Owner always has access; anonymous visitor denied while private
  assert.equal(canAccessUpload(db, projRec, adult), true);
  assert.equal(canAccessUpload(db, projRec, ""), false);
  assert.equal(canAccessUpload(db, subRec, ""), false);
  assert.equal(canAccessUpload(db, tbRec, ""), false);

  // 2. Items marked public, but portfolio itself still private -> anonymous STILL denied
  updatePortfolioItem(db, { ownerEmail: adult, itemId: projItem.id, isPublic: true });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: subItem.id, isPublic: true });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: tbItem.id, isPublic: true });
  assert.equal(canAccessUpload(db, projRec, ""), false);
  assert.equal(canAccessUpload(db, subRec, ""), false);
  assert.equal(canAccessUpload(db, tbRec, ""), false);

  // 3. Portfolio turned public -> anonymous allowed with no token or matching token, DENIED with wrong token
  const pf = updatePortfolioSettings(db, { ownerEmail: adult, isPublic: true });
  const token = pf.shareToken;
  assert.equal(canAccessUpload(db, projRec, "", false, Date.now(), { portfolioToken: token }), true);
  assert.equal(canAccessUpload(db, subRec, "", false, Date.now(), { portfolioToken: token }), true);
  assert.equal(canAccessUpload(db, tbRec, "", false, Date.now(), { portfolioToken: token }), true);
  assert.equal(canAccessUpload(db, projRec, "", false, Date.now(), { portfolioToken: "wrong-token" }), false);

  // 4. Hiding one item revokes public access to THAT file immediately while others stay accessible
  updatePortfolioItem(db, { ownerEmail: adult, itemId: projItem.id, isPublic: false });
  assert.equal(canAccessUpload(db, projRec, "", false, Date.now(), { portfolioToken: token }), false);
  assert.equal(canAccessUpload(db, subRec, "", false, Date.now(), { portfolioToken: token }), true);

  // 5. Regenerating token revokes old token immediately
  const pfNext = updatePortfolioSettings(db, { ownerEmail: adult, regenerateLink: true });
  assert.equal(canAccessUpload(db, subRec, "", false, Date.now(), { portfolioToken: token }), false);
  assert.equal(
    canAccessUpload(db, subRec, "", false, Date.now(), { portfolioToken: pfNext.shareToken }),
    true,
  );

  // 6. Student portfolio upload is cut off immediately when university turns off allowStudentPublicPortfolios
  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Kabwe B.",
    studentId: "STU-7777",
    pin: "246810",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const stuIdent = studentIdentifier(stu);
  const stuFileUrl = registerUpload(db, {
    filename: "kabwe-bridge.png",
    ownerEmail: stuIdent,
    scope: "portfolio",
  });
  const stuRec = db.uploads["kabwe-bridge.png"];
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: true,
  });
  const stuPf = updatePortfolioSettings(db, {
    ownerEmail: stuIdent,
    isPublic: true,
    shareInUniversity: true,
  });
  const stuItem = addPortfolioItem(db, {
    ownerEmail: stuIdent,
    kind: "project",
    title: "Paper Bridge",
    fileUrl: stuFileUrl,
    fileName: "bridge.png",
  });
  updatePortfolioItem(db, { ownerEmail: stuIdent, itemId: stuItem.id, isPublic: true });

  assert.equal(
    canAccessUpload(db, stuRec, "", false, Date.now(), { portfolioToken: stuPf.shareToken }),
    true,
  );
  changeUniversity(uni, teacher, {
    action: "updateSettings",
    allowStudentPublicPortfolios: false,
  });
  // Anonymous public access immediately cut off!
  assert.equal(
    canAccessUpload(db, stuRec, "", false, Date.now(), { portfolioToken: stuPf.shareToken }),
    false,
  );
  assert.equal(canAccessUpload(db, stuRec, ""), false);
  // Signed-in classmate inside the same university still has access via shareInUniversity
  assert.equal(canAccessUpload(db, stuRec, otherLearner), true);
});

test("PDF export includes display name, ordered items, certificate IDs with verify links, multi-page support, and no personal details", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { adult, submission, teachBack, cert } = setupScenario(db);

  // Enable public verification on the certificate to test end-to-end ID lookup
  updateCertificateVerification(db, {
    certificateId: cert.id,
    actorEmail: adult,
    publicVerificationEnabled: true,
  });

  const projItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "project",
    title: "Solar Still",
    note: "Purified 2 litres per afternoon.",
    projectSummary: "Glass pane angled over dark basin.",
  });
  const subItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "submission",
    sourceId: submission.id,
    title: "Solar Oven Hand-in",
  });
  const tbItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "teachback",
    sourceId: teachBack.id,
    title: "Parabolic Focus Guide",
  });
  const certItem = addPortfolioItem(db, {
    ownerEmail: adult,
    kind: "certificate",
    sourceId: cert.id,
    title: "Solar Engineering Certificate",
    note: "Verified build.",
  });

  // Make only project + certificate public (hand-in stays private)
  updatePortfolioItem(db, { ownerEmail: adult, itemId: projItem.id, isPublic: true });
  updatePortfolioItem(db, { ownerEmail: adult, itemId: certItem.id, isPublic: true });
  const pf = updatePortfolioSettings(db, {
    ownerEmail: adult,
    displayName: "Ada L.",
    bio: "Curious builder.",
    isPublic: true,
  });

  // Public view PDF contains only public items + certificate ID + lookup URL
  const pubRes = lookupPublicPortfolioByToken(db, { token: pf.shareToken });
  assert.equal(pubRes.status, "ok");

  const certPub = pubRes.portfolio.items.find((i) => i.kind === "certificate");
  assert.ok(certPub);
  assert.equal(certPub.certificateId, cert.id);
  assert.equal(certPub.verifyPath, `/verify?id=${cert.id}`);
  const verifyLookup = lookupCertificateById(db, { certificateId: certPub.certificateId });
  assert.equal(verifyLookup.status, "valid");

  const publicPdfBytes = generatePortfolioPdfBytes(
    {
      displayName: pubRes.portfolio.displayName,
      bio: pubRes.portfolio.bio,
      items: pubRes.portfolio.items,
    },
    "https://youteachyou.com/verify",
  );
  const publicPdfText = new TextDecoder().decode(publicPdfBytes);
  assert.ok(publicPdfText.startsWith("%PDF-1.4"));
  assert.ok(publicPdfText.includes("Ada L."));
  assert.ok(publicPdfText.includes("Solar Still"));
  assert.ok(publicPdfText.includes(cert.id));
  assert.ok(publicPdfText.includes(`https://youteachyou.com/verify?id=${cert.id}`));
  // Private items and personal details must NOT appear in the public PDF
  assert.ok(!publicPdfText.includes("Solar Oven Hand-in"));
  assert.ok(!publicPdfText.includes("Parabolic Focus Guide"));
  assert.ok(!publicPdfText.includes(adult));
  assert.ok(!publicPdfText.includes("PRIVATE TEACHER FEEDBACK"));

  // Multi-page PDF generation when there are many items
  assert.ok(subItem && tbItem);
  const manyItems = Array.from({ length: 12 }, (_, idx) => ({
    kind: "project",
    title: `Community Build Project ${idx + 1}`,
    note: "Tested with neighbours and refined over three iterations.",
    projectSummary:
      "Detailed build log explaining materials, measurements, safety checks, and outcomes.",
  }));
  const multiBytes = generatePortfolioPdfBytes({
    displayName: "Ada L.",
    items: manyItems,
  });
  const multiText = new TextDecoder().decode(multiBytes);
  assert.ok(multiText.startsWith("%PDF-1.4"));
  assert.ok(multiText.includes("Page 2 of"));
});

test("offline encrypted portfolio storage, PIN re-encryption, email upgrade migration, and i18n work end-to-end", async () => {
  clearRateLimitsForTest();
  useMemoryIdbForTest(true);
  try {
    const db = freshDb();
    const { teacher, uni } = setupScenario(db);

    const stu = createStudentAccount(db, {
      universityId: uni.id,
      displayName: "Mutinta C.",
      studentId: "STU-3030",
      pin: "135790",
      consentConfirmed: true,
      createdBy: teacher,
    });
    const oldIdent = studentIdentifier(stu);

    const item = addPortfolioItem(db, {
      ownerEmail: oldIdent,
      kind: "project",
      title: "Compost Thermometer",
      note: "Tracked pile temperature for 14 days.",
    });
    updatePortfolioItem(db, { ownerEmail: oldIdent, itemId: item.id, isPublic: true });
    const view = getLearnerPortfolioView(db, oldIdent);

    // Register separate device offline PIN and save encrypted portfolio
    const reg = await registerOfflineAccount({
      email: oldIdent,
      displayName: "Mutinta C.",
      studentId: "STU-3030",
      offlinePin: "separate-offline-passphrase",
    });
    const snapshot = portfolioViewToOfflineSnapshot(view, "sw");
    await saveOfflinePortfolio(snapshot, oldIdent, reg.key);

    // Verify stored IndexedDB record is encrypted (no plaintext title/displayName)
    const rawRecords = await idbGetAll("portfolios");
    assert.equal(rawRecords.length, 1);
    const rawStr = JSON.stringify(rawRecords[0]);
    assert.ok(!rawStr.includes("Compost Thermometer"));
    assert.ok(!rawStr.includes("Mutinta C."));

    // Lock, unlock, and read back offline snapshot
    lockAllOfflineKeys();
    assert.equal(await loadOfflinePortfolio(oldIdent), null);

    const unlocked = await unlockOfflineAccount(
      oldIdent,
      "separate-offline-passphrase",
    );
    assert.equal(unlocked.ok, true);
    const loaded = await loadOfflinePortfolio(oldIdent, unlocked.key);
    assert.ok(loaded);
    assert.equal(loaded.displayName, "Mutinta C.");
    assert.equal(loaded.items.length, 1);
    assert.equal(loaded.items[0].title, "Compost Thermometer");

    // Change device offline PIN -> portfolio is re-encrypted without data loss
    const changed = await changeOfflinePin({
      email: oldIdent,
      currentOfflinePin: "separate-offline-passphrase",
      newOfflinePin: "brand-new-device-passphrase",
    });
    assert.equal(changed.ok, true);
    const reloaded = await loadOfflinePortfolio(oldIdent, changed.key);
    assert.ok(reloaded);
    assert.equal(reloaded.items[0].title, "Compost Thermometer");

    // Email upgrade migrates db.portfolios cleanly
    adminConfirmStudentEmail(db, uni.id, stu.id, "mutinta.upgraded@example.org");
    assert.equal(db.portfolios[oldIdent], undefined);
    assert.ok(db.portfolios["mutinta.upgraded@example.org"]);
    assert.equal(
      db.portfolios["mutinta.upgraded@example.org"].items[0].title,
      "Compost Thermometer",
    );

    // Translation system covers multiple languages and falls back cleanly to English
    const es = createPortfolioTranslator("es-MX");
    assert.equal(es.language, "es");
    assert.equal(es.t("pageHeading"), "Mi portafolio");
    const fr = createPortfolioTranslator("fr");
    assert.equal(fr.t("pageHeading"), "Mon portfolio");
    const sw = createPortfolioTranslator("sw");
    assert.equal(sw.t("tabCertificate"), "Cheti");
    const unknown = createPortfolioTranslator("xx");
    assert.equal(unknown.t("pageHeading"), "My portfolio");
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});
