import test from "node:test";
import assert from "node:assert/strict";
import { INITIAL_DB } from "../src/lib/seed.ts";
import {
  getPassPaymentOptions,
  PREFERRED_PAYMENT_METHOD,
} from "../src/lib/payments.ts";
import {
  CheckoutFlowError,
  listManualPassPaymentRequests,
  reviewManualPassPaymentRequest,
  startPassCheckout,
  submitManualPassPaymentRequest,
} from "../src/lib/passCheckout.ts";
import { createUniversity } from "../src/lib/universities.ts";
import {
  ensureAccount,
  hasPass,
  hasUniversityPass,
} from "../src/lib/vetting.ts";

function makeDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.accounts = {};
  db.universities = [];
  db.passPaymentRequests = [];
  return db;
}

test("getPassPaymentOptions returns all six payment methods with Card clearly marked as Preferred", () => {
  const options = getPassPaymentOptions({
    YTY_PAYPAL_DETAILS: "Pay via paypal.me/ytydemo",
    YTY_BANK_TRANSFER_DETAILS: "Wise account #12345",
    YTY_MOBILE_MONEY_DETAILS: "MTN MoMo +260900000000",
  });

  assert.equal(options.length, 6);
  const preferred = options.filter((o) => o.preferred);
  assert.equal(preferred.length, 1);
  assert.equal(preferred[0].id, PREFERRED_PAYMENT_METHOD);
  assert.equal(preferred[0].id, "card");
  assert.match(preferred[0].badge, /Preferred/i);
  assert.equal(preferred[0].flow, "instant");

  const byId = Object.fromEntries(options.map((o) => [o.id, o]));
  assert.equal(byId["apple-pay"].flow, "instant");
  assert.equal(byId.paypal.flow, "manual");
  assert.equal(byId.paypal.instructions, "Pay via paypal.me/ytydemo");
  assert.equal(byId["bank-transfer"].flow, "manual");
  assert.equal(byId["bank-transfer"].instructions, "Wise account #12345");
  assert.equal(byId["mobile-money"].flow, "manual");
  assert.equal(byId["mobile-money"].instructions, "MTN MoMo +260900000000");
  assert.equal(byId.credits.flow, "credits");
});

test("startPassCheckout refuses direct auto-grant for credits, bank transfer, mobile money, and live PayPal", async () => {
  const db = makeDb();
  ensureAccount(db, "teacher@example.org", "Teacher");

  await assert.rejects(
    () =>
      startPassCheckout(db, {
        buyerEmail: "teacher@example.org",
        pass: "publishing",
        plan: "monthly",
        method: "credits",
        origin: "https://youteachyou.com",
      }),
    (err) => err instanceof CheckoutFlowError && err.code === "USE_CREDITS_SWAP",
  );

  for (const method of ["bank-transfer", "mobile-money"]) {
    await assert.rejects(
      () =>
        startPassCheckout(db, {
          buyerEmail: "teacher@example.org",
          pass: "publishing",
          plan: "monthly",
          method,
          origin: "https://youteachyou.com",
        }),
      (err) =>
        err instanceof CheckoutFlowError &&
        err.code === "MANUAL_PAYMENT_REQUIRED",
    );
  }

  await assert.rejects(
    () =>
      startPassCheckout(db, {
        buyerEmail: "teacher@example.org",
        pass: "publishing",
        plan: "monthly",
        method: "paypal",
        origin: "https://youteachyou.com",
        env: { STRIPE_SECRET_KEY: "sk_test_live" },
      }),
    (err) =>
      err instanceof CheckoutFlowError &&
      err.code === "MANUAL_PAYMENT_REQUIRED",
  );
});

test("manual payment reference submission and admin approval/rejection work for account passes and per-university Branding Pass", () => {
  const db = makeDb();
  const owner = "owner@example.org";
  const stranger = "stranger@example.org";
  const admin = "admin@example.org";
  ensureAccount(db, owner, "Owner");
  ensureAccount(db, stranger, "Stranger");
  ensureAccount(db, admin, "Admin");

  const uni1 = createUniversity(owner, "Owner", {
    name: "Alpha School",
    visibility: "public",
    collabMode: "solo",
  });
  const uni2 = createUniversity(owner, "Owner", {
    name: "Beta School",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni1, uni2);

  // Student ID/PIN accounts are refused
  assert.throws(
    () =>
      submitManualPassPaymentRequest(db, {
        buyerEmail: "student:stu-101",
        buyerIsStudentPin: true,
        pass: "voice",
        plan: "monthly",
        method: "mobile-money",
        reference: "MP270101-1122",
      }),
    (err) =>
      err instanceof CheckoutFlowError &&
      err.code === "STUDENT_ACCOUNT_FORBIDDEN",
  );

  // Stranger cannot submit Branding Pass payment for someone else's university
  assert.throws(
    () =>
      submitManualPassPaymentRequest(db, {
        buyerEmail: stranger,
        pass: "branding",
        plan: "annual",
        method: "bank-transfer",
        universityId: uni1.id,
        reference: "WISE-998877",
      }),
    (err) => err instanceof CheckoutFlowError && err.status === 403,
  );

  // Owner submits a Mobile Money payment for Enhanced Voice Pass
  const voiceReq = submitManualPassPaymentRequest(db, {
    buyerEmail: owner,
    buyerName: "Owner",
    pass: "voice",
    plan: "monthly",
    method: "mobile-money",
    reference: "MP270101-5544",
    payerNote: "Paid via MTN MoMo",
  });
  assert.equal(voiceReq.status, "pending");
  assert.equal(voiceReq.amountCents, 1000);
  assert.equal(hasPass(db, owner, "voice"), false);

  // Duplicate active reference for same method is rejected
  assert.throws(
    () =>
      submitManualPassPaymentRequest(db, {
        buyerEmail: owner,
        pass: "voice",
        plan: "monthly",
        method: "mobile-money",
        reference: "mp270101-5544",
      }),
    (err) =>
      err instanceof CheckoutFlowError && err.code === "DUPLICATE_REFERENCE",
  );

  // Admin approves -> pass activates immediately
  const approvedVoice = reviewManualPassPaymentRequest(db, {
    requestId: voiceReq.id,
    decision: "approve",
    adminEmail: admin,
  });
  assert.equal(approvedVoice.request.status, "approved");
  assert.equal(hasPass(db, owner, "voice"), true);

  // Double-reviewing fails with 409
  assert.throws(
    () =>
      reviewManualPassPaymentRequest(db, {
        requestId: voiceReq.id,
        decision: "reject",
        adminEmail: admin,
      }),
    (err) => err instanceof CheckoutFlowError && err.code === "ALREADY_REVIEWED",
  );

  // Owner submits Bank Transfer for uni1 Branding Pass
  const brandReq = submitManualPassPaymentRequest(db, {
    buyerEmail: owner,
    buyerName: "Owner",
    pass: "branding",
    plan: "annual",
    method: "bank-transfer",
    universityId: uni1.id,
    reference: "WISE-ALPHA-2027",
  });
  assert.equal(brandReq.amountCents, 7900);
  assert.equal(hasUniversityPass(db, uni1.id, "branding"), false);

  reviewManualPassPaymentRequest(db, {
    requestId: brandReq.id,
    decision: "approve",
    adminEmail: admin,
  });
  assert.equal(hasUniversityPass(db, uni1.id, "branding"), true);
  assert.equal(hasUniversityPass(db, uni2.id, "branding"), false);

  // Owner submits PayPal request for Builder Pass, admin rejects -> stays inactive
  const rejectReq = submitManualPassPaymentRequest(db, {
    buyerEmail: owner,
    buyerName: "Owner",
    pass: "builder",
    plan: "monthly",
    method: "paypal",
    reference: "PP-UNCONFIRMED-01",
  });
  reviewManualPassPaymentRequest(db, {
    requestId: rejectReq.id,
    decision: "reject",
    adminEmail: admin,
    reviewNote: "Payment not received",
  });
  assert.equal(hasPass(db, owner, "builder"), false);
  assert.equal(listManualPassPaymentRequests(db, { buyerEmail: owner }).length, 3);
});
