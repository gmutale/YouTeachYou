import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ScheduleBadge } from "@/components/ScheduleControls";
import { TrackingHub } from "@/components/TrackingHub";
import {
  hasUniversityBranding,
  universityBrandStyle,
} from "@/lib/branding";
import { getPublicUserCreditBalanceCents } from "@/lib/credits";
import { formatCreditsLabel } from "@/lib/creditsShared";
import {
  formatCourseListingLabel,
  formatRemixTermsLabel,
} from "@/lib/remixShared";
import { createReviewTranslator } from "@/lib/reviewI18n";
import { getPublicCourseReviewSummaryForDiscover } from "@/lib/reviews";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb } from "@/lib/store";
import { catalogue } from "@/lib/universities";
import {
  canPublishUniversity,
  getUniversityPassStatus,
  viewStream,
} from "@/lib/vetting";

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);
  const visibleStreams = db.streams
    .map((s) => viewStream(db, s, user.email))
    .filter((s) => s !== null);
  const allTopics = Array.from(
    new Set([
      ...visibleStreams.map((s) => s.discipline),
      ...db.authors.flatMap((a) => a.disciplines),
      ...prefs.trackedTopics,
    ]),
  ).sort();
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().toLowerCase() : "";
  const results = catalogue(
    db.universities,
    user.email,
    (owner) => canPublishUniversity(db, owner),
    Date.now(),
    (u) => getUniversityPassStatus(db, u.id, "branding"),
  ).filter((u) => u.listed || u.previewOnly);
  const { t: tReview } = createReviewTranslator(user.preferredLanguage);
  const rawUniMap = new Map(db.universities.map((u) => [u.id, u]));
  return (
    <>
      <h1>Discover</h1>
      <p>
        Take a single course or enrol in a university to follow its curriculum.
      </p>
      <form className="row fields search-bar" action="/discover">
        <input
          name="q"
          type="search"
          aria-label="Find a university or course"
          defaultValue={query}
          placeholder="University, course, teacher or subject"
        />
        <button className="btn">Search</button>
      </form>
      <div className="catalogue mb-10">
        {results.map((u) => {
          const match = [u.name, u.ownerName].some((t) =>
            t.toLowerCase().includes(query),
          );
          const courses = u.courses
            .filter((c) => c.included || c.separate)
            .filter(
              (c) =>
                match ||
                [c.title, c.department].some((t) =>
                  t.toLowerCase().includes(query),
                ),
            );
          if (!match && !courses.length) return null;
          const branded = hasUniversityBranding(u);
          const rawUni = rawUniMap.get(u.id);
          const ownerCredits = rawUni
            ? getPublicUserCreditBalanceCents(db, rawUni.ownerEmail)
            : null;
          return (
            <section
              key={u.id}
              className={branded ? "panel uni-branded" : "panel"}
              style={universityBrandStyle(u)}
            >
              <div className="kicker">
                {u.logoUrl && (
                  <Image
                    src={u.logoUrl}
                    alt=""
                    width={22}
                    height={22}
                    unoptimized
                    className="uni-logo h-[22px] w-[22px]"
                  />
                )}
                {u.invited ? "Invitation" : u.visibility} · {u.ownerName}
                {typeof ownerCredits === "number"
                  ? ` · ${formatCreditsLabel(ownerCredits)}`
                  : ""}
                {u.locked ? " · Preview" : ""}
              </div>
              <h2>
                <Link href={`/university?id=${u.id}`}>{u.name}</Link>
              </h2>
              <p>{u.motto}</p>
              {(u.startsAt || u.endsAt) && (
                <div className="mb-3">
                  <ScheduleBadge
                    startsAt={u.startsAt}
                    endsAt={u.endsAt}
                    compact
                  />
                </div>
              )}
              {courses.map((c) => {
                const rawUni = rawUniMap.get(u.id);
                const publicReviews = rawUni
                  ? getPublicCourseReviewSummaryForDiscover(db, rawUni, c)
                  : null;
                const publicReviewCount = publicReviews?.totalPublicReviews ?? 0;
                return (
                <Link
                  key={c.id}
                  href={`/university?id=${u.id}&course=${c.id}#${c.id}`}
                  className={
                    branded ? "entry block course-offer-accent" : "entry block"
                  }
                >
                  <span className="font-semibold">{c.title}</span>{" "}
                  <small>
                    {" "}
                    · {c.department} ·{" "}
                    {c.locked
                      ? "Preview · opens soon"
                      : c.separate
                        ? "Available separately"
                        : "University only"}
                    {c.listingType === "paid"
                      ? ` · ${formatCourseListingLabel(c.listingType, c.priceCents, c.priceCurrency)}`
                      : ""}
                    {c.isRemixable
                      ? ` · ${formatRemixTermsLabel(c.remixSettings)}`
                      : ""}
                    {publicReviewCount > 0
                      ? ` · ${
                          publicReviewCount === 1
                            ? tReview("discoverReviewCountSingle", {
                                count: publicReviewCount,
                              })
                            : tReview("discoverReviewCountPlural", {
                                count: publicReviewCount,
                              })
                        }`
                      : ""}
                  </small>
                  {(c.startsAt || c.endsAt) && (
                    <span className="mt-1 block">
                      <ScheduleBadge
                        startsAt={c.startsAt}
                        endsAt={c.endsAt}
                        parentWindow={{ startsAt: u.startsAt, endsAt: u.endsAt }}
                        compact
                      />
                    </span>
                  )}
                </Link>
                );
              })}
              <Link className="text-link" href={`/university?id=${u.id}`}>
                View university <ArrowRight size={16} />
              </Link>
            </section>
          );
        })}
        <p className="only:block hidden">
          No matching offers. Try another search.
        </p>
      </div>
      {user.isGuest ? (
        <Link className="btn" href="/signin">
          Sign in to follow authors and subjects
        </Link>
      ) : (
        <TrackingHub
          initialPreferences={prefs}
          authors={db.authors}
          allTopics={allTopics}
          allStreams={visibleStreams}
        />
      )}
    </>
  );
}
