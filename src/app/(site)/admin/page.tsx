import Link from "next/link";
import { AdminCreditsPanel } from "@/components/AdminCreditsPanel";
import { AdminPassPaymentsPanel } from "@/components/AdminPassPaymentsPanel";
import {
  AdminPaymentGatewaysPanel,
  type AdminGatewayStatusSummary,
} from "@/components/AdminPaymentGatewaysPanel";
import { AdminTtsUsagePanel } from "@/components/AdminTtsUsagePanel";
import {
  AdminUniversityPassesPanel,
  type AdminUniversityBrandingSummary,
} from "@/components/AdminUniversityPassesPanel";
import { AdminVettingPanel } from "@/components/AdminVettingPanel";
import { AiUsagePanel } from "@/components/AiUsagePanel";
import { ApiAuditPanel } from "@/components/ApiAuditPanel";
import { ReviewFlagQueuePanel } from "@/components/ReviewFlagQueuePanel";
import { listAiUsageLogs } from "@/lib/ai/buildManager";
import { listApiAuditLogs } from "@/lib/apiAudit";
import {
  getEffectiveFxRates,
  getSystemSettings,
  listAllUserCreditSummaries,
} from "@/lib/credits";
import {
  listManualPassPaymentRequests,
  listPassPayments,
} from "@/lib/passCheckout";
import {
  getPaymentGatewaySettings,
  isFlutterwaveConfigured,
  resolveFlutterwaveCredentials,
  resolveStripeCredentials,
} from "@/lib/paymentGateways/config";
import { isStripeConfigured } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getAdminTtsUsageReport } from "@/lib/tts/service";
import type { CreatorStatus } from "@/lib/types";
import {
  getAllPassStatuses,
  getUniversityPassStatus,
  isApprovedNgoAccount,
  isStudentPinIdentifier,
} from "@/lib/vetting";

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
      passStatuses: getAllPassStatuses(db, acc.email),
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

  const audit = listApiAuditLogs(db, {
    viewerEmail: user.email,
    viewerIsAdmin: true,
    all: true,
    limit: 50,
    offset: 0,
  });
  const aiUsage = listAiUsageLogs(db, { limit: 50, offset: 0 });
  const ttsUsageReport = getAdminTtsUsageReport(db, { limit: 50 });
  const creditSummaries = listAllUserCreditSummaries(db);
  const fxRates = getEffectiveFxRates(db);
  const swapOffers = [...(db.creditSwapOffers ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const swapRequests = [...(db.creditSwapRequests ?? [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const monetaryTransactions = [...(db.monetaryTransactions ?? [])].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  );
  const adminUniversities: AdminUniversityBrandingSummary[] = db.universities
    .map((u) => ({
      id: u.id,
      name: u.name,
      ownerEmail: u.ownerEmail,
      ownerName: u.ownerName,
      visibility: u.visibility,
      ownerIsNgo: isApprovedNgoAccount(db, u.ownerEmail),
      ownerIsStudent: isStudentPinIdentifier(u.ownerEmail),
      brandingPass: u.brandingPass,
      brandingPassStatus: getUniversityPassStatus(db, u.id, "branding"),
      createdAt: u.createdAt,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const manualPaymentRequests = listManualPassPaymentRequests(db);
  const passPayments = listPassPayments(db);
  const gatewaySettings = getPaymentGatewaySettings(db);
  const stripeCreds = resolveStripeCredentials();
  const flwCreds = resolveFlutterwaveCredentials();
  const gatewayStatus: AdminGatewayStatusSummary = {
    stripe: {
      configured: isStripeConfigured(),
      enabled: gatewaySettings.stripeEnabled,
      environment: stripeCreds.environment,
      merchantAccountId:
        gatewaySettings.merchantAccounts?.stripe ||
        stripeCreds.merchantAccountId,
    },
    flutterwave: {
      configured: isFlutterwaveConfigured(),
      enabled: gatewaySettings.flutterwaveEnabled,
      environment: flwCreds.environment,
      webhookSecretConfigured: Boolean(flwCreds.secretHash),
      merchantAccountId:
        gatewaySettings.merchantAccounts?.flutterwave ||
        flwCreds.merchantAccountId,
    },
  };
  const systemSettings = getSystemSettings(db);

  return (
    <div className="space-y-8">
      <AdminVettingPanel
        initialAccounts={accounts}
        currentAdminEmail={user.email}
        languageTag={user.preferredLanguage}
      />
      <AdminPaymentGatewaysPanel
        initialSettings={gatewaySettings}
        initialStatus={gatewayStatus}
        initialPayments={passPayments}
      />
      <AdminPassPaymentsPanel initialRequests={manualPaymentRequests} />
      <AdminUniversityPassesPanel
        initialUniversities={adminUniversities}
        languageTag={user.preferredLanguage}
      />
      <AdminCreditsPanel
        initialUserSummaries={creditSummaries}
        initialFxRates={fxRates}
        initialSystemSettings={systemSettings}
        initialOffers={swapOffers}
        initialSwapRequests={swapRequests}
        initialMonetary={monetaryTransactions}
        universities={adminUniversities.map((u) => ({
          id: u.id,
          name: u.name,
          ownerEmail: u.ownerEmail,
        }))}
      />
      <ReviewFlagQueuePanel languageTag={user.preferredLanguage} />
      <AiUsagePanel
        initialEntries={aiUsage.entries}
        initialSummary={aiUsage.summary}
      />
      <AdminTtsUsagePanel
        initialReport={ttsUsageReport}
        languageTag={user.preferredLanguage}
      />
      <ApiAuditPanel
        initialEntries={audit.entries}
        isAdmin={true}
        defaultAll={true}
      />
    </div>
  );
}
