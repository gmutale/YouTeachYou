"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, MailPlus, UserPlus } from "lucide-react";

interface StudentRow {
  id: string;
  displayName: string;
  email?: string;
  createdAt: string;
  lastActiveAt?: string;
  lockedUntil?: string;
  teacherRequestedProgress: boolean;
  learnerApprovedProgress: boolean;
  completedCount: number | null;
}

export function StudentManager({
  universityId,
  isOwner,
  onNotice,
}: {
  universityId: string;
  isOwner: boolean;
  onNotice: (msg: string) => void;
}) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [pin, setPin] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [pinByStudent, setPinByStudent] = useState<Record<string, string>>({});
  const [emailByStudent, setEmailByStudent] = useState<Record<string, string>>(
    {},
  );

  const load = useCallback(async () => {
    const res = await fetch(`/api/universities/${universityId}/students`);
    if (res.ok) {
      const data = (await res.json()) as { students: StudentRow[] };
      setStudents(data.students);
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

  async function patchStudent(payload: Record<string, unknown>, msg: string) {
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
        Student accounts ({students.length})
      </summary>

      <div className="mt-3 space-y-4">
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
              PIN or password (min 4 chars) *
              <input
                required
                type="password"
                minLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••"
              />
            </label>
            <label>
              Email (optional — can be added later)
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
                I confirm I have consent to create this student account and
                issue their ID and PIN.
              </span>
            </label>
            <button type="submit" className="btn compact">
              Create student account
            </button>
          </form>
        )}

        {students.map((s) => {
          const ident = s.email || `student:${s.id.toLowerCase()}`;
          return (
            <div key={s.id} className="panel space-y-2 text-xs">
              <div className="row between">
                <strong>
                  {s.displayName}{" "}
                  <span className="font-mono opacity-75">({s.id})</span>
                </strong>
                <span>
                  Last active:{" "}
                  {s.lastActiveAt
                    ? new Date(s.lastActiveAt).toLocaleDateString()
                    : "Never"}
                </span>
              </div>

              {s.email ? (
                <div>Email: {s.email}</div>
              ) : (
                <div className="row flow">
                  <input
                    type="email"
                    value={emailByStudent[s.id] ?? ""}
                    onChange={(e) =>
                      setEmailByStudent((prev) => ({
                        ...prev,
                        [s.id]: e.target.value,
                      }))
                    }
                    placeholder="Add email later..."
                  />
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() =>
                      patchStudent(
                        {
                          action: "linkEmail",
                          studentId: s.id,
                          email: emailByStudent[s.id],
                        },
                        `Linked email to ${s.id}.`,
                      )
                    }
                  >
                    <MailPlus size={14} /> Add email
                  </button>
                </div>
              )}

              {/* Volunteer PIN Reset */}
              <div className="row flow">
                <input
                  type="password"
                  value={pinByStudent[s.id] ?? ""}
                  onChange={(e) =>
                    setPinByStudent((prev) => ({
                      ...prev,
                      [s.id]: e.target.value,
                    }))
                  }
                  placeholder="New PIN (min 4 chars)..."
                />
                <button
                  type="button"
                  className="btn compact pale"
                  onClick={() =>
                    patchStudent(
                      {
                        action: "resetPin",
                        studentId: s.id,
                        newPin: pinByStudent[s.id],
                      },
                      `Reset PIN for ${s.id}.`,
                    )
                  }
                >
                  <KeyRound size={14} /> Reset PIN
                </button>
              </div>

              {/* Mutual Progress Sharing */}
              <div className="row between pt-1 border-t">
                <span>
                  {s.completedCount !== null
                    ? `Progress shared: ${s.completedCount} items completed`
                    : s.teacherRequestedProgress
                      ? "Waiting for learner to agree to share progress"
                      : "Progress private to learner"}
                </span>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    patchStudent(
                      { action: "toggleTeacherProgress", email: ident },
                      "Updated progress sharing request.",
                    )
                  }
                >
                  {s.teacherRequestedProgress
                    ? "Cancel progress request"
                    : "Request progress view"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
