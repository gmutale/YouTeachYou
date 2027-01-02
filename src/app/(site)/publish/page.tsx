import Link from "next/link";
import { PublishCheckout } from "@/components/PublishCheckout";
import {
  CheckoutFlowError,
  confirmPassCheckout,
  listManualPassPaymentRequests,
} from "@/lib/passCheckout";
import { buildPassCheckoutGatewayInfo } from "@/lib/paymentGateways/uiProps";
import { getPassesUiStrings } from "@/lib/passesI18n";
import {
  getAllPassPricing,
  getPassPaymentOptions,
  isStripeConfigured,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  canBuyUniversityPass,
  getAllPassStatuses,
  getUniversityPassStatus,
} from "@/lib/vetting";

export default async function PublishPage({
  searchParams,
}: {
  searchParams: Promise<{
    session_id?: string;
    gateway?: string;
    transaction_id?: string;
    tx_ref?: string;
    status?: string;
    canceled?: string;
  }>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();
  const s = getPassesUiStrings(user.preferredLanguage);

  if (user.isGuest) {
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">{s.passNames.publishing}</div>
        <h1>{s.signInToManagePasses}</h1>
        <p className="text-sm opacity-85">{s.passDescriptions.publishing}</p>
        <Link className="btn compact" href="/signin?next=/publish">
          {s.signInButton}
        </Link>
      </section>
    );
  }

  const db = readDb();
  let justPaid = false;
  let confirmError: string | null = null;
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
      user.publishingPaid =
        user.passes.publishing.reason === "active" ||
        user.passes.publishing.reason === "not-approved";
      user.canPublish = user.passes.publishing.active;
      justPaid = result.pass === "publishing";
    } catch (err) {
      writeDb(db);
      if (err instanceof CheckoutFlowError) {
        confirmError = err.message;
      }
    }
  }

  const editableUniversities = user.isStudentPinAccount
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
    <PublishCheckout
      user={user}
      editableUniversities={editableUniversities}
      pricingByKind={getAllPassPricing()}
      paymentOptions={getPassPaymentOptions()}
      gatewayInfo={buildPassCheckoutGatewayInfo(db)}
      initialManualRequests={initialManualRequests}
      stripeLive={isStripeConfigured()}
      justPaid={justPaid}
      canceled={params.canceled === "1" || params.status === "cancelled"}
      initialError={confirmError}
    />
  );
}
