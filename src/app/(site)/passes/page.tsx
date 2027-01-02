import Link from "next/link";
import {
  PassCheckoutClient,
  type UniversityBrandingCheckoutOption,
} from "@/components/PassCheckoutClient";
import {
  confirmPassCheckout,
  CheckoutFlowError,
  listManualPassPaymentRequests,
} from "@/lib/passCheckout";
import { buildPassCheckoutGatewayInfo } from "@/lib/paymentGateways/uiProps";
import { getPassesUiStrings } from "@/lib/passesI18n";
import { getPricingUiStrings } from "@/lib/pricingI18n";
import {
  getAllPassPricing,
  getPassPaymentOptions,
  isStripeConfigured,
  normalizeAnyPassKind,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { AnyPassKind } from "@/lib/types";
import {
  canBuyUniversityPass,
  getAllPassStatuses,
  getUniversityPassStatus,
} from "@/lib/vetting";

export default async function PassesPage({
  searchParams,
}: {
  searchParams: Promise<{
    pass?: string;
    university?: string;
    session_id?: string;
    gateway?: string;
    transaction_id?: string;
    tx_ref?: string;
    status?: string;
    canceled?: string;
  }>;
}) {
  const params = await searchParams;
  const initialPass: AnyPassKind =
    normalizeAnyPassKind(params.pass) ?? "publishing";
  const initialUniversityId = params.university?.trim() || undefined;
  const user = await getSessionUser();
  const s = getPassesUiStrings(user.preferredLanguage);
  const p = getPricingUiStrings(user.preferredLanguage);

  if (user.isGuest) {
    const nextQuery = new URLSearchParams({ pass: initialPass });
    if (initialUniversityId) nextQuery.set("university", initialUniversityId);
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">{s.passesKicker}</div>
        <h1>{s.signInToManagePasses}</h1>
        <p className="text-sm opacity-85">{s.passesSubtitle}</p>
        <div className="row flow">
          <Link
            className="btn compact"
            href={`/signin?next=${encodeURIComponent(`/passes?${nextQuery.toString()}`)}`}
          >
            {s.signInButton}
          </Link>
          <Link className="btn compact pale" href="/pricing">
            {p.viewPricingLink}
          </Link>
        </div>
      </section>
    );
  }

  let justPaidPass: AnyPassKind | null = null;
  let justPaidUniversityId: string | null = null;
  let confirmError: string | null = null;

  const db = readDb();
  const isFlwReturn =
    (params.gateway === "flutterwave" ||
      Boolean(params.tx_ref) ||
      Boolean(params.transaction_id)) &&
    params.status !== "cancelled";

  if ((params.session_id || isFlwReturn) && !user.isStudentPinAccount) {
    try {
      const result = await confirmPassCheckout(db, {
        ...(params.session_id
          ? { sessionId: params.session_id, gateway: "stripe" as const }
          : {
              gateway: "flutterwave" as const,
              transactionId: params.transaction_id,
              txRef: params.tx_ref,
            }),
        actorEmail: user.email,
        actorName: user.name,
        actorIsAdmin: user.isAdmin,
        actorIsStudentPin: user.isStudentPinAccount,
      });
      writeDb(db);
      user.passes = getAllPassStatuses(db, user.email);
      justPaidPass = result.pass;
      if (result.universityId) {
        justPaidUniversityId = result.universityId;
      }
    } catch (err) {
      writeDb(db);
      if (err instanceof CheckoutFlowError) {
        confirmError = err.message;
      }
    }
  }

  const editableUniversities: UniversityBrandingCheckoutOption[] =
    user.isStudentPinAccount
      ? []
      : db.universities
          .filter(
            (u) =>
              canBuyUniversityPass(db, u.id, user.email, {
                isAdmin: user.isAdmin,
              }).allowed,
          )
          .map((u) => ({
            id: u.id,
            name: u.name,
            isOwner:
              u.ownerEmail.trim().toLowerCase() ===
              user.email.trim().toLowerCase(),
            brandingPass: getUniversityPassStatus(db, u.id, "branding"),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));

  const initialManualRequests = user.isStudentPinAccount
    ? []
    : listManualPassPaymentRequests(db, { buyerEmail: user.email });

  return (
    <PassCheckoutClient
      user={user}
      initialPass={justPaidPass ?? initialPass}
      initialUniversityId={justPaidUniversityId ?? initialUniversityId}
      editableUniversities={editableUniversities}
      pricingByKind={getAllPassPricing()}
      paymentOptions={getPassPaymentOptions()}
      gatewayInfo={buildPassCheckoutGatewayInfo(db)}
      initialManualRequests={initialManualRequests}
      stripeLive={isStripeConfigured()}
      justPaidPass={justPaidPass}
      canceled={params.canceled === "1" || params.status === "cancelled"}
      initialError={confirmError}
      showTabs={true}
    />
  );
}
