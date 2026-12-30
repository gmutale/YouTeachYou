import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import {
  cloneUniversity,
  CourseError,
  input,
  universityView,
} from "@/lib/universities";
import { cloneUniversityBrandingUploads } from "@/lib/uploads";
import { canPublishUniversity, getUniversityPassStatus } from "@/lib/vetting";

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
    const body = input(await req.json().catch(() => ({})));
    const db = readDb();
    const source = db.universities.find((u) => u.id === id);
    if (!source) throw new CourseError("University unavailable.", 404);

    const sourceApproved = canPublishUniversity(db, source.ownerEmail);
    const cloned = cloneUniversity(
      source,
      user.email,
      user.name,
      body,
      sourceApproved,
    );

    cloneUniversityBrandingUploads(db, source, cloned, user.email);
    db.universities.unshift(cloned);
    getOrCreatePreferences(db, user.email).activeUniversityId = cloned.id;
    writeDb(db);

    return Response.json(
      {
        university: universityView(
          cloned,
          user.email,
          canPublishUniversity(db, user.email),
          Date.now(),
          {
            brandingPassStatus: getUniversityPassStatus(
              db,
              cloned.id,
              "branding",
            ),
          },
        ),
      },
      { status: 201 },
    );
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
