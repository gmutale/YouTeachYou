import { UniversityBuilder } from "@/components/UniversityBuilder";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb } from "@/lib/store";

export default async function UniversityPage() {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const visibleUniversities = db.universities.filter(
    (u) =>
      u.ownerEmail === user.email ||
      u.collaborators.includes(user.email) ||
      u.visibility === "public"
  );

  return (
    <UniversityBuilder
      initialUniversities={visibleUniversities}
      initialActiveId={prefs.activeUniversityId}
      currentUser={user}
    />
  );
}
