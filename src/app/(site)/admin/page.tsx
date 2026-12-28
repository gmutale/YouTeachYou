import Link from "next/link";
import { AdminVettingPanel } from "@/components/AdminVettingPanel";
import { ReviewFlagQueuePanel } from "@/components/ReviewFlagQueuePanel";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import type { CreatorStatus } from "@/lib/types";

const STATUS_ORDER: Record<CreatorStatus, number> = {
  pending: 0,
  approved: 1,
  suspended: 2,
};

export default async function AdminPage() {
  const user = await getSessionUser();
  if (user.isGuest || !user.isAdmin) {
    return (
      <section className="panel space-y-3">
        <div className="kicker">Administrator only</div>
        <h1>Vetting & Approvals</h1>
        <p>
          You must be signed in as an administrator to vet and approve creators
          before they can publish or share content with others.
        </p>
        <Link className="btn" href={user.isGuest ? "/signin" : "/"}>
          {user.isGuest ? "Sign in" : "Back to Home"}
        </Link>
      </section>
    );
  }

  const db = readDb();
  const accounts = Object.values(db.accounts ?? {})
    .map((acc) => ({
      ...acc,
      universityCount: db.universities.filter(
        (u) => u.ownerEmail === acc.email,
      ).length,
      streamCount: db.streams.filter((s) => s.ownerEmail === acc.email).length,
      goalCount: db.goals.filter((g) => g.ownerEmail === acc.email).length,
    }))
    .sort((a, b) => {
      const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (diff !== 0) return diff;
      return b.requestedAt.localeCompare(a.requestedAt);
    });

  return (
    <div className="space-y-8">
      <AdminVettingPanel
        initialAccounts={accounts}
        currentAdminEmail={user.email}
      />
      <ReviewFlagQueuePanel languageTag={user.preferredLanguage} />
    </div>
  );
}
