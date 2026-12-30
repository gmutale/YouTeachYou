import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ChevronRight,
  Landmark,
  Radio,
  SlidersHorizontal,
  BookOpen,
} from "lucide-react";
import { getCreatorBuildQuota, listBuildsForUser } from "@/lib/ai/buildManager";
import { getAiBuildLimits, isAiProviderConfigured } from "@/lib/ai/config";
import {
  hasUniversityBranding,
  universityBrandStyle,
} from "@/lib/branding";
import { getVisibleCertificates } from "@/lib/certificates";
import { buildLearningPathView } from "@/lib/learningPaths";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getUpcomingMeetupRemindersForUser } from "@/lib/studyCircles";
import { catalogue } from "@/lib/universities";
import {
  canPublishUniversity,
  canViewStream,
  getUniversityPassStatus,
} from "@/lib/vetting";
import { CertificatesPanel } from "@/components/CertificatesPanel";
import { CourseCover } from "@/components/CourseCover";
import { MeetupReminderBanner } from "@/components/MeetupReminderBanner";
import { PromptToBuildPanel } from "@/components/PromptToBuildPanel";
import { ScheduleBadge } from "@/components/ScheduleControls";

export default async function HomePage() {
  const {
    email,
    isGuest,
    isStudentPinAccount,
    preferredLanguage,
    builderPaid,
    builderPassReason,
    passPricing,
  } = await getSessionUser();
  const db = readDb();
  const unis = catalogue(
    db.universities,
    email,
    (owner) => canPublishUniversity(db, owner),
    Date.now(),
    (u) => getUniversityPassStatus(db, u.id, "branding"),
  );
  const courses = unis.flatMap((u) =>
    u.courses
      .filter((c) => c.study)
      .map((c) => ({
        u,
        c,
        href: `/university?id=${u.id}&course=${c.id}#${c.id}`,
      })),
  );
  const next = courses.find(({ c }) => c.items.some((i) => !i.completed));
  const live = db.streams.find(
    (s) =>
      canViewStream(db, s, email) &&
      s.mode === "live-impromptu" &&
      courses.some(({ c }) =>
        c.items.some((i) => !i.completed && i.sourceStreamId === s.id),
      ),
  );
  const goals = db.goals.filter(
    (g) => !g.suggestedByUniversityId && g.ownerEmail === email,
  );
  const myCertificates = isGuest
    ? []
    : getVisibleCertificates(db, { viewerEmail: email }).filter(
        (c) => c.learnerEmail.toLowerCase() === email.toLowerCase(),
      );
  const newcomer = !unis.some((u) => u.mine);
  const invitations = unis.filter((u) => u.invited && !u.mine);
  const meetupReminders = isGuest
    ? []
    : getUpcomingMeetupRemindersForUser(db, { viewerEmail: email });
  const aiConfigured = isAiProviderConfigured();
  const aiQuota = isGuest
    ? undefined
    : getCreatorBuildQuota(db, email, getAiBuildLimits());
  const aiBuilds = isGuest ? [] : listBuildsForUser(db, email);
  return (
    <>
      {meetupReminders.length > 0 && (
        <MeetupReminderBanner
          reminders={meetupReminders}
          languageTag={preferredLanguage}
        />
      )}
      {invitations.map((u) => (
        <Link
          key={u.id}
          href={`/university?id=${u.id}`}
          className="row panel mb-4"
        >
          Invitation to {u.name} <ArrowRight size={17} />
        </Link>
      ))}
      {newcomer ? (
        <section className="landscape">
          <div className="kicker">
            <Landmark size={18} />
            Self-directed education
          </div>
          <h1>
            Build your own university.
            <br />
            Or enrol in one.
          </h1>
          <p>
            Take a single course, follow a whole curriculum or teach a subject
            you love.
          </p>
          <div className="row flow">
            <Link className="btn" href="/discover">
              Explore universities
            </Link>
            <Link
              className="btn pale"
              href={
                isGuest ? "/signin?next=/university?new=1" : "/university?new=1"
              }
            >
              Build your own
            </Link>
          </div>
        </section>
      ) : live ? (
        <section className="landscape">
          <div className="kicker">
            <Radio size={18} />
            Live in your course
          </div>
          <h1>{live.title.replace(/^Impromptu: /, "")}</h1>
          <p>
            {live.authorName} · {live.viewersCount} watching
          </p>
          <Link className="btn" href={`/streams?focus=${live.id}`}>
            Open lecture <ArrowRight size={17} />
          </Link>
        </section>
      ) : (
        <section
          className={
            next && hasUniversityBranding(next.u)
              ? "landscape uni-branded"
              : "landscape"
          }
          style={next ? universityBrandStyle(next.u) : undefined}
        >
          <div className="kicker">
            {next?.u.logoUrl ? (
              <Image
                src={next.u.logoUrl}
                alt=""
                width={20}
                height={20}
                unoptimized
                className="uni-logo h-5 w-5"
              />
            ) : (
              <BookOpen size={18} />
            )}
            {next ? `Continue studying · ${next.u.name}` : "My university"}
          </div>
          <h1>{next?.c.title ?? unis.find((u) => u.mine)?.name}</h1>
          <p>
            {next?.c.items.find((i) => !i.completed)?.title ??
              "Choose what to study or teach next."}
          </p>
          <Link className="btn" href={next?.href ?? "/university"}>
            {next ? "Open course" : "View university"} <ArrowRight size={17} />
          </Link>
        </section>
      )}
      {!isGuest && !isStudentPinAccount && (
        <PromptToBuildPanel
          languageTag={preferredLanguage}
          initialConfigured={aiConfigured}
          initialBuilderPaid={builderPaid}
          builderPassReason={builderPassReason}
          builderPriceConfigured={passPricing.builder.hasAnyPrice}
          isStudentAccount={isStudentPinAccount}
          initialQuota={aiQuota}
          initialBuilds={aiBuilds}
        />
      )}
      <div className="columns">
        <section>
          <div className="section-head">
            <h2>{newcomer ? "Explore courses" : "My courses"}</h2>
            <Link href={newcomer ? "/discover" : "/university"}>
              {newcomer ? "Discover" : "My university"} <ArrowRight size={16} />
            </Link>
          </div>
          {newcomer
            ? unis
                .flatMap((u) => u.courses.map((c) => ({ c, u })))
                .slice(0, 4)
                .map(({ u, c }) => {
                  const branded = hasUniversityBranding(u);
                  return (
                    <Link
                      key={c.id}
                      className={
                        branded
                          ? "course-row uni-branded course-offer-accent"
                          : "course-row"
                      }
                      style={universityBrandStyle(u)}
                      href={`/university?id=${u.id}&course=${c.id}#${c.id}`}
                    >
                      <CourseCover id={c.id} />
                      <div>
                        <div className="kicker">
                          {u.logoUrl && (
                            <Image
                              src={u.logoUrl}
                              alt=""
                              width={16}
                              height={16}
                              unoptimized
                              className="uni-logo h-4 w-4"
                            />
                          )}
                          {c.department}
                        </div>
                        <h3>{c.title}</h3>
                        <small>{u.name}</small>
                      </div>
                      <ChevronRight />
                    </Link>
                  );
                })
            : courses.map(({ c, u, href }) => {
                const branded = hasUniversityBranding(u);
                return (
                  <Link
                    key={c.id}
                    className={
                      branded
                        ? "course-row uni-branded course-offer-accent"
                        : "course-row"
                    }
                    style={universityBrandStyle(u)}
                    href={href}
                  >
                    <CourseCover id={c.id} />
                    <div>
                      <div className="kicker">
                        {u.logoUrl && (
                          <Image
                            src={u.logoUrl}
                            alt=""
                            width={16}
                            height={16}
                            unoptimized
                            className="uni-logo h-4 w-4"
                          />
                        )}
                        {c.department}
                      </div>
                      <h3>{c.title}</h3>
                      <small>
                        {c.items.filter((i) => i.completed).length} of {c.count}{" "}
                        complete ·{" "}
                        {u.visibility === "private"
                          ? "Private"
                          : u.editor
                            ? "Teaching"
                            : "Studying"}{" "}
                        · {u.name}
                      </small>
                    </div>
                    <ChevronRight />
                  </Link>
                );
              })}
          {!courses.length && !newcomer && (
            <Link href="/university" className="btn">
              Open my library
            </Link>
          )}
          {myCertificates.length > 0 && (
            <div className="mt-8 space-y-3">
              <div className="section-head">
                <h2>My certificates</h2>
                <Link href="/verify">
                  Verify a certificate <ArrowRight size={16} />
                </Link>
              </div>
              <CertificatesPanel initialCertificates={myCertificates} />
            </div>
          )}
        </section>
        <section>
          {isGuest ? (
            <>
              <div className="section-head">
                <h2>Live lectures</h2>
                <Link href="/streams">
                  All lectures <ArrowRight size={16} />
                </Link>
              </div>
              {db.streams
                .filter(
                  (s) =>
                    canViewStream(db, s, email) && s.mode === "live-impromptu",
                )
                .slice(0, 3)
                .map((s) => (
                  <Link
                    key={s.id}
                    className="block border-t py-4"
                    href={`/streams?focus=${s.id}`}
                  >
                    <div className="kicker">{s.authorName}</div>
                    {s.title.replace(/^Impromptu: /, "")}
                    {(s.startsAt || s.endsAt) && (
                      <div className="mt-1">
                        <ScheduleBadge
                          startsAt={s.startsAt}
                          endsAt={s.endsAt}
                          compact
                        />
                      </div>
                    )}
                  </Link>
                ))}
            </>
          ) : (
            <>
              <Link href="/portfolio" className="panel block mb-4">
                <div className="kicker">Learner portfolio</div>
                <h3>My portfolio</h3>
                <p>
                  Collect projects, hand-ins, teach-backs, and certificates —
                  private by default, shareable by link or PDF.
                </p>
              </Link>
              <div className="section-head">
                <h2>My goals</h2>
                <Link href="/goals">
                  All goals <ArrowRight size={16} />
                </Link>
              </div>
              {!goals.length && (
                <Link href="/goals" className="panel block">
                  Choose a goal and set your own level of guidance →
                </Link>
              )}
              {goals.slice(0, 2).map((g) => {
                const hasPath = (g.pathCourses?.length ?? 0) > 0;
                const pathView = hasPath
                  ? buildLearningPathView(db, g, email, {
                      preferredLanguage,
                    })
                  : null;
                const remaining = g.milestones.filter((m) => !m.completed);
                const complete = g.milestones.length - remaining.length;
                const nextCourseStep = pathView?.steps.find(
                  (s) => s.status === "next",
                );
                return (
                  <Link href="/goals" key={g.id} className="panel block mb-4">
                    <div className="kicker">
                      {hasPath ? `Learning path · ${g.discipline}` : g.discipline}
                    </div>
                    <h3>{pathView?.translatedTitle ?? g.title}</h3>
                    {(g.startsAt || g.endsAt) && (
                      <div className="mb-2">
                        <ScheduleBadge
                          startsAt={g.startsAt}
                          endsAt={g.endsAt}
                          compact
                        />
                      </div>
                    )}
                    {pathView ? (
                      <>
                        <progress
                          aria-label="Courses completed"
                          value={pathView.completedCoursesCount}
                          max={pathView.totalCoursesCount || 1}
                        />
                        <small>
                          {pathView.completedCoursesCount} of{" "}
                          {pathView.totalCoursesCount} courses complete
                        </small>
                        <p>
                          {nextCourseStep
                            ? "Next up · " + nextCourseStep.translatedTitle
                            : pathView.completedCoursesCount ===
                                pathView.totalCoursesCount
                              ? "All courses in this path complete"
                              : ""}
                        </p>
                      </>
                    ) : (
                      <>
                        <progress
                          aria-label="Milestones completed"
                          value={complete}
                          max={g.milestones.length || 1}
                        />
                        <small>
                          {complete} of {g.milestones.length} milestones complete
                        </small>
                        <p>{remaining[0] && "Next up · " + remaining[0].title}</p>
                      </>
                    )}
                    <b className="row">
                      <SlidersHorizontal size={16} />
                      Guidance set to {g.scaffoldingLevel}%
                    </b>
                  </Link>
                );
              })}
            </>
          )}
        </section>
      </div>
    </>
  );
}
