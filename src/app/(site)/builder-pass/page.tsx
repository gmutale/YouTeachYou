import Link from "next/link";
import { BuilderPassCheckout } from "@/components/BuilderPassCheckout";
import {
  isStripeConfigured,
  verifyStripeCheckoutSession,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { ensureAccount } from "@/lib/vetting";

export default async function BuilderPassPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string; canceled?: string }>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();

  if (user.isGuest) {
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">Builder Pass</div>
        <h1>Sign in to activate a Builder Pass</h1>
        <p className="text-sm opacity-85">
          Manual private study is free. Using the AI Prompt to Build feature
          requires an account and a Builder Pass (separate from a Publisher
          Pass).
        </p>
        <Link className="btn compact" href="/signin?next=/builder-pass">
          Sign in via Google
        </Link>
      </section>
    );
  }

  let justPaid = false;
  if (params.session_id) {
    const verification = await verifyStripeCheckoutSession(params.session_id);
    if (verification.paid && verification.pass === "builder") {
      const db = readDb();
      const { account } = ensureAccount(
        db,
        verification.email || user.email,
        user.name,
      );
      account.builderPaid = true;
      account.builderPlan =
        verification.plan === "annual" ? "annual" : "monthly";
      account.builderPaidAt = new Date().toISOString();
      account.builderPaymentMethod = "card";
      account.builderPaymentRef = params.session_id;
      writeDb(db);
      user.builderPaid = true;
      justPaid = true;
    }
  }

  return (
    <BuilderPassCheckout
      user={user}
      stripeLive={isStripeConfigured()}
      justPaid={justPaid}
      canceled={params.canceled === "1"}
    />
  );
}
