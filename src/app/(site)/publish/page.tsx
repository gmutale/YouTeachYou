import Link from "next/link";
import { PublishCheckout } from "@/components/PublishCheckout";
import { listManualPassPaymentRequests } from "@/lib/passCheckout";
import { getPassesUiStrings } from "@/lib/passesI18n";
import {
  getAllPassPricing,
  getPassPaymentOptions,
  isStripeConfigured,
  verifyStripeCheckoutSession,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  canBuyUniversityPass,
  getAllPassStatuses,
  getUniversityPassStatus,
  grantPass,
  isStudentPinIdentifier,
} from "@/lib/vetting";

export default async function PublishPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string; canceled?: string }>;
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
  if (params.session_id && !user.isStudentPinAccount) {
    const verification = await verifyStripeCheckoutSession(params.session_id);
    if (verification.paid) {
      const targetEmail = (verification.email || user.email).trim().toLowerCase();
      if (!isStudentPinIdentifier(targetEmail)) {
        const pass = verification.pass ?? "publishing";
        if (pass !== "branding") {
          const plan = verification.plan === "annual" ? "annual" : "monthly";
          grantPass(db, targetEmail, {
            kind: pass,
            plan,
            name: user.name,
            paymentMethod: "card",
            paymentRef: params.session_id,
          });
          writeDb(db);
          user.passes = getAllPassStatuses(db, user.email);
          user.publishingPaid =
            user.passes.publishing.reason === "active" ||
            user.passes.publishing.reason === "not-approved";
          user.canPublish = user.passes.publishing.active;
          justPaid = pass === "publishing";
        }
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
      initialManualRequests={initialManualRequests}
      stripeLive={isStripeConfigured()}
      justPaid={justPaid}
      canceled={params.canceled === "1"}
    />
  );
}
