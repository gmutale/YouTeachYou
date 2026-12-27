import { TrackingHub } from "@/components/TrackingHub";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb } from "@/lib/store";

export default async function DiscoverPage() {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const allTopics = Array.from(
    new Set([
      ...db.streams.map((s) => s.discipline),
      ...db.authors.flatMap((a) => a.disciplines),
      ...prefs.trackedTopics,
    ])
  ).sort();

  return (
    <TrackingHub
      initialPreferences={prefs}
      authors={db.authors}
      allTopics={allTopics}
      allStreams={db.streams}
    />
  );
}
