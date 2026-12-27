import { StreamsHub } from "@/components/StreamsHub";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { catalogue } from "@/lib/universities";

export default async function StreamsPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  const user = await getSessionUser();
  const db = readDb();
  const destinations = catalogue(db.universities, user.email).flatMap((u) =>
    u.courses
      .filter((c) => c.contribute)
      .map((c) => ({
        universityId: u.id,
        courseId: c.id,
        label: u.name + " · " + c.title,
      })),
  );
  return (
    <StreamsHub
      initialStreams={db.streams}
      destinations={destinations}
      guest={user.isGuest}
      initialFocusId={focus}
    />
  );
}
