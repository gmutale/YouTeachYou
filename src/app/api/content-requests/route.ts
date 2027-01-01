import { NextResponse } from "next/server";
import {
  awardContentCreationRequest,
  cancelContentCreationRequest,
  claimContentCreationRequest,
  confirmContentRequestPayment,
  ContentRequestError,
  createContentCreationRequest,
  fulfillContentCreationRequest,
  listContentCreationRequests,
  scoreContentRequestProposal,
  submitContentRequestProposal,
} from "@/lib/contentRequests";
import { CreditError, getSystemSettings, getUserCreditSummary } from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  return NextResponse.json({
    requests: listContentCreationRequests(db, user.email, user.isAdmin),
    systemSettings: getSystemSettings(db),
    creditBalanceCents: getUserCreditSummary(db, user.email).availableCents,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const db = readDb();
  try {
    const amountAudCents =
      body.amountAudCents !== undefined
        ? Number(body.amountAudCents)
        : body.amountAudDollars !== undefined
          ? Math.round(Number(body.amountAudDollars) * 100)
          : undefined;

    const request = createContentCreationRequest(db, {
      sponsorEmail: user.email,
      sponsorName: user.name,
      targetType: String(body.targetType ?? ""),
      title: String(body.title ?? ""),
      description:
        typeof body.description === "string" ? body.description : undefined,
      attachments: Array.isArray(body.attachments)
        ? (body.attachments as Array<{
            filename: string;
            originalName?: string;
          }>)
        : [],
      amountAudCents,
      paymentProvider:
        body.paymentProvider === "credits" ||
        body.paymentProvider === "stripe" ||
        body.paymentProvider === "manual"
          ? body.paymentProvider
          : "manual",
      paymentReference:
        typeof body.paymentReference === "string"
          ? body.paymentReference
          : undefined,
    });

    // If Stripe is configured and user selected Stripe, create a checkout session
    if (request.paymentProvider === "stripe") {
      const secret = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secret) {
        return NextResponse.json(
          {
            error:
              "Stripe checkout is not configured. Pay with University credits or manual payment reference.",
          },
          { status: 400 },
        );
      }
      const origin =
        process.env.AUTH_URL ||
        new URL(req.url).origin ||
        "https://youteachyou.com";
      const formBody = new URLSearchParams({
        mode: "payment",
        "line_items[0][price_data][currency]": "aud",
        "line_items[0][price_data][unit_amount]": String(
          request.amountAudCents,
        ),
        "line_items[0][price_data][product_data][name]": `Content Creation Request: ${request.title}`,
        "line_items[0][quantity]": "1",
        "metadata[contentRequestId]": request.id,
        "metadata[sponsorEmail]": user.email,
        success_url: `${origin}/sponsor?request=${encodeURIComponent(request.id)}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/sponsor?cancelled=1`,
      });
      const stripeRes = await fetch(
        "https://api.stripe.com/v1/checkout/sessions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: formBody.toString(),
        },
      );
      const stripeData = (await stripeRes.json().catch(() => ({}))) as {
        id?: string;
        url?: string;
        error?: { message?: string };
      };
      if (!stripeRes.ok || !stripeData.url || !stripeData.id) {
        return NextResponse.json(
          {
            error:
              stripeData.error?.message ||
              "Could not start Stripe Checkout session.",
          },
          { status: 502 },
        );
      }
      request.stripeSessionId = stripeData.id;
      writeDb(db);
      return NextResponse.json(
        { request, checkoutUrl: stripeData.url, sessionId: stripeData.id },
        { status: 201 },
      );
    }

    writeDb(db);
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    if (err instanceof ContentRequestError || err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "";
  const requestId = typeof body.requestId === "string" ? body.requestId : "";
  if (!requestId) {
    return NextResponse.json(
      { error: "requestId is required." },
      { status: 400 },
    );
  }

  const db = readDb();
  try {
    if (action === "confirmPayment") {
      const stripeSessionId =
        typeof body.stripeSessionId === "string" ? body.stripeSessionId : "";
      if (stripeSessionId) {
        const secret = process.env.STRIPE_SECRET_KEY?.trim();
        if (!secret) {
          return NextResponse.json(
            { error: "Stripe is not configured." },
            { status: 400 },
          );
        }
        const stripeRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(stripeSessionId)}`,
          {
            headers: { Authorization: `Bearer ${secret}` },
          },
        );
        const session = (await stripeRes.json().catch(() => ({}))) as {
          payment_status?: string;
          metadata?: { contentRequestId?: string };
        };
        if (
          !stripeRes.ok ||
          session.payment_status !== "paid" ||
          session.metadata?.contentRequestId !== requestId
        ) {
          return NextResponse.json(
            { error: "Stripe payment not confirmed for this request." },
            { status: 402 },
          );
        }
      }
      const request = confirmContentRequestPayment(db, {
        requestId,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
        stripeSessionId: stripeSessionId || undefined,
      });
      writeDb(db);
      return NextResponse.json({ request });
    }

    if (action === "submitProposal") {
      const proposal = submitContentRequestProposal(db, {
        requestId,
        applicantEmail: user.email,
        applicantName: user.name,
        pitch: String(body.pitch ?? ""),
      });
      writeDb(db);
      return NextResponse.json({ proposal });
    }

    if (action === "scoreProposal") {
      const proposal = scoreContentRequestProposal(db, {
        requestId,
        proposalId: String(body.proposalId ?? ""),
        adminEmail: user.email,
        adminName: user.name,
        actorIsAdmin: user.isAdmin,
        score: Number(body.score),
        privateNote:
          typeof body.privateNote === "string" ? body.privateNote : undefined,
      });
      writeDb(db);
      return NextResponse.json({ proposal });
    }

    if (action === "award") {
      const request = awardContentCreationRequest(db, {
        requestId,
        proposalId: String(body.proposalId ?? ""),
        adminEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ request });
    }

    if (action === "claim") {
      const request = claimContentCreationRequest(db, {
        requestId,
        creatorEmail: user.email,
        creatorName: user.name,
      });
      writeDb(db);
      return NextResponse.json({ request });
    }

    if (action === "fulfill") {
      const result = fulfillContentCreationRequest(db, {
        requestId,
        actorEmail: user.email,
        actorName: user.name,
        actorIsAdmin: user.isAdmin,
        fulfilledUrl: String(body.fulfilledUrl ?? ""),
        fulfilledNote:
          typeof body.fulfilledNote === "string"
            ? body.fulfilledNote
            : undefined,
      });
      writeDb(db);
      return NextResponse.json(result);
    }

    if (action === "cancel") {
      const request = cancelContentCreationRequest(db, {
        requestId,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ request });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    if (err instanceof ContentRequestError || err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
