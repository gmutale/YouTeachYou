"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Award, KeyRound, Link2, MailCheck, UserPlus } from "lucide-react";
import { getBrandingUiStrings } from "@/lib/brandingI18n";
import { formatPassesString, getPassesUiStrings } from "@/lib/passesI18n";
import type { Certificate } from "@/lib/types";
import { CertificatesPanel } from "./CertificatesPanel";

interface LearnerRow {
  ident: string;
  studentId?: string;
  displayName: string;
  email?: string;
  isStudentPin: boolean;
  lastActiveAt?: string;
  lockedUntil?: string;
  teacherRequestedProgress: boolean;
  learnerApprovedProgress: boolean;
  progressByCourse: Array<{
    courseId: string;
    courseTitle: string;
    completedCount: number;
    totalCount: number;
    languages?: string[];
  }> | null;
  handIns: Array<{
    id: string;
    courseTitle: string;
    itemTitle: string;
    status: string;
    createdAt: string;
  }> | null;
  learningPaths?: Array<{
    goalId: string;
    title: string;
    discipline: string;
    sharedCoursesCompleted: number;
    sharedCoursesTotal: number;
    steps: Array<{
      stepId: string;
      universityId: string;
      universityName: string;
      courseId: string;
      courseTitle: string;
      progressShared: boolean;
      completedCount: number | null;
      totalCount: number | null;
      status: "done" | "next" | "waiting" | "private";
    }>;
  }> | null;
}

export function StudentManager({
  universityId,
  isOwner,
  minPinLength = 6,
  canIssueCertificates = true,
  certificatesPassReason,
  certificatesPriceConfigured = false,
  isStudentAccount = false,
  languageTag,
  onNotice,
}: {
  universityId: string;
  isOwner: boolean;
  minPinLength?: number;
  canIssueCertificates?: boolean;
  certificatesPassReason?: string;
  certificatesPriceConfigured?: boolean;
  isStudentAccount?: boolean;
  languageTag?: string;
  onNotice: (msg: string) => void;
}) {
  const passStrings = getPassesUiStrings(languageTag);
  const brandStrings = getBrandingUiStrings(languageTag);
  const [learners, setLearners] = useState<LearnerRow[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [pin, setPin] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [pinByStudent, setPinByStudent] = useState<Record<string, string>>({});
  const [emailByStudent, setEmailByStudent] = useState<Record<string, string>>(
    {},
  );
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [certSummaryByKey, setCertSummaryByKey] = useState<
    Record<string, string>
  >({});
  const [certLangByKey, setCertLangByKey] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [res, certRes] = await Promise.all([
      fetch(`/api/universities/${universityId}/students`),
      fetch(`/api/certificates?universityId=${encodeURIComponent(universityId)}`),
    ]);
    if (res.ok) {
      const data = (await res.json()) as { learners: LearnerRow[] };
      setLearners(data.learners ?? []);
    }
    if (certRes.ok) {
      const certData = (await certRes.json()) as { certificates: Certificate[] };
      setCertificates(certData.certificates ?? []);
    }
  }, [universityId]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/universities/${universityId}/students`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName,
        studentId: studentId || undefined,
        pin,
        email: email || undefined,
        consentConfirmed: consent,
      }),
    });
    const data = (await res.json()) as {
      student?: { id: string; displayName: string };
      error?: string;
    };
    if (!res.ok || !data.student) {
      onNotice(data.error || "Could not create student.");
      return;
    }
    onNotice(
      `Created student ${data.student.displayName} with ID ${data.student.id}.`,
    );
    setDisplayName("");
    setStudentId("");
    setPin("");
    setEmail("");
    setConsent(false);
    await load();
  }

  async function patchLearner(payload: Record<string, unknown>, msg: string) {
    const res = await fetch(`/api/universities/${universityId}/students`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      onNotice(data.error || "Update failed.");
      return;
    }
    onNotice(msg);
    await load();
  }

  return (
    <details className="panel">
      <summary>
        <UserPlus size={16} />
        Learners &amp; student accounts ({learners.length})
      </summary>

      <div className="mt-3 space-y-4">
        <div className="row flow">
          <button
            type="button"
            className="btn compact pale"
            onClick={async () => {
              const url = `${window.location.origin}/signin?university=${encodeURIComponent(universityId)}`;
              try {
                await navigator.clipboard.writeText(url);
                onNotice(brandStrings.studentSignInLinkCopied);
              } catch {
                onNotice(url);
              }
            }}
          >
            <Link2 size={14} aria-hidden="true" />
            {brandStrings.copyStudentSignInLink}
          </button>
        </div>
        {isOwner && (
          <form onSubmit={handleCreate} className="fields">
            <label>
              Student name *
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Chanda Mwale"
              />
            </label>
            <label>
              Internal ID (optional — auto-generated if blank)
              <input
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. STU-1042"
              />
            </label>
            <label>
              PIN or password (min {minPinLength} chars) *
              <input
                required
                type="password"
                minLength={minPinLength}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••••"
              />
            </label>
            <small>
              Encourage a longer PIN or short passphrase (8–10+ characters) for
              students who study offline on shared devices; offline study uses a
              separate device PIN.
            </small>
            <label>
              Email (optional — student can add one later)
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.org"
              />
            </label>
            <label className="row items-start text-xs">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                I confirm this university holds consent to create this student
                account and issue their ID and PIN.
              </span>
            </label>
            <button type="submit" className="btn compact">
              Create student account
            </button>
          </form>
        )}

        {learners.map((l) => (
          <div key={l.ident} className="panel space-y-2 text-xs">
            <div className="row between">
              <strong>
                {l.displayName}{" "}
                {l.studentId && (
                  <span className="font-mono opacity-75">({l.studentId})</span>
                )}
              </strong>
              <span>
                Last active:{" "}
                {l.lastActiveAt
                  ? new Date(l.lastActiveAt).toLocaleDateString()
                  : "Never"}
              </span>
            </div>

            {l.email && <div>Email: {l.email}</div>}

            {/* Volunteer PIN Reset & In-Person Email Confirmation for Student-PIN accounts */}
            {l.isStudentPin && l.studentId && (
              <>
                <div className="row flow">
                  <input
                    type="password"
                    minLength={minPinLength}
                    value={pinByStudent[l.studentId] ?? ""}
                    onChange={(e) =>
                      setPinByStudent((prev) => ({
                        ...prev,
                        [l.studentId!]: e.target.value,
                      }))
                    }
                    placeholder={`New PIN (min ${minPinLength} chars)...`}
                  />
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() =>
                      patchLearner(
                        {
                          action: "resetPin",
                          studentId: l.studentId,
                          newPin: pinByStudent[l.studentId!],
                        },
                        `Reset PIN for ${l.studentId}.`,
                      )
                    }
                  >
                    <KeyRound size={14} /> Reset PIN
                  </button>
                </div>
                {isOwner && !l.email && (
                  <div className="row flow">
                    <input
                      type="email"
                      value={emailByStudent[l.studentId] ?? ""}
                      onChange={(e) =>
                        setEmailByStudent((prev) => ({
                          ...prev,
                          [l.studentId!]: e.target.value,
                        }))
                      }
                      placeholder="Confirm email in person..."
                    />
                    <button
                      type="button"
                      className="btn compact pale"
                      onClick={() => {
                        const target = (emailByStudent[l.studentId!] ?? "").trim();
                        if (!target) return;
                        if (
                          !confirm(
                            `Confirm in person that ${target} belongs to ${l.displayName} (${l.studentId}) and move their courses, progress, and hand-ins to this email?`,
                          )
                        )
                          return;
                        void patchLearner(
                          {
                            action: "confirmEmail",
                            studentId: l.studentId,
                            newEmail: target,
                          },
                          `Confirmed email ${target} for ${l.studentId}.`,
                        );
                      }}
                    >
                      <MailCheck size={14} /> Confirm email
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Mutual Progress Sharing (works for ALL learners) */}
            <div className="space-y-1.5 pt-2 border-t">
              <div className="row between">
                <span>
                  {l.progressByCourse !== null
                    ? "Progress shared (both agreed)"
                    : l.teacherRequestedProgress
                      ? "Waiting for learner to agree to share progress"
                      : "Progress private to learner"}
                </span>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    patchLearner(
                      { action: "toggleTeacherProgress", email: l.ident },
                      "Updated progress sharing request.",
                    )
                  }
                >
                  {l.teacherRequestedProgress
                    ? "Stop sharing"
                    : "Request progress view"}
                </button>
              </div>

              {l.progressByCourse && (
                <div className="space-y-1.5 pl-2 border-l">
                  {l.progressByCourse.map((p) => {
                    const cKey = `${l.ident}::${p.courseId}`;
                    const complete =
                      p.totalCount > 0 && p.completedCount >= p.totalCount;
                    const existingCert = certificates.find(
                      (c) =>
                        c.learnerEmail.toLowerCase() === l.ident.toLowerCase() &&
                        c.courseId === p.courseId &&
                        !c.withdrawnAt,
                    );
                    return (
                      <div key={p.courseId} className="space-y-1">
                        <div>
                          <strong>{p.courseTitle}:</strong> {p.completedCount} of{" "}
                          {p.totalCount} items complete
                        </div>
                        {complete && !existingCert && (
                          <div className="rounded-lg border p-2 space-y-1.5 bg-[#faf9f4]">
                            <div className="font-semibold inline-flex items-center gap-1">
                              <Award size={13} aria-hidden="true" />
                              Confirm completion &amp; issue certificate
                            </div>
                            {!canIssueCertificates ? (
                              <div className="text-xs space-y-1" role="status">
                                <p className="!my-0 opacity-85">
                                  {certificatesPassReason === "expired"
                                    ? passStrings.lockedCertExpiredNote
                                    : certificatesPassReason === "not-approved"
                                      ? passStrings.lockedCertPendingNote
                                      : passStrings.lockedCertNote}
                                </p>
                                {!isStudentAccount &&
                                  certificatesPriceConfigured &&
                                  certificatesPassReason !== "not-approved" && (
                                    <Link
                                      href="/passes?pass=certificates"
                                      className="underline font-semibold"
                                    >
                                      {formatPassesString(
                                        passStrings.buyThisPassLink,
                                        {
                                          pass: passStrings.passNames
                                            .certificates,
                                        },
                                      )}{" "}
                                      →
                                    </Link>
                                  )}
                              </div>
                            ) : (
                              <>
                            <textarea
                              rows={2}
                              value={certSummaryByKey[cKey] ?? ""}
                              onChange={(e) =>
                                setCertSummaryByKey((prev) => ({
                                  ...prev,
                                  [cKey]: e.target.value,
                                }))
                              }
                              placeholder="Short summary of what this learner built or did (no grade)..."
                            />
                            <div className="row flow">
                              {(p.languages?.length ?? 0) > 0 && (
                                <select
                                  aria-label="Certificate language"
                                  value={certLangByKey[cKey] ?? "default"}
                                  onChange={(e) =>
                                    setCertLangByKey((prev) => ({
                                      ...prev,
                                      [cKey]: e.target.value,
                                    }))
                                  }
                                >
                                  <option value="default">Original language</option>
                                  {(p.languages ?? []).map((langCode) => (
                                    <option key={langCode} value={langCode}>
                                      {langCode}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                className="btn compact"
                                onClick={async () => {
                                  const summary = (
                                    certSummaryByKey[cKey] ?? ""
                                  ).trim();
                                  if (!summary) {
                                    onNotice(
                                      "Write a short summary of what the learner built or did first.",
                                    );
                                    return;
                                  }
                                  const res = await fetch("/api/certificates", {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                    },
                                    body: JSON.stringify({
                                      universityId,
                                      courseId: p.courseId,
                                      learnerEmail: l.ident,
                                      summary,
                                      language: certLangByKey[cKey] ?? "default",
                                    }),
                                  });
                                  const data = (await res
                                    .json()
                                    .catch(() => ({}))) as { error?: string };
                                  if (!res.ok) {
                                    onNotice(
                                      data.error ||
                                        "Could not issue certificate.",
                                    );
                                    return;
                                  }
                                  onNotice(
                                    `Issued certificate for ${l.displayName} (${p.courseTitle}).`,
                                  );
                                  setCertSummaryByKey((prev) => ({
                                    ...prev,
                                    [cKey]: "",
                                  }));
                                  await load();
                                }}
                              >
                                <Award size={13} aria-hidden="true" />
                                Issue certificate
                              </button>
                            </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {l.handIns && l.handIns.length > 0 && (
                    <div className="pt-1">
                      <strong>Hand-ins ({l.handIns.length}):</strong>
                      <ul className="list-disc pl-4">
                        {l.handIns.map((h) => (
                          <li key={h.id}>
                            {h.courseTitle} — {h.itemTitle} ({h.status})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {l.learningPaths && l.learningPaths.length > 0 && (
                    <div className="pt-1.5 border-t space-y-1">
                      <strong>
                        Learning paths ({l.learningPaths.length}):
                      </strong>
                      {l.learningPaths.map((lp) => (
                        <div key={lp.goalId} className="space-y-0.5">
                          <div>
                            <span className="font-semibold">{lp.title}</span>{" "}
                            <span className="opacity-75">
                              ({lp.sharedCoursesCompleted} of{" "}
                              {lp.sharedCoursesTotal} shared courses done)
                            </span>
                          </div>
                          <ul className="list-disc pl-4">
                            {lp.steps.map((s) => (
                              <li key={s.stepId}>
                                {s.courseTitle} ({s.universityName}) —{" "}
                                {s.progressShared
                                  ? `${s.status === "done" ? "Done" : s.status === "next" ? "Next" : "Waiting"} (${s.completedCount} of ${s.totalCount} items)`
                                  : "Progress private (another university)"}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}

        {certificates.length > 0 && (
          <div className="space-y-2 pt-3 border-t">
            <div className="kicker">
              Issued certificates ({certificates.length})
            </div>
            <CertificatesPanel
              key={certificates.map((c) => `${c.id}:${c.publicVerificationEnabled}:${c.withdrawnAt ?? ""}`).join("|")}
              initialCertificates={certificates}
              canManageUniversityControlled
              onNotice={onNotice}
            />
          </div>
        )}
      </div>
    </details>
  );
}
