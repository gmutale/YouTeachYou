import Link from "next/link";
import {
  CreditsHub,
  type CreditUniversityOption,
} from "@/components/CreditsHub";
import {
  getEffectiveFxRates,
  getUserCreditSummary,
  listLedgerForUser,
  listMonetaryTransactionsForUser,
} from "@/lib/credits";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { catalogue } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export default async function CreditsPage() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return (
      <section className="panel space-y-3">
        <div className="kicker">University credits</div>
        <h1>Sign in to view your University credits</h1>
        <p>
          Every user has a visible University credits balance. Universities can
          grant 1 University credit for each unique piece of engagement, and
          verified external course payments are recognised at AU$1 = 1
          University credit.
        </p>
        <Link className="btn" href="/signin?next=/credits">
          Sign in
        </Link>
      </section>
    );
  }

  const db = readDb();
  const summary = getUserCreditSummary(db, user.email);
  const ledger = listLedgerForUser(db, user.email, 200);
  const monetaryTransactions = listMonetaryTransactionsForUser(db, user.email);
  const swapOffers = (db.creditSwapOffers ?? [])
    .filter((o) => o.active)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const swapRequests = (db.creditSwapRequests ?? [])
    .filter((r) => r.userEmail.toLowerCase() === user.email.toLowerCase())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const fxRates = getEffectiveFxRates(db);

  const visibleUnis = catalogue(db.universities, user.email, (owner) =>
    canPublishUniversity(db, owner),
  );
  const rawUniById = new Map(db.universities.map((u) => [u.id, u]));

  const universityOptions: CreditUniversityOption[] = visibleUnis
    .map((u) => {
      const raw = rawUniById.get(u.id);
      return {
        id: u.id,
        name: u.name,
        ownerEmail: raw?.ownerEmail ?? "",
        ownerName: u.ownerName,
        isEditor: u.editor,
        courses: u.courses.map((c) => ({
          id: c.id,
          title: c.title,
          listingType: c.listingType,
          priceCents: c.priceCents,
          priceCurrency: c.priceCurrency,
        })),
      };
    })
    .sort((a, b) => {
      if (a.isEditor !== b.isEditor) return a.isEditor ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  return (
    <CreditsHub
      userEmail={user.email}
      initialSummary={summary}
      initialLedger={ledger}
      initialMonetary={monetaryTransactions}
      initialOffers={swapOffers}
      initialSwaps={swapRequests}
      fxRates={fxRates}
      universities={universityOptions}
    />
  );
}
