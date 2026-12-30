import {
  createStripeCheckoutSession,
  getPassPlanPrice,
  isStripeConfigured,
  normalizeAnyPassKind,
  PASS_PRICE_CONFIG,
  PaymentConfigError,
  verifyStripeCheckoutSession,
} from "./payments.ts";
import type {
  AnyPassKind,
  Database,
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
