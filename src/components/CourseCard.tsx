import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  CopyPlus,
  Download,
  ExternalLink,
  Headphones,
  Lock,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  hasUniversityBranding,
  universityBrandStyle,
} from "@/lib/branding";
import { calculateCoursePackageSizes } from "@/lib/coursePackageSizes";
import { formatMediaSize } from "@/lib/mediaVariants";
import {
  COMMON_LANGUAGE_OPTIONS,
  formatLanguageName,
  normalizeLanguageTag,
  type TeacherAudioOption,
} from "@/lib/readAloud";
import { effectiveScheduleWindow, type ScheduleWindow } from "@/lib/schedule";
import type {
  CuratedItem,
  DataModePreference,
  TeacherAudioRecording,
} from "@/lib/types";
import { type CourseView, type UniversityView } from "@/lib/universities";
import { AssignmentPanel } from "./AssignmentPanel";
import { CourseCirclesPanel } from "./CourseCirclesPanel";
import { DiscussionPanel } from "./DiscussionPanel";
import { MediaItemPlayer } from "./MediaItemPlayer";
import { QuizPanel } from "./QuizPanel";
import { TeachBackPanel } from "./TeachBackPanel";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
} from "./ReadAloud";
import { ScheduleBadge, ScheduleFields } from "./ScheduleControls";
import { ShareLink } from "./ShareLink";
import { CourseCover } from "./CourseCover";
import { TranslationEditor } from "./TranslationEditor";
import type { Save } from "./UniversityBuilder";

export function CourseForm({
  course,
  owner,
  save,
  parentWindow,
}: {
  course?: CourseView;
  owner: boolean;
  save: Save;
  parentWindow?: ScheduleWindow;
}) {
  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        void save(
          {
            action: course ? "updateCourse" : "addCourse",
            courseId: course?.id,
            ...Object.fromEntries(new FormData(form)),
          },
          form,
        );
      }}
    >
      <label>
        Course title
        <input
          name="courseTitle"
          required
          maxLength={200}
          defaultValue={course?.title}
        />
      </label>
      <label>
        Subject
        <input
          name="department"
          maxLength={200}
          defaultValue={course?.department}
        />
      </label>
      <label>
        Course language (for read-aloud voices, e.g. en, es, fr, sw, ny, bem)
        <input
          name="language"
          maxLength={40}
          list="yty-course-language-options"
          placeholder="en"
          defaultValue={course?.language ?? ""}
        />
        <datalist id="yty-course-language-options">
          {COMMON_LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.tag} value={opt.tag}>
              {opt.label}
            </option>
          ))}
        </datalist>
      </label>
      <label>
        Course description
        <textarea
          name="description"
          maxLength={2000}
          defaultValue={course?.description}
        />
      </label>
      <ScheduleFields
        startsAt={course?.startsAt}
        endsAt={course?.endsAt}
        allowPreview={course?.allowPreview}
        parentWindow={parentWindow}
        helperText="Optional strict availability window for this course. Learners can only view, enrol in, download, or hand in work during this window."
      />
      {owner && (
        <>
          <label>
            Offer this course
            <select
              name="visibilityOverride"
              defaultValue={
                course?.visibilityOverride === "public"
                  ? "inherit"
                  : (course?.visibilityOverride ?? "private")
              }
            >
              <option value="private">Teaching team only</option>
              <option value="standalone">Course only</option>
              <option value="university">University only</option>
              <option value="inherit">Both</option>
            </select>
          </label>
          <small>
            Both allows separate enrolment and includes this course in the
            university. Private universities stay closed. Changing the offer
            affects existing learners.
          </small>
        </>
      )}
      <button className="btn">
        {course ? "Save course" : "Create course"}
      </button>
    </form>
  );
}

function MaterialForm({
  universityId,
  courseId,
  item,
  save,
  parentWindow,
}: {
  universityId: string;
  courseId: string;
  item?: CuratedItem;
  save: Save;
  parentWindow?: ScheduleWindow;
}) {
  const [uploaded, setUploaded] = useState<{
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
  }>({
    fileUrl: item?.fileUrl,
    fileName: item?.fileName,
    fileSize: item?.fileSize,
    mimeType: item?.mimeType,
  });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProcessing, setUploadProcessing] = useState(false);
  const [teacherAudio, setTeacherAudio] = useState<TeacherAudioRecording | null>(
    item?.teacherAudio ?? null,
  );
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [teachBackTaskEnabled, setTeachBackTaskEnabled] = useState(
    Boolean(item?.teachBackTask?.enabled),
  );
  const [teachBackTaskPrompt, setTeachBackTaskPrompt] = useState(
    item?.teachBackTask?.prompt ?? "",
  );

  async function handleTeacherAudioUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    setAudioError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", "course");
      fd.append("universityId", universityId);
      fd.append("courseId", courseId);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        fileName?: string;
        fileSize?: number;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setAudioError(data.error || "Could not upload teacher recording.");
        return;
      }
      setTeacherAudio({
        fileUrl: data.url,
        fileName: data.fileName,
        fileSize: data.fileSize,
        mimeType: data.mimeType,
      });
    } catch {
      setAudioError("Could not upload recording. Check your connection.");
    } finally {
      setUploadingAudio(false);
      e.target.value = "";
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    setUploadProcessing(false);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", "course");
      fd.append("universityId", universityId);
      fd.append("courseId", courseId);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        fileName?: string;
        fileSize?: number;
        mimeType?: string;
        processingStatus?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setUploadError(data.error || "Could not upload file.");
        return;
      }
      setUploaded({
        fileUrl: data.url,
        fileName: data.fileName,
        fileSize: data.fileSize,
        mimeType: data.mimeType,
      });
      if (data.processingStatus === "pending") {
        setUploadProcessing(true);
      }
    } catch {
      setUploadError("Could not upload file. Check your connection.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <form
      className="fields"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        void save(
          {
            action: item ? "updateItem" : "addItem",
            courseId,
            itemId: item?.id,
            item: {
              ...Object.fromEntries(new FormData(form)),
              ...uploaded,
              teacherAudio,
              teachBackTask: teachBackTaskEnabled
                ? {
                    enabled: true,
                    ...(teachBackTaskPrompt.trim()
                      ? { prompt: teachBackTaskPrompt.trim() }
                      : {}),
                  }
                : null,
            },
          },
          form,
        );
      }}
    >
      <label>
        Material type
        <select name="type" defaultValue={item?.type ?? "reading"}>
          <option value="reading">Reading</option>
          <option value="lecture">Lecture</option>
          <option value="note">Note</option>
          <option value="project">Project</option>
        </select>
      </label>
      <label>
        Material title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={item?.title}
        />
      </label>
      <label>
        Resource link
        <input
          type="url"
          name="url"
          maxLength={2048}
          placeholder="https://"
          defaultValue={item?.url}
        />
      </label>
      <div className="w-full space-y-1.5">
        <div className="row flow">
          <label className="btn compact pale cursor-pointer">
            <Upload size={15} />
            {uploading
              ? "Uploading..."
              : uploaded.fileName
                ? `Attached: ${uploaded.fileName}`
                : "Upload file (video, audio, image, PDF, doc)"}
            <input
              type="file"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
        {uploadProcessing && (
          <small className="block text-[#164a43]" role="status">
            Lighter versions are being prepared on the server — you can save and
            publish right away.
          </small>
        )}
        {uploadError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {uploadError}
          </div>
        )}
      </div>
      <div className="w-full space-y-1.5">
        <div className="row flow">
          <label className="btn compact pale cursor-pointer">
            <Headphones size={15} />
            {uploadingAudio
              ? "Uploading recording..."
              : teacherAudio?.fileName
                ? `Teacher audio: ${teacherAudio.fileName}`
                : "Attach teacher read-aloud recording (optional audio)"}
            <input
              type="file"
              accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,audio/*"
              onChange={handleTeacherAudioUpload}
              className="hidden"
            />
          </label>
          {teacherAudio && (
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => setTeacherAudio(null)}
            >
              Remove recording
            </button>
          )}
        </div>
        {audioError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {audioError}
          </div>
        )}
        <small className="block">
          Learners can choose your recording instead of their device&apos;s
          built-in voice. You can also attach per-language recordings in
          Translations.
        </small>
      </div>
      {(uploaded.mimeType?.startsWith("video/") ||
        uploaded.mimeType?.startsWith("audio/") ||
        item?.transcript) && (
        <label>
          Transcript (optional — also editable anytime later)
          <textarea
            name="transcript"
            rows={3}
            maxLength={50000}
            defaultValue={item?.transcript}
            placeholder="Paste or type a transcript for screen readers and low-data study..."
          />
        </label>
      )}
      <label>
        Notes or instructions
        <textarea
          name="notes"
          rows={4}
          maxLength={10000}
          defaultValue={item?.notes}
        />
      </label>
      <div className="w-full rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5 space-y-2">
        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold">
          <input
            type="checkbox"
            checked={teachBackTaskEnabled}
            onChange={(e) => setTeachBackTaskEnabled(e.target.checked)}
          />
          <span>Add optional teach-back task on this item</span>
        </label>
        <small className="block">
          Learners can turn what they learned into a short lesson and submit it
          through the same review flow as hand-ins (submitted, returned,
          reviewed).
        </small>
        {teachBackTaskEnabled && (
          <label>
            Optional teach-back prompt
            <textarea
              rows={2}
              maxLength={1000}
              value={teachBackTaskPrompt}
              onChange={(e) => setTeachBackTaskPrompt(e.target.value)}
              placeholder="e.g. Explain this concept in 3 steps with a photo or short audio clip."
            />
          </label>
        )}
      </div>
      <ScheduleFields
        startsAt={item?.startsAt}
        endsAt={item?.endsAt}
        allowPreview={item?.allowPreview}
        parentWindow={parentWindow}
        helperText="Optional strict start and end date/time for this material or assignment. Outside this window it is hidden and hand-ins are strictly rejected."
      />
      <small>
        Everyone studying this course can read these notes. To add a session
        from{" "}
        <Link className="text-link" href="/streams">
          Lectures
        </Link>
        , choose this course there.
      </small>
      <button className="btn">
        {item ? "Save material" : "Add to course"}
      </button>
    </form>
  );
}

export function CourseCard({
  course: c,
  uni,
  save,
  guest,
  ownerEmail = "",
  preferredLanguage,
  dataMode = "auto",
  expanded,
  editableUniversities = [],
  onNotice,
}: {
  course: CourseView;
  uni: UniversityView;
  save: Save;
  guest: boolean;
  ownerEmail?: string;
  preferredLanguage?: string;
  dataMode?: DataModePreference;
  expanded: boolean;
  editableUniversities?: { id: string; name: string }[];
  onNotice?: (msg: string) => void;
}) {
  const courseId = c.id;
  const copyTargets = editableUniversities.filter((u) => u.id !== uni.id);
  const [targetId, setTargetId] = useState(copyTargets[0]?.id ?? "");
  const [copying, setCopying] = useState(false);
  const [copiedTo, setCopiedTo] = useState<string | null>(null);
  const availableLanguages = Object.keys(c.translations ?? {});
  const [selectedLang, setSelectedLang] = useState<string>(
    preferredLanguage && availableLanguages.includes(preferredLanguage)
      ? preferredLanguage
      : "default",
  );

  const activeTranslation =
    selectedLang !== "default" ? c.translations?.[selectedLang] : undefined;
  const originalLanguageTag = normalizeLanguageTag(c.language, "en");
  const activeLanguageTag =
    selectedLang !== "default"
      ? normalizeLanguageTag(selectedLang, originalLanguageTag)
      : originalLanguageTag;
  const displayTitle = activeTranslation?.title || c.title;
  const displayDescription = activeTranslation?.description || c.description;
  const packageSummary = c.study ? calculateCoursePackageSizes(c.items) : null;

  async function handleSelectLanguage(val: string) {
    setSelectedLang(val);
    if (!guest) {
      await fetch("/api/account/language", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: val }),
      }).catch(() => {});
    }
  }

  const courseLanguageOptions: ReadAloudLanguageOption[] = [
    {
      key: "default",
      tag: originalLanguageTag,
      label: formatLanguageName(originalLanguageTag),
    },
    ...availableLanguages.map((lang) => ({
      key: lang,
      tag: normalizeLanguageTag(lang),
      label: formatLanguageName(lang),
    })),
  ];

  async function handleCopyCourse() {
    const destId = targetId || copyTargets[0]?.id;
    if (!destId) return;
    setCopying(true);
    try {
      const res = await fetch(`/api/universities/${uni.id}/copy-course`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, targetUniversityId: destId }),
      });
      const data = (await res.json()) as {
        targetUniversityName?: string;
        error?: string;
      };
      if (!res.ok) {
        onNotice?.(data.error || "Could not copy course.");
        return;
      }
      setCopiedTo(data.targetUniversityName || "your university");
      onNotice?.(
        `Copied “${c.title}” to ${data.targetUniversityName || "your university"}.`,
      );
    } finally {
      setCopying(false);
    }
  }
  const position = uni.courses.indexOf(c);
  const move = (direction: string) =>
    void save({ action: "moveCourse", courseId, direction });
  const audience = c.included
    ? c.separate
      ? "University or course"
      : "University only"
    : c.separate
      ? "Course only"
      : "Teaching team only";

  const branded = hasUniversityBranding(uni);
  const brandStyle = universityBrandStyle(uni);

  return (
    <details
      className={branded ? "course uni-branded" : "course"}
      style={brandStyle}
      id={c.id}
      open={expanded}
    >
      <summary className="course-row">
        <CourseCover id={c.id} />
        <span>
          <span className="kicker">
            {uni.logoUrl && (
              <Image
                src={uni.logoUrl}
                alt=""
                width={18}
                height={18}
                unoptimized
                className="uni-logo h-[18px] w-[18px]"
              />
            )}
            {c.department}
            {uni.logoUrl ? ` · ${uni.name}` : ""}
          </span>
          <span className="course-title">{displayTitle}</span>
          <small>
            {uni.visibility === "private"
              ? "Private"
              : c.locked
                ? "Preview · opens soon"
                : audience}{" "}
            ·{" "}
            {c.locked
              ? "Content locked until start"
              : c.study
                ? `${c.items.filter((i) => !i.locked && i.completed).length} of ${c.count} complete${c.previewCount ? ` · ${c.previewCount} upcoming` : ""}`
                : `${c.count} ${c.count === 1 ? "item" : "items"}`}
          </small>
          {(c.startsAt || c.endsAt || uni.startsAt || uni.endsAt) && (
            <span className="mt-1.5 block">
              <ScheduleBadge
                startsAt={c.startsAt}
                endsAt={c.endsAt}
                parentWindow={{ startsAt: uni.startsAt, endsAt: uni.endsAt }}
                compact
              />
            </span>
          )}
        </span>
      </summary>
      <div className="course-body">
        {displayDescription && (
          <div className="mb-3">
            <ReadAloudBlock
              contentType="lesson"
              text={displayDescription}
              languageTag={activeLanguageTag}
              label="Listen"
              ariaLabel={`Listen to overview for ${displayTitle}`}
              compact
              locked={c.locked}
              isGuest={guest}
              textClassName="whitespace-pre-wrap"
              availableLanguages={courseLanguageOptions}
              onSelectLanguage={(k) => void handleSelectLanguage(k)}
            />
          </div>
        )}
        {(c.startsAt || c.endsAt || uni.startsAt || uni.endsAt) && (
          <div className="mb-3">
            <ScheduleBadge
              startsAt={c.startsAt}
              endsAt={c.endsAt}
              parentWindow={{ startsAt: uni.startsAt, endsAt: uni.endsAt }}
            />
          </div>
        )}
        {availableLanguages.length > 0 && (
          <div className="row flow">
            <label className="text-xs">
              Language{" "}
              <select
                aria-label="Course language"
                value={selectedLang}
                onChange={(e) => void handleSelectLanguage(e.target.value)}
              >
                <option value="default">
                  Original ({formatLanguageName(originalLanguageTag)})
                </option>
                {availableLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {c.study && (
          <div className="row flow">
            <Link
              className="btn compact pale"
              href={`/university/${encodeURIComponent(uni.id)}/courses/${encodeURIComponent(c.id)}/download`}
            >
              <Download size={15} />
              Download course
              {packageSummary
                ? packageSummary.hasLightSavings
                  ? ` (${formatMediaSize(packageSummary.lightTotalBytes)} light / ${formatMediaSize(packageSummary.fullTotalBytes)} full)`
                  : ` (${formatMediaSize(packageSummary.fullTotalBytes)})`
                : ""}
            </Link>
            <Link className="text-link text-xs" href="/offline">
              Offline library
            </Link>
          </div>
        )}
        {uni.editor && uni.visibility === "private" && (
          <p>When enrolment opens · {audience}</p>
        )}
        {uni.editor &&
          uni.visibility !== "private" &&
          (c.separate || c.included) && (
            <ShareLink universityId={uni.id} courseId={c.id} />
          )}
        {uni.editor ? (
          <details className="editor">
            <summary>Edit course{uni.owner ? " and offer" : ""}</summary>
            {uni.courses.length > 1 && (
              <div className="row">
                <button
                  className="text-link"
                  onClick={() => move("up")}
                  disabled={position === 0}
                >
                  <ArrowUp size={16} />
                  Move course up
                </button>
                <button
                  className="text-link"
                  onClick={() => move("down")}
                  disabled={position === uni.courses.length - 1}
                >
                  <ArrowDown size={16} />
                  Move course down
                </button>
              </div>
            )}
            <CourseForm
              course={c}
              owner={uni.owner}
              save={save}
              parentWindow={{ startsAt: uni.startsAt, endsAt: uni.endsAt }}
            />
          </details>
        ) : c.locked ? (
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8c3517]">
            <Lock size={15} />
            Preview only — enrolment and materials unlock at the scheduled start
            time.
          </p>
        ) : (
          <>
            {uni.enrolled && c.included && (
              <p>Included in your university enrolment.</p>
            )}
            {!c.separate && !uni.enrolled && (
              <p>Enrol in this university to take this course.</p>
            )}
            {guest ? (
              <Link
                className="btn"
                href={
                  "/signin?next=" +
                  encodeURIComponent(`/university?id=${uni.id}&course=${c.id}`)
                }
              >
                Sign in to enrol
              </Link>
            ) : c.locked ? (
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[#8c3517]">
            <Lock size={15} />
            Preview only — enrolment and materials unlock at the scheduled start
            time.
          </p>
        ) : (
              !c.direct &&
              c.separate && (
                <button
                  className="btn compact"
                  onClick={() => void save({ action: "enrolCourse", courseId })}
                >
                  {c.study ? "Also enrol separately" : "Enrol in course"}
                </button>
              )
            )}
          </>
        )}
        {!guest && !c.locked && copyTargets.length > 0 && (
          <div className="row flow">
            {copyTargets.length > 1 && (
              <select
                aria-label="Destination university"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                {copyTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn compact pale"
              disabled={copying}
              onClick={handleCopyCourse}
            >
              <CopyPlus size={15} />
              {copying
                ? "Copying..."
                : copiedTo
                  ? `Copied to ${copiedTo}`
                  : "Copy to my university"}
            </button>
          </div>
        )}
        {c.direct && (
          <div>
            {" "}
            <button
              className="text-link"
              onClick={() => {
                if (
                  confirm(
                    "End your separate course enrolment? University access and personal progress will be kept.",
                  )
                )
                  void save({ action: "leaveCourse", courseId });
              }}
            >
              Leave separate course enrolment
            </button>
          </div>
        )}
        {c.study && !c.count && !c.previewCount && <p>No materials yet.</p>}
        {c.items.map((item, index) => {
          const act = (action: string, direction?: string) =>
            void save({ action, courseId, itemId: item.id, direction });
          const trItem = activeTranslation?.items?.[item.id];
          const itemTitle = trItem?.title || item.title;
          const itemNotes = item.locked ? undefined : trItem?.notes || item.notes;
          const rawActiveTeacherAudio =
            selectedLang !== "default"
              ? trItem?.teacherAudio
              : item.teacherAudio;
          const activeTeacherAudio: TeacherAudioOption | undefined =
            !item.locked && rawActiveTeacherAudio?.fileUrl
              ? {
                  url: rawActiveTeacherAudio.fileUrl,
                  fileName: rawActiveTeacherAudio.fileName,
                  mimeType: rawActiveTeacherAudio.mimeType,
                  size: rawActiveTeacherAudio.fileSize,
                  languageTag: activeLanguageTag,
                  languageLabel: formatLanguageName(activeLanguageTag),
                }
              : undefined;
          const itemLanguageOptions: ReadAloudLanguageOption[] = [
            {
              key: "default",
              tag: originalLanguageTag,
              label: formatLanguageName(originalLanguageTag),
              teacherAudio: item.teacherAudio?.fileUrl
                ? {
                    url: item.teacherAudio.fileUrl,
                    fileName: item.teacherAudio.fileName,
                    mimeType: item.teacherAudio.mimeType,
                    size: item.teacherAudio.fileSize,
                    languageTag: originalLanguageTag,
                    languageLabel: formatLanguageName(originalLanguageTag),
                  }
                : undefined,
            },
            ...availableLanguages.map((lang) => {
              const langTrAudio =
                c.translations?.[lang]?.items?.[item.id]?.teacherAudio;
              const normTag = normalizeLanguageTag(lang);
              return {
                key: lang,
                tag: normTag,
                label: formatLanguageName(lang),
                teacherAudio: langTrAudio?.fileUrl
                  ? {
                      url: langTrAudio.fileUrl,
                      fileName: langTrAudio.fileName,
                      mimeType: langTrAudio.mimeType,
                      size: langTrAudio.fileSize,
                      languageTag: normTag,
                      languageLabel: formatLanguageName(lang),
                    }
                  : undefined,
              };
            }),
          ];
          const itemTextForSpeech = itemNotes || itemTitle;
          return (
            <article key={item.id} className="entry">
              <div className="row items-start">
                {item.locked ? (
                  <span
                    className="mt-0.5 text-[#8c3517]"
                    aria-label={`${itemTitle} is locked until start`}
                    title="Locked until scheduled start time"
                  >
                    <Lock size={18} />
                  </span>
                ) : (
                  <button
                    className="tick"
                    aria-label={`Complete ${itemTitle}`}
                    aria-pressed={item.completed}
                    onClick={() => act("toggleItem")}
                  >
                    {item.completed ? <CheckCircle2 /> : <Circle />}
                  </button>
                )}
                <div className="grow">
                  <div className="kicker">
                    {index + 1} · {item.type}
                    {item.locked ? " · Preview" : ""}
                  </div>
                  <b>{itemTitle}</b>
                  {(item.startsAt ||
                    item.endsAt ||
                    c.startsAt ||
                    c.endsAt ||
                    uni.startsAt ||
                    uni.endsAt) && (
                    <div className="mt-1">
                      <ScheduleBadge
                        startsAt={item.startsAt}
                        endsAt={item.endsAt}
                        parentWindow={effectiveScheduleWindow(uni, c)}
                        compact
                      />
                    </div>
                  )}
                  {item.authorName && (
                    <small className="block">{item.authorName}</small>
                  )}
                  {item.locked && (
                    <p className="text-xs text-[#8c3517]">
                      Preview only — content and files unlock at the scheduled
                      start time.
                    </p>
                  )}
                  {!item.locked && (itemNotes || activeTeacherAudio || itemTitle) && (
                    <div className="mt-1.5">
                      <ReadAloudBlock
                        contentType={
                          item.type === "project"
                            ? "assignment-instructions"
                            : "lesson"
                        }
                        text={itemTextForSpeech}
                        languageTag={activeLanguageTag}
                        label={
                          item.type === "project"
                            ? "Listen to instructions"
                            : "Listen"
                        }
                        ariaLabel={
                          item.type === "project"
                            ? `Listen to assignment instructions for ${itemTitle}`
                            : `Listen to ${itemTitle}`
                        }
                        compact
                        locked={item.locked}
                        isGuest={guest}
                        renderText={Boolean(itemNotes)}
                        textClassName="whitespace-pre-wrap"
                        teacherAudio={activeTeacherAudio}
                        availableLanguages={itemLanguageOptions}
                        onSelectLanguage={(k) => void handleSelectLanguage(k)}
                      />
                    </div>
                  )}
                  {!item.locked && (item.fileUrl || item.transcript) && (
                    <MediaItemPlayer
                      courseId={c.id}
                      itemId={item.id}
                      itemTitle={itemTitle}
                      fileUrl={item.fileUrl}
                      fileName={item.fileName}
                      mimeType={item.mimeType}
                      fileSize={item.fileSize}
                      initialMedia={item.media}
                      transcript={item.transcript}
                      translatedTranscript={trItem?.transcript}
                      selectedLanguage={selectedLang}
                      courseLanguage={originalLanguageTag}
                      availableLanguages={itemLanguageOptions}
                      onSelectLanguage={(k) => void handleSelectLanguage(k)}
                      learnerDataMode={dataMode}
                      universityLowDataDefault={Boolean(uni.defaultLowDataMode)}
                      isEditor={uni.editor}
                      isGuest={guest}
                      save={save}
                    />
                  )}
                  {item.sourceStreamId && (
                    <Link
                      className="text-link"
                      href={`/streams?focus=${encodeURIComponent(item.sourceStreamId)}`}
                    >
                      Open lecture →
                    </Link>
                  )}
                  {item.url && (
                    <a
                      className="text-link"
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open resource <ExternalLink size={14} />
                    </a>
                  )}
                </div>
                {uni.editor && (
                  <div className="tools">
                    <button
                      aria-label={`Move ${item.title} up`}
                      disabled={!index}
                      onClick={() => act("moveItem", "up")}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      aria-label={`Move ${item.title} down`}
                      disabled={index === c.count - 1}
                      onClick={() => act("moveItem", "down")}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      aria-label={`Remove ${item.title}`}
                      onClick={() => {
                        if (confirm("Remove this material for everyone?"))
                          act("removeItem");
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              {uni.editor && (
                <details className="ml-9">
                  <summary>Edit material</summary>
                  <MaterialForm
                    universityId={uni.id}
                    courseId={c.id}
                    item={item}
                    save={save}
                    parentWindow={effectiveScheduleWindow(uni, c)}
                  />
                </details>
              )}
              {c.study && !item.locked && item.type === "project" && (
                <AssignmentPanel
                  ownerEmail={ownerEmail}
                  universityId={uni.id}
                  courseId={c.id}
                  itemId={item.id}
                  instructions={itemNotes}
                  languageTag={activeLanguageTag}
                  availableLanguages={itemLanguageOptions}
                  onSelectLanguage={(k) => void handleSelectLanguage(k)}
                  isEditor={uni.editor}
                  onNotice={onNotice}
                />
              )}
              {(c.study || uni.editor) && !item.locked && (
                <QuizPanel
                  universityId={uni.id}
                  courseId={c.id}
                  itemId={item.id}
                  ownerEmail={ownerEmail}
                  isEditor={uni.editor}
                  translation={activeTranslation}
                  languageTag={activeLanguageTag}
                  availableLanguages={courseLanguageOptions}
                  onSelectLanguage={(k) => void handleSelectLanguage(k)}
                  onNotice={onNotice}
                />
              )}
              {(c.study || uni.editor) && !item.locked && (
                <TeachBackPanel
                  universityId={uni.id}
                  courseId={c.id}
                  itemId={item.id}
                  ownerEmail={ownerEmail}
                  isEditor={uni.editor}
                  taskEnabled={Boolean(item.teachBackTask?.enabled)}
                  taskPrompt={
                    trItem?.teachBackPrompt || item.teachBackTask?.prompt
                  }
                  languageTag={activeLanguageTag}
                  availableLanguages={courseLanguageOptions}
                  onSelectLanguage={(k) => void handleSelectLanguage(k)}
                  onNotice={onNotice}
                />
              )}
              {(c.study || uni.editor) && !item.locked && (
                <DiscussionPanel
                  universityId={uni.id}
                  courseId={c.id}
                  itemId={item.id}
                  ownerEmail={ownerEmail}
                  isEditor={uni.editor}
                  languageTag={activeLanguageTag}
                  availableLanguages={courseLanguageOptions}
                  onSelectLanguage={(k) => void handleSelectLanguage(k)}
                  onNotice={onNotice}
                />
              )}
            </article>
          );
        })}
        {(c.study || uni.editor) && !c.locked && (
          <QuizPanel
            universityId={uni.id}
            courseId={c.id}
            ownerEmail={ownerEmail}
            isEditor={uni.editor}
            translation={activeTranslation}
            languageTag={activeLanguageTag}
            availableLanguages={courseLanguageOptions}
            onSelectLanguage={(k) => void handleSelectLanguage(k)}
            onNotice={onNotice}
          />
        )}
        {(c.study || uni.editor) && !c.locked && !guest && (
          <CourseCirclesPanel
            universityId={uni.id}
            courseId={c.id}
            languageTag={activeLanguageTag}
            onNotice={onNotice}
          />
        )}
        {c.contribute && (
          <details className="editor">
            <summary>
              <Plus size={16} />
              Add material
            </summary>
            <MaterialForm
              universityId={uni.id}
              courseId={c.id}
              save={save}
              parentWindow={effectiveScheduleWindow(uni, c)}
            />
          </details>
        )}
        {uni.editor && (
          <TranslationEditor universityId={uni.id} course={c} save={save} />
        )}
      </div>
    </details>
  );
}
