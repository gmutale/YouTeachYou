"use client";

import type { PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { AnyPassKind } from "@/lib/types";
import {
  PassCheckoutClient,
  type UniversityBrandingCheckoutOption,
} from "./PassCheckoutClient";

interface BuilderPassCheckoutProps {
  user: SessionUser;
  pricingByKind: Record<AnyPassKind, PassPricingInfo>;
  editableUniversities?: UniversityBrandingCheckoutOption[];
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
}

export function BuilderPassCheckout({
  user,
  pricingByKind,
  editableUniversities,
  stripeLive,
  justPaid,
  canceled,
}: BuilderPassCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="builder"
      editableUniversities={editableUniversities}
      pricingByKind={pricingByKind}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "builder" : null}
      canceled={canceled}
      showTabs={true}
    />
  );
}
