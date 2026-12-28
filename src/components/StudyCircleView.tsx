"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckCircle2,
  CloudOff,
  Download,
  EyeOff,
  Flag,
  Globe,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import {
  createCircleTranslator,
  SUPPORTED_CIRCLE_UI_LANGUAGES,
} from "@/lib/circleI18n";
import { getUnlockedOfflineKey } from "@/lib/offlineAuth";
import { saveOfflineCircle } from "@/lib/offlineCircles";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueueWithReport,
  type QueuedSubmission,
} from "@/lib/offlineQueue";
import {
  formatMeetupInTimeZone,
  getMeetupReminderStatus,
  type StudyCircleDetailView,
} from "@/lib/studyCirclesShared";
import type {
  OfflineStudyCircle,
  StudyCircleMeetupMode,
  StudyCirclePostKind,
} from "@/lib/types";
import { ReadAloudBlock } from "./ReadAloud";

interface StudyCircleViewProps {
  initialCircle?: StudyCircleDetailView;
  offlineCircle?: OfflineStudyCircle;
  ownerEmail: string;
  preferredLanguage?: string;
  offlineKey?: CryptoKey | null;
  onNotice?: (msg: string) => void;
  onBack?: () => void;
}

function toOfflineSnapshot(circle: StudyCircleDetailView): OfflineStudyCircle {
  return {
    circleId: circle.id,
    universityId: circle.universityId,
    universityName: circle.universityName,
    courseId: circle.courseId,
    courseTitle: circle.courseTitle,
    ...(circle.courseLanguage ? { language: circle.courseLanguage } : {}),
    name: circle.name,
    description: circle.description,
    joinPolicy: circle.joinPolicy,
    maxMembers: circle.maxMembers,
    savedAt: new Date().toISOString(),
    members: circle.members.map((m) => ({
      displayName: m.displayName,
      joinedAt: m.joinedAt,
      ...(m.progress ? { progress: m.progress } : {}),
    })),
    nextMeetup: circle.nextMeetup
      ? {
          startsAt: circle.nextMeetup.startsAt,
          mode: circle.nextMeetup.mode,
          note: circle.nextMeetup.note,
          updatedByName: circle.nextMeetup.updatedByName,
          updatedAt: circle.nextMeetup.updatedAt,
        }
      : undefined,
    posts: circle.posts
      .filter((p) => p.status === "visible")
      .slice(-50)
      .map((p) => ({
        id: p.id,
        kind: p.kind,
        authorDisplayName: p.authorDisplayName,
        isTeacherPost: p.isTeacherPost,
        body: p.body,
        createdAt: p.createdAt,
      })),
  };
}

function isoToLocalDateAndTime(iso?: string): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

export function StudyCircleView({
  initialCircle,
  offlineCircle,
  ownerEmail,
  preferredLanguage,
  offlineKey = null,
  onNotice,
  onBack,
}: StudyCircleViewProps) {
  const isOfflineMode = Boolean(offlineCircle && !initialCircle);
  const [circle, setCircle] = useState<StudyCircleDetailView | null>(
    initialCircle ?? null,
  );
  const [uiLang, setUiLang] = useState<string>(
    preferredLanguage ||
      initialCircle?.courseLanguage ||
      offlineCircle?.language ||
      "en",
  );
  const { t, lang } = useMemo(() => createCircleTranslator(uiLang), [uiLang]);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedOfflineAt, setSavedOfflineAt] = useState<string | null>(
    offlineCircle?.savedAt ?? null,
  );
  const [reminderDismissed, setReminderDismissed] = useState(false);

  // Join / Invite state
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [inviteeInput, setInviteeInput] = useState("");

  // Meetup form state
  const [editingMeetup, setEditingMeetup] = useState(false);
  const initialLocalMeetup = isoToLocalDateAndTime(
    initialCircle?.nextMeetup?.startsAt,
  );
  const [meetupDate, setMeetupDate] = useState(initialLocalMeetup.date);
  const [meetupTime, setMeetupTime] = useState(initialLocalMeetup.time);
  const [meetupMode, setMeetupMode] = useState<StudyCircleMeetupMode>(
    initialCircle?.nextMeetup?.mode ?? "online",
  );
  const [meetupNote, setMeetupNote] = useState(
    initialCircle?.nextMeetup?.note ?? "",
  );

  // Post / Nudge composer state
  const [postKind, setPostKind] = useState<StudyCirclePostKind>("message");
  const [postBody, setPostBody] = useState("");
  const [queued, setQueued] = useState<QueuedSubmission[]>([]);
  const [syncing, setSyncing] = useState(false);

  const headingId = useId();
  const membersHeadingId = useId();
  const meetupHeadingId = useId();
  const progressHeadingId = useId();
  const checkInsHeadingId = useId();

  const circleId = circle?.id ?? offlineCircle?.circleId ?? "";
  const universityId = circle?.universityId ?? offlineCircle?.universityId ?? "";
  const courseId = circle?.courseId ?? offlineCircle?.courseId ?? "";
  const circleName = circle?.name ?? offlineCircle?.name ?? "";
  const circleDescription = circle?.description ?? offlineCircle?.description;
  const universityName =
    circle?.universityName ?? offlineCircle?.universityName ?? "";
  const courseTitle = circle?.courseTitle ?? offlineCircle?.courseTitle ?? "";
  const joinPolicy = circle?.joinPolicy ?? offlineCircle?.joinPolicy ?? "open";
  const maxMembers = circle?.maxMembers ?? offlineCircle?.maxMembers ?? 8;
  const nextMeetup = circle?.nextMeetup ?? offlineCircle?.nextMeetup;

  const localTz = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );

  const pushNotice = useCallback(
    (msg: string) => {
      setNotice(msg);
      onNotice?.(msg);
    },
    [onNotice],
  );

  const persistOfflineCopy = useCallback(
    async (data: StudyCircleDetailView, explicit = false) => {
      if (!ownerEmail || !data.isMember) return;
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        if (explicit) {
          setErrorMsg(t("unlockOfflinePinNotice"));
        }
        return;
      }
      const snapshot = toOfflineSnapshot(data);
      await saveOfflineCircle(snapshot, ownerEmail, activeKey);
      setSavedOfflineAt(snapshot.savedAt);
      if (explicit) {
        pushNotice(t("savedOffline"));
      }
    },
    [ownerEmail, offlineKey, pushNotice, t],
  );

  const loadQueue = useCallback(async () => {
    if (!ownerEmail || !circleId) {
      setQueued([]);
      return;
    }
    const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
    if (!activeKey) {
      setQueued([]);
      return;
    }
    const report = await loadSubmissionQueueWithReport(ownerEmail, activeKey);
    setQueued(
      report.submissions.filter(
        (entry) =>
          entry.kind === "circle-post" && entry.circleId === circleId,
      ),
    );
  }, [ownerEmail, offlineKey, circleId]);

  const refreshCircle = useCallback(async () => {
    await loadQueue();
    if (isOfflineMode || !circleId) return;
    try {
      const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { circle: StudyCircleDetailView };
        setCircle(data.circle);
        const dt = isoToLocalDateAndTime(data.circle.nextMeetup?.startsAt);
        setMeetupDate(dt.date);
        setMeetupTime(dt.time);
        setMeetupMode(data.circle.nextMeetup?.mode ?? "online");
        setMeetupNote(data.circle.nextMeetup?.note ?? "");
        void persistOfflineCopy(data.circle, false);
      }
    } catch {
      // Offline — keep currently rendered circle readable
    }
  }, [circleId, isOfflineMode, loadQueue, persistOfflineCopy]);

  useEffect(() => {
    void Promise.resolve().then(() => loadQueue());
    if (initialCircle && initialCircle.isMember) {
      void Promise.resolve().then(() => persistOfflineCopy(initialCircle, false));
    }
  }, [initialCircle, loadQueue, persistOfflineCopy]);

  useEffect(() => {
    const onOnline = async () => {
      if (!ownerEmail) return;
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) return;
      const res = await flushSubmissionQueue(ownerEmail, fetch, activeKey);
      if (res.sent > 0) {
        pushNotice(t("syncedNotice", { count: res.sent }));
      }
      if (res.droppedErrors.length > 0) {
        setErrorMsg(res.droppedErrors.join(" "));
      }
      await refreshCircle();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ownerEmail, offlineKey, pushNotice, refreshCircle, t]);

  async function handleLanguageChange(nextLang: string) {
    setUiLang(nextLang);
    if (!isOfflineMode && ownerEmail) {
      await fetch("/api/account/language", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: nextLang }),
      }).catch(() => {});
    }
  }

  async function patchCircle(
    payload: Record<string, unknown>,
    successMsg?: string,
  ) {
    if (!circleId) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/circles/${encodeURIComponent(circleId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        circle?: StudyCircleDetailView;
        error?: string;
      };
      if (!res.ok || !data.circle) {
        setErrorMsg(data.error || "Action failed.");
        return;
      }
      setCircle(data.circle);
      if (data.circle.isMember) {
        void persistOfflineCopy(data.circle, false);
      }
      if (successMsg) pushNotice(successMsg);
    } catch {
      setErrorMsg("Unable to reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMeetup(e: React.FormEvent) {
    e.preventDefault();
    if (!meetupDate || !meetupTime) {
      setErrorMsg("Choose both a date and a time.");
      return;
    }
    const localDate = new Date(`${meetupDate}T${meetupTime}`);
    if (Number.isNaN(localDate.getTime())) {
      setErrorMsg("Enter a valid date and time.");
      return;
    }
    await patchCircle(
      {
        action: "setMeetup",
        startsAt: localDate.toISOString(),
        mode: meetupMode,
        note: meetupNote,
      },
      t("saveMeetup"),
    );
    setEditingMeetup(false);
  }

  async function handlePostSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = postBody.trim();
    if (!trimmed || !circleId) return;
    setBusy(true);
    setErrorMsg(null);

    const queueOfflinePost = async () => {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      if (!activeKey) {
        setErrorMsg(t("unlockOfflinePinNotice"));
        return;
      }
      await enqueueSubmission(
        {
          kind: "circle-post",
          ownerEmail,
          universityId,
          courseId,
          itemId: circleId,
          circleId,
          circleName,
          postBody: trimmed,
          postKind,
        },
        activeKey,
      );
      setPostBody("");
      await loadQueue();
      pushNotice(t("queuedOfflineNotice"));
    };

    try {
      if (isOfflineMode || !navigator.onLine) {
        await queueOfflinePost();
        return;
      }

      const res = await fetch(
        `/api/circles/${encodeURIComponent(circleId)}/posts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: trimmed, kind: postKind }),
        },
      );

      if (!res.ok) {
        if (res.status === 401 || res.status >= 500) {
          await queueOfflinePost();
          return;
        }
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(err.error || "Could not send post.");
        return;
      }

      const data = (await res.json()) as {
        post?: { status?: string; heldReason?: string };
      };
      setPostBody("");
      await refreshCircle();
      if (data.post?.status === "held") {
        pushNotice(data.post.heldReason || t("heldForReview"));
      }
    } catch {
      await queueOfflinePost();
    } finally {
      setBusy(false);
    }
  }

  async function patchPost(
    postId: string,
    action: "report" | "approve" | "hide" | "restore" | "remove",
    reason?: string,
    successMsg?: string,
  ) {
    if (!circleId) return;
    setErrorMsg(null);
    const res = await fetch(
      `/api/circles/${encodeURIComponent(circleId)}/posts`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, postId, reason }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error || "Action failed.");
      return;
    }
    if (successMsg) pushNotice(successMsg);
    await refreshCircle();
  }

  async function handleSyncQueue() {
    if (!ownerEmail) return;
    setSyncing(true);
    setErrorMsg(null);
    try {
      const activeKey = offlineKey ?? getUnlockedOfflineKey(ownerEmail);
      const res = await flushSubmissionQueue(
        ownerEmail,
        fetch,
        activeKey ?? undefined,
      );
      if (res.sent > 0) {
        pushNotice(t("syncedNotice", { count: res.sent }));
      }
      if (res.droppedErrors.length > 0) {
        setErrorMsg(res.droppedErrors.join(" "));
      }
      await refreshCircle();
    } finally {
      setSyncing(false);
    }
  }

  const reminderStatus = getMeetupReminderStatus(nextMeetup);
  const formattedMeetup = nextMeetup
    ? formatMeetupInTimeZone(nextMeetup.startsAt, localTz, lang)
    : null;

  const membersList = circle
    ? circle.members
    : (offlineCircle?.members ?? []).map((m) => ({
        displayName: m.displayName,
        joinedAt: m.joinedAt,
        isCurrentUser: false,
        isCreator: false,
        progress: m.progress,
        memberIdentForModeration: undefined,
      }));

  const postsList = circle
    ? circle.posts
    : (offlineCircle?.posts ?? []).map((p) => ({
        id: p.id,
        circleId,
        kind: p.kind,
        authorDisplayName: p.authorDisplayName,
        isTeacherPost: Boolean(p.isTeacherPost),
        isOwnPost: false,
        body: p.body,
        status: "visible" as const,
        createdAt: p.createdAt,
        heldReason: undefined,
        authorIdentForModeration: undefined,
        authorPaused: undefined,
        reportCount: undefined,
        reports: undefined,
      }));

  const canInteractOnline = Boolean(circle && !isOfflineMode);
  const canPostHere = isOfflineMode
    ? Boolean(ownerEmail)
    : Boolean(circle?.canPost);

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-5 max-w-4xl mx-auto"
    >
      {/* Top navigation & language selector */}
      <div className="row between flow">
        {onBack ? (
          <button type="button" className="text-link" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("backToOffline")}
          </button>
        ) : (
          <Link
            className="text-link"
            href={`/university?id=${encodeURIComponent(universityId)}&course=${encodeURIComponent(courseId)}#${encodeURIComponent(courseId)}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("backToCourse")}
          </Link>
        )}

        <div className="row flow">
          <label className="row gap-1.5 text-xs">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("languageLabel")}</span>
            <select
              aria-label={t("languageLabel")}
              value={lang}
              onChange={(e) => void handleLanguageChange(e.target.value)}
              className="rounded border border-[#b6c5bd] bg-white px-2 py-1 text-xs"
            >
              {SUPPORTED_CIRCLE_UI_LANGUAGES.map((opt) => (
                <option key={opt.tag} value={opt.tag}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {canInteractOnline && circle?.isMember && (
            <button
              type="button"
              className="btn compact pale"
              onClick={() => void persistOfflineCopy(circle, true)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {savedOfflineAt ? t("savedOffline") : t("saveOffline")}
            </button>
          )}
        </div>
      </div>

      {/* Offline reading banner */}
      {isOfflineMode && (
        <div className="panel text-xs row items-start gap-2" role="status">
          <CloudOff
            className="h-4 w-4 text-[#b6421e] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{t("offlineModeBanner")}</span>
        </div>
      )}

      {/* Quiet meetup reminder */}
      {reminderStatus.showReminder &&
        !reminderDismissed &&
        nextMeetup &&
        formattedMeetup && (
          <div
            className="panel row between flow border border-[#d6b2aa] bg-[#fdf6f0]"
            role="status"
            aria-live="polite"
          >
            <div className="space-y-1">
              <div className="kicker text-[#b6421e]">
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                {t("reminderHeading")} ·{" "}
                {reminderStatus.state === "now"
                  ? t("reminderStartingNow")
                  : t("reminderStartsIn", {
                      minutes: reminderStatus.minutesUntilStart,
                    })}
              </div>
              <div className="text-sm font-semibold">
                {formattedMeetup.formatted} ·{" "}
                {nextMeetup.mode === "online" ? t("online") : t("inPerson")}
                {nextMeetup.note ? ` · ${nextMeetup.note}` : ""}
              </div>
            </div>
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => setReminderDismissed(true)}
            >
              {t("dismiss")}
            </button>
          </div>
        )}

      {/* Header card */}
      <header className="panel space-y-3">
        <div className="kicker">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          {t("studyCircle")} · {universityName} · {courseTitle}
        </div>
        <div className="row between flow items-start">
          <div className="space-y-1 min-w-0">
            <h1 id={headingId} className="text-2xl sm:text-3xl">
              {circleName}
            </h1>
            {circleDescription && (
              <p className="text-sm m-0">{circleDescription}</p>
            )}
            <div className="row flow text-xs pt-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e2e9df] px-2.5 py-0.5 font-semibold text-[#164a43]">
                {joinPolicy === "invite-only" ? (
                  <Lock className="h-3 w-3" aria-hidden="true" />
                ) : null}
                {joinPolicy === "invite-only"
                  ? t("inviteOnlyBadge")
                  : t("openBadge")}
              </span>
              <span>
                {t("memberCount", {
                  count: circle ? circle.memberCount : membersList.length,
                  max: maxMembers,
                })}
              </span>
              {circle?.isFull && (
                <span className="rounded-full bg-[#fdf6f0] border border-[#d6b2aa] px-2 py-0.5 text-[#8A1F11] font-semibold">
                  {t("fullBadge")}
                </span>
              )}
            </div>
          </div>

          {canInteractOnline && circle && (
            <div className="row flow">
              {circle.isMember ? (
                <button
                  type="button"
                  disabled={busy}
                  className="btn compact pale"
                  onClick={() => {
                    if (!confirm(t("leaveConfirm"))) return;
                    void patchCircle({ action: "leave" }, t("leaveCircle"));
                  }}
                >
                  {t("leaveCircle")}
                </button>
              ) : circle.isRemovedByTeacher ? (
                <span className="text-xs text-[#8A1F11]" role="status">
                  {t("removedNotice")}
                </span>
              ) : !circle.isFull ? (
                circle.joinPolicy === "open" ||
                circle.isInvited ||
                circle.isModerator ? (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn compact"
                    onClick={() =>
                      void patchCircle({ action: "join" }, t("joinCircle"))
                    }
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    {busy ? t("joining") : t("joinCircle")}
                  </button>
                ) : (
                  <form
                    className="row flow"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void patchCircle(
                        { action: "join", inviteCode: inviteCodeInput },
                        t("joinCircle"),
                      );
                    }}
                  >
                    <input
                      type="text"
                      required
                      aria-label={t("enterInviteCode")}
                      value={inviteCodeInput}
                      onChange={(e) => setInviteCodeInput(e.target.value)}
                      placeholder={t("inviteCodePlaceholder")}
                      className="rounded border border-[#b6c5bd] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="btn compact"
                    >
                      {busy ? t("joining") : t("joinCircle")}
                    </button>
                  </form>
                )
              ) : null}
            </div>
          )}
        </div>

        {circle?.hasChildSafeguards && (
          <p className="text-xs border-t border-[#d9ded6] pt-2 m-0 opacity-85">
            {t("childSafeguardsNotice")}
          </p>
        )}

        {/* Invite-only tools for members & moderators */}
        {canInteractOnline &&
          circle &&
          (circle.isMember || circle.isModerator) &&
          circle.joinPolicy === "invite-only" && (
            <div className="border-t border-[#d9ded6] pt-3 space-y-2 text-xs">
              {circle.inviteCode && (
                <div className="row between flow">
                  <div className="row flow">
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("inviteCodeLabel")}:</span>
                    <code className="rounded bg-white px-2 py-0.5 font-mono font-semibold border border-[#b6c5bd]">
                      {circle.inviteCode}
                    </code>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-link text-xs"
                    onClick={() =>
                      void patchCircle(
                        { action: "updateSettings", regenerateInviteCode: true },
                        t("regenerateCode"),
                      )
                    }
                  >
                    {t("regenerateCode")}
                  </button>
                </div>
              )}
              <form
                className="row flow"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inviteeInput.trim()) return;
                  void patchCircle(
                    {
                      action: "invite",
                      inviteeIdentifier: inviteeInput.trim(),
                    },
                    t("sendInvite"),
                  );
                  setInviteeInput("");
                }}
              >
                <label className="grow min-w-[200px]">
                  <span className="sr-only">{t("inviteClassmate")}</span>
                  <input
                    type="text"
                    value={inviteeInput}
                    onChange={(e) => setInviteeInput(e.target.value)}
                    placeholder={t("inviteClassmatePlaceholder")}
                    className="w-full rounded border border-[#b6c5bd] bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>
                <button type="submit" disabled={busy} className="btn compact pale">
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("sendInvite")}
                </button>
              </form>
            </div>
          )}
      </header>

      {notice && (
        <div className="notice row between flow" role="status" aria-live="polite">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            {t("dismiss")}
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          className="panel border border-[#d6b2aa] bg-[#fdf6f4] text-[#8A1F11] text-sm"
          role="alert"
        >
          {errorMsg}
        </div>
      )}

      <div className="columns">
        {/* Main column: Next meetup + Check-ins & nudges */}
        <div className="space-y-5 min-w-0">
          {/* Next Meetup */}
          <section
            aria-labelledby={meetupHeadingId}
            className="panel space-y-3"
          >
            <div className="row between flow">
              <h2 id={meetupHeadingId} className="text-xl flex items-center gap-2">
                <CalendarClock className="h-5 w-5" aria-hidden="true" />
                {t("nextMeetupHeading")}
              </h2>
              {canInteractOnline &&
                circle &&
                (circle.isMember || circle.isModerator) && (
                  <button
                    type="button"
                    className="btn compact pale"
                    aria-expanded={editingMeetup}
                    onClick={() => setEditingMeetup((prev) => !prev)}
                  >
                    {editingMeetup
                      ? t("cancel")
                      : nextMeetup
                        ? t("editMeetup")
                        : t("setMeetup")}
                  </button>
                )}
            </div>

            {nextMeetup && formattedMeetup ? (
              <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-1.5 text-sm">
                <div className="font-semibold text-base">
                  {formattedMeetup.formatted}
                </div>
                <div className="row flow text-xs">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#e2e9df] px-2.5 py-0.5 font-semibold text-[#164a43]">
                    {nextMeetup.mode === "online" ? (
                      <Video className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                    )}
                    {nextMeetup.mode === "online"
                      ? t("online")
                      : t("inPerson")}
                  </span>
                  {nextMeetup.note && <span>{nextMeetup.note}</span>}
                </div>
                <div className="text-xs opacity-75">
                  {t("yourTimeZone", { tz: formattedMeetup.timeZone })} ·{" "}
                  {t("updatedBy", { name: nextMeetup.updatedByName })}
                </div>
              </div>
            ) : (
              <p className="text-sm m-0">{t("noMeetupYet")}</p>
            )}

            {editingMeetup && canInteractOnline && (
              <form onSubmit={handleSaveMeetup} className="fields border-t pt-3">
                <div className="grid gap-3 sm:grid-cols-2 w-full">
                  <label>
                    {t("meetupDate")}
                    <input
                      type="date"
                      required
                      value={meetupDate}
                      onChange={(e) => setMeetupDate(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("meetupTime")}
                    <input
                      type="time"
                      required
                      value={meetupTime}
                      onChange={(e) => setMeetupTime(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  {t("meetupMode")}
                  <select
                    value={meetupMode}
                    onChange={(e) =>
                      setMeetupMode(e.target.value as StudyCircleMeetupMode)
                    }
                  >
                    <option value="online">{t("online")}</option>
                    <option value="in-person">{t("inPerson")}</option>
                  </select>
                </label>
                <label>
                  {t("meetupNoteLabel")}
                  <input
                    type="text"
                    maxLength={300}
                    value={meetupNote}
                    onChange={(e) => setMeetupNote(e.target.value)}
                    placeholder={t("meetupNotePlaceholder")}
                  />
                </label>
                <small>{t("yourTimeZone", { tz: localTz })}</small>
                <div className="row flow">
                  <button type="submit" disabled={busy} className="btn compact">
                    {t("saveMeetup")}
                  </button>
                  {nextMeetup && (
                    <button
                      type="button"
                      disabled={busy}
                      className="text-link text-xs"
                      onClick={async () => {
                        await patchCircle(
                          { action: "setMeetup", startsAt: null },
                          t("clearMeetup"),
                        );
                        setEditingMeetup(false);
                      }}
                    >
                      {t("clearMeetup")}
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>

          {/* Check-ins & Nudges */}
          <section
            aria-labelledby={checkInsHeadingId}
            className="panel space-y-4"
          >
            <h2
              id={checkInsHeadingId}
              className="text-xl flex items-center gap-2"
            >
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
              {t("checkInsHeading")}
            </h2>

            {circle?.isPaused && (
              <div className="text-xs text-[#8A1F11]" role="status">
                {t("pausedNotice")}
              </div>
            )}

            {/* Posts list */}
            {postsList.length === 0 ? (
              <p className="text-sm m-0">{t("noPostsYet")}</p>
            ) : (
              <div className="space-y-2.5">
                {postsList.map((post) => (
                  <article
                    key={post.id}
                    className={
                      post.kind === "nudge"
                        ? "rounded-lg border border-[#d6b2aa] bg-[#fdf6f0] p-3 space-y-1.5 text-sm"
                        : "rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-1.5 text-sm"
                    }
                  >
                    <div className="row between flow text-xs">
                      <div className="row flow gap-1.5">
                        <strong>{post.authorDisplayName}</strong>
                        {post.kind === "nudge" && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#b6421e] text-white px-2 py-0.5 text-[11px] font-semibold">
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            {t("nudgeBadge")}
                          </span>
                        )}
                        {post.isTeacherPost && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#b6c5bd] px-1.5 py-0.5 font-semibold">
                            <CheckCircle2
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            {t("teacherBadge")}
                          </span>
                        )}
                        {post.status === "held" && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#d6b2aa] px-1.5 py-0.5 text-[#8A1F11] font-semibold">
                            <ShieldAlert
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            {t("heldForReview")}
                          </span>
                        )}
                        {post.status === "hidden" && (
                          <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 opacity-75">
                            <EyeOff className="h-3 w-3" aria-hidden="true" />
                            {t("hiddenBadge")}
                          </span>
                        )}
                      </div>
                      <time
                        dateTime={post.createdAt}
                        className="opacity-70 text-xs"
                      >
                        {formatMeetupInTimeZone(post.createdAt, localTz, lang)
                          .formatted}
                      </time>
                    </div>

                    <ReadAloudBlock
                      contentType="circle-post"
                      text={post.body}
                      languageTag={lang}
                      label={t("listen")}
                      ariaLabel={`${t("listen")}: ${post.authorDisplayName}`}
                      compact
                      isGuest={!ownerEmail || isOfflineMode}
                      textClassName="whitespace-pre-wrap text-sm"
                    />

                    {post.heldReason && (
                      <p className="text-xs text-[#8A1F11] m-0">
                        {post.heldReason}
                      </p>
                    )}

                    {canInteractOnline && (
                      <div className="row flow pt-1 text-xs">
                        {post.status === "visible" && (
                          <button
                            type="button"
                            className="text-link text-xs"
                            onClick={() => {
                              const reason = prompt(t("reportPrompt")) ?? "";
                              if (!reason.trim()) return;
                              void patchPost(
                                post.id,
                                "report",
                                reason,
                                t("reportSent"),
                              );
                            }}
                          >
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            {t("reportPost")}
                          </button>
                        )}

                        {circle?.isModerator && (
                          <>
                            {post.status === "held" && (
                              <button
                                type="button"
                                className="text-link text-xs"
                                onClick={() =>
                                  void patchPost(
                                    post.id,
                                    "approve",
                                    undefined,
                                    t("approvePost"),
                                  )
                                }
                              >
                                {t("approvePost")}
                              </button>
                            )}
                            {post.status === "hidden" ? (
                              <button
                                type="button"
                                className="text-link text-xs"
                                onClick={() =>
                                  void patchPost(
                                    post.id,
                                    "restore",
                                    undefined,
                                    t("restorePost"),
                                  )
                                }
                              >
                                {t("restorePost")}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="text-link text-xs"
                                onClick={() =>
                                  void patchPost(
                                    post.id,
                                    "hide",
                                    undefined,
                                    t("hidePost"),
                                  )
                                }
                              >
                                <EyeOff
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {t("hidePost")}
                              </button>
                            )}
                            <button
                              type="button"
                              className="text-link text-xs text-[#8A1F11]"
                              onClick={() => {
                                if (!confirm(t("removePostConfirm"))) return;
                                void patchPost(
                                  post.id,
                                  "remove",
                                  undefined,
                                  t("removePost"),
                                );
                              }}
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              {t("removePost")}
                            </button>
                            {!post.isTeacherPost &&
                              post.authorIdentForModeration && (
                                <button
                                  type="button"
                                  className="text-link text-xs"
                                  onClick={() =>
                                    void patchCircle(
                                      {
                                        action: "pauseLearner",
                                        memberEmail:
                                          post.authorIdentForModeration,
                                        paused: !post.authorPaused,
                                      },
                                      post.authorPaused
                                        ? t("resumeLearner")
                                        : t("pauseLearner"),
                                    )
                                  }
                                >
                                  {post.authorPaused
                                    ? t("resumeLearner")
                                    : t("pauseLearner")}
                                </button>
                              )}
                          </>
                        )}
                      </div>
                    )}

                    {circle?.isModerator &&
                      post.reports &&
                      post.reports.length > 0 && (
                        <div className="rounded border border-[#d6b2aa] bg-[#fdf6f4] p-2 space-y-1 text-xs text-[#8A1F11]">
                          <strong>
                            {t("reportsHeading", {
                              count: post.reports.length,
                            })}
                          </strong>
                          <ul className="list-disc pl-4">
                            {post.reports.map((r) => (
                              <li key={r.id}>{r.reason}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </article>
                ))}
              </div>
            )}

            {/* Offline queued posts */}
            {queued.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <div className="row between flow text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#b6421e]">
                    <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("offlineQueueHeading")} ({queued.length})
                  </span>
                  <button
                    type="button"
                    disabled={syncing}
                    className="btn compact pale"
                    onClick={() => void handleSyncQueue()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {syncing ? t("syncing") : t("syncNow")}
                  </button>
                </div>
                {queued.map((q) => (
                  <div
                    key={q.localId}
                    className="rounded-lg border border-dashed border-[#b6421e] bg-[#fdf6f0] p-2.5 text-xs space-y-1"
                  >
                    <div className="kicker text-[#b6421e]">
                      {t("queuedOfflineBadge")}
                      {q.postKind === "nudge" ? ` · ${t("nudgeBadge")}` : ""}
                    </div>
                    <p className="whitespace-pre-wrap m-0">{q.postBody}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Composer */}
            {canPostHere && (
              <form
                onSubmit={handlePostSubmit}
                className="fields border-t pt-3"
              >
                <div
                  className="row flow"
                  role="group"
                  aria-label={t("checkInsHeading")}
                >
                  <button
                    type="button"
                    aria-pressed={postKind === "message"}
                    className={
                      postKind === "message"
                        ? "btn compact"
                        : "btn compact pale"
                    }
                    onClick={() => setPostKind("message")}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("messageTab")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={postKind === "nudge"}
                    className={
                      postKind === "nudge" ? "btn compact" : "btn compact pale"
                    }
                    onClick={() => setPostKind("nudge")}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("nudgeTab")}
                  </button>
                </div>

                {postKind === "nudge" && (
                  <div className="space-y-2 w-full">
                    {circle && !circle.nudgeRateLimit.allowed && (
                      <div className="text-xs text-[#8A1F11]" role="status">
                        {circle.nudgeRateLimit.reason}
                      </div>
                    )}
                    <div className="row flow">
                      {[
                        t("nudgeStarter1"),
                        t("nudgeStarter2"),
                        t("nudgeStarter3"),
                      ].map((starter) => (
                        <button
                          key={starter}
                          type="button"
                          className="read-aloud-trigger"
                          onClick={() => setPostBody(starter)}
                        >
                          {starter}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label>
                  {postKind === "nudge" ? t("nudgeLabel") : t("messageLabel")}
                  <textarea
                    rows={2}
                    required
                    maxLength={postKind === "nudge" ? 300 : 2000}
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder={
                      postKind === "nudge"
                        ? t("nudgePlaceholder")
                        : t("messagePlaceholder")
                    }
                  />
                </label>

                <button
                  type="submit"
                  disabled={
                    busy ||
                    Boolean(
                      postKind === "nudge" &&
                        circle &&
                        !isOfflineMode &&
                        !circle.nudgeRateLimit.allowed,
                    )
                  }
                  className="btn compact"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {busy
                    ? t("sending")
                    : postKind === "nudge"
                      ? t("sendNudge")
                      : t("postMessage")}
                </button>
              </form>
            )}
          </section>
        </div>

        {/* Side column: Members + Progress sharing */}
        <aside className="space-y-5 min-w-0">
          {/* Members */}
          <section
            aria-labelledby={membersHeadingId}
            className="panel space-y-3"
          >
            <div className="row between">
              <h2 id={membersHeadingId} className="text-xl">
                {t("membersHeading")}
              </h2>
              <small>
                {t("memberCount", {
                  count: circle ? circle.memberCount : membersList.length,
                  max: maxMembers,
                })}
              </small>
            </div>

            {membersList.length === 0 ? (
              <p className="text-xs m-0">{t("noMembersYet")}</p>
            ) : (
              <ul className="space-y-2" role="list">
                {membersList.map((member, idx) => (
                  <li
                    key={`${member.displayName}-${member.joinedAt}-${idx}`}
                    className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 text-sm space-y-1"
                  >
                    <div className="row between flow">
                      <div className="row flow gap-1.5">
                        <strong>{member.displayName}</strong>
                        {member.isCurrentUser && (
                          <span className="rounded bg-[#e2e9df] px-1.5 py-0.5 text-[11px] font-semibold text-[#164a43]">
                            {t("youBadge")}
                          </span>
                        )}
                        {member.isCreator && (
                          <span className="rounded border border-[#b6c5bd] px-1.5 py-0.5 text-[11px]">
                            {t("creatorBadge")}
                          </span>
                        )}
                      </div>

                      {canInteractOnline &&
                        circle?.isModerator &&
                        member.memberIdentForModeration &&
                        !member.isCurrentUser && (
                          <button
                            type="button"
                            className="text-link text-xs text-[#8A1F11]"
                            onClick={() => {
                              if (
                                !confirm(
                                  t("removeMemberConfirm", {
                                    name: member.displayName,
                                  }),
                                )
                              )
                                return;
                              void patchCircle(
                                {
                                  action: "removeMember",
                                  memberEmail: member.memberIdentForModeration,
                                },
                                t("removeMember"),
                              );
                            }}
                          >
                            <UserMinus className="h-3 w-3" aria-hidden="true" />
                            {t("removeMember")}
                          </button>
                        )}
                    </div>

                    {member.progress && (
                      <div className="space-y-1">
                        <div className="text-xs text-[#164a43] font-medium">
                          {t("itemsComplete", {
                            done: member.progress.completedCount,
                            total: member.progress.totalCount,
                          })}
                        </div>
                        <progress
                          aria-label={`${member.displayName}: ${t("itemsComplete", { done: member.progress.completedCount, total: member.progress.totalCount })}`}
                          value={member.progress.completedCount}
                          max={member.progress.totalCount || 1}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Mutual progress sharing controls (for members only) */}
          {canInteractOnline && circle?.isMember && (
            <section
              aria-labelledby={progressHeadingId}
              className="panel space-y-3 text-xs"
            >
              <h2 id={progressHeadingId} className="text-lg">
                {t("progressHeading")}
              </h2>
              <p className="m-0">{t("progressOffDefault")}</p>
              <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 font-medium text-[#172f31]">
                {circle.progressSharingEnabled && circle.myShareProgress
                  ? t("progressBothAgreed")
                  : circle.myShareProgress
                    ? t("progressWaitingCircle")
                    : circle.progressSharingEnabled
                      ? t("progressWaitingMember")
                      : t("progressNeitherAgreed")}
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={circle.progressSharingEnabled}
                  className="btn compact pale w-full"
                  onClick={() =>
                    void patchCircle({
                      action: "setCircleProgressSharing",
                      enabled: !circle.progressSharingEnabled,
                    })
                  }
                >
                  {circle.progressSharingEnabled
                    ? t("turnOffCircleProgress")
                    : t("turnOnCircleProgress")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={circle.myShareProgress}
                  className={
                    circle.myShareProgress
                      ? "btn compact pale w-full"
                      : "btn compact w-full"
                  }
                  onClick={() =>
                    void patchCircle({
                      action: "setMemberProgressSharing",
                      shareProgress: !circle.myShareProgress,
                    })
                  }
                >
                  {circle.myShareProgress
                    ? t("stopSharingMyProgress")
                    : t("shareMyProgress")}
                </button>
              </div>
              <small className="block">{t("progressPrivateNote")}</small>
            </section>
          )}
        </aside>
      </div>
    </section>
  );
}
