"use client";

import type { PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { PassKind } from "@/lib/types";
import { PassCheckoutClient } from "./PassCheckoutClient";

interface PublishCheckoutProps {
  user: SessionUser;
  pricingByKind: Record<PassKind, PassPricingInfo>;
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
}

export function PublishCheckout({
  user,
  pricingByKind,
  stripeLive,
  justPaid,
  canceled,
}: PublishCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="publishing"
      pricingByKind={pricingByKind}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "publishing" : null}
      canceled={canceled}
      showTabs={true}
    />
  );
}
