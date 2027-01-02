import { NextResponse } from "next/server";
import {
  CheckoutFlowError,
  listPassPayments,
  refundPassPayment,
  sendDuePrepaidRenewalReminders,
} from "@/lib/passCheckout";
import {
  getPaymentGatewaySettings,
  isFlutterwaveConfigured,
  resolveFlutterwaveCredentials,
  resolveStripeCredentials,
  updatePaymentGatewaySettings,
} from "@/lib/paymentGateways/config";
import { isStripeConfigured } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type {
  AnyPassKind,
  PassMerchantRouteOverride,
  PassPaymentStatus,
  PaymentGatewayId,
} from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const url = new URL(req.url);
  const gatewayParam = url.searchParams.get("gateway");
  const statusParam = url.searchParams.get("status");

  const db = readDb();
  const settings = getPaymentGatewaySettings(db);
  const stripeCreds = resolveStripeCredentials();
  const flwCreds = resolveFlutterwaveCredentials();

  const payments = listPassPayments(db, {
    gateway:
      gatewayParam === "stripe" || gatewayParam === "flutterwave"
        ? gatewayParam
        : undefined,
    status:
      statusParam === "pending" ||
      statusParam === "succeeded" ||
      statusParam === "failed" ||
      statusParam === "refunded" ||
      statusParam === "canceled"
        ? (statusParam as PassPaymentStatus)
        : undefined,
  });

  return NextResponse.json({
    settings,
    status: {
      stripe: {
        configured: isStripeConfigured(),
        enabled: settings.stripeEnabled,
        environment: stripeCreds.environment,
        merchantAccountId:
          settings.merchantAccounts?.stripe || stripeCreds.merchantAccountId,
      },
      flutterwave: {
        configured: isFlutterwaveConfigured(),
        enabled: settings.flutterwaveEnabled,
        environment: flwCreds.environment,
        webhookSecretConfigured: Boolean(flwCreds.secretHash),
        merchantAccountId:
          settings.merchantAccounts?.flutterwave || flwCreds.merchantAccountId,
      },
    },
    payments,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    action?: "update_settings" | "refund" | "send_renewal_reminders";
    stripeEnabled?: boolean;
    flutterwaveEnabled?: boolean;
    passGatewayOverrides?: Partial<Record<AnyPassKind, PaymentGatewayId | null>>;
    merchantAccounts?: {
      stripe?: string;
      flutterwave?: string;
      byPass?: Partial<Record<AnyPassKind, PassMerchantRouteOverride | null>>;
    };
    paymentId?: string;
    amountMinor?: number;
    reason?: string;
  } | null;

  const db = readDb();

  if (body?.action === "refund") {
    if (!body.paymentId) {
      return NextResponse.json(
        { error: "paymentId is required." },
        { status: 400 },
      );
    }
    try {
      const result = await refundPassPayment(db, {
        paymentId: body.paymentId,
        adminEmail: user.email,
        amountMinor: body.amountMinor,
        reason: body.reason,
      });
      writeDb(db);
      return NextResponse.json(result);
    } catch (err) {
      if (err instanceof CheckoutFlowError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.status },
        );
      }
      throw err;
    }
  }

  if (body?.action === "send_renewal_reminders") {
    const origin =
      process.env.AUTH_URL ||
      new URL(req.url).origin ||
      "https://youteachyou.com";
    const result = await sendDuePrepaidRenewalReminders(db, { origin });
    if (result.sent > 0) {
      writeDb(db);
    }
    return NextResponse.json(result);
  }

  // Default action: update_settings
  const updated = updatePaymentGatewaySettings(db, {
    adminEmail: user.email,
    stripeEnabled: body?.stripeEnabled,
    flutterwaveEnabled: body?.flutterwaveEnabled,
    passGatewayOverrides: body?.passGatewayOverrides,
    merchantAccounts: body?.merchantAccounts,
  });
  writeDb(db);

  return NextResponse.json({
    settings: updated,
    payments: listPassPayments(db),
  });
}
