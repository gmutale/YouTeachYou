import crypto from "node:crypto";
import {
  createStripeCheckoutSession,
  getPassPlanPrice,
  isManualPassPaymentMethod,
  isStripeConfigured,
  normalizeAnyPassKind,
  PASS_PRICE_CONFIG,
  PaymentConfigError,
  verifyStripeCheckoutSession,
} from "./payments.ts";
import type {
  AnyPassKind,
  Database,
  ManualPassPaymentMethod,
  ManualPassPaymentRequest,
  PaidPassPlan,
  PaymentMethod,
} from "./types.ts";
import {
  canBuyUniversityPass,
  getUniversityPassStatus,
  grantPass,
  grantUniversityPass,
  isStudentPinIdentifier,
  type UniversityPassStatus,
} from "./vetting.ts";

export class CheckoutFlowError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "CHECKOUT_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type CheckoutStartResult =
  | {
      mode: "stripe";
      pass: AnyPassKind;
      plan: PaidPassPlan;
      universityId?: string;
      url: string;
      sessionId: string;
    }
  | {
      mode: "sandbox";
      pass: AnyPassKind;
      plan: PaidPassPlan;
      universityId?: string;
      expiresAt: string | null;
      sandbox: boolean;
      brandingPass?: UniversityPassStatus;
    };

export async function startPassCheckout(
  db: Database,
  params: {
    buyerEmail: string;
    buyerName?: string;
    buyerIsAdmin?: boolean;
    buyerIsStudentPin?: boolean;
    pass?: unknown;
    plan?: PaidPassPlan;
    method?: PaymentMethod;
    universityId?: string;
    origin: string;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<CheckoutStartResult> {
  const email = (params.buyerEmail ?? "").trim().toLowerCase();
  if (!email) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.buyerIsStudentPin || isStudentPinIdentifier(email)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts are free for learning and cannot buy passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass =
    params.pass !== undefined
      ? normalizeAnyPassKind(params.pass)
      : ("publishing" as AnyPassKind);
  if (!pass) {
    throw new CheckoutFlowError("Unknown pass type.", 400, "INVALID_PASS_KIND");
  }

  const plan: PaidPassPlan = params.plan === "annual" ? "annual" : "monthly";
  const method: PaymentMethod = params.method ?? "card";
  const env = params.env ?? process.env;

  const chosenPrice = getPassPlanPrice(pass, plan, env);
  if (!chosenPrice) {
    throw new CheckoutFlowError(
      `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
      400,
      "PASS_PRICE_NOT_SET",
    );
  }

  let universityId: string | undefined;
  let universityName: string | undefined;
  if (pass === "branding") {
    universityId = params.universityId?.trim() || undefined;
    if (!universityId) {
      throw new CheckoutFlowError(
        "Choose a university for this Branding Pass.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, universityId, email, {
      isAdmin: params.buyerIsAdmin,
    });
    if (!authz.allowed || !authz.university) {
      throw new CheckoutFlowError(
        authz.error || "Not authorised to buy a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    universityName = authz.university.name;
  }

  if (method === "credits") {
    throw new CheckoutFlowError(
      "To pay with University Credits, request a credit swap on /credits.",
      400,
      "USE_CREDITS_SWAP",
    );
  }
  if (
    method === "bank-transfer" ||
    method === "mobile-money" ||
    (method === "paypal" && isStripeConfigured(env))
  ) {
    throw new CheckoutFlowError(
      "Submit your payment reference using the manual payment form so an administrator can verify and activate your pass.",
      400,
      "MANUAL_PAYMENT_REQUIRED",
    );
  }

  if (
    isStripeConfigured(env) &&
    (method === "card" || method === "apple-pay" || method === "google-pay")
  ) {
    try {
      const session = await createStripeCheckoutSession({
        email,
        plan,
        pass,
        universityId,
        universityName,
        origin: params.origin,
        env,
        fetchImpl: params.fetchImpl,
      });
      return {
        mode: "stripe",
        pass,
        plan,
        ...(universityId ? { universityId } : {}),
        url: session.url,
        sessionId: session.id,
      };
    } catch (err) {
      if (err instanceof PaymentConfigError) {
        throw new CheckoutFlowError(err.message, err.status, err.code);
      }
      throw new CheckoutFlowError(
        err instanceof Error ? err.message : "Could not start checkout.",
        502,
        "STRIPE_ERROR",
      );
    }
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const ref = `sandbox-${pass}-${nowMs}`;

  if (pass === "branding" && universityId) {
    const passRecord = grantUniversityPass(db, universityId, {
      kind: "branding",
      plan,
      boughtBy: email,
      paymentMethod: method,
      paymentRef: ref,
      now: nowMs,
    });
    return {
      mode: "sandbox",
      pass,
      plan,
      universityId,
      expiresAt: passRecord.expiresAt ?? null,
      sandbox: !isStripeConfigured(env),
      brandingPass: getUniversityPassStatus(db, universityId, "branding", nowMs),
    };
  }

  const passRecord = grantPass(db, email, {
    kind: pass as Exclude<AnyPassKind, "branding">,
    plan,
    name: params.buyerName,
    paymentMethod: method,
    paymentRef: ref,
    now: nowMs,
  });

  return {
    mode: "sandbox",
    pass,
    plan,
    expiresAt: passRecord.expiresAt ?? null,
    sandbox: !isStripeConfigured(env),
  };
}

export interface CheckoutConfirmResult {
  paid: true;
  pass: AnyPassKind;
  plan: PaidPassPlan;
  email: string;
  universityId?: string;
  expiresAt: string | null;
  brandingPass?: UniversityPassStatus;
}

export async function confirmPassCheckout(
  db: Database,
  params: {
    sessionId: string;
    actorEmail: string;
    actorName?: string;
    actorIsAdmin?: boolean;
    actorIsStudentPin?: boolean;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    now?: Date | number;
  },
): Promise<CheckoutConfirmResult> {
  const actor = (params.actorEmail ?? "").trim().toLowerCase();
  if (!actor) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.actorIsStudentPin || isStudentPinIdentifier(actor)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts cannot hold passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }
  if (!params.sessionId?.trim()) {
    throw new CheckoutFlowError("sessionId is required.", 400, "MISSING_SESSION_ID");
  }

  const verification = await verifyStripeCheckoutSession(params.sessionId.trim(), {
    env: params.env,
    fetchImpl: params.fetchImpl,
  });
  if (!verification.paid) {
    throw new CheckoutFlowError("Payment not completed.", 402, "PAYMENT_INCOMPLETE");
  }

  const targetEmail = (verification.email || actor).trim().toLowerCase();
  if (isStudentPinIdentifier(targetEmail)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts cannot hold passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass: AnyPassKind = verification.pass ?? "publishing";
  const plan: PaidPassPlan =
    verification.plan === "annual" ? "annual" : "monthly";
  const now = params.now ?? Date.now();

  if (pass === "branding") {
    const universityId = verification.universityId?.trim();
    if (!universityId) {
      throw new CheckoutFlowError(
        "Checkout session is missing the target university ID.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    if (!params.actorIsAdmin && targetEmail !== actor) {
      throw new CheckoutFlowError(
        "Sign in with the same account that started this checkout.",
        403,
        "BUYER_MISMATCH",
      );
    }
    // Check buyer authorization AGAIN on confirmation (owner or eligible collaborator)
    const authz = canBuyUniversityPass(db, universityId, targetEmail, {
      isAdmin: params.actorIsAdmin,
    });
    if (!authz.allowed) {
      throw new CheckoutFlowError(
        authz.error ||
          "Buyer is no longer authorised to activate a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    const passRecord = grantUniversityPass(db, universityId, {
      kind: "branding",
      plan,
      boughtBy: targetEmail,
      paymentMethod: "card",
      paymentRef: params.sessionId.trim(),
      now,
    });
    return {
      paid: true,
      pass,
      plan,
      email: targetEmail,
      universityId,
      expiresAt: passRecord.expiresAt ?? null,
      brandingPass: getUniversityPassStatus(db, universityId, "branding", now),
    };
  }

  const passRecord = grantPass(db, targetEmail, {
    kind: pass,
    plan,
    name: params.actorName,
    paymentMethod: "card",
    paymentRef: params.sessionId.trim(),
    now,
  });
  return {
    paid: true,
    pass,
    plan,
    email: targetEmail,
    expiresAt: passRecord.expiresAt ?? null,
  };
}

export function listManualPassPaymentRequests(
  db: Database,
  options?: { buyerEmail?: string },
): ManualPassPaymentRequest[] {
  const list = [...(db.passPaymentRequests ?? [])];
  const filtered = options?.buyerEmail
    ? list.filter(
        (r) =>
          r.buyerEmail.toLowerCase() ===
          options.buyerEmail!.trim().toLowerCase(),
      )
    : list;
  return filtered.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export function submitManualPassPaymentRequest(
  db: Database,
  params: {
    buyerEmail: string;
    buyerName?: string;
    buyerIsAdmin?: boolean;
    buyerIsStudentPin?: boolean;
    pass?: unknown;
    plan?: PaidPassPlan;
    method?: unknown;
    universityId?: string;
    reference?: string;
    payerNote?: string;
    env?: Record<string, string | undefined>;
    now?: Date | number;
  },
): ManualPassPaymentRequest {
  const email = (params.buyerEmail ?? "").trim().toLowerCase();
  if (!email) {
    throw new CheckoutFlowError("Sign in first.", 401, "UNAUTHORIZED");
  }
  if (params.buyerIsStudentPin || isStudentPinIdentifier(email)) {
    throw new CheckoutFlowError(
      "Student ID and PIN accounts are free for learning and cannot buy passes.",
      403,
      "STUDENT_ACCOUNT_FORBIDDEN",
    );
  }

  const pass = normalizeAnyPassKind(params.pass ?? "publishing");
  if (!pass) {
    throw new CheckoutFlowError("Unknown pass type.", 400, "INVALID_PASS_KIND");
  }

  if (!isManualPassPaymentMethod(params.method)) {
    throw new CheckoutFlowError(
      "Choose PayPal, Bank Transfer / Wise, or Mobile Money for reference-based payments.",
      400,
      "INVALID_PAYMENT_METHOD",
    );
  }
  const method: ManualPassPaymentMethod = params.method;

  const plan: PaidPassPlan = params.plan === "annual" ? "annual" : "monthly";
  const env = params.env ?? process.env;
  const chosenPrice = getPassPlanPrice(pass, plan, env);
  if (!chosenPrice) {
    throw new CheckoutFlowError(
      `Pricing for ${PASS_PRICE_CONFIG[pass].name} (${plan}) is not set yet.`,
      400,
      "PASS_PRICE_NOT_SET",
    );
  }

  const reference = (params.reference ?? "").trim().replace(/\s+/g, " ");
  if (reference.length < 4 || reference.length > 120) {
    throw new CheckoutFlowError(
      "Enter the payment transaction or receipt reference (4 to 120 characters).",
      400,
      "INVALID_REFERENCE",
    );
  }
  const payerNote = (params.payerNote ?? "").trim().slice(0, 300) || undefined;

  let universityId: string | undefined;
  let universityName: string | undefined;
  if (pass === "branding") {
    universityId = params.universityId?.trim() || undefined;
    if (!universityId) {
      throw new CheckoutFlowError(
        "Choose a university for this Branding Pass.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, universityId, email, {
      isAdmin: params.buyerIsAdmin,
    });
    if (!authz.allowed || !authz.university) {
      throw new CheckoutFlowError(
        authz.error ||
          "Not authorised to buy a Branding Pass for this university.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    universityName = authz.university.name;
  }

  db.passPaymentRequests ??= [];
  const normRef = reference.toLowerCase();
  const duplicate = db.passPaymentRequests.find(
    (r) =>
      r.method === method &&
      r.reference.toLowerCase() === normRef &&
      r.status !== "rejected",
  );
  if (duplicate) {
    throw new CheckoutFlowError(
      "That payment reference has already been submitted.",
      409,
      "DUPLICATE_REFERENCE",
    );
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const req: ManualPassPaymentRequest = {
    id: `mpr-${crypto.randomUUID().slice(0, 12)}`,
    buyerEmail: email,
    buyerName: (params.buyerName || email.split("@")[0]).trim(),
    pass,
    plan,
    ...(universityId ? { universityId, universityName } : {}),
    method,
    amountCents: chosenPrice.cents,
    reference,
    ...(payerNote ? { payerNote } : {}),
    status: "pending",
    submittedAt: new Date(nowMs).toISOString(),
  };
  db.passPaymentRequests.push(req);
  return req;
}

export function reviewManualPassPaymentRequest(
  db: Database,
  params: {
    requestId: string;
    decision: "approve" | "reject";
    adminEmail: string;
    reviewNote?: string;
    now?: Date | number;
  },
): {
  request: ManualPassPaymentRequest;
  expiresAt?: string | null;
} {
  const admin = (params.adminEmail ?? "").trim().toLowerCase();
  if (!admin) {
    throw new CheckoutFlowError("Admin sign-in required.", 401, "UNAUTHORIZED");
  }
  const list = db.passPaymentRequests ?? [];
  const req = list.find((r) => r.id === params.requestId);
  if (!req) {
    throw new CheckoutFlowError("Payment request not found.", 404, "NOT_FOUND");
  }
  if (req.status !== "pending") {
    throw new CheckoutFlowError(
      `This payment request was already ${req.status}.`,
      409,
      "ALREADY_REVIEWED",
    );
  }

  const nowMs =
    typeof params.now === "number"
      ? params.now
      : params.now instanceof Date
        ? params.now.getTime()
        : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const reviewNote = (params.reviewNote ?? "").trim().slice(0, 300) || undefined;

  if (params.decision === "reject") {
    req.status = "rejected";
    req.reviewedAt = nowIso;
    req.reviewedBy = admin;
    if (reviewNote) req.reviewNote = reviewNote;
    return { request: req };
  }

  const paymentRef = `manual:${req.method}:${req.reference}`;
  let expiresAt: string | null = null;

  if (req.pass === "branding") {
    if (!req.universityId) {
      throw new CheckoutFlowError(
        "Branding Pass payment request is missing its university.",
        400,
        "UNIVERSITY_ID_REQUIRED",
      );
    }
    const authz = canBuyUniversityPass(db, req.universityId, req.buyerEmail, {
      isAdmin: false,
    });
    if (!authz.allowed) {
      throw new CheckoutFlowError(
        authz.error ||
          "Buyer is no longer authorised for this university's Branding Pass.",
        authz.status,
        authz.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      );
    }
    const rec = grantUniversityPass(db, req.universityId, {
      kind: "branding",
      plan: req.plan,
      boughtBy: req.buyerEmail,
      paymentMethod: req.method,
      paymentRef,
      now: nowMs,
    });
    expiresAt = rec.expiresAt ?? null;
  } else {
    const rec = grantPass(db, req.buyerEmail, {
      kind: req.pass,
      plan: req.plan,
      name: req.buyerName,
      paymentMethod: req.method,
      paymentRef,
      now: nowMs,
    });
    expiresAt = rec.expiresAt ?? null;
  }

  req.status = "approved";
  req.reviewedAt = nowIso;
  req.reviewedBy = admin;
  if (reviewNote) req.reviewNote = reviewNote;
  return { request: req, expiresAt };
}
