"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  BookmarkPlus,
  Calendar,
  Clock,
  Eye,
  Lock,
  MessageSquarePlus,
  Play,
  Plus,
  Radio,
  Search,
  Video,
} from "lucide-react";
import type { StreamMode } from "@/lib/types";
import type { LectureStreamView } from "@/lib/vetting";
import { ReadAloudBlock } from "./ReadAloud";
import { ScheduleBadge, ScheduleFields } from "./ScheduleControls";

interface StreamsHubProps {
  initialStreams: LectureStreamView[];
  destinations: { universityId: string; courseId: string; label: string }[];
  guest: boolean;
  currentUserEmail?: string;
  isAdmin?: boolean;
  initialFocusId?: string;
}

export function StreamsHub({
  initialStreams,
  destinations,
  guest,
  currentUserEmail = "",
  isAdmin = false,
  initialFocusId,
}: StreamsHubProps) {
  const [streams, setStreams] = useState<LectureStreamView[]>(initialStreams);
  const [modeFilter, setModeFilter] = useState<"all" | StreamMode>("all");
  const [disciplineFilter, setDisciplineFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [focusedId, setFocusedId] = useState<string>(
    initialFocusId && initialStreams.some((s) => s.id === initialFocusId)
      ? initialFocusId
      : (initialStreams[0]?.id ?? ""),
  );

  const [showGoLive, setShowGoLive] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDiscipline, setNewDiscipline] = useState("Distributed Systems");
  const [newMode, setNewMode] = useState<StreamMode>("live-impromptu");
  const [newScheduledFor, setNewScheduledFor] = useState(
    "Tomorrow · 17:00 UTC",
  );
  const [newStartsAt, setNewStartsAt] = useState("");
  const [newEndsAt, setNewEndsAt] = useState("");
  const [newAllowPreview, setNewAllowPreview] = useState(false);
  const [newDescription, setNewDescription] = useState("");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSaved, setScheduleSaved] = useState<string | null>(null);

  const [noteText, setNoteText] = useState("");
  const [destination, setDestination] = useState("");
  const [curatedToast, setCuratedToast] = useState<string | null>(null);

  const disciplines = useMemo(
    () => Array.from(new Set(streams.map((s) => s.discipline))).sort(),
    [streams],
  );

  const filtered = useMemo(() => {
    return streams.filter((s) => {
      if (modeFilter !== "all" && s.mode !== modeFilter) return false;
      if (disciplineFilter !== "all" && s.discipline !== disciplineFilter)
        return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          s.title.toLowerCase().includes(q) ||
          s.authorName.toLowerCase().includes(q) ||
          s.topic.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [streams, modeFilter, disciplineFilter, query]);

  const focusedStream =
    streams.find((s) => s.id === focusedId) ?? filtered[0] ?? null;

  async function handleCreateStream(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setStreamError(null);
    const res = await fetch("/api/streams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newTitle,
        discipline: newDiscipline,
        mode: newMode,
        scheduledFor: newScheduledFor,
        startsAt: newStartsAt || undefined,
        endsAt: newEndsAt || undefined,
        allowPreview: newAllowPreview,
        description: newDescription,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { stream: LectureStreamView };
      setStreams((prev) => [data.stream, ...prev]);
      setFocusedId(data.stream.id);
      setShowGoLive(false);
      setNewTitle("");
      setNewDescription("");
      setNewStartsAt("");
      setNewEndsAt("");
      setNewAllowPreview(false);
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setStreamError(err.error || "Could not create lecture.");
    }
  }

  async function handleUpdateStreamSchedule(
    e: React.FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();
    if (!focusedStream) return;
    setScheduleError(null);
    setScheduleSaved(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch(`/api/streams/${focusedStream.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startsAt: String(fd.get("startsAt") ?? ""),
        endsAt: String(fd.get("endsAt") ?? ""),
        allowPreview: fd.get("allowPreview") === "true",
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { stream: LectureStreamView };
      setStreams((prev) =>
        prev.map((s) => (s.id === data.stream.id ? data.stream : s)),
      );
      setScheduleSaved("Strict schedule saved.");
      setTimeout(() => setScheduleSaved(null), 2500);
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setScheduleError(err.error || "Could not update schedule.");
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!focusedStream || !noteText.trim()) return;
    const res = await fetch(`/api/streams/${focusedStream.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: noteText, timestamp: "LIVE" }),
    });
    if (res.ok) {
      const data = (await res.json()) as { stream: LectureStreamView };
      setStreams((prev) =>
        prev.map((s) => (s.id === data.stream.id ? data.stream : s)),
      );
      setNoteText("");
    }
  }

  async function handleCurateToUniversity(stream: LectureStreamView) {
    const target = destinations.find((d) => d.courseId === destination);
    if (!target) return;
    const res = await fetch(`/api/universities/${target.universityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "addItem",
        courseId: target.courseId,
        item: {
          type: "lecture",
          title: stream.title,
          authorName: stream.authorName,
          sourceStreamId: stream.id,
          notes: `${stream.discipline} · ${stream.durationMinutes}m`,
        },
      }),
    });
    if (res.ok) {
      setCuratedToast(`Added to ${target.label}`);
      setTimeout(() => setCuratedToast(null), 2500);
    } else setCuratedToast("Could not add the lecture. Check your access.");
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="font-mono text-xs uppercase tracking-wider text-[#506763]">
            {streams.length} Lectures · Scheduled & Impromptu
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#173e38]">
            Lectures
          </h1>
        </div>
        {guest ? (
          <Link className="btn" href="/signin">
            Sign in to teach
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setShowGoLive((s) => !s)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#b6421e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#B83E1D]"
          >
            <Plus className="h-4 w-4" />
            Go Live / Schedule Lecture
          </button>
        )}
      </div>

      {/* Go Live / Schedule Form */}
      {showGoLive && (
        <form
          onSubmit={handleCreateStream}
          className="rounded-2xl border border-[#173e38] bg-white p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-[#173e38]">
            Start an Impromptu Stream or Schedule a Seminar
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">
                Lecture Title *
              </label>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Impromptu: Reading the Original Unix Paper Live"
                className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm outline-none focus:border-[#173e38]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Discipline
              </label>
              <input
                value={newDiscipline}
                onChange={(e) => setNewDiscipline(e.target.value)}
                className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm outline-none focus:border-[#173e38]"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Mode</label>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as StreamMode)}
                className="w-full rounded-lg border border-[#d9ded6] bg-white px-3 py-2 text-sm"
              >
                <option value="live-impromptu">
                  Impromptu — Go Live Immediately
                </option>
                <option value="scheduled">Scheduled — Future Seminar</option>
              </select>
            </div>
            {newMode === "scheduled" && (
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Scheduled Time
                </label>
                <input
                  value={newScheduledFor}
                  onChange={(e) => setNewScheduledFor(e.target.value)}
                  className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="What will you cover?"
              className="w-full rounded-lg border border-[#d9ded6] px-3 py-2 text-sm"
            />
          </div>
          <ScheduleFields
            startsAt={newStartsAt}
            endsAt={newEndsAt}
            allowPreview={newAllowPreview}
            compact
            onChange={({ startsAt, endsAt, allowPreview }) => {
              setNewStartsAt(startsAt);
              setNewEndsAt(endsAt);
              setNewAllowPreview(allowPreview);
            }}
            helperText="Optional strict start and end date/time. Outside this window, only you can view this lecture unless preview is enabled."
          />
          {streamError && (
            <div className="text-xs text-[#8A1F11]" role="alert">
              {streamError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowGoLive(false)}
              className="rounded-lg border border-[#d9ded6] px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#b6421e] px-4 py-2 text-xs font-semibold text-white"
            >
              {newMode === "live-impromptu" ? "Launch Live Now" : "Schedule"}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between rounded-2xl border border-[#d9ded6] bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: "All Streams" },
              { id: "live-impromptu", label: "Impromptu Live" },
              { id: "scheduled", label: "Scheduled" },
              { id: "recorded", label: "Recorded" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModeFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                modeFilter === tab.id
                  ? "bg-[#173e38] text-white"
                  : "bg-[#f4f5ef] text-[#4A4742] hover:bg-[#EAE5DC]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="rounded-lg border border-[#d9ded6] bg-[#f4f5ef] px-3 py-1.5 text-xs font-medium"
          >
            <option value="all">All Disciplines</option>
            {disciplines.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#506763] absolute left-2.5 top-2.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lectures or authors..."
              className="rounded-lg border border-[#d9ded6] bg-[#f4f5ef] pl-8 pr-3 py-1.5 text-xs outline-none focus:border-[#173e38]"
            />
          </div>
        </div>
      </div>

      {/* Main Split: Stream Catalog + Theater */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Stream List */}
        <div className="lg:col-span-5 space-y-3">
          {filtered.map((stream) => {
            const active = focusedStream?.id === stream.id;
            return (
              <button
                key={stream.id}
                type="button"
                onClick={() => setFocusedId(stream.id)}
                className={`w-full text-left rounded-2xl border p-4 transition ${
                  active
                    ? "border-[#173e38] bg-white shadow-xs"
                    : "border-[#d9ded6] bg-white/70 hover:border-[#173e38] hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#506763]">{stream.discipline}</span>
                  {stream.locked ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#fff0de] border border-[#e8c6a2] px-2 py-0.5 text-[10px] font-semibold text-[#8c3517]">
                      <Lock className="h-2.5 w-2.5" />
                      PREVIEW
                    </span>
                  ) : stream.mode === "live-impromptu" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#b6421e] px-2 py-0.5 text-[10px] font-semibold text-white">
                      <Radio className="h-2.5 w-2.5" />
                      IMPROMPTU LIVE
                    </span>
                  ) : stream.mode === "scheduled" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EAE5DC] px-2 py-0.5 text-[10px] font-semibold text-[#173e38]">
                      <Calendar className="h-2.5 w-2.5" />
                      {stream.scheduledFor}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#f4f5ef] border border-[#d9ded6] px-2 py-0.5 text-[10px] text-[#506763]">
                      <Video className="h-2.5 w-2.5" />
                      RECORDED
                    </span>
                  )}
                </div>

                <h3 className="mt-2 text-sm font-bold text-[#173e38]">
                  {stream.title}
                </h3>
                {(stream.startsAt || stream.endsAt) && (
                  <div className="mt-1.5">
                    <ScheduleBadge
                      startsAt={stream.startsAt}
                      endsAt={stream.endsAt}
                      compact
                    />
                  </div>
                )}
                <div className="mt-1.5 flex items-center justify-between text-xs text-[#506763]">
                  <span>
                    {stream.authorName} ({stream.authorHandle})
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Eye className="h-3 w-3" />
                    {stream.viewersCount}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Theater Stage */}
        <div className="lg:col-span-7">
          {focusedStream ? (
            <div className="rounded-2xl border border-[#d9ded6] bg-white overflow-hidden sticky top-20">
              {/* Simulated Video/Whiteboard Stage */}
              <div className="bg-[#173e38] p-6 text-white">
                <div className="flex items-center justify-between text-xs font-mono text-white/70">
                  <span className="inline-flex items-center gap-2">
                    {focusedStream.mode === "live-impromptu" && (
                      <span className="inline-flex items-center gap-1.5 rounded bg-[#b6421e] px-2 py-0.5 text-[10px] font-bold text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        LIVE IMPROMPTU
                      </span>
                    )}
                    <span>{focusedStream.discipline}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {focusedStream.durationMinutes} min
                  </span>
                </div>

                <div className="my-8 flex flex-col items-center justify-center rounded-xl border border-white/15 bg-white/5 py-10 px-4 text-center">
                  <div
                    className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg ${
                      focusedStream.locked ? "bg-white/15" : "bg-[#b6421e]"
                    }`}
                  >
                    {focusedStream.locked ? (
                      <Lock className="h-6 w-6" />
                    ) : (
                      <Play className="h-6 w-6 ml-0.5" />
                    )}
                  </div>
                  <h2 className="mt-4 text-lg font-bold max-w-lg">
                    {focusedStream.title}
                  </h2>
                  <p className="mt-1 text-xs text-white/70">
                    {focusedStream.locked
                      ? `Preview by ${focusedStream.authorName} · Content unlocks at the scheduled start time`
                      : `Streaming by ${focusedStream.authorName} · ${focusedStream.viewersCount} scholars in room`}
                  </p>
                  {(focusedStream.startsAt || focusedStream.endsAt) && (
                    <div className="mt-3">
                      <ScheduleBadge
                        startsAt={focusedStream.startsAt}
                        endsAt={focusedStream.endsAt}
                        compact
                      />
                    </div>
                  )}
                </div>

                {!focusedStream.locked && (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-white/80 max-w-md">
                      {focusedStream.description}
                    </p>
                    {destinations.length > 0 && (
                      <div className="w-full">
                        <label>
                          Save this lecture to
                          <select
                            className="block w-full bg-white text-black p-2 rounded-lg my-2"
                            value={destination}
                            onChange={(e) => setDestination(e.target.value)}
                          >
                            <option value="">Choose a course</option>
                            {destinations.map((d) => (
                              <option key={d.courseId} value={d.courseId}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="btn pale"
                          disabled={!destination}
                          onClick={() => handleCurateToUniversity(focusedStream)}
                        >
                          <BookmarkPlus size={16} /> Add to course
                        </button>
                        <div role="status">{curatedToast}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Syllabus & Live Notes */}
              <div className="p-6 space-y-5">
                {!guest &&
                  (focusedStream.ownerEmail === currentUserEmail || isAdmin) && (
                    <details
                      key={`${focusedStream.id}-${focusedStream.startsAt ?? ""}-${focusedStream.endsAt ?? ""}-${focusedStream.allowPreview ? "1" : "0"}`}
                      className="rounded-xl border border-[#d9ded6] bg-[#f4f5ef] px-4 py-2.5"
                    >
                      <summary className="text-xs font-semibold text-[#173e38]">
                        Strict start &amp; end dates
                      </summary>
                      <form
                        onSubmit={handleUpdateStreamSchedule}
                        className="mt-3 space-y-3"
                      >
                        <ScheduleFields
                          startsAt={focusedStream.startsAt}
                          endsAt={focusedStream.endsAt}
                          allowPreview={focusedStream.allowPreview}
                          compact
                          helperText="Outside this window, this lecture is strictly hidden from other viewers (unless preview is enabled) and notes cannot be posted by others."
                        />
                        {scheduleError && (
                          <div className="text-xs text-[#8A1F11]" role="alert">
                            {scheduleError}
                          </div>
                        )}
                        {scheduleSaved && (
                          <div className="text-xs text-[#164a43]" role="status">
                            {scheduleSaved}
                          </div>
                        )}
                        <button type="submit" className="btn compact">
                          Save schedule
                        </button>
                      </form>
                    </details>
                  )}
                {focusedStream.locked ? (
                  <div className="rounded-xl border border-[#e8c6a2] bg-[#fff0de] p-4 text-xs text-[#8c3517]">
                    <strong>Locked preview:</strong> The lecture stream,
                    description, session outline, and live notes will unlock
                    automatically when the scheduled start date and time arrives.
                  </div>
                ) : (
                  <>
                    <div>
                      <h3 className="font-mono text-xs uppercase tracking-wider text-[#506763]">
                        Session Outline
                      </h3>
                      {(focusedStream.description ||
                        focusedStream.syllabusPoints.length > 0) && (
                        <div className="mt-2">
                          <ReadAloudBlock
                            contentType="lesson"
                            text={[
                              focusedStream.description,
                              ...focusedStream.syllabusPoints,
                            ]
                              .filter(Boolean)
                              .join("\n")}
                            label="Listen to lecture overview"
                            compact
                            isGuest={guest}
                            renderText={false}
                          />
                        </div>
                      )}
                      <ul className="mt-2 space-y-1.5">
                        {focusedStream.syllabusPoints.map((pt, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-2 text-sm text-[#173e38]"
                          >
                            <span className="font-mono text-xs text-[#b6421e] mt-0.5">
                              0{i + 1}.
                            </span>
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="border-t border-[#d9ded6] pt-4">
                      <h3 className="font-mono text-xs uppercase tracking-wider text-[#506763] mb-2">
                        Live Lecture Notes ({focusedStream.streamNotes.length})
                      </h3>

                      <div className="space-y-2 max-h-48 overflow-y-auto mb-3">
                        {focusedStream.streamNotes.length === 0 ? (
                          <p className="text-xs text-[#506763]">
                            No notes captured yet. Drop the first timestamped
                            insight.
                          </p>
                        ) : (
                          focusedStream.streamNotes.map((n) => (
                            <div
                              key={n.id}
                              className="rounded-lg bg-[#f4f5ef] px-3 py-2 text-xs space-y-1"
                            >
                              <div>
                                <span className="font-mono text-[#b6421e] mr-2">
                                  [{n.timestamp}]
                                </span>
                                <span className="font-semibold text-[#173e38] mr-1.5">
                                  {n.authorName}:
                                </span>
                              </div>
                              <ReadAloudBlock
                                contentType="discussion-post"
                                text={n.text}
                                label="Listen"
                                ariaLabel={`Listen to note by ${n.authorName}`}
                                compact
                                isGuest={guest}
                                textClassName="text-[#4A4742] whitespace-pre-wrap"
                              />
                            </div>
                          ))
                        )}
                      </div>

                      {!guest && (
                        <form onSubmit={handleAddNote} className="flex gap-2">
                          <input
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            placeholder="Add a timestamped takeaway..."
                            className="flex-1 rounded-lg border border-[#d9ded6] px-3 py-2 text-xs outline-none focus:border-[#173e38]"
                          />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#173e38] px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" />
                            Post Note
                          </button>
                        </form>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
