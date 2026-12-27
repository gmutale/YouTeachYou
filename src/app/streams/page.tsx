import { StreamsHub } from "@/components/StreamsHub";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb } from "@/lib/store";

export default async function StreamsPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const myUniversities = db.universities.filter(
    (u) =>
      u.ownerEmail === user.email ||
      u.collaborators.includes(user.email) ||
      u.collabMode === "open"
  );

  return (
    <StreamsHub
      initialStreams={db.streams}
      myUniversities={myUniversities}
      defaultUniId={prefs.activeUniversityId ?? myUniversities[0]?.id}
      initialFocusId={focus}
      totalCatalogCount={340 + db.streams.length}
    />
  );
}
