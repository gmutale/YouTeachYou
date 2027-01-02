"use client";

import type { PassCheckoutGatewayInfo } from "@/lib/paymentGateways/uiProps";
import type { PassPaymentOption, PassPricingInfo } from "@/lib/payments";
import type { SessionUser } from "@/lib/session";
import type { AnyPassKind, ManualPassPaymentRequest } from "@/lib/types";
import {
  PassCheckoutClient,
  type UniversityBrandingCheckoutOption,
} from "./PassCheckoutClient";

interface PublishCheckoutProps {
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

export function PublishCheckout({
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
}: PublishCheckoutProps) {
  return (
    <PassCheckoutClient
      user={user}
      initialPass="publishing"
      editableUniversities={editableUniversities}
      pricingByKind={pricingByKind}
      paymentOptions={paymentOptions}
      gatewayInfo={gatewayInfo}
      initialManualRequests={initialManualRequests}
      stripeLive={stripeLive}
      justPaidPass={justPaid ? "publishing" : null}
      canceled={canceled}
      initialError={initialError}
      showTabs={true}
    />
  );
}
