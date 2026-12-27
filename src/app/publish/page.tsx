import Link from "next/link";
import { PublishCheckout } from "@/components/PublishCheckout";
import {
  isStripeConfigured,
  verifyStripeCheckoutSession,
} from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { ensureAccount } from "@/lib/vetting";

export default async function PublishPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string; canceled?: string }>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();

  if (user.isGuest) {
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">Publisher Pass</div>
        <h1>Sign in to publish your university</h1>
        <p className="text-sm opacity-85">
          Private study is free. Publishing a university for others requires an
          account, administrator vetting, and a Publisher Pass.
        </p>
        <Link className="btn compact" href="/signin?next=/publish">
          Sign in via Google
        </Link>
      </section>
    );
  }

  let justPaid = false;
  if (params.session_id) {
    const verification = await verifyStripeCheckoutSession(params.session_id);
    if (verification.paid) {
      const db = readDb();
      const { account } = ensureAccount(
        db,
        verification.email || user.email,
        user.name,
      );
      account.publishingPaid = true;
      account.publisherPlan = verification.plan ?? "monthly";
      account.paidAt = new Date().toISOString();
      account.paymentMethod = "card";
      account.paymentRef = params.session_id;
      writeDb(db);
      user.publishingPaid = true;
      user.canPublish = user.creatorStatus === "approved";
      justPaid = true;
    }
  }

  return (
    <PublishCheckout
      user={user}
      stripeLive={isStripeConfigured()}
      justPaid={justPaid}
      canceled={params.canceled === "1"}
    />
  );
}
