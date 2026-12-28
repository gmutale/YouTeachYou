"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Compass,
  Plus,
  Radio,
  Sparkles,
  UserCheck,
  UserPlus,
} from "lucide-react";
import type { Author, UserPreferences } from "@/lib/types";
import type { LectureStreamView } from "@/lib/vetting";

interface TrackingHubProps {
  initialPreferences: UserPreferences;
  authors: Author[];
  allTopics: string[];
  allStreams: LectureStreamView[];
}

export function TrackingHub({
  initialPreferences,
  authors,
  allTopics,
  allStreams,
}: TrackingHubProps) {
  const [prefs, setPrefs] = useState<UserPreferences>(initialPreferences);
  const [customTopic, setCustomTopic] = useState("");
  const [topics, setTopics] = useState<string[]>(allTopics);

  async function toggleTrack(kind: "topic" | "author", value: string) {
    const res = await fetch("/api/tracking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, value }),
    });
    if (res.ok) {
      const data = (await res.json()) as { preferences: UserPreferences };
      setPrefs(data.preferences);
    }
  }

  const trackedFeed = useMemo(() => {
    return allStreams.filter(
      (s) =>
        prefs.trackedTopics.includes(s.discipline) ||
        prefs.trackedAuthorIds.includes(s.authorId),
    );
  }, [allStreams, prefs]);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#173e38]">
          Follow subjects and authors
        </h2>
        <p className="mt-1 text-sm text-[#506763]">
          Track disciplines you wish to master, or follow specific authors for
          every lecture and note they generate.
        </p>
      </div>

      {/* Track Topics */}
      <section className="rounded-2xl border border-[#d9ded6] bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[#1F6F54]" />
            <h2 className="text-base font-bold text-[#173e38]">
              Track Content by Discipline
            </h2>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const t = customTopic.trim();
              if (!t) return;
              if (!topics.includes(t)) setTopics((prev) => [...prev, t]);
              if (!prefs.trackedTopics.includes(t)) toggleTrack("topic", t);
              setCustomTopic("");
            }}
          >
            <input
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder="Track custom topic..."
              className="rounded-lg border border-[#d9ded6] px-3 py-1.5 text-xs outline-none focus:border-[#173e38]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[#173e38] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {topics.map((topic) => {
            const tracked = prefs.trackedTopics.includes(topic);
            return (
              <button
                key={topic}
                type="button"
                onClick={() => toggleTrack("topic", topic)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  tracked
                    ? "border-[#1F6F54] bg-[#1F6F54] text-white"
                    : "border-[#d9ded6] bg-[#f4f5ef] text-[#4A4742] hover:border-[#173e38]"
                }`}
              >
                {tracked ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Plus className="h-3 w-3" />
                )}
                {topic}
              </button>
            );
          })}
        </div>
      </section>

      {/* Track Authors */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#b6421e]" />
          <h2 className="text-lg font-bold text-[#173e38]">
            Track Authors & Lecturers
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {authors.map((author) => {
            const following = prefs.trackedAuthorIds.includes(author.id);
            return (
              <div
                key={author.id}
                className="rounded-2xl border border-[#d9ded6] bg-white p-5 flex flex-col justify-between space-y-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-[#173e38]">
                          {author.name}
                        </h3>
                        {author.isLiveNow && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#b6421e] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                            LIVE
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs text-[#506763]">
                        {author.handle}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs text-[#4A4742] leading-relaxed">
                    {author.bio}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {author.disciplines.map((d) => (
                      <span
                        key={d}
                        className="rounded-md bg-[#f4f5ef] border border-[#d9ded6] px-2 py-0.5 font-mono text-[10px] text-[#506763]"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[#d9ded6] pt-3">
                  <span className="font-mono text-[11px] text-[#506763]">
                    {author.lectureCount} lectures ·{" "}
                    {author.followerCount.toLocaleString()} tracking
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleTrack("author", author.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      following
                        ? "bg-[#173e38] text-white"
                        : "border border-[#173e38] text-[#173e38] hover:bg-[#173e38] hover:text-white"
                    }`}
                  >
                    {following ? (
                      <>
                        <UserCheck className="h-3.5 w-3.5" />
                        Tracking
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" />
                        Track Author
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Personalized Tracked Feed */}
      <section className="rounded-2xl border border-[#d9ded6] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#173e38]">
            Your Tracked Feed ({trackedFeed.length})
          </h2>
          <Link
            href="/streams"
            className="text-xs font-semibold text-[#b6421e] hover:underline"
          >
            Open in Lecture Theater →
          </Link>
        </div>

        {trackedFeed.length === 0 ? (
          <p className="text-sm text-[#506763]">
            Select at least one topic or author above to populate your feed.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {trackedFeed.map((stream) => (
              <Link
                key={stream.id}
                href={`/streams?focus=${stream.id}`}
                className="rounded-xl border border-[#d9ded6] bg-[#f4f5ef] p-4 transition hover:border-[#173e38]"
              >
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[#506763]">{stream.discipline}</span>
                  {stream.locked ? (
                    <span className="text-[#8c3517] font-bold">PREVIEW</span>
                  ) : stream.mode === "live-impromptu" ? (
                    <span className="inline-flex items-center gap-1 text-[#b6421e] font-bold">
                      <Radio className="h-3 w-3" />
                      LIVE
                    </span>
                  ) : (
                    <span className="text-[#506763]">{stream.mode}</span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold text-[#173e38]">
                  {stream.title}
                </div>
                <div className="mt-1 text-xs text-[#506763]">
                  {stream.authorName} · {stream.durationMinutes}m
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
