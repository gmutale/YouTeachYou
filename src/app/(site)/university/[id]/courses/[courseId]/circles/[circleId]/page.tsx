import Link from "next/link";
import { StudyCircleView } from "@/components/StudyCircleView";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getStudyCircleView, StudyCircleError } from "@/lib/studyCircles";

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

  return (
    <StudyCircleView
      initialCircle={circle}
      ownerEmail={user.email}
      preferredLanguage={user.preferredLanguage}
    />
  );
}
