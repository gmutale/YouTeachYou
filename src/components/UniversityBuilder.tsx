"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition, useRef, useEffect } from "react";
import {
  ArrowRight,
  CopyPlus,
  Landmark,
  Plus,
  Users,
} from "lucide-react";
import type { CreatorBuildQuota } from "@/lib/ai/buildManager";
import { getBuilderStrings } from "@/lib/ai/builderI18n";
import {
  hasUniversityBranding,
  universityBrandStyle,
} from "@/lib/branding";
import { formatCreditsLabel } from "@/lib/creditsShared";
import type {
  AvailablePathCourse,
  LearningPathView as LearningPathViewData,
} from "@/lib/learningPathsShared";
import type { PublishUniversityResult } from "@/lib/publish";
import type {
  AiBuildRecord,
  CreditFxRate,
  DataModePreference,
} from "@/lib/types";
import type { UniversityView } from "@/lib/universities";
import { ShareLink } from "./ShareLink";
import { CourseCard, CourseForm } from "./CourseCard";
import { DataModeControl } from "./DataModeControl";
import { EmailUpgradePanel } from "./EmailUpgradePanel";
import { MarkdownContent } from "./MarkdownContent";
import { PromptToBuildPanel } from "./PromptToBuildPanel";
import { ReadAloudSettings } from "./ReadAloud";
import { ReviewFlagQueuePanel } from "./ReviewFlagQueuePanel";
import { ScheduleBadge, ScheduleFields } from "./ScheduleControls";
import { StudentManager } from "./StudentManager";
import { UniversityBrandingSection } from "./UniversityBrandingSection";
import { UniversityCirclesOversight } from "./UniversityCirclesOversight";
import { UniversityCreditsPanel } from "./UniversityCreditsPanel";
import { UniversityFooterBar } from "./UniversityFooterBar";
import { UniversityHeadIconSync } from "./UniversityHeadIconSync";
import { UniversityPortfoliosPanel } from "./UniversityPortfoliosPanel";
import { UniversitySuggestedPaths } from "./UniversitySuggestedPaths";

type Props = {
  university?: UniversityView;
  ownerCreditBalanceCents?: number | null;
  fxRates?: Record<string, CreditFxRate>;
  options: { id: string; name: string }[];
  editableUniversities?: { id: string; name: string }[];
  suggestedPaths?: LearningPathViewData[];
  availableCourses?: AvailablePathCourse[];
  create: boolean;
  guest: boolean;
  ownerEmail?: string;
  preferredLanguage?: string;
  dataMode?: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  readAloudEnhanced?: boolean;
  enhancedAudioAvailable?: boolean;
  hasPass?: boolean;
  passReason?: string;
  voicePriceConfigured?: boolean;
  canIssueCertificates?: boolean;
  certificatesPassReason?: string;
  certificatesPriceConfigured?: boolean;
  brandingPriceConfigured?: boolean;
  isStudentAccount?: boolean;
  courseId?: string;
  requestedId?: string;
  learnerPreview?: boolean;
  aiConfigured?: boolean;
  aiBuilderPaid?: boolean;
  aiBuilderPassReason?: string;
  aiBuilderPriceConfigured?: boolean;
  aiQuota?: CreatorBuildQuota;
  aiBuilds?: AiBuildRecord[];
};
export type Save = (
  data: Record<string, unknown>,
  form?: HTMLFormElement,
) => void;

function Settings({
  uni,
  save,
  brandingPriceConfigured = false,
  isStudentAccount = false,
  preferredLanguage,
  onPublishedAll,
}: {
  uni?: UniversityView;
  save: Save;
  brandingPriceConfigured?: boolean;
  isStudentAccount?: boolean;
  preferredLanguage?: string;
  onPublishedAll?: (message: string) => void;
}) {
  const [publishPreview, setPublishPreview] =
    useState<PublishUniversityResult | null>(null);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  async function previewPublishAll() {
    if (!uni) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      const res = await fetch(
        `/api/universities/${encodeURIComponent(uni.id)}/publish?dryRun=true`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => ({}))) as PublishUniversityResult & {
        error?: string;
      };
      if (!res.ok) {
        setPublishError(data.error || "Could not preview publishing.");
        setPublishPreview(null);
        return;
      }
      setPublishPreview(data);
    } catch {
      setPublishError("Could not reach the server. Check your connection.");
    } finally {
      setPublishBusy(false);
    }
  }

  async function confirmPublishAll() {
    if (!uni) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      const res = await fetch(
        `/api/universities/${encodeURIComponent(uni.id)}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => ({}))) as PublishUniversityResult & {
        error?: string;
      };
      if (!res.ok) {
        setPublishError(data.error || "Could not publish university.");
        return;
      }
      setPublishPreview(null);
      const summary =
        data.published.length > 0
          ? `Published "${data.university.name}" and ${data.published.length} course${data.published.length === 1 ? "" : "s"}${data.skipped.length > 0 ? ` (${data.skipped.length} skipped)` : ""}.`
          : `"${data.university.name}" is now public${data.skipped.length > 0 ? ` (${data.skipped.length} course${data.skipped.length === 1 ? "" : "s"} skipped)` : ""}.`;
      onPublishedAll?.(summary);
    } catch {
      setPublishError("Could not reach the server. Check your connection.");
    } finally {
      setPublishBusy(false);
    }
  }

  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        if (
          uni &&
          data.visibility !== uni.visibility &&
          !confirm(
            "Change who can enrol? This affects all current and future course offers. Existing enrolments will be kept.",
          )
        )
          return;
        void save({ action: uni ? "updateSettings" : "create", ...data }, form);
      }}
    >
      <label>
        University name
        <input required maxLength={200} name="name" defaultValue={uni?.name} />
      </label>
      <label>
        Motto
        <input name="motto" maxLength={200} defaultValue={uni?.motto} />
      </label>
      <label>
        Introduction
        <textarea
          name="manifesto"
          rows={3}
          maxLength={5000}
          defaultValue={uni?.manifesto}
        />
      </label>
      <ScheduleFields
        startsAt={uni?.startsAt}
        endsAt={uni?.endsAt}
        allowPreview={uni?.allowPreview}
        helperText="Optional strict access window for this university. Outside these dates and times, learners cannot view, enrol in, or submit to any course in this university."
      />
      {uni && (
        <>
          <label>
            Who can enrol?
            <select name="visibility" defaultValue={uni.visibility}>
              <option value="private">Private · no enrolment</option>
              <option value="invite-only">Invited learners only</option>
              <option value="public">Public · anyone signed in</option>
            </select>
          </label>
          <small>
            Check each course offer before opening enrolment. Learners can read
            all notes and materials in their courses.
          </small>
          <label>
            Who can teach?
            <select name="collabMode" defaultValue={uni.collabMode}>
              <option value="solo">Only me</option>
              <option value="invite">Me and invited editors</option>
              <option value="open">Editors and learner contributions</option>
            </select>
          </label>
          <small>
            Editors can change all courses, including drafts. Learner
            contributions let students add materials to their courses.
          </small>
          <label>
            Permit cloning
            <select name="clonePolicy" defaultValue={uni.clonePolicy}>
              <option value="none">Off · do not allow cloning</option>
              <option value="selected">Specific people only</option>
              <option value="everyone">Everyone</option>
            </select>
          </label>
          <label>
            Allowed cloners (emails, comma-separated)
            <input
              name="allowedCloners"
              placeholder="alice@example.org, bob@example.org"
              defaultValue={(uni.allowedCloners ?? []).join(", ")}
            />
          </label>
          <small>
            Cloners copy courses and materials into their own private
            university without your students, progress, or comments.
          </small>
          <label>
            Minimum student PIN length (4–32)
            <input
              type="number"
              min={4}
              max={32}
              name="minPinLength"
              defaultValue={uni.minPinLength ?? 6}
            />
          </label>
          <label>
            Study circle size cap (2–100 learners, default 8)
            <input
              type="number"
              min={2}
              max={100}
              name="studyCircleMaxMembers"
              defaultValue={uni.studyCircleMaxMembers ?? 8}
            />
          </label>
          <label>
            Minimum course completion to review (1–100%, default 50%)
            <input
              type="number"
              min={1}
              max={100}
              name="reviewCompletionThresholdPercent"
              defaultValue={uni.reviewCompletionThresholdPercent ?? 50}
            />
          </label>
          <small>
            Learners must complete at least this share of a course&apos;s items
            before posting a review. Reviews from university-made student
            accounts always stay inside your university.
          </small>
          <label>
            Public portfolios for university-made student accounts
            <select
              name="allowStudentPublicPortfolios"
              defaultValue={uni.allowStudentPublicPortfolios ? "true" : "false"}
            >
              <option value="false">
                Off (default · private &amp; inside university only)
              </option>
              <option value="true">
                On (students may choose to publish a public link)
              </option>
            </select>
          </label>
          <small>
            Turning this off immediately hides every public portfolio belonging
            to university-made student accounts. Students can still build their
            portfolio, export a PDF, and share it inside your university.
          </small>
          <label>
            Student portfolio display name rule
            <select
              name="studentDisplayNameRule"
              defaultValue={uni.studentDisplayNameRule ?? "learner-choice"}
            >
              <option value="learner-choice">
                Students may choose their own display name (no email or ID)
              </option>
              <option value="university-managed">
                Use the display name set by the university only
              </option>
            </select>
          </label>
          <label>
            Default media quality for courses
            <select
              name="defaultLowDataMode"
              defaultValue={uni.defaultLowDataMode ? "true" : "false"}
            >
              <option value="false">
                Standard (follow learner connection or setting)
              </option>
              <option value="true">
                Light mode by default (save learner data)
              </option>
            </select>
          </label>
          <small>
            When light mode is the default, learners receive smaller videos,
            compressed images, and lower-bitrate audio first, and can still
            switch any item to full quality with one tap.
          </small>
          <UniversityBrandingSection
            universityId={uni.id}
            universityName={uni.name}
            universityMotto={uni.motto}
            brandingPass={uni.brandingPass}
            initialBranding={uni.savedBranding ?? uni}
            brandingPriceConfigured={brandingPriceConfigured}
            isStudentAccount={isStudentAccount}
            languageTag={preferredLanguage}
          />
        </>
      )}
      <button className="btn">
        {uni ? "Save settings" : "Create university"}
      </button>
      {uni && (
        <div className="w-full pt-4 mt-2 border-t border-[#d9ded6] space-y-3">
          <div>
            <div className="text-sm font-semibold text-[#172f31]">
              Publish everything at once
            </div>
            <small className="block mt-1">
              Make this university public and set all courses with materials to
              public in one step. Empty courses are skipped automatically.
            </small>
          </div>
          {publishError && (
            <div className="text-xs text-[#8A1F11]" role="alert">
              {publishError}
            </div>
          )}
          {!publishPreview ? (
            <button
              type="button"
              className="btn compact pale"
              disabled={publishBusy}
              onClick={() => void previewPublishAll()}
            >
              {publishBusy ? "Checking courses..." : "Publish everything"}
            </button>
          ) : (
            <div
              className="rounded-lg border border-[#b6c5bd] bg-[#fffefa] p-3 space-y-3 text-sm"
              role="region"
              aria-label="Confirm publish everything"
            >
              <div className="font-semibold text-[#172f31]">
                Confirm publishing &ldquo;{publishPreview.university.name}&rdquo;
              </div>
              <p className="text-xs !m-0">
                University visibility:{" "}
                <strong>{publishPreview.university.previousVisibility}</strong> →{" "}
                <strong>public</strong>
              </p>
              {publishPreview.published.length > 0 ? (
                <div>
                  <div className="text-xs font-semibold text-[#164a43]">
                    Courses that will become public (
                    {publishPreview.published.length}):
                  </div>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5 text-xs">
                    {publishPreview.published.map((c) => (
                      <li key={c.courseId}>
                        <strong>{c.title}</strong> ({c.itemCount}{" "}
                        {c.itemCount === 1 ? "item" : "items"})
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs !m-0">
                  No additional courses will change visibility.
                </p>
              )}
              {publishPreview.skipped.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-[#8c3517]">
                    Courses that will be skipped (
                    {publishPreview.skipped.length}):
                  </div>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5 text-xs text-[#506763]">
                    {publishPreview.skipped.map((s) => (
                      <li key={s.courseId}>
                        <strong>{s.title || s.courseId}</strong>: {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="row flow">
                <button
                  type="button"
                  className="btn compact"
                  disabled={publishBusy}
                  onClick={() => void confirmPublishAll()}
                >
                  {publishBusy
                    ? "Publishing..."
                    : "Confirm and publish everything"}
                </button>
                <button
                  type="button"
                  className="btn compact pale"
                  disabled={publishBusy}
                  onClick={() => setPublishPreview(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </form>
  );
}

function People({ uni, save }: { uni: UniversityView; save: Save }) {
  const roster = uni.roster;
  if (!roster) return null;
  function invite(editor: boolean) {
    return (
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            {
              action: editor ? "inviteCollaborator" : "inviteLearner",
              email: new FormData(e.currentTarget).get("email"),
            },
            e.currentTarget,
          );
        }}
      >
        <label>
          {editor ? "Editor email" : "Learner email"}
          <input
            name="email"
            required
            type="email"
            placeholder="name@example.org"
          />
        </label>
        <button className="btn compact">
          {editor ? "Add editor" : "Invite learner"}
        </button>
      </form>
    );
  }
  function remove(email: string, editor: boolean) {
    return (
      <button
        className="text-link"
        aria-label={`Remove ${email}`}
        onClick={() => {
          if (
            confirm(
              editor
                ? `Remove editor access for ${email}?`
                : `Remove all enrolments and the invitation for ${email}? They can rejoin public offers.`,
            )
          )
            void save({
              action: editor ? "removeCollaborator" : "removeLearner",
              email,
            });
        }}
      >
        Remove
      </button>
    );
  }
  return (
    <details className="panel">
      <summary>
        <Users size={17} />
        People · {roster.learners.length} enrolled
      </summary>
      <p>
        Invitations appear in the app. Use the university link above. No email
        is sent.
      </p>
      {uni.visibility === "invite-only" && invite(false)}
      {uni.visibility === "private" && (
        <p>Change enrolment in Settings to accept learners.</p>
      )}
      {roster.invitations
        .filter((email) => !roster.learners.some((l) => l.email === email))
        .map((email) => (
          <div className="entry" key={email}>
            Invited · {email} {remove(email, false)}
          </div>
        ))}
      {roster.learners.map((l) => (
        <div className="entry" key={l.email}>
          <b>{l.email}</b>
          <small className="block">
            {[...(l.member ? ["University"] : []), ...l.courses].join(" · ")}
          </small>
          {remove(l.email, false)}
        </div>
      ))}
      {uni.collabMode !== "solo" && invite(true)}
      {roster.collaborators.map((email) => (
        <div className="entry" key={email}>
          {uni.collabMode === "solo" ? "Inactive editor" : "Editor"} · {email}{" "}
          {remove(email, true)}
        </div>
      ))}
      {uni.courseWithdrawals && uni.courseWithdrawals.length > 0 && (
        <div className="mt-3 pt-3 border-t border-[#d9ded6] space-y-2">
          <div className="kicker">Course withdrawals</div>
          {uni.courseWithdrawals.map((w) => (
            <div className="entry" key={w.id}>
              <b>{w.courseTitle}</b>
              <small className="block">
                Withdrawn on {new Date(w.withdrawnAt).toLocaleDateString()} by{" "}
                {w.withdrawnBy} · {w.unenrolledLearners.length}{" "}
                {w.unenrolledLearners.length === 1 ? "student" : "students"}{" "}
                unenrolled
                {w.unenrolledLearners.length > 0
                  ? ` (${w.unenrolledLearners.join(", ")})`
                  : ""}
              </small>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

export function UniversityBuilder({
  university: rawUni,
  ownerCreditBalanceCents,
  fxRates,
  options,
  editableUniversities = [],
  suggestedPaths = [],
  availableCourses = [],
  create,
  guest,
  ownerEmail = "",
  preferredLanguage,
  dataMode = "auto",
  readAloudSpeed,
  readAloudVoices,
  readAloudEnhanced = false,
  enhancedAudioAvailable = false,
  hasPass = false,
  passReason,
  voicePriceConfigured = false,
  canIssueCertificates = false,
  certificatesPassReason,
  certificatesPriceConfigured = false,
  brandingPriceConfigured = false,
  isStudentAccount = false,
  courseId,
  requestedId,
  learnerPreview = false,
  aiConfigured = true,
  aiBuilderPaid = false,
  aiBuilderPassReason,
  aiBuilderPriceConfigured = true,
  aiQuota,
  aiBuilds = [],
}: Props) {
  const isLearnerPreview = Boolean(learnerPreview && rawUni?.editor);
  const uni: UniversityView | undefined =
    isLearnerPreview && rawUni
      ? {
          ...rawUni,
          editor: false,
          owner: false,
          enrolled: true,
          courses: rawUni.courses.map((c) => ({ ...c, study: true })),
        }
      : rawUni;
  const builderStrings = getBuilderStrings(preferredLanguage);
  const router = useRouter();
  useEffect(() => {
    if (courseId && !location.hash)
      document.getElementById(courseId)?.scrollIntoView();
  }, [courseId]);
  const courseForm = useRef<HTMLDetailsElement>(null);
  const [busy, start] = useTransition();
  const [notice, setNotice] = useState("");
  const included = uni?.courses.filter((c) => c.included).length ?? 0;
  const resume =
    uni?.courses.find((c) => c.study && c.items.some((i) => !i.completed)) ??
    uni?.courses.find((c) => c.study);
  const destinationId = uni?.id ?? requestedId;
  const signIn = destinationId
    ? `/signin?next=${encodeURIComponent("/university?id=" + destinationId + (courseId ? "&course=" + courseId : ""))}`
    : "/signin";
  const save: Save = (data, form) => {
    if (busy) return;
    setNotice("");
    start(async () => {
      try {
        const creating = data.action === "create";
        const response = await fetch(
          creating ? "/api/universities" : `/api/universities/${uni?.id}`,
          {
            method: creating ? "POST" : "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
        );
        const result = await response.json();
        if (!response.ok) {
          setNotice(result.error || "Could not save changes.");
          return;
        }
        if (creating) {
          router.push(`/university?id=${result.university.id}`);
          return;
        }
        if (form) {
          if (
            [
              "addCourse",
              "addItem",
              "inviteLearner",
              "inviteCollaborator",
            ].includes(String(data.action))
          )
            form.reset();
          const disclosure = form.closest("details");
          if (disclosure && !String(data.action).startsWith("invite"))
            disclosure.open = false;
        }
        router.refresh();
      } catch {
        setNotice("Unable to save. Check your connection and try again.");
      }
    });
  };
  return (
    <fieldset className="library" disabled={busy}>
      {notice && (
        <div className="notice" role="alert">
          {notice} <button onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}
      <div className="row between flow mb-5">
        <div className="row min-w-0">
          <Landmark size={19} />
          {options.length ? (
            <select
              aria-label="Switch university"
              className="switcher"
              value={uni?.id ?? ""}
              onChange={(e) => router.push("/university?id=" + e.target.value)}
            >
              {!uni && <option value="">Select a university</option>}
              {uni && !options.some((o) => o.id === uni.id) && (
                <option value={uni.id}>{uni.name}</option>
              )}
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : (
            <Link href="/discover">Explore universities</Link>
          )}
        </div>
        {!guest && (
          <Link
            className="text-link"
            href={create ? "/university" : "/university?new=1"}
          >
            {create ? (
              "Cancel"
            ) : (
              <>
                <Plus size={16} /> New university
              </>
            )}
          </Link>
        )}
      </div>
      {create && !guest ? (
        <div className="space-y-6">
          <PromptToBuildPanel
            languageTag={preferredLanguage}
            initialConfigured={aiConfigured}
            initialBuilderPaid={aiBuilderPaid}
            initialQuota={aiQuota}
            initialBuilds={aiBuilds}
            onNotice={setNotice}
          />
          <section className="panel max-w-xl mx-auto">
            <h2>Build your university</h2>
            <p>Start in private. You decide when to open enrolment.</p>
            <Settings save={save} />
          </section>
        </div>
      ) : !uni ? (
        <div className="space-y-6">
          {!guest && (
            <PromptToBuildPanel
              languageTag={preferredLanguage}
              initialConfigured={aiConfigured}
              initialBuilderPaid={aiBuilderPaid}
              initialQuota={aiQuota}
              initialBuilds={aiBuilds}
              onNotice={setNotice}
            />
          )}
          <section className="landscape">
            <h1>
              {requestedId ? "University unavailable" : "Where will you study?"}
            </h1>
            <p>
              {requestedId
                ? guest
                  ? "Sign in with your invited account to check access."
                  : "Check the link or ask the owner for access."
                : "Choose a university to join or build your own curriculum."}
            </p>
            <div className="row flow">
              <Link className="btn" href="/discover">
                Explore universities
              </Link>
              {guest && (
                <Link className="btn pale" href={signIn}>
                  Sign in
                </Link>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div
          className={hasUniversityBranding(uni) ? "uni-branded" : undefined}
          style={universityBrandStyle(uni)}
        >
          <UniversityHeadIconSync
            universityId={uni.id}
            iconUrl={uni.iconUrl}
            brandingActive={Boolean(uni.brandingPass?.active)}
          />
          {isLearnerPreview && rawUni && (
            <div
              role="status"
              className="panel mb-5 flex flex-wrap items-center justify-between gap-3 border-[#b9d4c6] bg-[#edf6f1]"
            >
              <span className="text-sm font-medium text-[#164a43]">
                {builderStrings.learnerPreviewBanner}
              </span>
              <Link
                href={`/university?id=${encodeURIComponent(rawUni.id)}${courseId ? `&course=${encodeURIComponent(courseId)}` : ""}`}
                className="btn compact pale"
              >
                {builderStrings.learnerPreviewExit}
              </Link>
            </div>
          )}
          <section className="landscape">
            {uni.bannerUrl && (
              <div className="uni-banner-wrap">
                <Image
                  src={uni.bannerUrl}
                  alt=""
                  width={1200}
                  height={260}
                  unoptimized
                  className="uni-banner-img"
                />
              </div>
            )}
            <div className="kicker">
              {uni.logoUrl ? (
                <Image
                  src={uni.logoUrl}
                  alt=""
                  width={28}
                  height={28}
                  unoptimized
                  className="uni-logo h-7 w-7"
                />
              ) : (
                <Landmark size={16} />
              )}
              {uni.visibility} ·{" "}
              {uni.owner
                ? "Owner"
                : uni.editor
                  ? "Editor"
                  : uni.enrolled
                    ? "Enrolled"
                    : uni.invited
                      ? "Invited"
                      : uni.ownerName}
            </div>
            <h1>{uni.name}</h1>
            <p>{uni.motto || "Founded by " + uni.ownerName}</p>
            {(uni.startsAt || uni.endsAt) && (
              <div className="mb-3">
                <ScheduleBadge startsAt={uni.startsAt} endsAt={uni.endsAt} />
              </div>
            )}
            {uni.editor ? (
              <a
                className="btn"
                href="#new-course"
                onClick={() => {
                  if (courseForm.current) courseForm.current.open = true;
                }}
              >
                <Plus size={17} />
                New course
              </a>
            ) : uni.locked ? (
              <p className="text-sm font-semibold text-[#8c3517]">
                Preview only — enrolment and course materials unlock at the
                scheduled start time.
              </p>
            ) : guest ? (
              <Link href={signIn} className="btn">
                Sign in to enrol <ArrowRight size={16} />
              </Link>
            ) : uni.enrolled ? (
              resume && (
                <Link
                  className="btn"
                  href={`/university?id=${uni.id}&course=${resume.id}#${resume.id}`}
                >
                  Open course <ArrowRight size={16} />
                </Link>
              )
            ) : (
              included > 0 && (
                <button
                  className="btn"
                  onClick={() => void save({ action: "enrolUniversity" })}
                >
                  Enrol in university <ArrowRight size={17} />
                </button>
              )
            )}
            {!guest && uni.canClone && !uni.owner && (
              <details className="editor mt-4 max-w-xl">
                <summary>
                  <CopyPlus size={16} />
                  Clone university
                </summary>
                <form
                  className="fields"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const payload = Object.fromEntries(new FormData(form));
                    start(async () => {
                      const res = await fetch(
                        `/api/universities/${uni.id}/clone`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify(payload),
                        },
                      );
                      const data = (await res.json()) as {
                        university?: UniversityView;
                        error?: string;
                      };
                      if (!res.ok || !data.university) {
                        setNotice(
                          data.error || "Could not clone university.",
                        );
                        return;
                      }
                      router.push(`/university?id=${data.university.id}`);
                      router.refresh();
                    });
                  }}
                >
                  <p className="text-xs opacity-80">
                    Clones all {uni.courses.length} courses and materials into
                    your own private university. Students, progress, and
                    comments are not copied.
                  </p>
                  <label>
                    University name
                    <input
                      required
                      maxLength={200}
                      name="name"
                      defaultValue={`Copy of ${uni.name}`}
                    />
                  </label>
                  <label>
                    Motto
                    <input
                      name="motto"
                      maxLength={200}
                      defaultValue={uni.motto}
                    />
                  </label>
                  <label>
                    Introduction
                    <textarea
                      name="manifesto"
                      rows={3}
                      maxLength={5000}
                      defaultValue={uni.manifesto}
                    />
                  </label>
                  <button className="btn">Clone university</button>
                </form>
              </details>
            )}
          </section>
          {!guest && !isStudentAccount && uni.editor && !isLearnerPreview && (
            <PromptToBuildPanel
              universityId={uni.id}
              universityName={uni.name}
              courses={uni.courses.map((c) => ({ id: c.id, title: c.title }))}
              selectedCourseId={courseId}
              languageTag={preferredLanguage}
              initialConfigured={aiConfigured}
              initialBuilderPaid={aiBuilderPaid}
              builderPassReason={aiBuilderPassReason}
              builderPriceConfigured={aiBuilderPriceConfigured}
              isStudentAccount={isStudentAccount}
              initialQuota={aiQuota}
              initialBuilds={aiBuilds}
              onNotice={setNotice}
            />
          )}
          <div className="columns">
            <section>
              <div className="section-head">
                <h2>Course library</h2>
                <small>
                  {uni.courses.length}{" "}
                  {uni.courses.length === 1 ? "course" : "courses"}
                </small>
              </div>
              {!uni.editor && (
                <p>
                  {included
                    ? `University enrolment covers ${included} current ${included === 1 ? "course" : "courses"} and future additions to the curriculum. Courses marked “Course only” are separate.`
                    : "There are no courses included in university enrolment yet."}
                </p>
              )}
              {uni.editor && (
                <details
                  className="editor"
                  ref={courseForm}
                  id="new-course"
                  onToggle={(e) => {
                    if (e.currentTarget.open)
                      e.currentTarget.querySelector("input")?.focus();
                  }}
                >
                  <summary>
                    <Plus size={16} />
                    Add a course
                  </summary>
                  <CourseForm
                    owner={uni.owner}
                    save={save}
                    parentWindow={{ startsAt: uni.startsAt, endsAt: uni.endsAt }}
                  />
                </details>
              )}
              {!uni.editor &&
                uni.myCourseWithdrawals &&
                uni.myCourseWithdrawals.length > 0 && (
                  <div
                    role="status"
                    className="panel mb-4 border-[#e5c9bf] bg-[#fdf5f2] space-y-1.5"
                  >
                    <div className="kicker text-[#8c3517]">
                      Course withdrawal notice
                    </div>
                    {uni.myCourseWithdrawals.map((w) => (
                      <p key={w.id} className="text-xs text-[#506763] !m-0">
                        You were unenrolled from{" "}
                        <strong>{w.courseTitle}</strong> because the course was
                        withdrawn on{" "}
                        {new Date(w.withdrawnAt).toLocaleDateString()}.
                      </p>
                    ))}
                  </div>
                )}
              {courseId && !uni.courses.some((c) => c.id === courseId) && (
                <p role="status">This course is currently unavailable.</p>
              )}
              {uni.courses.map((c) => (
                <CourseCard
                  key={c.id}
                  course={c}
                  uni={uni}
                  save={save}
                  guest={guest}
                  ownerEmail={ownerEmail}
                  preferredLanguage={preferredLanguage}
                  dataMode={dataMode}
                  enhancedAudioAvailable={enhancedAudioAvailable}
                  hasPass={hasPass}
                  passReason={passReason}
                  voicePriceConfigured={voicePriceConfigured}
                  isStudentAccount={isStudentAccount}
                  expanded={c.id === courseId}
                  editableUniversities={editableUniversities}
                  onNotice={setNotice}
                />
              ))}
              <UniversitySuggestedPaths
                universityId={uni.id}
                universityName={uni.name}
                initialPaths={suggestedPaths}
                availableCourses={availableCourses}
                canEdit={uni.editor}
                guest={guest}
                languageTag={preferredLanguage}
                onNotice={setNotice}
              />
              <UniversityPortfoliosPanel
                universityId={uni.id}
                languageTag={preferredLanguage}
                guest={guest}
              />
            </section>
            <aside>
              <div className="section-head">
                <h2>About</h2>
              </div>
              <div className="panel">
                <div className="kicker">Founded by {uni.ownerName}</div>
                {typeof ownerCreditBalanceCents === "number" && (
                  <p className="!mt-1 !mb-2 text-xs font-semibold text-[#164a43]">
                    {formatCreditsLabel(ownerCreditBalanceCents)}
                  </p>
                )}
                {uni.locked ? (
                  <p>
                    Preview only — full details and enrolment open at the
                    scheduled start time.
                  </p>
                ) : (
                  uni.manifesto && (
                    <MarkdownContent
                      text={uni.manifesto}
                      className="my-2.5 text-[#506763]"
                    />
                  )
                )}
                {(uni.startsAt || uni.endsAt) && (
                  <div className="mb-3">
                    <ScheduleBadge
                      startsAt={uni.startsAt}
                      endsAt={uni.endsAt}
                      compact
                    />
                  </div>
                )}
                <b>
                  {uni.visibility === "private"
                    ? "Teaching team only"
                    : uni.visibility === "invite-only"
                      ? "Enrolment by invitation"
                      : "Public enrolment"}
                </b>
                {uni.visibility !== "private" && (
                  <ShareLink universityId={uni.id} />
                )}
                {uni.collabMode === "open" && (
                  <p>Students can contribute materials to their courses.</p>
                )}
                {uni.clonedFrom && (
                  <p className="text-xs opacity-75">
                    Cloned from <strong>{uni.clonedFrom.name}</strong> by{" "}
                    {uni.clonedFrom.ownerName}
                  </p>
                )}
              </div>
              {uni.enrolled && (
                <div className="panel space-y-2">
                  <b>Enrolled in university</b>
                  <p>
                    Leaving keeps separate enrolments and personal progress.
                  </p>
                  {!uni.editor && (
                    <div className="pt-2 border-t space-y-1">
                      <div className="kicker">Progress privacy</div>
                      <p className="text-xs opacity-85">
                        {uni.myProgressShared && uni.teacherRequestedProgress
                          ? "Both you and the teacher agreed to share your progress."
                          : uni.myProgressShared
                            ? "You agreed to share progress (waiting on teacher)."
                            : uni.teacherRequestedProgress
                              ? "The teacher asked to view your progress."
                              : "Your progress is private to you."}
                      </p>
                      <button
                        type="button"
                        className="btn compact pale"
                        onClick={async () => {
                          await fetch(`/api/universities/${uni.id}/students`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "toggleLearnerProgress",
                            }),
                          });
                          router.refresh();
                        }}
                      >
                        {uni.myProgressShared
                          ? "Stop sharing progress"
                          : "Share my progress with teacher"}
                      </button>
                    </div>
                  )}{" "}
                  <button
                    className="text-link"
                    onClick={() => {
                      if (
                        confirm(
                          "Leave this university? Separate course enrolments and your progress will be kept.",
                        )
                      )
                        void save({ action: "leaveUniversity" });
                    }}
                  >
                    Leave university
                  </button>
                </div>
              )}
              <DataModeControl initialMode={dataMode} isGuest={guest} />
              <ReadAloudSettings
                preferredLanguage={preferredLanguage}
                isGuest={guest}
                initialSpeed={readAloudSpeed}
                initialVoices={readAloudVoices}
                initialEnhanced={readAloudEnhanced}
                enhancedAudioAvailable={enhancedAudioAvailable}
                hasPass={hasPass}
                passReason={passReason}
                voicePriceConfigured={voicePriceConfigured}
                isStudentAccount={isStudentAccount}
              />
              {!guest && (
                <UniversityCreditsPanel
                  uni={uni}
                  guest={guest}
                  viewerEmail={ownerEmail}
                  ownerCreditBalanceCents={ownerCreditBalanceCents}
                  fxRates={fxRates}
                  onNotice={setNotice}
                />
              )}
              {!guest && <EmailUpgradePanel onNotice={setNotice} />}
              {(uni.owner || uni.editor) && (
                <>
                  <StudentManager
                    universityId={uni.id}
                    isOwner={uni.owner}
                    minPinLength={uni.minPinLength}
                    canIssueCertificates={canIssueCertificates}
                    certificatesPassReason={certificatesPassReason}
                    certificatesPriceConfigured={certificatesPriceConfigured}
                    isStudentAccount={isStudentAccount}
                    languageTag={preferredLanguage}
                    onNotice={setNotice}
                  />
                  <UniversityCirclesOversight
                    universityId={uni.id}
                    languageTag={preferredLanguage}
                    onNotice={setNotice}
                  />
                </>
              )}
              {uni.owner && (
                <>
                  <ReviewFlagQueuePanel
                    universityId={uni.id}
                    languageTag={preferredLanguage}
                    collapsible
                    onNotice={setNotice}
                  />
                  <People uni={uni} save={save} />
                  <details className="panel">
                    <summary>Settings</summary>
                    <Settings
                      uni={uni}
                      save={save}
                      brandingPriceConfigured={brandingPriceConfigured}
                      isStudentAccount={isStudentAccount}
                      preferredLanguage={preferredLanguage}
                      onPublishedAll={(message) => {
                        setNotice(message);
                        router.refresh();
                      }}
                    />
                  </details>
                </>
              )}
            </aside>
          </div>
          <UniversityFooterBar
            universityName={uni.name}
            footerText={uni.footerText}
            footerLinks={uni.footerLinks}
          />
        </div>
      )}
    </fieldset>
  );
}
