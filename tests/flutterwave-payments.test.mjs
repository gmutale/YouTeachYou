import assert from "node:assert/strict";
import test from "node:test";
import { setEmailSenderForTest } from "../src/lib/email.ts";
import {
  cancelPassSubscription,
  CheckoutFlowError,
  confirmPassCheckout,
  findDuePrepaidRenewalReminders,
  listPassPayments,
  processFlutterwaveWebhook,
  refundPassPayment,
  sendDuePrepaidRenewalReminders,
  startPassCheckout,
} from "../src/lib/passCheckout.ts";
import {
  getOrderedGatewayChoices,
  getPassPriceInCurrency,
  updatePaymentGatewaySettings,
} from "../src/lib/paymentGateways/config.ts";
import { listPaymentGateways } from "../src/lib/paymentGateways/registry.ts";
import { computePassExpiry } from "../src/lib/payments.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createUniversity } from "../src/lib/universities.ts";
import {
  ensureAccount,
  getPassStatus,
  grantNgoFreePasses,
  hasPass,
  hasUniversityPass,
} from "../src/lib/vetting.ts";

const FLW_TEST_ENV = {
  FLW_PUBLIC_KEY: "FLWPUBK_TEST-mock-public-key",
  FLW_SECRET_KEY: "FLWSECK_TEST-mock-secret-key",
  FLW_SECRET_HASH: "flw-test-webhook-secret-hash",
  FLW_ENV: "test",
  YTY_PASS_ZMW_PER_USD: "26",
  YTY_PASS_AUD_PER_USD: "1.5",
};

const BOTH_GATEWAYS_TEST_ENV = {
  ...FLW_TEST_ENV,
  STRIPE_SECRET_KEY: "sk_test_mock_stripe_key",
};

function makeDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.accounts = {};
  db.universities = [];
  db.passPayments = [];
  db.passPaymentRequests = [];
  db.processedPaymentEvents = [];
  db.systemSettings = {
    platformSharePercent: 20,
    minAdminScoresForContentRequest: 1,
    paymentGateways: {
      stripeEnabled: true,
      flutterwaveEnabled: true,
    },
  };
  return db;
}

test("gateway registry exposes Stripe and Flutterwave, and Zambia/ZMW puts Mobile Money first by explicit buyer choice", () => {
  const db = makeDb();
  const registered = listPaymentGateways();
  assert.ok(registered.includes("stripe"));
  assert.ok(registered.includes("flutterwave"));

  // Both gateways on, buyer picks Zambia (ZM) -> Mobile Money shown first
  const zmChoices = getOrderedGatewayChoices(db, {
    country: "ZM",
    currency: "ZMW",
    env: BOTH_GATEWAYS_TEST_ENV,
  });
  assert.equal(zmChoices.stripeAvailable, true);
  assert.equal(zmChoices.flutterwaveAvailable, true);
  assert.equal(zmChoices.flutterwaveEnv, "test");
  assert.equal(zmChoices.zambiaFirst, true);
  assert.equal(zmChoices.choices[0].gateway, "flutterwave");
  assert.equal(zmChoices.choices[0].method, "mobile-money");
  assert.equal(zmChoices.choices[0].recommended, true);
  assert.ok(zmChoices.choices.some((c) => c.gateway === "stripe"));

  // Both gateways on, buyer picks ZMW currency alone (no country) -> Mobile Money still first
  const zmwOnly = getOrderedGatewayChoices(db, {
    currency: "ZMW",
    env: BOTH_GATEWAYS_TEST_ENV,
  });
  assert.equal(zmwOnly.zambiaFirst, true);
  assert.equal(zmwOnly.choices[0].method, "mobile-money");

  // Both gateways on, buyer picks US / USD -> Stripe card stays first, Flutterwave also shown
  const usChoices = getOrderedGatewayChoices(db, {
    country: "US",
    currency: "USD",
    env: BOTH_GATEWAYS_TEST_ENV,
  });
  assert.equal(usChoices.zambiaFirst, false);
  assert.equal(usChoices.choices[0].gateway, "stripe");
  assert.ok(usChoices.choices.some((c) => c.gateway === "flutterwave"));

  // Admin turns off Flutterwave -> only Stripe choices remain
  updatePaymentGatewaySettings(db, {
    adminEmail: "admin@example.org",
    flutterwaveEnabled: false,
  });
  const stripeOnly = getOrderedGatewayChoices(db, {
    country: "ZM",
    currency: "ZMW",
    env: BOTH_GATEWAYS_TEST_ENV,
  });
  assert.equal(stripeOnly.flutterwaveAvailable, false);
  assert.equal(stripeOnly.stripeAvailable, true);
  assert.ok(stripeOnly.choices.every((c) => c.gateway === "stripe"));

  // Admin turns Flutterwave back on and turns Stripe off -> only Flutterwave choices remain
  updatePaymentGatewaySettings(db, {
    adminEmail: "admin@example.org",
    stripeEnabled: false,
    flutterwaveEnabled: true,
  });
  const flwOnly = getOrderedGatewayChoices(db, {
    country: "US",
    currency: "USD",
    env: BOTH_GATEWAYS_TEST_ENV,
  });
  assert.equal(flwOnly.stripeAvailable, false);
  assert.equal(flwOnly.flutterwaveAvailable, true);
  assert.ok(flwOnly.choices.every((c) => c.gateway === "flutterwave"));
});

test("successful Flutterwave card payment (ZMW, USD, AUD) creates payment plan, verifies server-side, grants pass, and records in unified table", async () => {
  const db = makeDb();
  const now = Date.parse("2027-01-02T10:00:00.000Z");
  const buyer = "cardbuyer@example.org";
  const acc = ensureAccount(db, buyer, "Chanda Mwansa").account;
  acc.status = "approved";

  let planCalls = 0;
  let capturedCheckoutBody = null;
  let verifiedTxId = null;

  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/payment-plans") && init?.method === "POST") {
      planCalls += 1;
      const body = JSON.parse(String(init.body));
      return Response.json({
        status: "success",
        data: {
          id: 90100 + planCalls,
          name: body.name,
          amount: body.amount,
          interval: body.interval,
          currency: body.currency,
        },
      });
    }
    if (urlStr.endsWith("/payments") && init?.method === "POST") {
      capturedCheckoutBody = JSON.parse(String(init.body));
      return Response.json({
        status: "success",
        message: "Hosted Link",
        data: {
          link: `https://checkout.flutterwave.com/v3/hosted/pay/${capturedCheckoutBody.tx_ref}`,
        },
      });
    }
    if (urlStr.includes("/transactions/") && urlStr.endsWith("/verify")) {
      verifiedTxId = urlStr.split("/transactions/")[1].split("/verify")[0];
      return Response.json({
        status: "success",
        data: {
          id: Number(verifiedTxId),
          tx_ref: capturedCheckoutBody.tx_ref,
          amount: capturedCheckoutBody.amount,
          currency: capturedCheckoutBody.currency,
          status: "successful",
          payment_type: "card",
          plan: Number(capturedCheckoutBody.payment_plan),
          customer: { email: buyer, name: "Chanda Mwansa" },
          meta: capturedCheckoutBody.meta,
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // 1. Publishing Pass monthly in ZMW by card (recurring)
  const expectedZmw = getPassPriceInCurrency(
    db,
    "publishing",
    "monthly",
    "ZMW",
    FLW_TEST_ENV,
  );
  assert.equal(expectedZmw.amount, 182); // $7 * 26 = ZMW 182

  const started = await startPassCheckout(db, {
    buyerEmail: buyer,
    buyerName: "Chanda Mwansa",
    pass: "publishing",
    plan: "monthly",
    method: "card",
    gateway: "flutterwave",
    currency: "ZMW",
    country: "ZM",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });

  assert.equal(started.mode, "flutterwave");
  assert.equal(started.gateway, "flutterwave");
  assert.equal(started.currency, "ZMW");
  assert.equal(started.amount, 182);
  assert.equal(started.billingMode, "subscription");
  assert.equal(started.environment, "test");
  assert.equal(planCalls, 1);
  assert.equal(capturedCheckoutBody.currency, "ZMW");
  assert.equal(capturedCheckoutBody.amount, 182);
  assert.equal(capturedCheckoutBody.payment_options, "card");
  assert.equal(capturedCheckoutBody.meta.pass, "publishing");
  assert.equal(capturedCheckoutBody.meta.account_id, buyer);
  assert.equal(capturedCheckoutBody.meta.tx_ref, started.txRef);
  assert.ok(capturedCheckoutBody.payment_plan);

  // Pass MUST NOT be granted before server-side verification!
  assert.equal(hasPass(db, buyer, "publishing", now), false);

  // Confirm server-side with Flutterwave verify endpoint
  const confirmed = await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "55001122",
    txRef: started.txRef,
    actorEmail: buyer,
    actorName: "Chanda Mwansa",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });

  assert.equal(verifiedTxId, "55001122");
  assert.equal(confirmed.paid, true);
  assert.equal(confirmed.pass, "publishing");
  assert.equal(confirmed.plan, "monthly");
  assert.equal(confirmed.expiresAt, computePassExpiry("monthly", now));
  assert.equal(hasPass(db, buyer, "publishing", now), true);

  // Confirming the same redirect a second time is idempotent and does NOT extend expiry again
  const reconfirmed = await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "55001122",
    txRef: started.txRef,
    actorEmail: buyer,
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: now + 60_000,
  });
  assert.equal(reconfirmed.alreadyProcessed, true);
  assert.equal(
    getPassStatus(db, buyer, "publishing", now).expiresAt,
    computePassExpiry("monthly", now),
  );

  // 2. Builder Pass annual in AUD by card, and Voice Pass monthly in USD by card
  const audStart = await startPassCheckout(db, {
    buyerEmail: buyer,
    pass: "builder",
    plan: "annual",
    method: "card",
    gateway: "flutterwave",
    currency: "AUD",
    country: "AU",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(audStart.currency, "AUD");
  assert.equal(audStart.amountMinor, 9900 * 1.5); // $99 * 1.5 = AU$148.50
  await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "55001123",
    txRef: audStart.txRef,
    actorEmail: buyer,
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(hasPass(db, buyer, "builder", now), true);

  const usdStart = await startPassCheckout(db, {
    buyerEmail: buyer,
    pass: "voice",
    plan: "monthly",
    method: "card",
    gateway: "flutterwave",
    currency: "USD",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(usdStart.currency, "USD");
  assert.equal(usdStart.amount, 10);
  await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "55001124",
    txRef: usdStart.txRef,
    actorEmail: buyer,
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(hasPass(db, buyer, "voice", now), true);

  // All three payments are stored in the single unified passPayments table
  const records = listPassPayments(db, { gateway: "flutterwave" });
  assert.equal(records.length, 3);
  assert.ok(records.every((r) => r.status === "succeeded" && r.passGranted));
});

test("successful Flutterwave mobile money payment (MTN MoMo / Airtel / Zamtel) uses ZMW prepaid mode and sends renewal reminders", async () => {
  const db = makeDb();
  const now = Date.parse("2027-01-02T10:00:00.000Z");
  const buyer = "momo@example.zm";
  ensureAccount(db, buyer, "Mutale Banda");

  let capturedCheckoutBody = null;
  let planCreateAttempted = false;

  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/payment-plans")) {
      planCreateAttempted = true;
      return new Response("should not create plan for mobile money", {
        status: 500,
      });
    }
    if (urlStr.endsWith("/payments") && init?.method === "POST") {
      capturedCheckoutBody = JSON.parse(String(init.body));
      return Response.json({
        status: "success",
        data: {
          link: `https://checkout.flutterwave.com/v3/hosted/pay/${capturedCheckoutBody.tx_ref}`,
        },
      });
    }
    if (urlStr.includes("/transactions/") && urlStr.endsWith("/verify")) {
      return Response.json({
        status: "success",
        data: {
          id: 778899,
          tx_ref: capturedCheckoutBody.tx_ref,
          amount: capturedCheckoutBody.amount,
          currency: "ZMW",
          status: "successful",
          payment_type: "mobilemoneyzm",
          customer: { email: buyer, name: "Mutale Banda" },
          meta: capturedCheckoutBody.meta,
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const started = await startPassCheckout(db, {
    buyerEmail: buyer,
    buyerName: "Mutale Banda",
    pass: "voice",
    plan: "monthly",
    method: "mobile-money",
    gateway: "flutterwave",
    currency: "ZMW",
    country: "ZM",
    phoneNumber: "+260977123456",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });

  assert.equal(started.mode, "flutterwave");
  assert.equal(started.currency, "ZMW");
  assert.equal(started.billingMode, "prepaid");
  assert.equal(planCreateAttempted, false);
  assert.equal(capturedCheckoutBody.payment_options, "mobilemoneyzambia");
  assert.equal(capturedCheckoutBody.payment_plan, undefined);
  assert.equal(capturedCheckoutBody.customer.phonenumber, "+260977123456");

  // Still inactive before server-side verification
  assert.equal(hasPass(db, buyer, "voice", now), false);

  const confirmed = await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "778899",
    txRef: started.txRef,
    actorEmail: buyer,
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });

  assert.equal(confirmed.paid, true);
  assert.equal(confirmed.billingMode, "prepaid");
  assert.ok(confirmed.renewalReminderAt);
  assert.equal(hasPass(db, buyer, "voice", now), true);

  // Renewal reminder is NOT due right after purchase, but IS due 3 days before expiry
  assert.equal(findDuePrepaidRenewalReminders(db, now).length, 0);
  const threeDaysBeforeExpiry =
    Date.parse(confirmed.expiresAt) - 3 * 24 * 60 * 60 * 1000;
  const due = findDuePrepaidRenewalReminders(db, threeDaysBeforeExpiry);
  assert.equal(due.length, 1);
  assert.equal(due[0].email, buyer);

  const sentEmails = [];
  setEmailSenderForTest(async (msg) => {
    sentEmails.push(msg);
  });
  try {
    const reminderRun1 = await sendDuePrepaidRenewalReminders(db, {
      now: threeDaysBeforeExpiry,
      origin: "https://youteachyou.com",
    });
    assert.equal(reminderRun1.sent, 1);
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].subject, /Enhanced Voice Pass/);
    assert.match(sentEmails[0].text, /mobile money payments do not auto-renew/i);

    // Running reminders again does not double-send
    const reminderRun2 = await sendDuePrepaidRenewalReminders(db, {
      now: threeDaysBeforeExpiry + 3600_000,
    });
    assert.equal(reminderRun2.sent, 0);
    assert.equal(sentEmails.length, 1);
  } finally {
    setEmailSenderForTest(null);
  }
});

test("failed Flutterwave payment never grants a pass even when redirect claims success", async () => {
  const db = makeDb();
  const now = Date.parse("2027-01-02T10:00:00.000Z");
  const buyer = "failed@example.zm";
  ensureAccount(db, buyer, "Failed Buyer");

  let capturedTxRef = "";
  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/payments")) {
      const body = JSON.parse(String(init.body));
      capturedTxRef = body.tx_ref;
      return Response.json({
        status: "success",
        data: { link: `https://checkout.flutterwave.com/pay/${capturedTxRef}` },
      });
    }
    if (urlStr.includes("/verify")) {
      return Response.json({
        status: "success",
        data: {
          id: 40001,
          tx_ref: capturedTxRef,
          amount: 260,
          currency: "ZMW",
          status: "failed",
          payment_type: "mobilemoneyzm",
          customer: { email: buyer },
          meta: { pass: "voice", plan: "monthly", account_id: buyer },
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const started = await startPassCheckout(db, {
    buyerEmail: buyer,
    pass: "voice",
    plan: "monthly",
    method: "mobile-money",
    gateway: "flutterwave",
    currency: "ZMW",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now,
  });

  await assert.rejects(
    () =>
      confirmPassCheckout(db, {
        gateway: "flutterwave",
        transactionId: "40001",
        txRef: started.txRef,
        actorEmail: buyer,
        env: FLW_TEST_ENV,
        fetchImpl: mockFetch,
        now,
      }),
    (err) =>
      err instanceof CheckoutFlowError && err.code === "PAYMENT_INCOMPLETE",
  );

  assert.equal(hasPass(db, buyer, "voice", now), false);
  const record = listPassPayments(db, { accountEmail: buyer })[0];
  assert.equal(record.status, "failed");
  assert.equal(record.passGranted, false);
});

test("tampered amount, currency mismatch, and tx_ref mismatch are rejected on both confirm and webhook", async () => {
  const db = makeDb();
  const now = Date.parse("2027-01-02T10:00:00.000Z");
  const buyer = "tamper@example.zm";
  ensureAccount(db, buyer, "Tamper Test");

  let capturedTxRef = "";
  const createFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/payments")) {
      const body = JSON.parse(String(init.body));
      capturedTxRef = body.tx_ref;
      return Response.json({
        status: "success",
        data: { link: `https://checkout.flutterwave.com/pay/${capturedTxRef}` },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const started = await startPassCheckout(db, {
    buyerEmail: buyer,
    pass: "builder",
    plan: "monthly",
    method: "mobile-money",
    gateway: "flutterwave",
    currency: "ZMW",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: createFetch,
    now,
  });
  assert.equal(started.amount, 312); // $12 * 26 = ZMW 312

  // 1. Tampered amount on redirect confirm (paid ZMW 5 instead of ZMW 312!)
  const tamperedAmountFetch = async () =>
    Response.json({
      status: "success",
      data: {
        id: 60001,
        tx_ref: capturedTxRef,
        amount: 5,
        currency: "ZMW",
        status: "successful",
        payment_type: "mobilemoneyzm",
        customer: { email: buyer },
        meta: { pass: "builder", plan: "monthly", account_id: buyer },
      },
    });

  await assert.rejects(
    () =>
      confirmPassCheckout(db, {
        gateway: "flutterwave",
        transactionId: "60001",
        txRef: started.txRef,
        actorEmail: buyer,
        env: FLW_TEST_ENV,
        fetchImpl: tamperedAmountFetch,
        now,
      }),
    (err) => err instanceof CheckoutFlowError && err.code === "TAMPERED_AMOUNT",
  );
  assert.equal(hasPass(db, buyer, "builder", now), false);

  // 2. Tampered amount via webhook is also rejected and never grants a pass
  const webhookPayload = JSON.stringify({
    event: "charge.completed",
    data: {
      id: 60002,
      tx_ref: started.txRef,
      amount: 5,
      currency: "ZMW",
      status: "successful",
      payment_type: "mobilemoneyzm",
      customer: { email: buyer },
    },
    meta_data: {
      pass: "builder",
      plan: "monthly",
      account_id: buyer,
    },
  });
  const whRes = await processFlutterwaveWebhook(db, {
    rawBody: webhookPayload,
    headers: { "verif-hash": FLW_TEST_ENV.FLW_SECRET_HASH },
    env: FLW_TEST_ENV,
    fetchImpl: tamperedAmountFetch,
    now,
  });
  assert.equal(whRes.ok, true);
  assert.equal(whRes.verified, false);
  assert.equal(whRes.tamperReason, "TAMPERED_AMOUNT");
  assert.equal(hasPass(db, buyer, "builder", now), false);

  // 3. Wrong currency on verify is rejected
  const wrongCurrencyFetch = async () =>
    Response.json({
      status: "success",
      data: {
        id: 60003,
        tx_ref: capturedTxRef,
        amount: 312,
        currency: "NGN",
        status: "successful",
        payment_type: "card",
        customer: { email: buyer },
        meta: { pass: "builder", plan: "monthly", account_id: buyer },
      },
    });
  await assert.rejects(
    () =>
      confirmPassCheckout(db, {
        gateway: "flutterwave",
        transactionId: "60003",
        txRef: started.txRef,
        actorEmail: buyer,
        env: FLW_TEST_ENV,
        fetchImpl: wrongCurrencyFetch,
        now,
      }),
    (err) =>
      err instanceof CheckoutFlowError && err.code === "CURRENCY_MISMATCH",
  );
  assert.equal(hasPass(db, buyer, "builder", now), false);
});

test("Flutterwave webhook checks verif-hash, is idempotent on repeated webhooks, and extends pass on subscription renewal", async () => {
  const db = makeDb();
  const t0 = Date.parse("2027-01-02T10:00:00.000Z");
  const t1 = Date.parse("2027-02-02T10:00:00.000Z");
  const buyer = "sub@example.zm";
  const acc = ensureAccount(db, buyer, "Lombe Phiri").account;
  acc.status = "approved";

  let capturedTxRef = "";
  let capturedPlanId = "";
  let cancelCalled = false;

  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/payment-plans") && init?.method === "POST") {
      capturedPlanId = "77701";
      return Response.json({
        status: "success",
        data: { id: 77701, interval: "monthly", amount: 182, currency: "ZMW" },
      });
    }
    if (urlStr.endsWith("/payments") && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      capturedTxRef = body.tx_ref;
      return Response.json({
        status: "success",
        data: { link: `https://checkout.flutterwave.com/pay/${capturedTxRef}` },
      });
    }
    if (urlStr.includes("/transactions/990001/verify")) {
      return Response.json({
        status: "success",
        data: {
          id: 990001,
          tx_ref: capturedTxRef,
          amount: 182,
          currency: "ZMW",
          status: "successful",
          payment_type: "card",
          plan: 77701,
          customer: { email: buyer },
          meta: {
            pass: "publishing",
            plan: "monthly",
            account_id: buyer,
            billing_mode: "subscription",
          },
        },
      });
    }
    if (urlStr.includes("/transactions/990002/verify")) {
      return Response.json({
        status: "success",
        data: {
          id: 990002,
          tx_ref: `${capturedTxRef}-renew-1`,
          amount: 182,
          currency: "ZMW",
          status: "successful",
          payment_type: "card",
          plan: 77701,
          customer: { email: buyer },
          meta: {
            pass: "publishing",
            plan: "monthly",
            account_id: buyer,
            billing_mode: "subscription",
          },
        },
      });
    }
    if (urlStr.includes("/subscriptions/") && urlStr.endsWith("/cancel")) {
      cancelCalled = true;
      return Response.json({
        status: "success",
        data: { id: "sub_flw_1", status: "cancelled" },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // Start recurring card checkout
  const started = await startPassCheckout(db, {
    buyerEmail: buyer,
    pass: "publishing",
    plan: "monthly",
    method: "card",
    gateway: "flutterwave",
    currency: "ZMW",
    origin: "https://youteachyou.com",
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t0,
  });
  assert.equal(started.paymentPlanId, "77701");

  const initialWebhookBody = JSON.stringify({
    event: "charge.completed",
    data: {
      id: 990001,
      tx_ref: capturedTxRef,
      amount: 182,
      currency: "ZMW",
      status: "successful",
      payment_type: "card",
      plan: 77701,
      subscription_id: "sub_flw_1",
      customer: { email: buyer },
    },
    meta_data: {
      pass: "publishing",
      plan: "monthly",
      account_id: buyer,
      billing_mode: "subscription",
    },
  });

  // 1. Missing or invalid verif-hash is rejected with 401
  const badSig = await processFlutterwaveWebhook(db, {
    rawBody: initialWebhookBody,
    headers: { "verif-hash": "wrong-secret" },
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t0,
  });
  assert.equal(badSig.ok, false);
  assert.equal(badSig.httpStatus, 401);
  assert.equal(hasPass(db, buyer, "publishing", t0), false);

  // 2. First valid webhook grants 1 month
  const wh1 = await processFlutterwaveWebhook(db, {
    rawBody: initialWebhookBody,
    headers: { "verif-hash": FLW_TEST_ENV.FLW_SECRET_HASH },
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t0,
  });
  assert.equal(wh1.ok, true);
  assert.equal(wh1.duplicate, false);
  assert.equal(wh1.verified, true);
  assert.equal(wh1.renewed, false);
  const firstExpiry = computePassExpiry("monthly", t0);
  assert.equal(getPassStatus(db, buyer, "publishing", t0).expiresAt, firstExpiry);

  // 3. Repeated identical webhook is idempotent — does NOT grant a second month!
  const whRepeat = await processFlutterwaveWebhook(db, {
    rawBody: initialWebhookBody,
    headers: { "verif-hash": FLW_TEST_ENV.FLW_SECRET_HASH },
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t0 + 5000,
  });
  assert.equal(whRepeat.ok, true);
  assert.equal(whRepeat.duplicate, true);
  assert.equal(getPassStatus(db, buyer, "publishing", t0).expiresAt, firstExpiry);
  assert.equal(listPassPayments(db, { accountEmail: buyer }).length, 1);

  // 4. Subscription renewal webhook (new transaction ID 990002 on same subscription/plan)
  const renewalWebhookBody = JSON.stringify({
    event: "charge.completed",
    data: {
      id: 990002,
      tx_ref: `${capturedTxRef}-renew-1`,
      amount: 182,
      currency: "ZMW",
      status: "successful",
      payment_type: "card",
      plan: 77701,
      subscription_id: "sub_flw_1",
      customer: { email: buyer },
    },
    meta_data: {
      pass: "publishing",
      plan: "monthly",
      account_id: buyer,
      billing_mode: "subscription",
    },
  });
  const whRenewal = await processFlutterwaveWebhook(db, {
    rawBody: renewalWebhookBody,
    headers: { "verif-hash": FLW_TEST_ENV.FLW_SECRET_HASH },
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t1 - 60_000, // Just before firstExpiry
  });
  assert.equal(whRenewal.ok, true);
  assert.equal(whRenewal.duplicate, false);
  assert.equal(whRenewal.verified, true);
  assert.equal(whRenewal.renewed, true);
  const renewedExpiry = computePassExpiry("monthly", Date.parse(firstExpiry));
  assert.equal(
    getPassStatus(db, buyer, "publishing", t1).expiresAt,
    renewedExpiry,
  );
  assert.equal(listPassPayments(db, { accountEmail: buyer }).length, 2);

  // 5. Buyer cancels auto-renewal via unified interface -> pass remains active until renewedExpiry
  const canceled = await cancelPassSubscription(db, {
    pass: "publishing",
    actorEmail: buyer,
    env: FLW_TEST_ENV,
    fetchImpl: mockFetch,
    now: t1,
  });
  assert.equal(canceled.canceled, true);
  assert.equal(cancelCalled, true);
  assert.equal(hasPass(db, buyer, "publishing", t1), true);
  assert.ok(getPassStatus(db, buyer, "publishing", t1).subscriptionCanceledAt);
  assert.equal(capturedPlanId, "77701");
});

test("merchant account profile switching, refunds, unified Stripe + Flutterwave table, and unchanged NGO free pass", async () => {
  const db = makeDb();
  const now = Date.parse("2027-01-02T10:00:00.000Z");
  const owner = "founder@example.zm";
  const ngo = "charity@example.org";
  ensureAccount(db, owner, "Founder").account.status = "approved";
  const uni = createUniversity(owner, "Founder", {
    name: "Lusaka Open College",
    visibility: "public",
    collabMode: "solo",
  });
  db.universities.push(uni);

  // Configure Zambian company merchant account profile for Flutterwave
  updatePaymentGatewaySettings(db, {
    adminEmail: "admin@example.org",
    stripeEnabled: true,
    flutterwaveEnabled: true,
    merchantAccounts: {
      stripe: "default",
      flutterwave: "zm-company",
    },
  });

  const envWithZmCompany = {
    ...BOTH_GATEWAYS_TEST_ENV,
    FLW_MERCHANT_ZM_COMPANY_SECRET_KEY: "FLWSECK_TEST-zm-company-secret",
    FLW_MERCHANT_ZM_COMPANY_PUBLIC_KEY: "FLWPUBK_TEST-zm-company-public",
    FLW_MERCHANT_ZM_COMPANY_SECRET_HASH: "zm-company-hash",
    FLW_MERCHANT_ZM_COMPANY_ENV: "test",
  };

  let capturedAuthHeader = "";
  let capturedFlwTxRef = "";
  let refundCalled = false;

  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    if (urlStr.includes("api.stripe.com/v1/checkout/sessions") && init?.method === "POST") {
      return Response.json({
        id: "cs_test_unified_1",
        url: "https://checkout.stripe.test/cs_test_unified_1",
      });
    }
    if (urlStr.includes("api.stripe.com/v1/checkout/sessions/cs_test_unified_1")) {
      return Response.json({
        payment_status: "paid",
        customer_email: owner,
        metadata: { email: owner, pass: "certificates", plan: "monthly" },
      });
    }
    if (urlStr.endsWith("/payments") && init?.method === "POST") {
      capturedAuthHeader = String(init.headers?.Authorization ?? "");
      capturedFlwTxRef = JSON.parse(String(init.body)).tx_ref;
      return Response.json({
        status: "success",
        data: { link: `https://checkout.flutterwave.com/pay/${capturedFlwTxRef}` },
      });
    }
    if (urlStr.includes("/transactions/88001/verify")) {
      return Response.json({
        status: "success",
        data: {
          id: 88001,
          tx_ref: capturedFlwTxRef,
          amount: 234, // Branding monthly $9 * 26 = ZMW 234
          currency: "ZMW",
          status: "successful",
          payment_type: "mobilemoneyzm",
          customer: { email: owner },
          meta: {
            pass: "branding",
            plan: "monthly",
            account_id: owner,
            university_id: uni.id,
            merchant_account_id: "zm-company",
          },
        },
      });
    }
    if (urlStr.includes("/transactions/88001/refund") && init?.method === "POST") {
      refundCalled = true;
      return Response.json({
        status: "success",
        data: { id: "rf_flw_1", status: "completed", amount_refunded: 234 },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // 1. Stripe checkout still works unchanged and records in unified passPayments
  const stripeStart = await startPassCheckout(db, {
    buyerEmail: owner,
    pass: "certificates",
    plan: "monthly",
    method: "card",
    gateway: "stripe",
    origin: "https://youteachyou.com",
    env: envWithZmCompany,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(stripeStart.mode, "stripe");
  await confirmPassCheckout(db, {
    sessionId: stripeStart.sessionId,
    actorEmail: owner,
    env: envWithZmCompany,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(hasPass(db, owner, "certificates", now), true);

  // 2. Flutterwave Branding Pass uses zm-company scoped secret key and records merchantAccountId="zm-company"
  const flwStart = await startPassCheckout(db, {
    buyerEmail: owner,
    pass: "branding",
    plan: "monthly",
    universityId: uni.id,
    method: "mobile-money",
    gateway: "flutterwave",
    currency: "ZMW",
    origin: "https://youteachyou.com",
    env: envWithZmCompany,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(capturedAuthHeader, "Bearer FLWSECK_TEST-zm-company-secret");
  assert.equal(flwStart.merchantAccountId, "zm-company");

  const flwConfirm = await confirmPassCheckout(db, {
    gateway: "flutterwave",
    transactionId: "88001",
    txRef: flwStart.txRef,
    actorEmail: owner,
    env: envWithZmCompany,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(flwConfirm.paid, true);
  assert.equal(hasUniversityPass(db, uni.id, "branding", now), true);

  // Both gateways live in one table with gateway, merchantAccountId, gatewayRef, amount, currency, status
  const allPayments = listPassPayments(db);
  assert.equal(allPayments.length, 2);
  const byGateway = Object.fromEntries(allPayments.map((p) => [p.gateway, p]));
  assert.equal(byGateway.stripe.currency, "USD");
  assert.equal(byGateway.stripe.merchantAccountId, "default");
  assert.equal(byGateway.flutterwave.currency, "ZMW");
  assert.equal(byGateway.flutterwave.merchantAccountId, "zm-company");

  // 3. Refund works through unified refundPassPayment
  const refunded = await refundPassPayment(db, {
    paymentId: byGateway.flutterwave.id,
    adminEmail: "admin@example.org",
    reason: "Duplicate charge",
    env: envWithZmCompany,
    fetchImpl: mockFetch,
    now,
  });
  assert.equal(refundCalled, true);
  assert.equal(refunded.payment.status, "refunded");
  assert.equal(refunded.refundId, "rf_flw_1");

  // 4. Not-For-Profit pass remains completely unchanged and requires no payment
  grantNgoFreePasses(db, ngo, now);
  assert.equal(hasPass(db, ngo, "publishing", now), true);
  assert.equal(hasPass(db, ngo, "voice", now), true);
  assert.equal(hasPass(db, ngo, "certificates", now), true);
  assert.equal(hasPass(db, ngo, "builder", now), true);
  assert.equal(listPassPayments(db, { accountEmail: ngo }).length, 0);
});
