"use client";

import { useEffect, useState } from "react";
import { MailCheck } from "lucide-react";

export function EmailUpgradePanel({
  onNotice,
}: {
  onNotice: (msg: string) => void;
}) {
  const [info, setInfo] = useState<{
    isStudentAccount: boolean;
    studentId?: string;
    email?: string;
    pinLoginEnabled: boolean;
    pendingNewEmail?: string;
  } | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/account/email-upgrade")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.isStudentAccount) setInfo(d);
      })
      .catch(() => {});
  }, []);

  if (!info?.isStudentAccount) return null;

  async function requestUpgrade(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/account/email-upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request", newEmail }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      newEmail?: string;
      confirmationCode?: string;
      error?: string;
    };
    if (!res.ok) {
      onNotice(data.error || "Could not start email upgrade.");
      return;
    }
    setDevCode(data.confirmationCode ?? null);
    setInfo((prev) =>
      prev ? { ...prev, pendingNewEmail: data.newEmail } : prev,
    );
    onNotice(`Enter confirmation code for ${data.newEmail}.`);
  }

  async function confirmUpgrade(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/account/email-upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", code }),
    });
    const data = (await res.json()) as { email?: string; error?: string };
    if (!res.ok) {
      onNotice(data.error || "Incorrect confirmation code.");
      return;
    }
    setInfo((prev) =>
      prev ? { ...prev, email: data.email, pendingNewEmail: undefined } : prev,
    );
    setDevCode(null);
    onNotice(
      `Email confirmed (${data.email}). Sign out and sign in with Google using this email anytime.`,
    );
  }

  async function togglePin(enabled: boolean) {
    const res = await fetch("/api/account/email-upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "togglePinLogin", enabled }),
    });
    const data = (await res.json()) as {
      pinLoginEnabled?: boolean;
      error?: string;
    };
    if (!res.ok) {
      onNotice(data.error || "Could not update PIN sign-in.");
      return;
    }
    setInfo((prev) =>
      prev ? { ...prev, pinLoginEnabled: Boolean(data.pinLoginEnabled) } : prev,
    );
  }

  return (
    <div className="panel space-y-3 text-xs">
      <div className="kicker">
        <MailCheck className="inline h-3.5 w-3.5 mr-1" />
        Your account ({info.studentId})
      </div>
      {info.email ? (
        <>
          <p>
            Linked email: <strong>{info.email}</strong>. All your courses,
            progress, and hand-ins stay with this email.
          </p>
          <label className="row">
            <input
              type="checkbox"
              checked={info.pinLoginEnabled}
              onChange={(e) => togglePin(e.target.checked)}
            />
            <span>Keep Student ID &amp; PIN sign-in enabled</span>
          </label>
        </>
      ) : (
        <>
          <p>
            Add your own email to sign in with it later while keeping your
            courses, progress, and hand-ins.
          </p>
          <form onSubmit={requestUpgrade} className="row flow">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="you@example.org"
            />
            <button type="submit" className="btn compact">
              Send code
            </button>
          </form>
          {info.pendingNewEmail && (
            <form onSubmit={confirmUpgrade} className="space-y-2 pt-2 border-t">
              <div>
                Confirm <strong>{info.pendingNewEmail}</strong>
                {devCode && (
                  <span className="ml-2 font-mono">
                    (Code: <strong>{devCode}</strong>)
                  </span>
                )}
              </div>
              <div className="row flow">
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6-digit code"
                />
                <button type="submit" className="btn compact">
                  Confirm email
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
