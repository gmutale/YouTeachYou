"use client";

import { useEffect, useState } from "react";
import { Headphones, Languages } from "lucide-react";
import type {
  CourseTranslation,
  CourseTranslationItem,
  Quiz,
  TeacherAudioRecording,
} from "@/lib/types";
import type { CourseView } from "@/lib/universities";
import type { Save } from "./UniversityBuilder";

export function TranslationEditor({
  universityId,
  course,
  save,
}: {
  universityId: string;
  course: CourseView;
  save: Save;
}) {
  const existingLangs = Object.keys(course.translations ?? {});
  const [lang, setLang] = useState(existingLangs[0] || "es");
  const current = course.translations?.[lang];
  const [title, setTitle] = useState(current?.title ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [certificateSummary, setCertificateSummary] = useState(
    current?.certificateSummary ?? "",
  );
  const [itemEdits, setItemEdits] = useState<
    Record<
      string,
      {
        title: string;
        notes: string;
        transcript: string;
        teachBackPrompt: string;
        teacherAudio?: TeacherAudioRecording | null;
      }
    >
  >({});
  const [uploadingAudioId, setUploadingAudioId] = useState<string | null>(null);
  const [audioUploadError, setAudioUploadError] = useState<string | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [quizEdits, setQuizEdits] = useState<
    Record<
      string,
      {
        title?: string;
        instructions?: string;
        questions?: Record<string, { prompt?: string; explanation?: string }>;
      }
    >
  >({});

  useEffect(() => {
    let active = true;
    fetch(
      `/api/quizzes?universityId=${encodeURIComponent(universityId)}&courseId=${encodeURIComponent(course.id)}`,
    )
      .then((r) => (r.ok ? (r.json() as Promise<{ quizzes: Quiz[] }>) : null))
      .then((data) => {
        if (active && data?.quizzes) setQuizzes(data.quizzes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [universityId, course.id]);

  function selectLang(nextLang: string) {
    setLang(nextLang);
    const tr = course.translations?.[nextLang];
    setTitle(tr?.title ?? "");
    setDescription(tr?.description ?? "");
    setCertificateSummary(tr?.certificateSummary ?? "");
    setItemEdits({});
    setQuizEdits({});
    setAudioUploadError(null);
  }

  async function handleTranslationAudioUpload(
    itemId: string,
    currentVal: {
      title: string;
      notes: string;
      transcript: string;
      teachBackPrompt: string;
      teacherAudio?: TeacherAudioRecording | null;
    },
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudioId(itemId);
    setAudioUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("scope", "course");
      fd.append("universityId", universityId);
      fd.append("courseId", course.id);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        fileName?: string;
        fileSize?: number;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setAudioUploadError(data.error || "Could not upload teacher audio.");
        return;
      }
      setItemEdits((prev) => ({
        ...prev,
        [itemId]: {
          ...currentVal,
          teacherAudio: {
            fileUrl: data.url!,
            fileName: data.fileName,
            fileSize: data.fileSize,
            mimeType: data.mimeType,
          },
        },
      }));
    } catch {
      setAudioUploadError("Could not upload teacher audio. Check your connection.");
    } finally {
      setUploadingAudioId(null);
      e.target.value = "";
    }
  }

  return (
    <details className="editor">
      <summary>
        <Languages size={16} />
        Translations ({existingLangs.length})
      </summary>
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          const items: Record<string, CourseTranslationItem> = {};
          for (const item of course.items) {
            const existingItem = course.translations?.[lang]?.items?.[item.id];
            const edited = itemEdits[item.id];
            const t = edited ? edited.title : (existingItem?.title ?? "");
            const n = edited ? edited.notes : (existingItem?.notes ?? "");
            const trText = edited
              ? edited.transcript
              : (existingItem?.transcript ?? "");
            const tbPrompt = edited
              ? edited.teachBackPrompt
              : (existingItem?.teachBackPrompt ?? "");
            const trAudio =
              edited && edited.teacherAudio !== undefined
                ? edited.teacherAudio
                : existingItem?.teacherAudio;
            if (
              t.trim() ||
              n.trim() ||
              trText.trim() ||
              tbPrompt.trim() ||
              trAudio?.fileUrl
            ) {
              items[item.id] = {
                ...(t.trim() ? { title: t } : {}),
                ...(n.trim() ? { notes: n } : {}),
                ...(trText.trim() ? { transcript: trText } : {}),
                ...(tbPrompt.trim() ? { teachBackPrompt: tbPrompt } : {}),
                ...(trAudio?.fileUrl ? { teacherAudio: trAudio } : {}),
              };
            }
          }
          const translatedQuizzes: NonNullable<CourseTranslation["quizzes"]> = {};
          for (const quiz of quizzes) {
            const existingQuiz = course.translations?.[lang]?.quizzes?.[quiz.id];
            const editedQuiz = quizEdits[quiz.id];
            const qt =
              editedQuiz?.title !== undefined
                ? editedQuiz.title
                : (existingQuiz?.title ?? "");
            const qi =
              editedQuiz?.instructions !== undefined
                ? editedQuiz.instructions
                : (existingQuiz?.instructions ?? "");
            const qMap: Record<string, { prompt?: string; explanation?: string }> =
              {};
            for (const q of quiz.questions) {
              const exQ = existingQuiz?.questions?.[q.id];
              const edQ = editedQuiz?.questions?.[q.id];
              const p =
                edQ?.prompt !== undefined ? edQ.prompt : (exQ?.prompt ?? "");
              const ex =
                edQ?.explanation !== undefined
                  ? edQ.explanation
                  : (exQ?.explanation ?? "");
              if (p.trim() || ex.trim()) {
                qMap[q.id] = {
                  ...(p.trim() ? { prompt: p } : {}),
                  ...(ex.trim() ? { explanation: ex } : {}),
                };
              }
            }
            if (qt.trim() || qi.trim() || Object.keys(qMap).length > 0) {
              translatedQuizzes[quiz.id] = {
                ...(qt.trim() ? { title: qt } : {}),
                ...(qi.trim() ? { instructions: qi } : {}),
                ...(Object.keys(qMap).length > 0 ? { questions: qMap } : {}),
              };
            }
          }
          void save(
            {
              action: "setTranslation",
              courseId: course.id,
              language: lang,
              courseTitle: title,
              description,
              certificateSummary,
              items,
              quizzes: translatedQuizzes,
            },
            e.currentTarget,
          );
        }}
      >
        <label>
          Language (code or name, e.g. es, fr, ny, sw)
          <input
            required
            value={lang}
            onChange={(e) => selectLang(e.target.value)}
            placeholder="e.g. es or Chichewa"
          />
        </label>
        {existingLangs.length > 0 && (
          <div className="row flow">
            {existingLangs.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => selectLang(code)}
                className={`btn compact ${lang === code ? "" : "pale"}`}
              >
                {code}
              </button>
            ))}
          </div>
        )}
        <label>
          Translated course title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={course.title}
          />
        </label>
        <label>
          Translated course description
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={course.description || ""}
          />
        </label>
        <label>
          Translated certificate summary template (optional)
          <textarea
            rows={2}
            value={certificateSummary}
            onChange={(e) => setCertificateSummary(e.target.value)}
            placeholder="Short summary of what a learner built or did in this course..."
          />
        </label>
        {course.items.map((item) => {
          const existing = course.translations?.[lang]?.items?.[item.id];
          const val = itemEdits[item.id] ?? {
            title: existing?.title ?? "",
            notes: existing?.notes ?? "",
            transcript: existing?.transcript ?? "",
            teachBackPrompt: existing?.teachBackPrompt ?? "",
            teacherAudio: existing?.teacherAudio ?? null,
          };
          const hasTranscript =
            Boolean(item.transcript) ||
            Boolean(item.media?.transcriptText) ||
            item.media?.mediaCategory === "video" ||
            item.media?.mediaCategory === "audio";
          return (
            <div key={item.id} className="panel space-y-2 text-xs">
              <div className="kicker">Original: {item.title}</div>
              <input
                value={val.title}
                onChange={(e) =>
                  setItemEdits((prev) => ({
                    ...prev,
                    [item.id]: { ...val, title: e.target.value },
                  }))
                }
                placeholder={`Translated title for "${item.title}"`}
              />
              {item.notes && (
                <textarea
                  rows={2}
                  value={val.notes}
                  onChange={(e) =>
                    setItemEdits((prev) => ({
                      ...prev,
                      [item.id]: { ...val, notes: e.target.value },
                    }))
                  }
                  placeholder={`Translated notes for "${item.title}"`}
                />
              )}
              {item.teachBackTask?.enabled && item.teachBackTask.prompt && (
                <textarea
                  rows={2}
                  value={val.teachBackPrompt}
                  onChange={(e) =>
                    setItemEdits((prev) => ({
                      ...prev,
                      [item.id]: { ...val, teachBackPrompt: e.target.value },
                    }))
                  }
                  placeholder={`Translated teach-back task prompt for "${item.title}"`}
                />
              )}
              {hasTranscript && (
                <textarea
                  rows={3}
                  value={val.transcript}
                  onChange={(e) =>
                    setItemEdits((prev) => ({
                      ...prev,
                      [item.id]: { ...val, transcript: e.target.value },
                    }))
                  }
                  placeholder={`Translated transcript for "${item.title}"`}
                />
              )}
              <div className="row flow items-center pt-1">
                <label className="btn compact pale cursor-pointer text-xs">
                  <Headphones size={13} aria-hidden="true" />
                  {uploadingAudioId === item.id
                    ? "Uploading recording..."
                    : val.teacherAudio?.fileName
                      ? `Teacher audio (${lang}): ${val.teacherAudio.fileName}`
                      : `Upload teacher audio for ${lang} (optional)`}
                  <input
                    type="file"
                    accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,audio/*"
                    onChange={(e) =>
                      void handleTranslationAudioUpload(item.id, val, e)
                    }
                    className="hidden"
                  />
                </label>
                {val.teacherAudio && (
                  <button
                    type="button"
                    className="text-link text-xs"
                    onClick={() =>
                      setItemEdits((prev) => ({
                        ...prev,
                        [item.id]: { ...val, teacherAudio: null },
                      }))
                    }
                  >
                    Remove audio
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {audioUploadError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {audioUploadError}
          </div>
        )}
        {quizzes.map((quiz) => {
          const exQuiz = course.translations?.[lang]?.quizzes?.[quiz.id];
          const edQuiz = quizEdits[quiz.id] ?? {};
          return (
            <div key={quiz.id} className="panel space-y-2 text-xs">
              <div className="kicker">Quiz: {quiz.title}</div>
              <input
                value={edQuiz.title ?? exQuiz?.title ?? ""}
                onChange={(e) =>
                  setQuizEdits((prev) => ({
                    ...prev,
                    [quiz.id]: { ...prev[quiz.id], title: e.target.value },
                  }))
                }
                placeholder={`Translated quiz title for "${quiz.title}"`}
              />
              {quiz.questions.map((q) => {
                const exQ = exQuiz?.questions?.[q.id];
                const edQ = edQuiz.questions?.[q.id];
                return (
                  <div key={q.id} className="space-y-1 border-t pt-1.5">
                    <div className="opacity-75">Question: {q.prompt}</div>
                    <input
                      value={edQ?.prompt ?? exQ?.prompt ?? ""}
                      onChange={(e) =>
                        setQuizEdits((prev) => ({
                          ...prev,
                          [quiz.id]: {
                            ...prev[quiz.id],
                            questions: {
                              ...(prev[quiz.id]?.questions ?? {}),
                              [q.id]: {
                                ...(prev[quiz.id]?.questions?.[q.id] ?? {}),
                                prompt: e.target.value,
                              },
                            },
                          },
                        }))
                      }
                      placeholder="Translated question prompt"
                    />
                    {q.explanation && (
                      <textarea
                        rows={2}
                        value={edQ?.explanation ?? exQ?.explanation ?? ""}
                        onChange={(e) =>
                          setQuizEdits((prev) => ({
                            ...prev,
                            [quiz.id]: {
                              ...prev[quiz.id],
                              questions: {
                                ...(prev[quiz.id]?.questions ?? {}),
                                [q.id]: {
                                  ...(prev[quiz.id]?.questions?.[q.id] ?? {}),
                                  explanation: e.target.value,
                                },
                              },
                            },
                          }))
                        }
                        placeholder="Translated worked explanation"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        <div className="row flow">
          <button className="btn compact">Save {lang} translation</button>
          {existingLangs.includes(lang) && (
            <button
              type="button"
              className="text-link text-xs"
              onClick={() => {
                if (
                  confirm(
                    `Remove the ${lang} translation from this course?`,
                  )
                ) {
                  void save({
                    action: "removeTranslation",
                    courseId: course.id,
                    language: lang,
                  });
                }
              }}
            >
              Remove {lang} translation
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
