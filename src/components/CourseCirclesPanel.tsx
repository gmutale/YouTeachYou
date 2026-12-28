"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowRight,
  CalendarClock,
  Lock,
  Plus,
  UserPlus,
  Users,
} from "lucide-react";
import { createCircleTranslator } from "@/lib/circleI18n";
import {
  formatMeetupInTimeZone,
  type StudyCircleSummaryView,
} from "@/lib/studyCirclesShared";
import type { StudyCircleJoinPolicy } from "@/lib/types";

interface CourseCirclesPanelProps {
  universityId: string;
  courseId: string;
  languageTag?: string;
  onNotice?: (msg: string) => void;
}

export function CourseCirclesPanel({
  universityId,
  courseId,
  languageTag,
  onNotice,
}: CourseCirclesPanelProps) {
  const { t, lang } = useMemo(
    () => createCircleTranslator(languageTag),
    [languageTag],
  );
  const [circles, setCircles] = useState<StudyCircleSummaryView[]>([]);
  const [maxMembers, setMaxMembers] = useState(8);
  const [loaded, setLoaded] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [joinPolicy, setJoinPolicy] = useState<StudyCircleJoinPolicy>("open");
  const [allowProgress, setAllowProgress] = useState(false);
  const [codeByCircle, setCodeByCircle] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const localTz = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );

  const loadCircles = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ universityId, courseId });
      const res = await fetch(`/api/circles?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          circles: StudyCircleSummaryView[];
          maxMembers: number;
        };
        setCircles(data.circles ?? []);
        setMaxMembers(data.maxMembers ?? 8);
      }
    } catch {
      // Offline — keep current state
    } finally {
      setLoaded(true);
    }
  }, [universityId, courseId]);

  useEffect(() => {
    void Promise.resolve().then(() => loadCircles());
  }, [loadCircles]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/circles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          universityId,
          courseId,
          name: name.trim(),
          description: description.trim() || undefined,
          joinPolicy,
          progressSharingEnabled: allowProgress,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        circle?: { id: string; name: string };
        error?: string;
      };
      if (!res.ok || !data.circle) {
        setErrorMsg(data.error || "Could not create study circle.");
        return;
      }
      setName("");
      setDescription("");
      setJoinPolicy("open");
      setAllowProgress(false);
      setShowCreate(false);
      onNotice?.(`${t("studyCircle")}: ${data.circle.name}`);
      await loadCircles();
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin(circleId: string, inviteCode?: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", inviteCode }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Could not join study circle.");
        return;
      }
      onNotice?.(t("joinCircle"));
      await loadCircles();
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="editor mt-3">
      <summary className="text-sm font-semibold">
        <Users className="h-4 w-4" aria-hidden="true" />
        {t("studyCircles")} ({circles.length})
      </summary>

      <div className="mt-2 space-y-3 border-l pl-3 text-xs">
        <div className="row between flow">
          <p className="m-0">
            {t("circleSubtitle")} ({t("sizeCapInfo", { max: maxMembers })})
          </p>
          <button
            type="button"
            className="btn compact pale"
            aria-expanded={showCreate}
            onClick={() => setShowCreate((prev) => !prev)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showCreate ? t("cancel") : t("startCircle")}
          </button>
        </div>

        {errorMsg && (
          <div className="panel text-[#8A1F11]" role="alert">
            {errorMsg}
          </div>
        )}

        {showCreate && (
          <form onSubmit={handleCreate} className="panel fields">
            <label>
              {t("circleName")}
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("circleNamePlaceholder")}
              />
            </label>
            <label>
              {t("circleDescription")}
              <input
                type="text"
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("circleDescriptionPlaceholder")}
              />
            </label>
            <label>
              {t("whoCanJoin")}
              <select
                value={joinPolicy}
                onChange={(e) =>
                  setJoinPolicy(e.target.value as StudyCircleJoinPolicy)
                }
              >
                <option value="open">{t("openJoin")}</option>
                <option value="invite-only">{t("inviteOnlyJoin")}</option>
              </select>
            </label>
            <label className="row items-start gap-2">
              <input
                type="checkbox"
                checked={allowProgress}
                onChange={(e) => setAllowProgress(e.target.checked)}
              />
              <span>{t("allowProgressOption")}</span>
            </label>
            <button type="submit" disabled={busy} className="btn compact">
              {busy ? t("creating") : t("createCircle")}
            </button>
          </form>
        )}

        {loaded && circles.length === 0 ? (
          <p className="m-0 opacity-80">{t("noCirclesYet")}</p>
        ) : (
          <div className="space-y-2">
            {circles.map((c) => {
              const href = `/university/${encodeURIComponent(universityId)}/courses/${encodeURIComponent(courseId)}/circles/${encodeURIComponent(c.id)}`;
              const nextTime = c.nextMeetup
                ? formatMeetupInTimeZone(c.nextMeetup.startsAt, localTz, lang)
                : null;
              return (
                <article key={c.id} className="panel space-y-2">
                  <div className="row between flow">
                    <div className="space-y-0.5 min-w-0">
                      <div className="row flow gap-1.5">
                        <strong className="text-sm">{c.name}</strong>
                        <span className="rounded-full bg-[#e2e9df] px-2 py-0.5 text-[11px] font-semibold text-[#164a43]">
                          {c.joinPolicy === "invite-only" ? (
                            <>
                              <Lock
                                className="inline h-3 w-3 mr-0.5"
                                aria-hidden="true"
                              />
                              {t("inviteOnlyBadge")}
                            </>
                          ) : (
                            t("openBadge")
                          )}
                        </span>
                        {c.isMember && (
                          <span className="rounded border border-[#164a43] px-1.5 py-0.5 text-[11px] font-semibold text-[#164a43]">
                            {t("memberBadge")}
                          </span>
                        )}
                        {c.isInvited && !c.isMember && (
                          <span className="rounded border border-[#b6421e] px-1.5 py-0.5 text-[11px] font-semibold text-[#b6421e]">
                            {t("invitedBadge")}
                          </span>
                        )}
                        {c.isFull && (
                          <span className="rounded border border-[#d6b2aa] px-1.5 py-0.5 text-[11px] text-[#8A1F11]">
                            {t("fullBadge")}
                          </span>
                        )}
                      </div>
                      {c.description && (
                        <p className="m-0 text-xs">{c.description}</p>
                      )}
                      <div className="row flow text-xs opacity-80">
                        <span>
                          {t("memberCount", {
                            count: c.memberCount,
                            max: c.maxMembers,
                          })}
                        </span>
                        {nextTime && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            {nextTime.formatted}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="row flow">
                      {(c.isMember || c.isModerator) && (
                        <Link href={href} className="btn compact">
                          {t("openCircle")}
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      )}

                      {!c.isMember &&
                        !c.isRemovedByTeacher &&
                        !c.isFull &&
                        (c.joinPolicy === "open" || c.isInvited ? (
                          <button
                            type="button"
                            disabled={busy}
                            className="btn compact pale"
                            onClick={() => void handleJoin(c.id)}
                          >
                            <UserPlus
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            {t("joinCircle")}
                          </button>
                        ) : (
                          <form
                            className="row flow"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleJoin(c.id, codeByCircle[c.id] ?? "");
                            }}
                          >
                            <input
                              type="text"
                              required
                              aria-label={`${t("enterInviteCode")} (${c.name})`}
                              value={codeByCircle[c.id] ?? ""}
                              onChange={(e) =>
                                setCodeByCircle((prev) => ({
                                  ...prev,
                                  [c.id]: e.target.value,
                                }))
                              }
                              placeholder={t("inviteCodePlaceholder")}
                              className="rounded border border-[#b6c5bd] bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="submit"
                              disabled={busy}
                              className="btn compact pale"
                            >
                              {t("joinCircle")}
                            </button>
                          </form>
                        ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
