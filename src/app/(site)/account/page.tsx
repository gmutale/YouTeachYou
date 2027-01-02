import Link from "next/link";
import { CheckCircle2, Clock, Landmark, Lock, ShieldCheck } from "lucide-react";
import { ApiAuditPanel } from "@/components/ApiAuditPanel";
import { ApiTokensPanel } from "@/components/ApiTokensPanel";
import { StripeConnectPanel } from "@/components/StripeConnectPanel";
import { PassEmblem } from "@/components/PassBadge";
import { getPassVisualTheme } from "@/lib/passVisuals";
import { listApiAuditLogs } from "@/lib/apiAudit";
import { listApiTokensForUser } from "@/lib/apiTokens";
import {
  formatBrandingPlanLabel,
  formatBrandingStatusLabel,
  getBrandingUiStrings,
} from "@/lib/brandingI18n";
import { getUserCreditSummary } from "@/lib/credits";
import {
  formatCreditsLabel,
  formatMoneyFromCents,
} from "@/lib/creditsShared";
import {
  formatPassDate,
  formatPassesString,
  formatPassPlanLabel,
  formatPassStatusLabel,
  getPassesUiStrings,
} from "@/lib/passesI18n";
import { getAllPassPricing, PASS_KINDS } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getUniversityPassStatus } from "@/lib/vetting";

export default async function AccountPage() {
  const user = await getSessionUser();
  const s = getPassesUiStrings(user.preferredLanguage);
  const b = getBrandingUiStrings(user.preferredLanguage);

  if (user.isGuest) {
    return (
      <section className="panel space-y-3">
        <div className="kicker">Account &amp; API access</div>
        <h1>Sign in to manage your account</h1>
        <p>
          Create personal API tokens, review your API write activity, and check
          your passes and creator status.
        </p>
        <Link className="btn" href="/signin?next=/account">
          {s.signInButton}
        </Link>
      </section>
    );
  }

  const db = readDb();
  const userNorm = user.email.trim().toLowerCase();
  const accountRecord = db.accounts?.[userNorm];
  const tokens = listApiTokensForUser(db, user.email);
  const creditSummary = getUserCreditSummary(db, user.email);
  const pricing = getAllPassPricing();
  const managedUniversities = user.isStudentPinAccount
    ? []
    : db.universities
        .filter((u) => {
          const isOwner = u.ownerEmail.trim().toLowerCase() === userNorm;
          const isEditor =
            u.collabMode !== "solo" &&
            (u.collaborators ?? []).some(
              (c) => c.trim().toLowerCase() === userNorm,
            );
          return isOwner || isEditor;
        })
        .map((u) => ({
          id: u.id,
          name: u.name,
          isOwner: u.ownerEmail.trim().toLowerCase() === userNorm,
          status: getUniversityPassStatus(db, u.id, "branding"),
        }))
        .sort((a, bUni) => a.name.localeCompare(bUni.name));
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
          Signed in as <strong>{user.email}</strong>
          {!user.isStudentPinAccount && (
            <>
              {" "}
              · Creator vetting: <strong>{user.creatorStatus}</strong>
            </>
          )}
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
          {!user.isStudentPinAccount && (
            <Link className="btn compact pale" href="/passes">
              {s.managePassesLink}
            </Link>
          )}
          <Link className="btn compact pale" href="/passes/guide">
            Pass user guide →
          </Link>
          {user.isAdmin && (
            <Link className="btn compact pale" href="/admin">
              Admin vetting &amp; oversight
            </Link>
          )}
        </div>
      </section>

      {/* Four separate passes */}
      <section className="panel space-y-4" aria-labelledby="account-passes-heading">
        <div>
          <div className="kicker">{s.passesKicker}</div>
          <h2 id="account-passes-heading">{s.passesHeading}</h2>
          <p className="text-sm opacity-85 !mb-0">
            {user.isStudentPinAccount
              ? s.studentAccountFreeNote
              : s.passesSubtitle}
          </p>
        </div>

        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
          {PASS_KINDS.map((kind) => {
            const st = user.passes[kind];
            const priceInfo = pricing[kind];
            const isActive = st.active;
            const isExpired = st.reason === "expired";
            const isPendingApproval = st.reason === "not-approved";
            const showBuyButton =
              !user.isStudentPinAccount &&
              !isActive &&
              !isPendingApproval &&
              priceInfo.hasAnyPrice;

            const visual = getPassVisualTheme(kind);

            return (
              <article
                key={kind}
                className="rounded-xl border border-[#d9ded6] bg-[#faf9f4] p-4 flex flex-col justify-between gap-3"
                style={{ borderTop: `3px solid ${visual.stripe}` }}
              >
                <div className="space-y-1.5">
                  <div className="row between items-start gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PassEmblem kind={kind} size="md" />
                      <h3 className="text-base font-semibold !m-0">
                        {s.passNames[kind]}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                        isActive
                          ? "bg-[#edf6f1] text-[#1F6F54]"
                          : isExpired
                            ? "bg-[#fdf3ef] text-[#8A1F11]"
                            : "bg-[#f0eee6] text-[#506763]"
                      }`}
                    >
                      {isActive ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : isExpired || isPendingApproval ? (
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{formatPassStatusLabel(s, st.reason)}</span>
                    </span>
                  </div>

                  <p className="text-xs opacity-85 !m-0">
                    {s.passDescriptions[kind]}
                  </p>

                  {!user.isStudentPinAccount && (
                    <dl className="grid grid-cols-2 gap-1 pt-1 text-xs">
                      <div>
                        <dt className="opacity-70">{s.planLabel}</dt>
                        <dd className="font-semibold">
                          {formatPassPlanLabel(s, st.plan, user.isAdmin)}
                        </dd>
                      </div>
                      <div>
                        <dt className="opacity-70">{s.expiryLabel}</dt>
                        <dd className="font-semibold">
                          {st.expiresAt
                            ? formatPassesString(
                                isExpired ? s.endedOn : s.expiresOn,
                                {
                                  date: formatPassDate(
                                    st.expiresAt,
                                    user.preferredLanguage,
                                  ),
                                },
                              )
                            : isActive || isPendingApproval
                              ? s.noExpiry
                              : "—"}
                        </dd>
                      </div>
                    </dl>
                  )}

                  {st.requiresApproval && !user.isStudentPinAccount && (
                    <p className="text-[11px] opacity-75 !m-0">
                      {s.requiresApprovalNote}
                    </p>
                  )}
                </div>

                {!user.isStudentPinAccount && !isActive && !isPendingApproval && (
                  <div className="pt-1">
                    {showBuyButton ? (
                      <Link
                        className="btn compact"
                        href={priceInfo.returnPath}
                      >
                        {isExpired ? s.renewPassButton : s.buyPassButton}
                      </Link>
                    ) : (
                      <span className="text-xs opacity-75">
                        {s.priceNotSetNote}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {!user.isStudentPinAccount &&
          !user.isAdmin &&
          user.ngoStatus !== "approved" && (
            <p className="text-xs opacity-85 !mb-0">
              <strong>{s.ngoKicker}</strong>{" "}
              <Link href="/publish" className="underline font-semibold">
                {s.ngoHeading} →
              </Link>
            </p>
          )}
      </section>

      {/* Per-university Branding Passes */}
      {!user.isStudentPinAccount && (
        <section
          className="panel space-y-4"
          aria-labelledby="account-branding-passes-heading"
        >
          <div className="flex items-start gap-3">
            <PassEmblem kind="branding" size="md" className="mt-0.5" />
            <div>
              <div className="kicker">{b.accountSectionKicker}</div>
              <h2 id="account-branding-passes-heading">
                {b.accountSectionHeading}
              </h2>
              <p className="text-sm opacity-85 !mb-0">
                {b.accountSectionSubtitle}
              </p>
            </div>
          </div>

          {managedUniversities.length === 0 ? (
            <p className="text-sm opacity-80 !mb-0">
              {b.accountNoUniversities}
            </p>
          ) : (
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
              {managedUniversities.map((item) => {
                const st = item.status;
                const isActive = st.active;
                const isExpired = st.reason === "expired";
                const showBuy =
                  !isActive && pricing.branding.hasAnyPrice;
                const buyUrl = `/passes?pass=branding&university=${encodeURIComponent(item.id)}`;

                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-[#d9ded6] bg-[#faf9f4] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="row between items-start gap-2">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold !m-0">
                            <Link
                              href={`/university?id=${encodeURIComponent(item.id)}`}
                              className="hover:underline inline-flex items-center gap-1.5"
                            >
                              <Landmark
                                className="h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">{item.name}</span>
                            </Link>
                          </h3>
                          <span className="text-[11px] opacity-75">
                            {item.isOwner ? b.roleOwner : b.roleEditor}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                            isActive
                              ? st.isGracePeriod
                                ? "bg-[#fff4e5] text-[#8c3517]"
                                : "bg-[#edf6f1] text-[#1F6F54]"
                              : isExpired
                                ? "bg-[#fdf3ef] text-[#8A1F11]"
                                : "bg-[#f0eee6] text-[#506763]"
                          }`}
                        >
                          {isActive ? (
                            st.isGracePeriod ? (
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )
                          ) : (
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {formatBrandingStatusLabel(
                              b,
                              st.reason,
                              st.isGracePeriod,
                            )}
                          </span>
                        </span>
                      </div>

                      <dl className="grid grid-cols-2 gap-1 pt-1 text-xs">
                        <div>
                          <dt className="opacity-70">{s.planLabel}</dt>
                          <dd className="font-semibold">
                            {formatBrandingPlanLabel(b, st.plan, st.coveredBy)}
                          </dd>
                        </div>
                        <div>
                          <dt className="opacity-70">{s.expiryLabel}</dt>
                          <dd className="font-semibold">
                            {st.expiresAt
                              ? formatPassesString(
                                  isExpired ? s.endedOn : s.expiresOn,
                                  {
                                    date: formatPassDate(
                                      st.expiresAt,
                                      user.preferredLanguage,
                                    ),
                                  },
                                )
                              : isActive
                                ? s.noExpiry
                                : "—"}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {!isActive && (
                      <div className="pt-1">
                        {showBuy ? (
                          <Link className="btn compact" href={buyUrl}>
                            {isExpired
                              ? b.renewForUniversityButton
                              : b.buyForUniversityButton}
                          </Link>
                        ) : (
                          <span className="text-xs opacity-75">
                            {b.priceNotSetNote}
                          </span>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      <ApiTokensPanel initialTokens={tokens} />

      {!user.isStudentPinAccount && (
        <StripeConnectPanel
          initialConnected={Boolean(accountRecord?.stripeAccountId)}
          initialAccountId={accountRecord?.stripeAccountId}
          initialCardPaymentsStatus={
            accountRecord?.stripeCardPaymentsStatus ?? "unrequested"
          }
          initialRequirementsCount={accountRecord?.stripeRequirementsCount ?? 0}
          initialRequirementsSummary={accountRecord?.stripeRequirementsSummary}
          initialPayments={(db.stripeConnectPayments ?? []).filter(
            (p) => p.sellerEmail === user.email.toLowerCase(),
          )}
          stripeConfigured={Boolean(process.env.STRIPE_SECRET_KEY?.trim())}
        />
      )}

      <ApiAuditPanel initialEntries={audit.entries} isAdmin={user.isAdmin} />
    </div>
  );
}
