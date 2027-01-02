import {
  getPassPriceInCurrency,
  getPaymentGatewaySettings,
  isGatewayAvailable,
  resolveFlutterwaveCredentials,
  resolveStripeCredentials,
  SUPPORTED_PAYMENT_CURRENCIES,
} from "@/lib/paymentGateways/config";
import { ALL_PASS_KINDS } from "@/lib/payments";
import type {
  AnyPassKind,
  Database,
  PaidPassPlan,
  PaymentCurrency,
} from "@/lib/types";

export interface PassCurrencyPriceEntry {
  currency: PaymentCurrency;
  amountMinor: number;
  amount: number;
  formatted: string;
}

export interface PassCheckoutGatewayInfo {
  stripeAvailable: boolean;
  flutterwaveAvailable: boolean;
  stripeEnabled: boolean;
  flutterwaveEnabled: boolean;
  flutterwaveEnv: "test" | "live";
  stripeEnv: "test" | "live";
  pricesByPassAndCurrency: Record<
    AnyPassKind,
    Record<PaidPassPlan, Record<PaymentCurrency, PassCurrencyPriceEntry | null>>
  >;
}

/**
 * Builds serializable gateway & multi-currency pricing metadata for pass
 * checkout pages (`/passes`, `/publish`, `/builder-pass`).
 */
export function buildPassCheckoutGatewayInfo(
  db: Database,
  env: Record<string, string | undefined> = process.env,
): PassCheckoutGatewayInfo {
  const settings = getPaymentGatewaySettings(db);
  const flwCreds = resolveFlutterwaveCredentials(env);
  const stripeCreds = resolveStripeCredentials(env);

  const pricesByPassAndCurrency = {} as PassCheckoutGatewayInfo["pricesByPassAndCurrency"];
  for (const kind of ALL_PASS_KINDS) {
    pricesByPassAndCurrency[kind] = {
      monthly: { USD: null, AUD: null, ZMW: null },
      annual: { USD: null, AUD: null, ZMW: null },
    };
    for (const plan of ["monthly", "annual"] as const) {
      for (const currency of SUPPORTED_PAYMENT_CURRENCIES) {
        const computed = getPassPriceInCurrency(db, kind, plan, currency, env);
        pricesByPassAndCurrency[kind][plan][currency] = computed
          ? {
              currency: computed.currency,
              amountMinor: computed.amountMinor,
              amount: computed.amount,
              formatted: computed.formatted,
            }
          : null;
      }
    }
  }

  return {
    stripeAvailable: isGatewayAvailable(db, "stripe", env),
    flutterwaveAvailable: isGatewayAvailable(db, "flutterwave", env),
    stripeEnabled: settings.stripeEnabled,
    flutterwaveEnabled: settings.flutterwaveEnabled,
    flutterwaveEnv: flwCreds.environment,
    stripeEnv: stripeCreds.environment,
    pricesByPassAndCurrency,
  };
}
