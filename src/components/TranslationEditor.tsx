"use client";

import { useState } from "react";
import { Languages } from "lucide-react";
import type { CourseView } from "@/lib/universities";
import type { Save } from "./UniversityBuilder";

export function TranslationEditor({
  course,
  save,
}: {
  course: CourseView;
  save: Save;
}) {
  const existingLangs = Object.keys(course.translations ?? {});
  const [lang, setLang] = useState(existingLangs[0] || "es");
  const current = course.translations?.[lang];
  const [title, setTitle] = useState(current?.title ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [itemEdits, setItemEdits] = useState<
    Record<string, { title: string; notes: string }>
  >({});

  function selectLang(nextLang: string) {
    setLang(nextLang);
    const tr = course.translations?.[nextLang];
    setTitle(tr?.title ?? "");
    setDescription(tr?.description ?? "");
    setItemEdits({});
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
          const items: Record<string, { title?: string; notes?: string }> = {};
          for (const item of course.items) {
            const existingItem = course.translations?.[lang]?.items?.[item.id];
            const edited = itemEdits[item.id];
            const t = edited ? edited.title : (existingItem?.title ?? "");
            const n = edited ? edited.notes : (existingItem?.notes ?? "");
            if (t.trim() || n.trim()) {
              items[item.id] = { title: t, notes: n };
            }
          }
          void save(
            {
              action: "setTranslation",
              courseId: course.id,
              language: lang,
              courseTitle: title,
              description,
              items,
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
        {course.items.map((item) => {
          const existing = course.translations?.[lang]?.items?.[item.id];
          const val = itemEdits[item.id] ?? {
            title: existing?.title ?? "",
            notes: existing?.notes ?? "",
          };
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
            </div>
          );
        })}
        <button className="btn compact">Save {lang} translation</button>
      </form>
    </details>
  );
}
