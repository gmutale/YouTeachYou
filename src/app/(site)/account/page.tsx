import Link from "next/link";
import { ApiAuditPanel } from "@/components/ApiAuditPanel";
import { ApiTokensPanel } from "@/components/ApiTokensPanel";
import { listApiAuditLogs } from "@/lib/apiAudit";
import { listApiTokensForUser } from "@/lib/apiTokens";
import { getUserCreditSummary } from "@/lib/credits";
import {
  formatCreditsLabel,
  formatMoneyFromCents,
} from "@/lib/creditsShared";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export default async function AccountPage() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return (
      <section className="panel space-y-3">
        <div className="kicker">Account &amp; API access</div>
        <h1>Sign in to manage your account</h1>
        <p>
          Create personal API tokens, review your API write activity, and check
          your creator publishing status.
        </p>
        <Link className="btn" href="/signin?next=/account">
          Sign in
        </Link>
      </section>
    );
  }

  const db = readDb();
  const tokens = listApiTokensForUser(db, user.email);
  const creditSummary = getUserCreditSummary(db, user.email);
  const audit = listApiAuditLogs(db, {
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
    all: false,
    limit: 50,
    offset: 0,
  });

  return (
    <div className="space-y-6">
      <section className="panel space-y-2">
        <div className="kicker">Your account</div>
        <h1>{user.name}</h1>
        <p className="!mb-1">
          Signed in as <strong>{user.email}</strong> · Creator vetting:{" "}
          <strong>{user.creatorStatus}</strong> · Publisher Pass:{" "}
          <strong>{user.publishingPaid ? "active" : "not active"}</strong> ·
          Builder Pass:{" "}
          <strong>{user.builderPaid ? "active" : "not active"}</strong>
        </p>
        <p className="!mb-1">
          University credits balance:{" "}
          <strong>{formatCreditsLabel(creditSummary.balanceCents)}</strong>{" "}
          <span className="text-sm opacity-80">
            ({formatMoneyFromCents(creditSummary.balanceCents, "AUD")} value ·{" "}
            {formatCreditsLabel(creditSummary.availableCents)} available)
          </span>
        </p>
        <div className="row flow pt-2">
          <Link className="btn compact" href="/credits">
            University credits &amp; swaps →
          </Link>
          <Link className="btn compact pale" href="/developers">
            Read the API guide &amp; reference →
          </Link>
          {!user.publishingPaid && (
            <Link className="btn compact" href="/publish">
              Activate Publisher Pass
            </Link>
          )}
          {!user.builderPaid && (
            <Link className="btn compact" href="/builder-pass">
              Activate Builder Pass
            </Link>
          )}
          {user.isAdmin && (
            <Link className="btn compact pale" href="/admin">
              Admin vetting &amp; oversight
            </Link>
          )}
        </div>
      </section>

      <ApiTokensPanel initialTokens={tokens} />

      <ApiAuditPanel initialEntries={audit.entries} isAdmin={user.isAdmin} />
    </div>
  );
}
