import { NextResponse } from "next/server";
import {
  createSwapOffer,
  CreditError,
  executeDirectAdminSwap,
  getEffectiveFxRates,
  getSystemSettings,
  listAllUserCreditSummaries,
  rejectCreditSwapRequest,
  settleCreditSwapRequest,
  updateSwapOffer,
  updateSystemSettings,
  upsertFxRate,
} from "@/lib/credits";
import { normalizeAnyPassKind } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { CreditSwapCategory, PaidPassPlan } from "@/lib/types";

function parseCreditsCents(
  creditsCents: unknown,
  creditsAmount: unknown,
): number {
  if (creditsCents !== undefined && creditsCents !== "") {
    return Math.round(Number(creditsCents));
  }
  if (creditsAmount !== undefined && creditsAmount !== "") {
    return Math.round(Number(creditsAmount) * 100);
  }
  return NaN;
}

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const db = readDb();
  const userSummaries = listAllUserCreditSummaries(db);
  const fxRates = getEffectiveFxRates(db);
  const offers = [...(db.creditSwapOffers ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const swapRequests = [...(db.creditSwapRequests ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const monetaryTransactions = [...(db.monetaryTransactions ?? [])].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  );
  const recentLedger = [...(db.creditLedger ?? [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
  const systemSettings = getSystemSettings(db);

  return NextResponse.json({
    userSummaries,
    fxRates,
    offers,
    swapRequests,
    monetaryTransactions,
    recentLedger,
    systemSettings,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const action = typeof body?.action === "string" ? body.action : "";

  const db = readDb();
  try {
    if (action === "upsertFxRate") {
      const rate = upsertFxRate(db, {
        adminEmail: user.email,
        currency: String(body?.currency ?? ""),
        rateToAud: Number(body?.rateToAud),
      });
      writeDb(db);
      return NextResponse.json({ rate, fxRates: getEffectiveFxRates(db) });
    }

    if (action === "updateSystemSettings") {
      const systemSettings = updateSystemSettings(db, {
        adminEmail: user.email,
        platformSharePercent:
          body?.platformSharePercent !== undefined
            ? Number(body.platformSharePercent)
            : undefined,
        minAdminScoresForContentRequest:
          body?.minAdminScoresForContentRequest !== undefined
            ? Number(body.minAdminScoresForContentRequest)
            : undefined,
      });
      writeDb(db);
      return NextResponse.json({ systemSettings });
    }

    if (action === "createOffer") {
      const offer = createSwapOffer(db, {
        adminEmail: user.email,
        title: String(body?.title ?? ""),
        description: String(body?.description ?? ""),
        category: String(body?.category ?? "cash") as CreditSwapCategory,
        creditsRequiredCents: parseCreditsCents(
          body?.creditsRequiredCents,
          body?.creditsRequired,
        ),
        variableAmount: Boolean(body?.variableAmount),
        payoutDescription:
          typeof body?.payoutDescription === "string"
            ? body.payoutDescription
            : undefined,
        active: body?.active !== false,
      });
      writeDb(db);
      return NextResponse.json({ offer }, { status: 201 });
    }

    if (action === "updateOffer") {
      const offer = updateSwapOffer(db, {
        offerId: String(body?.offerId ?? ""),
        active:
          typeof body?.active === "boolean" ? body.active : undefined,
        title: typeof body?.title === "string" ? body.title : undefined,
        description:
          typeof body?.description === "string" ? body.description : undefined,
        creditsRequiredCents:
          body?.creditsRequiredCents !== undefined ||
          body?.creditsRequired !== undefined
            ? parseCreditsCents(body?.creditsRequiredCents, body?.creditsRequired)
            : undefined,
        variableAmount:
          typeof body?.variableAmount === "boolean"
            ? body.variableAmount
            : undefined,
        payoutDescription:
          typeof body?.payoutDescription === "string"
            ? body.payoutDescription
            : undefined,
      });
      writeDb(db);
      return NextResponse.json({ offer });
    }

    if (action === "settleSwap") {
      const activatePass =
        body?.activatePass === null
          ? null
          : typeof body?.activatePass === "string"
            ? (normalizeAnyPassKind(body.activatePass) ?? undefined)
            : undefined;
      const passPlan: PaidPassPlan | undefined =
        body?.passPlan === "annual"
          ? "annual"
          : body?.passPlan === "monthly"
            ? "monthly"
            : undefined;
      const result = settleCreditSwapRequest(db, {
        swapId: String(body?.swapId ?? ""),
        adminEmail: user.email,
        settlementReference:
          typeof body?.settlementReference === "string"
            ? body.settlementReference
            : undefined,
        adminNote:
          typeof body?.adminNote === "string" ? body.adminNote : undefined,
        activatePass,
        passPlan,
        universityId:
          typeof body?.universityId === "string"
            ? body.universityId
            : undefined,
        activatePublisherPass:
          typeof body?.activatePublisherPass === "boolean"
            ? body.activatePublisherPass
            : undefined,
        activateVoicePass:
          typeof body?.activateVoicePass === "boolean"
            ? body.activateVoicePass
            : undefined,
        activateCertificatesPass:
          typeof body?.activateCertificatesPass === "boolean"
            ? body.activateCertificatesPass
            : undefined,
        activateBuilderPass:
          typeof body?.activateBuilderPass === "boolean"
            ? body.activateBuilderPass
            : undefined,
        activateBrandingPass:
          typeof body?.activateBrandingPass === "boolean"
            ? body.activateBrandingPass
            : undefined,
      });
      writeDb(db);
      return NextResponse.json(result);
    }

    if (action === "rejectSwap") {
      const swapRequest = rejectCreditSwapRequest(db, {
        swapId: String(body?.swapId ?? ""),
        adminEmail: user.email,
        adminNote:
          typeof body?.adminNote === "string" ? body.adminNote : undefined,
      });
      writeDb(db);
      return NextResponse.json({ swapRequest });
    }

    if (action === "directSwap") {
      const activatePass =
        body?.activatePass === null
          ? null
          : typeof body?.activatePass === "string"
            ? (normalizeAnyPassKind(body.activatePass) ?? undefined)
            : undefined;
      const passPlan: PaidPassPlan | undefined =
        body?.passPlan === "annual"
          ? "annual"
          : body?.passPlan === "monthly"
            ? "monthly"
            : undefined;
      const result = executeDirectAdminSwap(db, {
        adminEmail: user.email,
        userEmail: String(body?.userEmail ?? ""),
        creditsCents: parseCreditsCents(
          body?.creditsCents,
          body?.creditsAmount,
        ),
        category: String(body?.category ?? "cash") as CreditSwapCategory,
        offerTitle: String(body?.offerTitle ?? ""),
        settlementReference:
          typeof body?.settlementReference === "string"
            ? body.settlementReference
            : undefined,
        adminNote:
          typeof body?.adminNote === "string" ? body.adminNote : undefined,
        activatePass,
        passPlan,
        universityId:
          typeof body?.universityId === "string"
            ? body.universityId
            : undefined,
        activatePublisherPass:
          typeof body?.activatePublisherPass === "boolean"
            ? body.activatePublisherPass
            : undefined,
        activateVoicePass:
          typeof body?.activateVoicePass === "boolean"
            ? body.activateVoicePass
            : undefined,
        activateCertificatesPass:
          typeof body?.activateCertificatesPass === "boolean"
            ? body.activateCertificatesPass
            : undefined,
        activateBuilderPass:
          typeof body?.activateBuilderPass === "boolean"
            ? body.activateBuilderPass
            : undefined,
        activateBrandingPass:
          typeof body?.activateBrandingPass === "boolean"
            ? body.activateBrandingPass
            : undefined,
      });
      writeDb(db);
      return NextResponse.json(result, { status: 201 });
    }

    return NextResponse.json(
      { error: "Unknown admin credits action." },
      { status: 400 },
    );
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
