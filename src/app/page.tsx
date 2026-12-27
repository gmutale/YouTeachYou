import Link from "next/link";
import {
  ArrowRight,
  Compass,
  Globe,
  GraduationCap,
  Lock,
  Radio,
  Sliders,
  Users,
} from "lucide-react";
import { getSessionUser } from "@/lib/session";
import { getOrCreatePreferences, readDb } from "@/lib/store";

export default async function HomePage() {
  const user = await getSessionUser();
  const db = readDb();
  const prefs = getOrCreatePreferences(db, user.email);

  const myUnis = db.universities.filter(
    (u) => u.ownerEmail === user.email || u.collaborators.includes(user.email)
  );
  const activeUni =
    myUnis.find((u) => u.id === prefs.activeUniversityId) ?? myUnis[0];

  const liveStreams = db.streams.filter((s) => s.mode === "live-impromptu");
  const myGoals = db.goals.filter((g) => g.ownerEmail === user.email);
  const trackedStreams = db.streams.filter(
    (s) =>
      prefs.trackedTopics.includes(s.discipline) ||
      prefs.trackedAuthorIds.includes(s.authorId)
  );

  return (
    <div className="space-y-8">
      {/* Manifesto Hero */}
      <section className="rounded-2xl border border-[#E2DDD5] bg-white p-6 sm:p-10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E2DDD5] bg-[#F7F5F0] px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-[#64615B]">
              <span className="h-2 w-2 rounded-full bg-[#D94E28]" />
              Unapologetic Self-Directed Education
            </div>
            <h1 className="mt-4 text-3xl sm:text-5xl font-bold tracking-tight text-[#121316] leading-[1.08]">
              Build your own university.
              <span className="block text-[#64615B]">
                Total freedom, zero gatekeepers.
              </span>
            </h1>
            <p className="mt-4 text-base text-[#4A4742] leading-relaxed">
              Create, curate, and collaborate on your own terms. Keep your vault
              private or open it to the world. Stream scheduled or impromptu
              lectures. Track topics or authors. Choose 0% hand-holding or 100%
              scaffolding.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/university"
              className="inline-flex items-center gap-2 rounded-xl bg-[#121316] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#2B2D33]"
            >
              <GraduationCap className="h-4 w-4" />
              Open My University
            </Link>
            <Link
              href="/streams"
              className="inline-flex items-center gap-2 rounded-xl bg-[#D94E28] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#B83E1D]"
            >
              <Radio className="h-4 w-4" />
              {liveStreams.length} Live Lectures
            </Link>
          </div>
        </div>

        {/* Four Pillars Strip */}
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-[#E2DDD5] pt-6">
          <div className="rounded-xl bg-[#FAF8F4] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64615B]">
              <Lock className="h-3.5 w-3.5 text-[#121316]" />
              Privacy & Collab
            </div>
            <p className="mt-1.5 text-sm font-medium text-[#121316]">
              Private vault, invite-only, or open co-creation. Your call.
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF8F4] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64615B]">
              <Radio className="h-3.5 w-3.5 text-[#D94E28]" />
              340+ Lecture Streams
            </div>
            <p className="mt-1.5 text-sm font-medium text-[#121316]">
              Scheduled seminars & spontaneous impromptu whiteboard sessions.
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF8F4] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64615B]">
              <Compass className="h-3.5 w-3.5 text-[#1F6F54]" />
              Track Content or Authors
            </div>
            <p className="mt-1.5 text-sm font-medium text-[#121316]">
              Follow disciplines you care about or creators you trust.
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF8F4] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64615B]">
              <Sliders className="h-3.5 w-3.5 text-[#121316]" />
              0% – 100% Scaffolding
            </div>
            <p className="mt-1.5 text-sm font-medium text-[#121316]">
              Total sovereign control or step-by-step guided help.
            </p>
          </div>
        </div>
      </section>

      {/* Command Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Active University Card */}
        <section className="rounded-2xl border border-[#E2DDD5] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-[#64615B]">
                Active University
              </span>
              {activeUni && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#E2DDD5] bg-[#F7F5F0] px-2.5 py-0.5 font-mono text-[11px] text-[#121316]">
                  {activeUni.visibility === "private" ? (
                    <Lock className="h-3 w-3" />
                  ) : activeUni.visibility === "public" ? (
                    <Globe className="h-3 w-3" />
                  ) : (
                    <Users className="h-3 w-3" />
                  )}
                  {activeUni.visibility}
                </span>
              )}
            </div>

            {activeUni ? (
              <>
                <h2 className="mt-3 text-xl font-bold text-[#121316]">
                  {activeUni.name}
                </h2>
                <p className="mt-1 text-xs italic text-[#64615B]">
                  “{activeUni.motto}”
                </p>
                <div className="mt-4 space-y-2">
                  {activeUni.courses.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-lg border border-[#E2DDD5] bg-[#FAF8F4] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#121316] truncate">
                        {c.title}
                      </span>
                      <span className="font-mono text-[#64615B] shrink-0 ml-2">
                        {c.items.length} items
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-[#64615B]">
                No university created yet. Start your own in seconds.
              </p>
            )}
          </div>

          <Link
            href="/university"
            className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#121316] hover:text-[#D94E28]"
          >
            Manage curriculum & privacy
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* Live Impromptu Lectures */}
        <section className="rounded-2xl border border-[#E2DDD5] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-[#D94E28] font-semibold">
                Streaming Now · Impromptu
              </span>
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#D94E28] animate-pulse" />
            </div>

            <div className="mt-4 space-y-3">
              {liveStreams.slice(0, 3).map((stream) => (
                <Link
                  key={stream.id}
                  href={`/streams?focus=${stream.id}`}
                  className="block rounded-xl border border-[#E2DDD5] bg-[#FAF8F4] p-3 transition hover:border-[#121316]"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#64615B]">
                    <span>{stream.discipline}</span>
                    <span>{stream.viewersCount} watching</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#121316] line-clamp-1">
                    {stream.title}
                  </div>
                  <div className="mt-0.5 text-xs text-[#64615B]">
                    {stream.authorName} · {stream.authorHandle}
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <Link
            href="/streams"
            className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#121316] hover:text-[#D94E28]"
          >
            Browse all streams or go live
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* Goals & Tracked Feed */}
        <section className="rounded-2xl border border-[#E2DDD5] bg-white p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-[#64615B]">
                Goals & Scaffolding
              </span>
              <span className="font-mono text-xs text-[#1F6F54] font-semibold">
                {myGoals.length} active
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {myGoals.slice(0, 2).map((goal) => (
                <div
                  key={goal.id}
                  className="rounded-xl border border-[#E2DDD5] bg-[#FAF8F4] p-3"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#64615B]">{goal.discipline}</span>
                    <span className="font-semibold text-[#121316]">
                      {goal.scaffoldingLevel}% Scaffolding
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#121316]">
                    {goal.title}
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-[#E2DDD5] overflow-hidden">
                    <div
                      className="h-full bg-[#1F6F54]"
                      style={{ width: `${goal.scaffoldingLevel}%` }}
                    />
                  </div>
                </div>
              ))}

              <div className="rounded-xl border border-dashed border-[#D6CFC4] p-3 text-xs text-[#64615B]">
                Tracking{" "}
                <strong className="text-[#121316]">
                  {prefs.trackedTopics.length} topics
                </strong>{" "}
                and{" "}
                <strong className="text-[#121316]">
                  {prefs.trackedAuthorIds.length} authors
                </strong>{" "}
                ({trackedStreams.length} matching lectures).
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between">
            <Link
              href="/goals"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#121316] hover:text-[#D94E28]"
            >
              Adjust scaffolding
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/discover"
              className="text-xs font-medium text-[#64615B] hover:text-[#121316]"
            >
              Tracked feed →
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
