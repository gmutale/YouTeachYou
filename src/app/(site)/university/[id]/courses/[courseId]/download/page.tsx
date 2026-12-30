import type { Metadata } from "next";
import Link from "next/link";
import { CourseDownloadClient } from "@/components/CourseDownloadClient";
import { UniversityFooterBar } from "@/components/UniversityFooterBar";
import { hasUniversityBranding, universityBrandStyle } from "@/lib/branding";
import { calculateCoursePackageSizes } from "@/lib/coursePackageSizes";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { listFreshCourseEnhancedAudio } from "@/lib/tts/service";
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
  if (!uni) return { title: "Download course — You Teach You" };
  const status = getUniversityPassStatus(db, uni.id, "branding");
  const view = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
    Date.now(),
    { brandingPassStatus: status },
  );
  if (!view || !status.active) {
    return { title: `${uni.name} — You Teach You` };
  }
  return {
    title: `Download — ${view.name} — You Teach You`,
    ...(view.iconUrl
      ? { icons: { icon: view.iconUrl, apple: view.iconUrl } }
      : {}),
    manifest: `/api/universities/${encodeURIComponent(view.id)}/manifest`,
  };
}

export default async function CourseDownloadPage({
  params,
}: {
  params: Promise<{ id: string; courseId: string }>;
}) {
  const { id, courseId } = await params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);

  if (!uni) {
    return (
      <section className="panel max-w-xl">
        <h1>Course unavailable</h1>
        <p>This university could not be found.</p>
        <Link href="/discover" className="btn compact">
          Explore universities
        </Link>
      </section>
    );
  }

  const brandingStatus = getUniversityPassStatus(db, uni.id, "branding");
  const baseView = universityView(
    uni,
    user.email,
    canPublishUniversity(db, uni.ownerEmail),
    Date.now(),
    { brandingPassStatus: brandingStatus },
  );
  const view = attachMediaVariantsToUniversityView(baseView, db);
  const course = view?.courses.find((c) => c.id === courseId);

  if (!view || !course || !course.study) {
    const nextPath = `/university/${encodeURIComponent(id)}/courses/${encodeURIComponent(courseId)}/download`;
    return (
      <section className="panel max-w-xl space-y-3">
        <h1>Sign in or enrol to download</h1>
        <p>
          You need to be enrolled in this course to see its files and save it
          for offline study.
        </p>
        <div className="row flow">
          {user.isGuest ? (
            <Link
              href={`/signin?next=${encodeURIComponent(nextPath)}`}
              className="btn compact"
            >
              Sign in
            </Link>
          ) : (
            <Link
              href={`/university?id=${encodeURIComponent(id)}&course=${encodeURIComponent(courseId)}`}
              className="btn compact"
            >
              Open course page
            </Link>
          )}
        </div>
      </section>
    );
  }

  const unlockedIds = new Set(
    course.items.filter((i) => !i.locked).map((i) => i.id),
  );
  const enhancedAudioRecords = user.voicePassActive
    ? listFreshCourseEnhancedAudio(db, {
        universityId: uni.id,
        courseId: course.id,
        activeItemIds: unlockedIds,
      })
    : [];
  const summary = calculateCoursePackageSizes(course.items, db.uploads, {
    enhancedAudioRecords,
  });

  const branded = hasUniversityBranding(view);
  return (
    <div
      className={branded ? "uni-branded" : undefined}
      style={universityBrandStyle(view)}
    >
      <CourseDownloadClient
        universityId={uni.id}
        universityName={uni.name}
        courseId={course.id}
        courseTitle={course.title}
        courseDepartment={course.department}
        ownerEmail={user.email}
        initialDataMode={user.dataMode}
        universityLowDataDefault={Boolean(view.defaultLowDataMode)}
        hasPass={user.voicePassActive}
        preferredLanguage={user.preferredLanguage}
        summary={summary}
      />
      <UniversityFooterBar
        universityName={view.name}
        footerText={view.footerText}
        footerLinks={view.footerLinks}
      />
    </div>
  );
}
