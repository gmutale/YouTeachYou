"use client";

import type { PassCheckoutGatewayInfo } from "@/lib/paymentGateways/uiProps";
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
  gatewayInfo?: PassCheckoutGatewayInfo;
  initialManualRequests?: ManualPassPaymentRequest[];
  editableUniversities?: UniversityBrandingCheckoutOption[];
  stripeLive: boolean;
  justPaid: boolean;
  canceled: boolean;
  initialError?: string | null;
}

export function BuilderPassCheckout({
  user,
  pricingByKind,
  paymentOptions,
  gatewayInfo,
  initialManualRequests,
  editableUniversities,
  stripeLive,
  justPaid,
  canceled,
  initialError,
}: BuilderPassCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="builder"
      editableUniversities={editableUniversities}
      pricingByKind={pricingByKind}
      paymentOptions={paymentOptions}
      gatewayInfo={gatewayInfo}
      initialManualRequests={initialManualRequests}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "builder" : null}
      canceled={canceled}
      initialError={initialError}
      showTabs={true}
    />
  );
}
