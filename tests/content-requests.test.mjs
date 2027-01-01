import test from "node:test";
import assert from "node:assert/strict";
import {
  awardContentCreationRequest,
  cancelContentCreationRequest,
  confirmContentRequestPayment,
  ContentRequestError,
  createContentCreationRequest,
  fulfillContentCreationRequest,
  listContentCreationRequests,
  MIN_CONTENT_REQUEST_AUD_CENTS,
  scoreContentRequestProposal,
  submitContentRequestProposal,
} from "../src/lib/contentRequests.ts";
import { getUserCreditSummary, updateSystemSettings } from "../src/lib/credits.ts";
import { canAccessUpload, validateUploadRequest } from "../src/lib/uploads.ts";

function makeDb() {
  return {
    universities: [],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {
      "sponsor@example.org": {
        email: "sponsor@example.org",
        name: "Sponsor User",
        status: "approved",
        requestedAt: "2027-01-01T00:00:00.000Z",
      },
      "creator@example.org": {
        email: "creator@example.org",
        name: "Creator User",
        status: "approved",
        requestedAt: "2027-01-01T00:00:00.000Z",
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
    uploads: {
      "outline.pdf": {
        filename: "outline.pdf",
        ownerEmail: "sponsor@example.org",
        scope: "content-request",
        mimeType: "application/pdf",
        size: 2048,
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    },
    emailUpgrades: {},
    creditLedger: [],
    contentCreationRequests: [],
    systemSettings: { platformSharePercent: 20 },
  };
}

test("content creation requests enforce AU$50 minimum, allow only course or lecture, support attachments, and pay AU$40 to creator / AU$10 to platform", () => {
  assert.equal(MIN_CONTENT_REQUEST_AUD_CENTS, 5000);
  const db = makeDb();

  // Signed-in user can upload content-request attachment
  const uploadCheck = validateUploadRequest(db, {
    uploaderEmail: "sponsor@example.org",
    rawScope: "content-request",
    mimeType: "application/pdf",
  });
  assert.equal(uploadCheck.ok, true);

  // Cannot sponsor a university
  assert.throws(
    () =>
      createContentCreationRequest(db, {
        sponsorEmail: "sponsor@example.org",
        targetType: "university",
        title: "Sponsor a whole university",
        amountAudCents: 5000,
      }),
    (err) => err instanceof ContentRequestError && err.status === 400,
  );

  // Below AU$50 minimum is rejected
  assert.throws(
    () =>
      createContentCreationRequest(db, {
        sponsorEmail: "sponsor@example.org",
        targetType: "course",
        title: "Too cheap course",
        amountAudCents: 4999,
      }),
    (err) => err instanceof ContentRequestError && err.status === 400,
  );

  // Create AU$50 course request with attachment -> AU$10 platform share, AU$40 creator payout
  const req = createContentCreationRequest(db, {
    sponsorEmail: "sponsor@example.org",
    targetType: "course",
    title: "Small Shop Bookkeeping Basics",
    description: "Cover cash flow and reconciliation.",
    attachments: [{ filename: "outline.pdf", originalName: "outline.pdf" }],
    amountAudCents: 5000,
    paymentProvider: "manual",
    paymentReference: "PAYID-50",
  });
  assert.equal(req.status, "pending-payment");
  assert.equal(req.amountAudCents, 5000);
  assert.equal(req.platformShareCents, 1000);
  assert.equal(req.creatorPayoutCents, 4000);
  assert.equal(req.attachments.length, 1);

  // Admin confirms payment -> open
  confirmContentRequestPayment(db, {
    requestId: req.id,
    actorEmail: "admin@example.org",
    actorIsAdmin: true,
  });
  assert.equal(req.status, "open");

  // Creators (signed in) can access the request attachment
  assert.equal(
    canAccessUpload(db, db.uploads["outline.pdf"], "creator@example.org", false),
    true,
  );
  assert.equal(canAccessUpload(db, db.uploads["outline.pdf"], "", false), false);

  // Cannot fulfill an un-awarded open request as a regular creator
  assert.throws(
    () =>
      fulfillContentCreationRequest(db, {
        requestId: req.id,
        actorEmail: "creator@example.org",
        fulfilledUrl: "/university?id=uni-1&course=c-1",
      }),
    (err) => err instanceof ContentRequestError && err.status === 409,
  );

  // Any signed-in non-sponsor user can submit a text-only proposal
  const proposal = submitContentRequestProposal(db, {
    requestId: req.id,
    applicantEmail: "creator@example.org",
    pitch: "I have 10 years of small-shop bookkeeping experience and an existing syllabus.",
  });
  assert.equal(proposal.status, "submitted");

  // Non-admin cannot score or award
  assert.throws(
    () =>
      scoreContentRequestProposal(db, {
        requestId: req.id,
        proposalId: proposal.id,
        adminEmail: "creator@example.org",
        actorIsAdmin: false,
        score: 95,
        privateNote: "Self score",
      }),
    (err) => err instanceof ContentRequestError && err.status === 403,
  );

  // Configure minimum 2 admin scores in system settings
  updateSystemSettings(db, {
    adminEmail: "admin1@example.org",
    minAdminScoresForContentRequest: 2,
  });

  // First admin scores and leaves private note
  scoreContentRequestProposal(db, {
    requestId: req.id,
    proposalId: proposal.id,
    adminEmail: "admin1@example.org",
    actorIsAdmin: true,
    score: 90,
    privateNote: "Strong practical background.",
  });

  // Awarding with only 1 score fails when min is 2
  assert.throws(
    () =>
      awardContentCreationRequest(db, {
        requestId: req.id,
        proposalId: proposal.id,
        adminEmail: "admin1@example.org",
        actorIsAdmin: true,
      }),
    (err) => err instanceof ContentRequestError && err.status === 400,
  );

  // Second admin scores and leaves private note
  scoreContentRequestProposal(db, {
    requestId: req.id,
    proposalId: proposal.id,
    adminEmail: "admin2@example.org",
    actorIsAdmin: true,
    score: 85,
    privateNote: "Good teaching outline.",
  });

  // Non-admins never see private admin notes or scores
  const creatorView = listContentCreationRequests(db, "creator@example.org", false);
  assert.equal(creatorView[0].proposals[0].adminReviews.length, 0);
  const adminView = listContentCreationRequests(db, "admin1@example.org", true);
  assert.equal(adminView[0].proposals[0].adminReviews.length, 2);

  // Admin awards the work once min scores are met
  awardContentCreationRequest(db, {
    requestId: req.id,
    proposalId: proposal.id,
    adminEmail: "admin1@example.org",
    actorIsAdmin: true,
  });
  assert.equal(req.status, "claimed");
  assert.equal(req.claimedByEmail, "creator@example.org");
  assert.equal(proposal.status, "awarded");

  // Awarded creator fulfills -> AU$40 (4000 cents) credited to creator
  const { ledgerEntry } = fulfillContentCreationRequest(db, {
    requestId: req.id,
    actorEmail: "creator@example.org",
    fulfilledUrl: "/university?id=uni-1&course=c-1",
    fulfilledNote: "Published course",
  });
  assert.equal(req.status, "fulfilled");
  assert.equal(ledgerEntry.deltaCents, 4000);
  assert.equal(getUserCreditSummary(db, "creator@example.org").balanceCents, 4000);
});

test("content creation request paid with credits deducts balance, respects custom platform share, and refunds on cancel", () => {
  const db = makeDb();
  updateSystemSettings(db, {
    adminEmail: "admin@example.org",
    platformSharePercent: 10,
  });
  db.creditLedger.push({
    id: "crd-seed",
    userEmail: "sponsor@example.org",
    kind: "monetary",
    deltaCents: 6000,
    createdBy: "admin@example.org",
    createdAt: "2027-01-01T00:00:00.000Z",
  });

  const req = createContentCreationRequest(db, {
    sponsorEmail: "sponsor@example.org",
    targetType: "lecture",
    title: "Inventory Valuation Lecture",
    amountAudCents: 5000,
    paymentProvider: "credits",
  });
  assert.equal(req.status, "open");
  assert.equal(req.platformShareCents, 500);
  assert.equal(req.creatorPayoutCents, 4500);
  assert.equal(getUserCreditSummary(db, "sponsor@example.org").balanceCents, 1000);

  cancelContentCreationRequest(db, {
    requestId: req.id,
    actorEmail: "sponsor@example.org",
  });
  assert.equal(req.status, "cancelled");
  assert.equal(getUserCreditSummary(db, "sponsor@example.org").balanceCents, 6000);
});
