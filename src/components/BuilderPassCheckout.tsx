"use client";

import type { PassPaymentOption, PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { AnyPassKind, ManualPassPaymentRequest } from "@/lib/types";
import {
  PassCheckoutClient,
  type UniversityBrandingCheckoutOption,
} from "./PassCheckoutClient";

interface BuilderPassCheckoutProps {
  user: SessionUser;
  pricingByKind: Record<AnyPassKind, PassPricingInfo>;
  paymentOptions?: PassPaymentOption[];
  initialManualRequests?: ManualPassPaymentRequest[];
  editableUniversities?: UniversityBrandingCheckoutOption[];
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
}

export function BuilderPassCheckout({
  user,
  pricingByKind,
  paymentOptions,
  initialManualRequests,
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
      paymentOptions={paymentOptions}
      initialManualRequests={initialManualRequests}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "builder" : null}
      canceled={canceled}
      showTabs={true}
    />
  );
}
