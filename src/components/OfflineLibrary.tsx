"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Share2, Trash2, Upload, WifiOff } from "lucide-react";
import {
  estimatePackageBytes,
  formatBytes,
  loadOfflineCourses,
  type OfflineCoursePackage,
  removeOfflineCourse,
  saveOfflineCourse,
  shareOrDownloadCoursePackage,
} from "@/lib/offline";
import { AssignmentPanel } from "./AssignmentPanel";

export function OfflineLibrary({
  ownerEmail,
  isGuest,
}: {
  ownerEmail: string;
  isGuest: boolean;
}) {
  const [courses, setCourses] = useState<OfflineCoursePackage[]>([]);
  const [langByCourse, setLangByCourse] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ownerEmail) return;
    void loadOfflineCourses(ownerEmail).then(setCourses);
  }, [ownerEmail]);

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !ownerEmail) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as OfflineCoursePackage;
      if (parsed.format !== "youteachyou-course-v1" || !parsed.courseId) {
        setNotice("Not a valid You Teach You course package.");
        return;
      }
      const next = await saveOfflineCourse(parsed, ownerEmail);
      setCourses(next);
      setNotice(`Imported “${parsed.title}” for offline study.`);
    } catch {
      setNotice("Could not read that course package file.");
    } finally {
      e.target.value = "";
    }
  }

  if (isGuest || !ownerEmail) {
    return (
      <section className="panel space-y-3 max-w-xl">
        <div className="kicker">
          <WifiOff className="inline h-3.5 w-3.5 mr-1" />
          Offline Library
        </div>
        <h1>Sign in to open your saved courses</h1>
        <p className="text-sm opacity-85">
          On shared devices, downloaded courses and queued hand-ins are kept
          private to your account.
        </p>
        <Link className="btn compact" href="/signin?next=/offline">
          Sign in
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="row between flow">
        <div>
          <div className="kicker">
            <WifiOff className="inline h-3.5 w-3.5 mr-1" />
            Offline Library
          </div>
          <h1>Saved &amp; Shared Courses</h1>
          <p className="text-sm opacity-85">
            Open downloaded courses without internet, hand in assignments
            offline, or import a{" "}
            <code className="font-mono">.yty-course.json</code> package shared
            phone-to-phone.
          </p>
        </div>

        <label className="btn compact cursor-pointer">
          <Upload className="h-4 w-4" />
          Import course package
          <input
            type="file"
            accept=".json,.yty-course.json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </label>
      </section>

      {notice && (
        <div className="panel" role="status">
          {notice}
        </div>
      )}

      {courses.length === 0 ? (
        <section className="panel space-y-2">
          <h2>No offline courses saved yet</h2>
          <p className="text-sm opacity-85">
            Open any enrolled course and tap <strong>Download course</strong> to
            save its syllabus, notes, translations, and files for offline use.
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          {courses.map((pkg) => {
            const langs = Object.keys(pkg.translations ?? {});
            const activeLang =
              langByCourse[pkg.courseId] ||
              pkg.preferredLanguage ||
              "default";
            const tr =
              activeLang !== "default"
                ? pkg.translations?.[activeLang]
                : undefined;
            const sizeLabel = formatBytes(estimatePackageBytes(pkg));

            return (
              <section key={pkg.courseId} className="panel space-y-4">
                <div className="row between flow">
                  <div>
                    <div className="kicker">
                      {pkg.universityName} · {pkg.department} · {sizeLabel}
                    </div>
                    <h2>{tr?.title || pkg.title}</h2>
                    {(tr?.description || pkg.description) && (
                      <p className="text-sm opacity-85 mt-1">
                        {tr?.description || pkg.description}
                      </p>
                    )}
                  </div>

                  <div className="row flow">
                    {langs.length > 0 && (
                      <select
                        aria-label="Course language"
                        value={activeLang}
                        onChange={(e) =>
                          setLangByCourse((prev) => ({
                            ...prev,
                            [pkg.courseId]: e.target.value,
                          }))
                        }
                      >
                        <option value="default">Original language</option>
                        {langs.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn compact pale"
                      onClick={() => shareOrDownloadCoursePackage(pkg)}
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Share phone-to-phone
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      onClick={async () =>
                        setCourses(
                          await removeOfflineCourse(
                            ownerEmail,
                            pkg.universityId,
                            pkg.courseId,
                          ),
                        )
                      }
                      aria-label={`Remove ${pkg.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {pkg.omittedFiles && pkg.omittedFiles.length > 0 && (
                  <div className="panel text-xs">
                    <strong>Files left out of offline package:</strong>{" "}
                    {pkg.omittedFiles
                      .map((f) => `${f.fileName} (${f.reason})`)
                      .join(", ")}
                  </div>
                )}

                <div className="space-y-2 border-t pt-3">
                  {pkg.items.map((item) => {
                    const trItem = tr?.items?.[item.id];
                    return (
                      <article key={item.id} className="entry">
                        <div className="kicker">{item.type}</div>
                        <div className="font-semibold">
                          {trItem?.title || item.title}
                        </div>
                        {(trItem?.notes || item.notes) && (
                          <p className="text-xs opacity-85 mt-1">
                            {trItem?.notes || item.notes}
                          </p>
                        )}
                        {item.embeddedDataUrl && (
                          <a
                            href={item.embeddedDataUrl}
                            download={item.fileName || "attachment"}
                            className="inline-flex items-center gap-1 text-xs underline mt-1"
                          >
                            <Download className="h-3 w-3" />
                            {item.fileName || "Open offline attachment"}
                          </a>
                        )}
                        {item.type === "project" && (
                          <AssignmentPanel
                            ownerEmail={ownerEmail}
                            universityId={pkg.universityId}
                            courseId={pkg.courseId}
                            itemId={item.id}
                            isEditor={false}
                            onNotice={setNotice}
                          />
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
