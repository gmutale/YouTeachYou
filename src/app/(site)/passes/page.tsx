import Link from "next/link";
import { PassCheckoutClient } from "@/components/PassCheckoutClient";
import { getPassesUiStrings } from "@/lib/passesI18n";
import {
  getAllPassPricing,
  isStripeConfigured,
  normalizePassKind,
  verifyStripeCheckoutSession,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PassKind } from "@/lib/types";
import { getAllPassStatuses, grantPass, isStudentPinIdentifier } from "@/lib/vetting";

export default async function PassesPage({
  searchParams,
}: {
  searchParams: Promise<{ pass?: string; session_id?: string; canceled?: string }>;
}) {
  const params = await searchParams;
  const initialPass: PassKind = normalizePassKind(params.pass) ?? "publishing";
  const user = await getSessionUser();
  const s = getPassesUiStrings(user.preferredLanguage);

  if (user.isGuest) {
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">{s.passesKicker}</div>
        <h1>{s.signInToManagePasses}</h1>
        <p className="text-sm opacity-85">{s.passesSubtitle}</p>
        <Link
          className="btn compact"
          href={`/signin?next=${encodeURIComponent(`/passes?pass=${initialPass}`)}`}
        >
          {s.signInButton}
        </Link>
      </section>
    );
  }

  let justPaidPass: PassKind | null = null;
  if (params.session_id && !user.isStudentPinAccount) {
    const verification = await verifyStripeCheckoutSession(params.session_id);
    if (verification.paid) {
      const targetEmail = (verification.email || user.email).trim().toLowerCase();
      if (!isStudentPinIdentifier(targetEmail)) {
        const pass = verification.pass ?? initialPass;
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
        justPaidPass = pass;
      }
    }
  }

  return (
    <PassCheckoutClient
      user={user}
      initialPass={justPaidPass ?? initialPass}
      pricingByKind={getAllPassPricing()}
      stripeLive={isStripeConfigured()}
      justPaidPass={justPaidPass}
      canceled={params.canceled === "1"}
      showTabs={true}
    />
  );
}
