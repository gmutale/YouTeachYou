import type { Metadata } from "next";
import Link from "next/link";
import { StudyCircleView } from "@/components/StudyCircleView";
import { UniversityFooterBar } from "@/components/UniversityFooterBar";
import { hasUniversityBranding, universityBrandStyle } from "@/lib/branding";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getStudyCircleView, StudyCircleError } from "@/lib/studyCircles";
import { universityView } from "@/lib/universities";
import { canPublishUniversity, getUniversityPassStatus } from "@/lib/vetting";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);
  if (!uni) return { title: "Study circle — You Teach You" };
  const status = getUniversityPassStatus(db, uni.id, "branding");
  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
    Date.now(),
    { brandingPassStatus: status },
  );
  if (!view || !status.active) {
    return { title: `Study circle — ${uni.name} — You Teach You` };
  }
  return {
    title: `Study circle — ${view.name} — You Teach You`,
    ...(view.iconUrl
      ? { icons: { icon: view.iconUrl, apple: view.iconUrl } }
      : {}),
    manifest: `/api/universities/${encodeURIComponent(view.id)}/manifest`,
  };
}

export default async function StudyCirclePage({
  params,
}: {
  params: Promise<{ id: string; courseId: string; circleId: string }>;
}) {
  const { id, courseId, circleId } = await params;
  const user = await getSessionUser();

  if (user.isGuest) {
    const nextPath = `/university/${encodeURIComponent(id)}/courses/${encodeURIComponent(courseId)}/circles/${encodeURIComponent(circleId)}`;
    return (
      <section className="panel max-w-xl space-y-3">
        <h1>Sign in to view this study circle</h1>
        <p>
          Study circles are private to learners enrolled in the course and the
          university&apos;s teachers.
        </p>
        <Link
          href={`/signin?next=${encodeURIComponent(nextPath)}`}
          className="btn compact"
        >
          Sign in
        </Link>
      </section>
    );
  }

  const db = readDb();
  let circle = null;
  let errorMessage: string | null = null;
  try {
    const found = getStudyCircleView(db, {
      circleId,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    if (found.universityId !== id || found.courseId !== courseId) {
      throw new StudyCircleError("Study circle not found.", 404);
    }
    circle = found;
  } catch (err) {
    errorMessage =
      err instanceof StudyCircleError
        ? err.message
        : "This study circle is unavailable.";
  }

  if (!circle) {
    return (
      <section className="panel max-w-xl space-y-3">
        <h1>Study circle unavailable</h1>
        <p>{errorMessage || "This study circle is unavailable."}</p>
        <Link
          href={`/university?id=${encodeURIComponent(id)}&course=${encodeURIComponent(courseId)}`}
          className="btn compact pale"
        >
          Back to course
        </Link>
      </section>
    );
  }

  const uni = db.universities.find((u) => u.id === id);
  const uniView = uni
    ? universityView(
        uni,
        user.email,
        canPublishUniversity(db, uni.ownerEmail),
        Date.now(),
        { brandingPassStatus: getUniversityPassStatus(db, uni.id, "branding") },
      )
    : null;
  const branded = Boolean(uniView && hasUniversityBranding(uniView));

  return (
    <div
      className={branded ? "uni-branded" : undefined}
      style={uniView ? universityBrandStyle(uniView) : undefined}
    >
      <StudyCircleView
        initialCircle={circle}
        ownerEmail={user.email}
        preferredLanguage={user.preferredLanguage}
      />
      {uniView && (
        <UniversityFooterBar
          universityName={uniView.name}
          footerText={uniView.footerText}
          footerLinks={uniView.footerLinks}
        />
      )}
    </div>
  );
}
