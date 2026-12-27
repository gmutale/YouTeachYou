import { useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  CopyPlus,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react";
import type { CuratedItem } from "@/lib/types";
import { type CourseView, type UniversityView } from "@/lib/universities";
import { ShareLink } from "./ShareLink";
import { CourseCover } from "./CourseCover";
import type { Save } from "./UniversityBuilder";

export function CourseForm({
  course,
  owner,
  save,
}: {
  course?: CourseView;
  owner: boolean;
  save: Save;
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
        Course description
        <textarea
          name="description"
          maxLength={2000}
          defaultValue={course?.description}
        />
      </label>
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
  courseId,
  item,
  save,
}: {
  courseId: string;
  item?: CuratedItem;
  save: Save;
}) {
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
            item: Object.fromEntries(new FormData(form)),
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
      <label>
        Notes or instructions
        <textarea
          name="notes"
          rows={4}
          maxLength={10000}
          defaultValue={item?.notes}
        />
      </label>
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
  expanded,
  editableUniversities = [],
  onNotice,
}: {
  course: CourseView;
  uni: UniversityView;
  save: Save;
  guest: boolean;
  expanded: boolean;
  editableUniversities?: { id: string; name: string }[];
  onNotice?: (msg: string) => void;
}) {
  const courseId = c.id;
  const copyTargets = editableUniversities.filter((u) => u.id !== uni.id);
  const [targetId, setTargetId] = useState(copyTargets[0]?.id ?? "");
  const [copying, setCopying] = useState(false);
  const [copiedTo, setCopiedTo] = useState<string | null>(null);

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

  return (
    <details className="course" id={c.id} open={expanded}>
      <summary className="course-row">
        <CourseCover id={c.id} />
        <span>
          <span className="kicker">{c.department}</span>
          <span className="course-title">{c.title}</span>
          <small>
            {uni.visibility === "private" ? "Private" : audience} ·{" "}
            {c.study
              ? `${c.items.filter((i) => i.completed).length} of ${c.count} complete`
              : `${c.count} ${c.count === 1 ? "item" : "items"}`}
          </small>
        </span>
      </summary>
      <div className="course-body">
        <p>{c.description}</p>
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
            <CourseForm course={c} owner={uni.owner} save={save} />
          </details>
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
        {!guest && copyTargets.length > 0 && (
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
        {c.study && !c.count && <p>No materials yet.</p>}
        {c.items.map((item, index) => {
          const act = (action: string, direction?: string) =>
            void save({ action, courseId, itemId: item.id, direction });
          return (
            <article key={item.id} className="entry">
              <div className="row items-start">
                <button
                  className="tick"
                  aria-label={`Complete ${item.title}`}
                  aria-pressed={item.completed}
                  onClick={() => act("toggleItem")}
                >
                  {item.completed ? <CheckCircle2 /> : <Circle />}
                </button>
                <div className="grow">
                  <div className="kicker">
                    {index + 1} · {item.type}
                  </div>
                  <b>{item.title}</b>
                  {item.authorName && (
                    <small className="block">{item.authorName}</small>
                  )}
                  {item.notes && (
                    <p className="whitespace-pre-wrap">{item.notes}</p>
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
                  <MaterialForm courseId={c.id} item={item} save={save} />
                </details>
              )}
            </article>
          );
        })}
        {c.contribute && (
          <details className="editor">
            <summary>
              <Plus size={16} />
              Add material
            </summary>
            <MaterialForm courseId={c.id} save={save} />
          </details>
        )}
      </div>
    </details>
  );
}
