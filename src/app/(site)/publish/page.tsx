import Link from "next/link";
import { PublishCheckout } from "@/components/PublishCheckout";
import { getPassesUiStrings } from "@/lib/passesI18n";
import {
  getAllPassPricing,
  isStripeConfigured,
  verifyStripeCheckoutSession,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { getAllPassStatuses, grantPass, isStudentPinIdentifier } from "@/lib/vetting";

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

  let justPaid = false;
  if (params.session_id && !user.isStudentPinAccount) {
    const verification = await verifyStripeCheckoutSession(params.session_id);
    if (verification.paid) {
      const targetEmail = (verification.email || user.email).trim().toLowerCase();
      if (!isStudentPinIdentifier(targetEmail)) {
        const pass = verification.pass ?? "publishing";
        const plan = verification.plan === "annual" ? "annual" : "monthly";
        const db = readDb();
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

  return (
    <PublishCheckout
      user={user}
      pricingByKind={getAllPassPricing()}
      stripeLive={isStripeConfigured()}
      justPaid={justPaid}
      canceled={params.canceled === "1"}
    />
  );
}
