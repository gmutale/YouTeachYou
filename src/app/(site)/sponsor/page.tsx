import Link from "next/link";
import { SponsorRequestHub } from "@/components/SponsorRequestHub";
import { listContentCreationRequests } from "@/lib/contentRequests";
import { getSystemSettings, getUserCreditSummary } from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export default async function SponsorPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string; session_id?: string }>;
}) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return (
      <section className="panel space-y-3">
        <div className="kicker">Sign in required</div>
        <h1>Sponsor a Course or Lecture</h1>
        <p>
          Sign in to buy a Content Creation Request (AU$50 minimum) and suggest
          a new course or lecture with attachments.
        </p>
        <Link className="btn" href="/signin?next=/sponsor">
          Sign in
        </Link>
      </section>
    );
  }

  const params = await searchParams;
  const db = readDb();
  const requests = listContentCreationRequests(db, user.email, user.isAdmin);
  const { platformSharePercent, minAdminScoresForContentRequest } =
    getSystemSettings(db);
  const { availableCents } = getUserCreditSummary(db, user.email);
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());

  return (
    <SponsorRequestHub
      initialRequests={requests}
      platformSharePercent={platformSharePercent}
      minAdminScoresForContentRequest={minAdminScoresForContentRequest ?? 1}
      creditBalanceCents={availableCents}
      stripeConfigured={stripeConfigured}
      viewerEmail={user.email}
      isAdmin={user.isAdmin}
      stripeReturnRequestId={
        typeof params.request === "string" ? params.request : undefined
      }
      stripeReturnSessionId={
        typeof params.session_id === "string" ? params.session_id : undefined
      }
    />
  );
}
