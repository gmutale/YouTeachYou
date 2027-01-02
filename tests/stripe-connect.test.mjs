import test from "node:test";
import assert from "node:assert/strict";
import {
  applyVerifiedStripeEvent,
  buildLockedV2AccountCreateParams,
  computeCourseDirectChargeAmounts,
  extractAccountReadiness,
  isSandboxStripeKey,
  STRIPE_PINNED_API_VERSION,
  StripeConnectError,
} from "../src/lib/stripeConnect.ts";

function makeDb() {
  return {
    universities: [
      {
        id: "uni-1",
        ownerEmail: "seller@example.org",
        ownerName: "Seller",
        name: "Bookkeeping Academy",
        motto: "",
        manifesto: "",
        visibility: "public",
        collabMode: "solo",
        collaborators: [],
        learners: [],
        invitations: [],
        progress: {},
        createdAt: "2027-01-01T00:00:00.000Z",
        courses: [
          {
            id: "course-paid",
            title: "Paid Course",
            department: "Finance",
            visibilityOverride: "public",
            listingType: "paid",
            priceCents: 10000,
            priceCurrency: "AUD",
            learners: [],
            items: [],
          },
        ],
      },
    ],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {
      "seller@example.org": {
        email: "seller@example.org",
        name: "Seller",
        status: "approved",
        requestedAt: "2027-01-01T00:00:00.000Z",
        stripeAccountId: "acct_test_123",
      },
    },
    students: {},
    submissions: [],
    quizzes: [],
    quizAttempts: [],
    certificates: [],
    discussionPosts: [],
    studyCircles: [],
    studyCirclePosts: [],
    teachBacks: [],
    teachBackComments: [],
    courseReviews: [],
    portfolios: {},
    uploads: {},
    emailUpgrades: {},
    systemSettings: { platformSharePercent: 20, minAdminScoresForContentRequest: 1 },
    stripeConnectPayments: [],
    processedStripeEventIds: [],
  };
}

test("locked Accounts v2 payload matches exact Stripe Connect specification", () => {
  assert.equal(STRIPE_PINNED_API_VERSION, "2026-12-16.endive");
  assert.equal(isSandboxStripeKey("sk_test_123"), true);
  assert.equal(isSandboxStripeKey("rk_test_123"), true);
  assert.equal(isSandboxStripeKey("sk_live_123"), false);

  const payload = buildLockedV2AccountCreateParams({
    email: "seller@example.org",
    name: "Seller",
    country: "AU",
    websiteUrl: "https://youteachyou.com",
  });

  assert.equal(payload.dashboard, "express");
  assert.deepEqual(payload.defaults?.responsibilities, {
    fees_collector: "stripe",
    losses_collector: "stripe",
  });
  assert.equal(
    payload.configuration?.merchant?.capabilities?.card_payments?.requested,
    true,
  );
  assert.deepEqual(payload.configuration?.customer, {});
  assert.equal(payload.identity?.country, "AU");
});

test("extractAccountReadiness checks card_payments.status === active and counts currently due requirements", () => {
  const pending = extractAccountReadiness({
    id: "acct_1",
    object: "v2.core.account",
    applied_configurations: ["merchant", "customer"],
    created: "2027-01-01T00:00:00.000Z",
    livemode: false,
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { status: "pending" },
        },
      },
    },
    requirements: {
      entries: [
        {
          awaiting_action_from: "user",
          description: "Upload ID",
          errors: [],
          impact: { restrict_at: [] },
          minimum_deadline: { status: "currently_due" },
        },
      ],
    },
  });
  assert.equal(pending.ready, false);
  assert.equal(pending.cardPaymentsStatus, "pending");
  assert.equal(pending.requirementsCount, 1);

  const active = extractAccountReadiness({
    id: "acct_1",
    object: "v2.core.account",
    applied_configurations: ["merchant", "customer"],
    created: "2027-01-01T00:00:00.000Z",
    livemode: false,
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { status: "active" },
        },
      },
    },
    requirements: { entries: [] },
  });
  assert.equal(active.ready, true);
  assert.equal(active.requirementsCount, 0);
});

test("computeCourseDirectChargeAmounts computes server-side amount and 20% application_fee_amount", () => {
  const db = makeDb();
  const amounts = computeCourseDirectChargeAmounts(db, {
    universityId: "uni-1",
    courseId: "course-paid",
  });
  assert.equal(amounts.amountCents, 10000);
  assert.equal(amounts.currency, "aud");
  assert.equal(amounts.applicationFeeCents, 2000);
  assert.equal(amounts.sellerEmail, "seller@example.org");

  db.universities[0].courses[0].listingType = "free";
  assert.throws(
    () =>
      computeCourseDirectChargeAmounts(db, {
        universityId: "uni-1",
        courseId: "course-paid",
      }),
    (err) => err instanceof StripeConnectError && err.status === 400,
  );
});

test("applyVerifiedStripeEvent handles v2 account updates, payment success, failure, refund, dispute, and idempotency", () => {
  const db = makeDb();
  db.stripeConnectPayments.push({
    id: "scp-1",
    paymentIntentId: "pi_test_1",
    connectedAccountId: "acct_test_123",
    universityId: "uni-1",
    courseId: "course-paid",
    sellerEmail: "seller@example.org",
    buyerEmail: "buyer@example.org",
    amountCents: 10000,
    currency: "AUD",
    applicationFeeCents: 2000,
    status: "requires_payment_method",
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  });

  // v2 capability update sets seller card_payments to active
  applyVerifiedStripeEvent(db, {
    id: "evt_v2_1",
    type: "v2.core.account[configuration.merchant].capability_status_updated",
    relatedAccountId: "acct_test_123",
    fetchedAccount: {
      id: "acct_test_123",
      object: "v2.core.account",
      applied_configurations: ["merchant", "customer"],
      created: "2027-01-01T00:00:00.000Z",
      livemode: false,
      configuration: {
        merchant: { capabilities: { card_payments: { status: "active" } } },
      },
      requirements: { entries: [] },
    },
  });
  assert.equal(
    db.accounts["seller@example.org"].stripeCardPaymentsStatus,
    "active",
  );

  // payment_intent.succeeded enrolls buyer
  const first = applyVerifiedStripeEvent(db, {
    id: "evt_pi_1",
    type: "payment_intent.succeeded",
    data: { id: "pi_test_1" },
  });
  assert.equal(first.duplicate, false);
  assert.equal(db.stripeConnectPayments[0].status, "succeeded");
  assert.ok(db.universities[0].courses[0].learners.includes("buyer@example.org"));

  // Duplicate event is ignored idempotently
  const dup = applyVerifiedStripeEvent(db, {
    id: "evt_pi_1",
    type: "payment_intent.succeeded",
    data: { id: "pi_test_1" },
  });
  assert.equal(dup.duplicate, true);

  // Refund & dispute updates
  applyVerifiedStripeEvent(db, {
    id: "evt_ref_1",
    type: "charge.refunded",
    data: { payment_intent: "pi_test_1", amount_refunded: 10000 },
  });
  assert.equal(db.stripeConnectPayments[0].status, "refunded");
  assert.equal(db.stripeConnectPayments[0].refundedCents, 10000);

  applyVerifiedStripeEvent(db, {
    id: "evt_disp_1",
    type: "charge.dispute.created",
    data: { id: "dp_1", payment_intent: "pi_test_1", status: "needs_response" },
  });
  assert.equal(db.stripeConnectPayments[0].status, "disputed");
  assert.equal(db.stripeConnectPayments[0].disputeId, "dp_1");
});
