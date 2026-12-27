import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  changeUniversity,
  CourseError,
  input,
  universityView,
} from "@/lib/universities";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = input(await req.json().catch(() => null));
    const db = readDb();
    const uni = db.universities.find((u) => u.id === id);
    if (!uni) throw new CourseError("University unavailable.", 404);
    const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
    const actorApproved = isApprovedCreator(db, user.email);
    changeUniversity(uni, user.email, body, { ownerApproved, actorApproved });
    writeDb(db);
    return Response.json({
      university: universityView(uni, user.email, ownerApproved),
    });
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
