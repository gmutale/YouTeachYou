import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelCreditSwapRequest,
  confirmMonetaryTransaction,
  createSwapOffer,
  CreditError,
  disputeOrCancelMonetaryTransaction,
  executeDirectAdminSwap,
  getEffectiveFxRates,
  getPublicUserCreditBalanceCents,
  getSystemSettings,
  getUserCreditSummary,
  grantEngagementCredit,
  listGrantableEngagementsForUniversity,
  listLedgerForUser,
  recordMonetaryTransaction,
  rejectCreditSwapRequest,
  requestCreditSwap,
  settleCreditSwapRequest,
  updateSwapOffer,
  updateSystemSettings,
  upsertFxRate,
} from "../src/lib/credits.ts";
import {
  formatCreditNumber,
  formatCreditsLabel,
  formatMoneyFromCents,
} from "../src/lib/creditsShared.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { createStudentAccount, studentIdentifier } from "../src/lib/students.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";

function freshDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));
  db.creditLedger = [];
  db.monetaryTransactions = [];
  db.creditFxRates = {};
  db.creditSwapOffers = [];
  db.creditSwapRequests = [];
  return db;
}

function approveUser(db, email, name, role = "member") {
  db.accounts[email] = {
    email,
    name,
    status: "approved",
    role,
    publishingPaid: role === "admin",
    requestedAt: "2026-12-01T00:00:00Z",
  };
}

function setupNilinaScenario(db) {
  const nilina = "nilina@hope.edu";
  const collab = "mentor@hope.edu";
  const student = "student@example.org";
  const outsider = "outsider@example.org";
  const admin = "owner@youteachyou.com";

  approveUser(db, nilina, "Nilina Hope");
  approveUser(db, collab, "Mentor Sam");
  approveUser(db, student, "Amina Learner");
  approveUser(db, outsider, "Jordan Visitor");
  approveUser(db, admin, "Platform Owner", "admin");

  const uni = createUniversity(nilina, "Nilina Hope", {
    name: "Nilina Hope University",
    visibility: "public",
    collabMode: "invite",
  });
  uni.collaborators.push(collab);
  changeUniversity(uni, nilina, {
    action: "addCourse",
    courseTitle: "Applied Ecology",
    visibilityOverride: "standalone",
    listingType: "paid",
    priceDollars: 100,
    priceCurrency: "AUD",
  });
  const course = uni.courses[0];
  changeUniversity(uni, nilina, {
    action: "addItem",
    courseId: course.id,
    item: { type: "reading", title: "Field Observation 1" },
  });
  course.learners = [student];
  db.universities.push(uni);

  return { nilina, collab, student, outsider, admin, uni, course };
}

test("engagement credits grant strictly 1 University credit per unique piece and prevent duplicates or self-grants", () => {
  const db = freshDb();
  const { nilina, collab, student, outsider, uni, course } =
    setupNilinaScenario(db);

  // Add an assignment submission so candidate discovery picks it up
  db.submissions.push({
    id: "sub-001",
    universityId: uni.id,
    courseId: course.id,
    itemId: course.items[0].id,
    learnerEmail: student,
    learnerName: "Amina Learner",
    answerText: "My field notes",
    status: "submitted",
    createdAt: "2026-12-28T10:00:00Z",
  });

  const candidates = listGrantableEngagementsForUniversity(db, uni.id);
  const subCandidate = candidates.find(
    (c) => c.engagementKind === "assignment" && c.engagementRefId === "sub:sub-001",
  );
  assert.ok(subCandidate, "Assignment hand-in should appear as grantable candidate");
  assert.equal(subCandidate.alreadyGranted, false);

  // University owner grants 1 credit to student for the assignment
  const entry = grantEngagementCredit(db, {
    actorEmail: nilina,
    universityId: uni.id,
    recipientEmail: student,
    engagementKind: "assignment",
    engagementRefId: "sub:sub-001",
    courseId: course.id,
    summary: "Completed field notes",
  });
  assert.equal(entry.deltaCents, 100);
  assert.equal(entry.userEmail, student);
  assert.equal(entry.universityId, uni.id);

  // Duplicate grant for the exact same engagement piece fails with 409
  assert.throws(
    () =>
      grantEngagementCredit(db, {
        actorEmail: collab,
        universityId: uni.id,
        recipientEmail: student,
        engagementKind: "assignment",
        engagementRefId: "SUB:SUB-001",
      }),
    (err) => err instanceof CreditError && err.status === 409,
  );

  // Collaborator CAN grant 1 credit for a different unique piece of engagement
  const entry2 = grantEngagementCredit(db, {
    actorEmail: collab,
    universityId: uni.id,
    recipientEmail: student,
    engagementKind: "discussion",
    engagementRefId: "post-42",
    courseId: course.id,
  });
  assert.equal(entry2.deltaCents, 100);

  // Student balance is now 2 University credits (200 credit-cents)
  const summary = getUserCreditSummary(db, student);
  assert.equal(summary.balanceCents, 200);
  assert.equal(summary.engagementCount, 2);
  assert.equal(formatCreditsLabel(summary.balanceCents), "2 University credits");

  // Self-granting to owner or grantor is blocked
  assert.throws(
    () =>
      grantEngagementCredit(db, {
        actorEmail: nilina,
        universityId: uni.id,
        recipientEmail: nilina,
        engagementKind: "other",
        engagementRefId: "self-1",
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );

  // Outsider cannot grant engagement credits on behalf of Nilina Hope University
  assert.throws(
    () =>
      grantEngagementCredit(db, {
        actorEmail: outsider,
        universityId: uni.id,
        recipientEmail: student,
        engagementKind: "other",
        engagementRefId: "outsider-1",
      }),
    (err) => err instanceof CreditError && err.status === 403,
  );
});

test("monetary credit recognition enforces unique external reference, dual seller+buyer confirmation, and AU$1 = 1 credit traceability", () => {
  const db = freshDb();
  const { nilina, student, outsider, uni, course } = setupNilinaScenario(db);

  // 1. Nilina Hope University records receiving AU$100 via PayPal from student
  const tx = recordMonetaryTransaction(db, {
    actorEmail: nilina,
    universityId: uni.id,
    courseId: course.id,
    buyerEmail: student,
    provider: "paypal",
    externalReference: "PAYPAL-AU-991042",
    currency: "AUD",
    amountCents: 10000,
    receiptNote: "Term 1 Applied Ecology payment",
  });
  assert.equal(tx.status, "pending-buyer");
  assert.equal(tx.audCents, 10000);
  assert.equal(tx.platformSharePercent, 20);
  assert.equal(tx.platformShareCents, 2000);
  assert.equal(tx.creditsCents, 8000);
  assert.equal(tx.buyerEnrolledAtRecord, true);

  // Zero credits minted before buyer confirms
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 0);

  // Duplicate external reference with same provider is rejected (409)
  assert.throws(
    () =>
      recordMonetaryTransaction(db, {
        actorEmail: nilina,
        universityId: uni.id,
        courseId: course.id,
        buyerEmail: student,
        provider: "paypal",
        externalReference: "  paypal-au-991042 ",
        currency: "AUD",
        amountCents: 10000,
      }),
    (err) => err instanceof CreditError && err.status === 409,
  );

  // Outsider or seller cannot confirm on buyer's behalf
  assert.throws(
    () =>
      confirmMonetaryTransaction(db, {
        txId: tx.id,
        actorEmail: nilina,
      }),
    (err) => err instanceof CreditError && err.status === 403,
  );
  assert.throws(
    () =>
      confirmMonetaryTransaction(db, {
        txId: tx.id,
        actorEmail: outsider,
      }),
    (err) => err instanceof CreditError && err.status === 403,
  );

  // 2. Buyer confirms -> transaction becomes verified and 80 University credits (80%) are minted to Nilina Hope
  const { transaction: verified, ledgerEntry } = confirmMonetaryTransaction(db, {
    txId: tx.id,
    actorEmail: student,
  });
  assert.equal(verified.status, "verified");
  assert.ok(verified.sellerConfirmedAt);
  assert.ok(verified.buyerConfirmedAt);
  assert.equal(verified.ledgerEntryId, ledgerEntry.id);
  assert.equal(ledgerEntry.monetaryTxId, verified.id);
  assert.equal(ledgerEntry.externalReference, "PAYPAL-AU-991042");
  assert.equal(ledgerEntry.deltaCents, 8000);

  const nilinaSummary = getUserCreditSummary(db, nilina);
  assert.equal(nilinaSummary.balanceCents, 8000);
  assert.equal(nilinaSummary.monetaryEarnedCents, 8000);
  assert.equal(formatCreditsLabel(nilinaSummary.balanceCents), "80 University credits");

  // Re-confirming an already verified tx fails with 409
  assert.throws(
    () => confirmMonetaryTransaction(db, { txId: tx.id, actorEmail: student }),
    (err) => err instanceof CreditError && err.status === 409,
  );

  // Verified transaction cannot be cancelled
  assert.throws(
    () =>
      disputeOrCancelMonetaryTransaction(db, {
        txId: tx.id,
        actorEmail: nilina,
        action: "cancel",
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );
});

test("buyer-initiated non-AUD monetary payment converts via FX rate to AUD and can be disputed before verification", () => {
  const db = freshDb();
  const { nilina, outsider, admin, uni, course } = setupNilinaScenario(db);

  // Admin updates USD -> AUD FX rate to 1.50
  upsertFxRate(db, { adminEmail: admin, currency: "USD", rateToAud: 1.5 });
  const rates = getEffectiveFxRates(db);
  assert.equal(rates.USD.rateToAud, 1.5);
  assert.equal(rates.AUD.rateToAud, 1);

  // AUD rate cannot be changed from 1
  assert.throws(
    () => upsertFxRate(db, { adminEmail: admin, currency: "AUD", rateToAud: 2 }),
    (err) => err instanceof CreditError && err.status === 400,
  );

  // Buyer initiates US$50 payment via Stripe -> AU$75.00 = 75 University credits
  const tx = recordMonetaryTransaction(db, {
    actorEmail: outsider,
    universityId: uni.id,
    courseId: course.id,
    provider: "stripe",
    externalReference: "pi_3Qx891234",
    currency: "USD",
    amountCents: 5000,
  });
  assert.equal(tx.status, "pending-seller");
  assert.equal(tx.fxRateToAud, 1.5);
  assert.equal(tx.audCents, 7500);
  assert.equal(tx.platformSharePercent, 20);
  assert.equal(tx.platformShareCents, 1500);
  assert.equal(tx.creditsCents, 6000);

  // Seller confirms and enrols buyer in course
  const { transaction } = confirmMonetaryTransaction(db, {
    txId: tx.id,
    actorEmail: nilina,
    enrolBuyerInCourse: true,
  });
  assert.equal(transaction.status, "verified");
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 6000);
  assert.ok(course.learners.includes(outsider));

  // Disputed transaction blocks verification and mints no credits
  const badTx = recordMonetaryTransaction(db, {
    actorEmail: outsider,
    universityId: uni.id,
    provider: "bank-transfer",
    externalReference: "BANK-FAKE-01",
    currency: "AUD",
    amountCents: 20000,
  });
  const disputed = disputeOrCancelMonetaryTransaction(db, {
    txId: badTx.id,
    actorEmail: nilina,
    action: "dispute",
    reason: "Funds never arrived in university bank account",
  });
  assert.equal(disputed.status, "disputed");
  assert.throws(
    () => confirmMonetaryTransaction(db, { txId: badTx.id, actorEmail: nilina }),
    (err) => err instanceof CreditError && err.status === 400,
  );
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 6000);
});

test("platform owner can offer swaps, reserve/settle user requests, activate Publisher Pass, and run direct swaps", () => {
  const db = freshDb();
  const { nilina, student, admin, uni, course } = setupNilinaScenario(db);

  // Give Nilina 100 University credits via verified payment (AU$125 * 80% = 100 credits after 20% platform share)
  const tx = recordMonetaryTransaction(db, {
    actorEmail: nilina,
    universityId: uni.id,
    courseId: course.id,
    buyerEmail: student,
    provider: "paypal",
    externalReference: "PP-100-SWAP",
    currency: "AUD",
    amountCents: 12500,
  });
  confirmMonetaryTransaction(db, { txId: tx.id, actorEmail: student });
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 10000);

  // Admin publishes a variable hard-cash swap offer (min 20 credits) and a fixed Publisher Pass swap (15 credits)
  const cashOffer = createSwapOffer(db, {
    adminEmail: admin,
    title: "Hard cash payout (AUD)",
    description: "Swap credits 1:1 for AU$ via bank transfer or PayPal.",
    category: "cash",
    creditsRequiredCents: 2000,
    variableAmount: true,
    payoutDescription: "AU$1.00 per University credit",
  });
  const passOffer = createSwapOffer(db, {
    adminEmail: admin,
    title: "Monthly Publisher Pass via Credits",
    description: "Redeem 15 University credits for a Publisher Pass.",
    category: "publisher-pass",
    creditsRequiredCents: 1500,
    variableAmount: false,
  });

  // Nilina requests swapping 60 credits for cash
  const cashReq = requestCreditSwap(db, {
    userEmail: nilina,
    offerId: cashOffer.id,
    creditsCents: 6000,
    payoutDetails: "PayID nilina@hope.edu",
  });
  assert.equal(cashReq.status, "requested");

  // 60 credits are reserved, leaving 40 available -> trying to request another 50 fails
  const midSummary = getUserCreditSummary(db, nilina);
  assert.equal(midSummary.balanceCents, 10000);
  assert.equal(midSummary.reservedCents, 6000);
  assert.equal(midSummary.availableCents, 4000);

  assert.throws(
    () =>
      requestCreditSwap(db, {
        userEmail: nilina,
        offerId: cashOffer.id,
        creditsCents: 5000,
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );

  // Nilina can also request the 15-credit Publisher Pass swap (40 >= 15)
  const passReq = requestCreditSwap(db, {
    userEmail: nilina,
    offerId: passOffer.id,
  });
  assert.equal(getUserCreditSummary(db, nilina).availableCents, 2500);

  // User cancels and re-requests? Let's test admin settling cashReq and passReq, and rejecting another
  const { ledgerEntry: cashLedger } = settleCreditSwapRequest(db, {
    swapId: cashReq.id,
    adminEmail: admin,
    settlementReference: "PAYID-2026-881",
    adminNote: "Transferred AU$60.00",
  });
  assert.equal(cashLedger.deltaCents, -6000);
  assert.equal(cashLedger.externalReference, "PAYID-2026-881");

  // Settling publisher-pass swap activates Nilina's Publisher Pass
  assert.equal(db.accounts[nilina].publishingPaid, false);
  settleCreditSwapRequest(db, {
    swapId: passReq.id,
    adminEmail: admin,
    settlementReference: "PASS-SWAP-01",
  });
  assert.equal(db.accounts[nilina].publishingPaid, true);
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 2500);

  // Direct admin swap for remaining 10 credits for a service
  executeDirectAdminSwap(db, {
    adminEmail: admin,
    userEmail: nilina,
    creditsCents: 1000,
    category: "service",
    offerTitle: "Custom domain setup service",
    settlementReference: "SVC-101",
  });
  assert.equal(getUserCreditSummary(db, nilina).balanceCents, 1500);
  assert.equal(getUserCreditSummary(db, nilina).swappedCents, 8500);

  // Pausing an offer blocks new requests, and rejecting/cancelling releases reserved credits
  const reqToCancel = requestCreditSwap(db, {
    userEmail: nilina,
    offerId: passOffer.id,
  });
  assert.equal(getUserCreditSummary(db, nilina).availableCents, 0);
  cancelCreditSwapRequest(db, { swapId: reqToCancel.id, actorEmail: nilina });
  assert.equal(getUserCreditSummary(db, nilina).availableCents, 1500);

  const reqToReject = requestCreditSwap(db, {
    userEmail: nilina,
    offerId: passOffer.id,
  });
  rejectCreditSwapRequest(db, {
    swapId: reqToReject.id,
    adminEmail: admin,
    adminNote: "Already active",
  });
  assert.equal(getUserCreditSummary(db, nilina).availableCents, 1500);

  updateSwapOffer(db, { offerId: cashOffer.id, active: false });
  assert.throws(
    () =>
      requestCreditSwap(db, {
        userEmail: nilina,
        offerId: cashOffer.id,
        creditsCents: 2000,
      }),
    (err) => err instanceof CreditError && err.status === 404,
  );

  // Ledger has 1 monetary + 3 settled swaps = 4 entries
  assert.equal(listLedgerForUser(db, nilina).length, 4);
});

test("children's / university-managed student credit balances stay private on public views", () => {
  const db = freshDb();
  const { nilina, uni } = setupNilinaScenario(db);

  const student = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Junior Scholar",
    pin: "123456",
    consentConfirmed: true,
    createdBy: nilina,
  });
  const childEmail = studentIdentifier(student);

  // University grants 1 engagement credit to the child account
  grantEngagementCredit(db, {
    actorEmail: nilina,
    universityId: uni.id,
    recipientEmail: childEmail,
    engagementKind: "lesson",
    engagementRefId: "lesson-1",
  });

  // Inside their own session, they see 1 University credit
  assert.equal(getUserCreditSummary(db, childEmail).balanceCents, 100);
  // Publicly, child account balances are hidden (null)
  assert.equal(getPublicUserCreditBalanceCents(db, childEmail), null);
  // Adult account balances remain publicly visible
  assert.equal(getPublicUserCreditBalanceCents(db, nilina), 0);

  // Formatting helpers sanity check
  assert.equal(formatCreditNumber(100), "1");
  assert.equal(formatCreditNumber(1250), "12.50");
  assert.equal(formatCreditsLabel(100), "1 University credit");
  assert.equal(formatMoneyFromCents(10000, "AUD"), "AU$100.00");
});

test("system settings configure platform share percentage for user-paid content", () => {
  const db = freshDb();
  const { nilina, student, admin, uni, course } = setupNilinaScenario(db);

  assert.equal(getSystemSettings(db).platformSharePercent, 20);

  assert.throws(
    () =>
      updateSystemSettings(db, {
        adminEmail: admin,
        platformSharePercent: -5,
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );
  assert.throws(
    () =>
      updateSystemSettings(db, {
        adminEmail: admin,
        platformSharePercent: 101,
      }),
    (err) => err instanceof CreditError && err.status === 400,
  );

  const updated = updateSystemSettings(db, {
    adminEmail: admin,
    platformSharePercent: 15,
  });
  assert.equal(updated.platformSharePercent, 15);
  assert.equal(getSystemSettings(db).platformSharePercent, 15);

  const tx = recordMonetaryTransaction(db, {
    actorEmail: nilina,
    universityId: uni.id,
    courseId: course.id,
    buyerEmail: student,
    provider: "paypal",
    externalReference: "PP-CUSTOM-SHARE",
    currency: "AUD",
    amountCents: 10000,
  });
  assert.equal(tx.platformSharePercent, 15);
  assert.equal(tx.platformShareCents, 1500);
  assert.equal(tx.creditsCents, 8500);
});
