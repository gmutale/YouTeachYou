"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Bell, CalendarClock, MapPin, Video, X } from "lucide-react";
import { createCircleTranslator } from "@/lib/circleI18n";
import {
  formatMeetupInTimeZone,
  type UpcomingMeetupReminder,
} from "@/lib/studyCirclesShared";

export function MeetupReminderBanner({
  reminders,
  languageTag,
  offlineMode = false,
  onSelectOfflineCircle,
}: {
  reminders: UpcomingMeetupReminder[];
  languageTag?: string;
  offlineMode?: boolean;
  onSelectOfflineCircle?: (circleId: string) => void;
}) {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const { t, lang } = createCircleTranslator(languageTag);
  const localTz = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    () => "UTC",
  );

  const visible = reminders.filter((r) => !dismissedIds.includes(r.circleId));
  if (visible.length === 0) return null;

  return (
    <section
      aria-label={t("reminderHeading")}
      role="status"
      aria-live="polite"
      className="space-y-2 mb-4"
    >
      {visible.map((rem) => {
        const formatted = formatMeetupInTimeZone(rem.startsAt, localTz, lang);
        const timingLabel =
          rem.state === "now"
            ? t("reminderStartingNow")
            : t("reminderStartsIn", { minutes: rem.minutesUntilStart });
        const href = `/university/${encodeURIComponent(rem.universityId)}/courses/${encodeURIComponent(rem.courseId)}/circles/${encodeURIComponent(rem.circleId)}`;

        return (
          <div
            key={rem.circleId}
            className="panel row between flow border border-[#d6b2aa] bg-[#fdf6f0] text-sm"
          >
            <div className="space-y-1 min-w-0">
              <div className="kicker text-[#b6421e]">
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                {t("reminderHeading")} · {timingLabel}
              </div>
              <div className="font-semibold">
                {rem.circleName}{" "}
                <span className="font-normal opacity-80">
                  ({rem.courseTitle})
                </span>
              </div>
              <div className="row flow text-xs opacity-90">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatted.formatted}
                </span>
                <span className="inline-flex items-center gap-1">
                  {rem.mode === "online" ? (
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {rem.mode === "online" ? t("online") : t("inPerson")}
                </span>
                {rem.note && <span>· {rem.note}</span>}
              </div>
            </div>
            <div className="row flow">
              {offlineMode && onSelectOfflineCircle ? (
                <button
                  type="button"
                  className="btn compact pale"
                  onClick={() => onSelectOfflineCircle(rem.circleId)}
                >
                  {t("openCircle")}
                </button>
              ) : (
                <Link href={href} className="btn compact pale">
                  {t("openCircle")}
                </Link>
              )}
              <button
                type="button"
                className="text-link text-xs"
                aria-label={`${t("dismiss")} ${rem.circleName}`}
                onClick={() =>
                  setDismissedIds((prev) => [...prev, rem.circleId])
                }
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t("dismiss")}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
