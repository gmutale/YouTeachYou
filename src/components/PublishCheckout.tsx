"use client";

import type { PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { AnyPassKind } from "@/lib/types";
import {
  PassCheckoutClient,
  type UniversityBrandingCheckoutOption,
} from "./PassCheckoutClient";

interface PublishCheckoutProps {
  user: SessionUser;
  pricingByKind: Record<AnyPassKind, PassPricingInfo>;
  editableUniversities?: UniversityBrandingCheckoutOption[];
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
}

export function PublishCheckout({
  user,
  pricingByKind,
  editableUniversities,
  stripeLive,
  justPaid,
  canceled,
}: PublishCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="publishing"
      editableUniversities={editableUniversities}
      pricingByKind={pricingByKind}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "publishing" : null}
      canceled={canceled}
      showTabs={true}
    />
  );
}
