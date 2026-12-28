import { remixCourse } from "@/lib/remix";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { CourseError, input } from "@/lib/universities";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return Response.json(
      { error: "Sign in as a teacher or university admin to remix a course." },
      { status: 401 },
    );
  }

  try {
    const body = input(await req.json().catch(() => null));
    const targetUniversityId =
      typeof body.targetUniversityId === "string"
        ? body.targetUniversityId.trim()
        : "";
    if (!targetUniversityId) {
      throw new CourseError("Choose a destination university for your remix.");
    }

    const db = readDb();
    const result = remixCourse(db, {
      sourceUniversityId: id,
      sourceCourseId: courseId,
      targetUniversityId,
      actorEmail: user.email,
    });
    writeDb(db);

    return Response.json(
      {
        course: result.course,
        quizzesCount: result.quizzes.length,
        copiedUploadCount: result.copiedUploadFilenames.length,
        filesCopied: Boolean(result.course.remixOrigin?.filesCopied),
        targetUniversityId: result.targetUniversityId,
        targetUniversityName: result.targetUniversityName,
        courseUrl: `/university?id=${encodeURIComponent(result.targetUniversityId)}&course=${encodeURIComponent(result.course.id)}#${encodeURIComponent(result.course.id)}`,
      },
      { status: 201 },
    );
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
