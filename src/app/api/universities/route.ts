import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb, writeDb } from "@/lib/store";
import {
  catalogue,
  CourseError,
  createUniversity,
  input,
  universityView,
} from "@/lib/universities";

export async function GET() {
  const user = await getSessionUser();
  const db = readDb();
  const universities = catalogue(db.universities, user.email);
  const preferred = db.preferences[user.email]?.activeUniversityId;
  const activeUniversityId =
    universities.find((u) => u.mine && u.id === preferred)?.id ??
    universities.find((u) => u.mine)?.id;
  return Response.json({ universities, activeUniversityId, user });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest)
    return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = input(await req.json().catch(() => null));
    const uni = createUniversity(user.email, user.name, body);
    const db = readDb();
    db.universities.unshift(uni);
    getOrCreatePreferences(db, user.email).activeUniversityId = uni.id;
    writeDb(db);
    return Response.json(
      { university: universityView(uni, user.email) },
      { status: 201 },
    );
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
