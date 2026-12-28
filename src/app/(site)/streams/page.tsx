import { StreamsHub } from "@/components/StreamsHub";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { catalogue } from "@/lib/universities";
import { canPublishUniversity, viewStream } from "@/lib/vetting";

export default async function StreamsPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const { focus } = await searchParams;
  const user = await getSessionUser();
  const db = readDb();
  const destinations = catalogue(db.universities, user.email, (owner) =>
    canPublishUniversity(db, owner),
  ).flatMap((u) =>
    u.courses
      .filter((c) => c.contribute)
      .map((c) => ({
        universityId: u.id,
        courseId: c.id,
        label: u.name + " · " + c.title,
      })),
  );
  const visibleStreams = db.streams
    .map((s) => viewStream(db, s, user.email))
    .filter((s) => s !== null);
  return (
    <StreamsHub
      initialStreams={visibleStreams}
      destinations={destinations}
      guest={user.isGuest}
      currentUserEmail={user.email}
      isAdmin={user.isAdmin}
      initialFocusId={focus}
    />
  );
}
