import type { PaymentGatewayId } from "../types.ts";
import { flutterwaveGatewayAdapter } from "./adapters/flutterwave.ts";
import { stripeGatewayAdapter } from "./adapters/stripe.ts";
import { PaymentGatewayError, type PaymentGatewayAdapter } from "./types.ts";

const registry = new Map<string, PaymentGatewayAdapter>([
  ["stripe", stripeGatewayAdapter],
  ["flutterwave", flutterwaveGatewayAdapter],
]);

/**
 * Register a new payment gateway adapter (for example, a future regional gateway
 * or test stub) under a unique gateway ID.
 */
export function registerPaymentGateway(adapter: PaymentGatewayAdapter): void {
  const key = adapter.id.trim().toLowerCase();
  if (!key) {
    throw new Error("Payment gateway ID cannot be empty.");
  }
  registry.set(key, adapter);
}

export function unregisterPaymentGateway(id: string): void {
  registry.delete(id.trim().toLowerCase());
}

export function listPaymentGateways(): PaymentGatewayId[] {
  return [...registry.keys()] as PaymentGatewayId[];
}

export function getPaymentGateway(id: PaymentGatewayId | string): PaymentGatewayAdapter {
  const key = id.trim().toLowerCase();
  const adapter = registry.get(key);
  if (!adapter) {
    throw new PaymentGatewayError(
      `Unknown payment gateway "${id}". Registered gateways: ${listPaymentGateways().join(", ")}.`,
      400,
      "UNKNOWN_PAYMENT_GATEWAY",
    );
  }
  return adapter;
}
