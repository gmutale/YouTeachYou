"use client";

import type { PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PassKind } from "@/lib/types";
import { PassCheckoutClient } from "./PassCheckoutClient";

interface BuilderPassCheckoutProps {
  user: SessionUser;
  pricingByKind: Record<PassKind, PassPricingInfo>;
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
}

export function BuilderPassCheckout({
  user,
  pricingByKind,
  stripeLive,
  justPaid,
  canceled,
}: BuilderPassCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="builder"
      pricingByKind={pricingByKind}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "builder" : null}
      canceled={canceled}
      showTabs={true}
    />
  );
}
