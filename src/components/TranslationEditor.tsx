"use client";

import { useEffect, useState } from "react";
import { Languages } from "lucide-react";
import type { CourseTranslation, Quiz } from "@/lib/types";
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
    Record<string, { title: string; notes: string; transcript: string }>
  >({});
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
          const items: Record<
            string,
            { title?: string; notes?: string; transcript?: string }
          > = {};
          for (const item of course.items) {
            const existingItem = course.translations?.[lang]?.items?.[item.id];
            const edited = itemEdits[item.id];
            const t = edited ? edited.title : (existingItem?.title ?? "");
            const n = edited ? edited.notes : (existingItem?.notes ?? "");
            const trText = edited
              ? edited.transcript
              : (existingItem?.transcript ?? "");
            if (t.trim() || n.trim() || trText.trim()) {
              items[item.id] = {
                ...(t.trim() ? { title: t } : {}),
                ...(n.trim() ? { notes: n } : {}),
                ...(trText.trim() ? { transcript: trText } : {}),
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
            </div>
          );
        })}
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
        <button className="btn compact">Save {lang} translation</button>
      </form>
    </details>
  );
}
