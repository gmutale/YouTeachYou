import { remixCourse } from "@/lib/remix";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { copyCourseToUniversity, CourseError, input } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return Response.json({ error: "Sign in first." }, { status: 401 });
  }

  try {
    const body = input(await req.json().catch(() => null));
    const courseId = typeof body.courseId === "string" ? body.courseId : "";
    const targetUniversityId =
      typeof body.targetUniversityId === "string"
        ? body.targetUniversityId
        : "";

    if (!courseId || !targetUniversityId) {
      throw new CourseError("Choose a course and a destination university.");
    }

    const db = readDb();
    const sourceUni = db.universities.find((u) => u.id === id);
    const targetUni = db.universities.find((u) => u.id === targetUniversityId);
    if (!sourceUni || !targetUni) {
      throw new CourseError("University unavailable.", 404);
    }

    // Cross-university course copies must follow course remixing rules and attribution.
    if (sourceUni.id !== targetUni.id) {
      const result = remixCourse(db, {
        sourceUniversityId: sourceUni.id,
        sourceCourseId: courseId,
        targetUniversityId: targetUni.id,
        actorEmail: user.email,
      });
      writeDb(db);
      return Response.json(
        {
          course: result.course,
          targetUniversityId: result.targetUniversityId,
          targetUniversityName: result.targetUniversityName,
        },
        { status: 201 },
      );
    }

    const sourceApproved = canPublishUniversity(db, sourceUni.ownerEmail);
    const copied = copyCourseToUniversity(
      sourceUni,
      courseId,
      targetUni,
      user.email,
      sourceApproved,
    );
    writeDb(db);

    return Response.json(
      {
        course: copied,
        targetUniversityId: targetUni.id,
        targetUniversityName: targetUni.name,
      },
      { status: 201 },
    );
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
