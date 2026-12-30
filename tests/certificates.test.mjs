import assert from "node:assert/strict";
import test from "node:test";
import { generateCertificatePdfBytes } from "../src/lib/certificatePdf.ts";
import {
  CertificateError,
  issueCertificate,
  lookupCertificateById,
  updateCertificateVerification,
} from "../src/lib/certificates.ts";
import { clearRateLimitsForTest } from "../src/lib/rateLimit.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createStudentAccount, studentIdentifier } from "../src/lib/students.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function setupCertScenario(db) {
  const teacher = "teacher@example.org";
  const adultLearner = "adult@example.org";
  db.accounts[teacher] = {
    email: teacher,
    name: "Dr. Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
  db.accounts[adultLearner] = {
    email: adultLearner,
    name: "Ada Adult",
    status: "approved",
    role: "member",
    requestedAt: "2026-12-01T00:00:00Z",
  };
  const uni = createUniversity(teacher, "Dr. Teacher", {
    name: "Open Craft University",
    visibility: "public",
    collabMode: "solo",
  });
  uni.brandingPass = { active: true, plan: "monthly" };
  uni.brandPrimary = "#174B41";
  uni.brandAccent = "#8F2D19";
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Solar Water Heating",
    visibilityOverride: "inherit",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "project", title: "Build a collector prototype" },
  });
  changeUniversity(uni, teacher, {
    action: "setTranslation",
    courseId: course.id,
    language: "es",
    courseTitle: "Calentamiento Solar de Agua",
    items: {},
  });
  uni.learners = [adultLearner];
  db.universities.push(uni);

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Chanda Student",
    pin: "123456",
    studentId: "STU-3001",
    consentConfirmed: true,
    createdBy: teacher,
  });
  const studentIdent = studentIdentifier(student);
  return { teacher, adultLearner, studentIdent, uni, course, item: course.items[0] };
}

test("certificates issue on confirmed completion, default private, expose only public fields, support withdrawal and rate limiting, and render PDF", () => {
  clearRateLimitsForTest();
  const db = freshDb();
  const { teacher, adultLearner, studentIdent, uni, course, item } =
    setupCertScenario(db);

  // Refuses issuance when mutual progress sharing is not active
  uni.progress = { [adultLearner]: [item.id] };
  assert.throws(
    () =>
      issueCertificate(db, {
        universityId: uni.id,
        courseId: course.id,
        learnerEmail: adultLearner,
        summary: "Built and tested a flat-plate solar collector.",
        actorEmail: teacher,
        actorName: "Dr. Teacher",
      }),
    (err) => err instanceof CertificateError && err.status === 403,
  );

  // Enable mutual progress sharing, but test incomplete course refusal
  uni.progressSharing = {
    [adultLearner]: { teacherRequested: true, learnerApproved: true },
    [studentIdent]: { teacherRequested: true, learnerApproved: true },
  };
  uni.progress = { [adultLearner]: [] };
  assert.throws(
    () =>
      issueCertificate(db, {
        universityId: uni.id,
        courseId: course.id,
        learnerEmail: adultLearner,
        summary: "Incomplete work",
        actorEmail: teacher,
        actorName: "Dr. Teacher",
      }),
    (err) => err instanceof CertificateError && err.status === 400,
  );

  // Complete course and issue in Spanish translation
  uni.progress[adultLearner] = [item.id];
  const cert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: adultLearner,
    summary: "Construyo y probo un colector solar termico funcional.",
    language: "es",
    actorEmail: teacher,
    actorName: "Dr. Teacher",
  });
  assert.match(cert.id, /^YTY-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(cert.courseTitle, "Calentamiento Solar de Agua");
  assert.equal(cert.publicVerificationEnabled, false);
  assert.equal("grade" in cert, false);

  // Public lookup is OFF by default -> returns not-found
  const headers = new Headers({ "x-forwarded-for": "198.51.100.77" });
  const beforePublic = lookupCertificateById(db, {
    certificateId: cert.id,
    headers,
  });
  assert.equal(beforePublic.status, "not-found");

  // Teacher cannot turn public verification ON for an independent learner's certificate
  assert.throws(
    () =>
      updateCertificateVerification(db, {
        certificateId: cert.id,
        actorEmail: teacher,
        publicVerificationEnabled: true,
      }),
    (err) => err instanceof CertificateError && err.status === 403,
  );

  // Learner enables public verification and chooses ONLY courseTitle + summary (hiding learnerName, universityName, completionDate)
  updateCertificateVerification(db, {
    certificateId: cert.id,
    actorEmail: adultLearner,
    publicVerificationEnabled: true,
    publicFields: {
      learnerName: false,
      courseTitle: true,
      universityName: false,
      completionDate: false,
      summary: true,
    },
  });

  const publicLookup = lookupCertificateById(db, {
    certificateId: cert.id,
    headers,
  });
  assert.equal(publicLookup.status, "valid");
  if (publicLookup.status === "valid") {
    assert.equal(publicLookup.issuer, "You Teach You");
    assert.equal(publicLookup.fields.courseTitle, "Calentamiento Solar de Agua");
    assert.equal(
      publicLookup.fields.summary,
      "Construyo y probo un colector solar termico funcional.",
    );
    assert.equal(publicLookup.fields.learnerName, undefined);
    assert.equal(publicLookup.fields.universityName, undefined);
    assert.equal(publicLookup.fields.completionDate, undefined);
  }

  // University-made student account: university controls enabling public verification; either side can withdraw
  uni.progress[studentIdent] = [item.id];
  const stuCert = issueCertificate(db, {
    universityId: uni.id,
    courseId: course.id,
    learnerEmail: studentIdent,
    summary: "Built a cardboard solar heater prototype and measured water temperature rise.",
    actorEmail: teacher,
    actorName: "Dr. Teacher",
  });
  assert.equal(stuCert.isUniversityManagedStudent, true);

  // Student cannot turn public verification ON themselves
  assert.throws(
    () =>
      updateCertificateVerification(db, {
        certificateId: stuCert.id,
        actorEmail: studentIdent,
        publicVerificationEnabled: true,
      }),
    (err) => err instanceof CertificateError && err.status === 403,
  );

  // University turns it on with only courseTitle + universityName public
  updateCertificateVerification(db, {
    certificateId: stuCert.id,
    actorEmail: teacher,
    publicVerificationEnabled: true,
    publicFields: {
      learnerName: false,
      courseTitle: true,
      universityName: true,
      completionDate: false,
      summary: false,
    },
  });
  const stuLookup = lookupCertificateById(db, {
    certificateId: stuCert.id,
    headers,
  });
  assert.equal(stuLookup.status, "valid");
  if (stuLookup.status === "valid") {
    assert.equal(stuLookup.fields.learnerName, undefined);
    assert.equal(stuLookup.fields.universityName, "Open Craft University");
    assert.equal(stuLookup.branding?.brandPrimary, "#174B41");
  }

  // Student CAN withdraw their own certificate -> lookup shows withdrawn
  updateCertificateVerification(db, {
    certificateId: stuCert.id,
    actorEmail: studentIdent,
    withdraw: true,
  });
  const withdrawnLookup = lookupCertificateById(db, {
    certificateId: stuCert.id,
    headers,
  });
  assert.equal(withdrawnLookup.status, "withdrawn");
  if (withdrawnLookup.status === "withdrawn") {
    assert.equal(withdrawnLookup.certificateId, stuCert.id);
    assert.equal("fields" in withdrawnLookup, false);
  }

  // PDF generation produces valid PDF containing ID, learner name, summary, and lookup URL
  const pdfBytes = generateCertificatePdfBytes(
    cert,
    "https://youteachyou.com/verify",
  );
  const pdfText = new TextDecoder("latin1").decode(pdfBytes);
  assert.ok(pdfText.startsWith("%PDF-1.4"));
  assert.ok(pdfText.includes(cert.id));
  assert.ok(pdfText.includes("Ada Adult"));
  assert.ok(pdfText.includes("https://youteachyou.com/verify"));
  assert.ok(pdfText.includes("%%EOF"));

  // Rate-limiting protects the public lookup endpoint
  clearRateLimitsForTest();
  const limitHeaders = new Headers({ "x-forwarded-for": "203.0.113.200" });
  const env = { YTY_CERT_VERIFY_RATE_LIMIT_MAX: "3" };
  for (let i = 0; i < 3; i++) {
    const r = lookupCertificateById(db, {
      certificateId: "YTY-0000-0000-0000-0000",
      headers: limitHeaders,
      env,
    });
    assert.equal(r.status, "not-found");
  }
  const limited = lookupCertificateById(db, {
    certificateId: cert.id,
    headers: limitHeaders,
    env,
  });
  assert.equal(limited.status, "rate-limited");
});
