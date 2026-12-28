"use client";

import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { MailCheck } from "lucide-react";
import { migrateOfflineIdentity } from "@/lib/offlineAuth";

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
    selfServeEnabled: boolean;
  } | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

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
    setBusy(true);
    try {
      const res = await fetch("/api/account/email-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", newEmail }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        newEmail?: string;
        error?: string;
      };
      if (!res.ok) {
        onNotice(data.error || "Could not start email upgrade.");
        return;
      }
      setInfo((prev) =>
        prev ? { ...prev, pendingNewEmail: data.newEmail } : prev,
      );
      setCode("");
      onNotice(
        `A 6-digit confirmation code was sent to ${data.newEmail}. Check your inbox and enter it below.`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmUpgrade(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/account/email-upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", code }),
      });
      const data = (await res.json()) as {
        email?: string;
        oldEmail?: string;
        sessionRefreshed?: boolean;
        error?: string;
      };
      if (!res.ok || !data.email) {
        if (res.status === 429) {
          setInfo((prev) =>
            prev ? { ...prev, pendingNewEmail: undefined } : prev,
          );
          setCode("");
        }
        onNotice(data.error || "Incorrect confirmation code.");
        return;
      }

      if (data.oldEmail) {
        await migrateOfflineIdentity(data.oldEmail, data.email).catch(() => {});
      }

      setInfo((prev) =>
        prev
          ? { ...prev, email: data.email, pendingNewEmail: undefined }
          : prev,
      );
      onNotice(
        `Email confirmed (${data.email}). Refreshing your session...`,
      );

      if (data.sessionRefreshed) {
        window.location.reload();
      } else {
        await signOut({ redirectTo: "/signin?next=/university" });
      }
    } finally {
      setBusy(false);
    }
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
      ) : !info.selfServeEnabled ? (
        <p>
          Self-serve email confirmation is turned off until email delivery is
          configured on this server. Ask your university administrator to
          confirm and link your email address in person.
        </p>
      ) : (
        <>
          <p>
            Add your own email to sign in with it later while keeping your
            courses, progress, and hand-ins. We will email a confirmation code
            to your new inbox.
          </p>
          <form onSubmit={requestUpgrade} className="row flow">
            <input
              type="email"
              required
              disabled={busy}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="you@example.org"
            />
            <button type="submit" disabled={busy} className="btn compact">
              Send code
            </button>
          </form>
          {info.pendingNewEmail && (
            <form onSubmit={confirmUpgrade} className="space-y-2 pt-2 border-t">
              <div>
                Enter the 6-digit code sent to{" "}
                <strong>{info.pendingNewEmail}</strong>
              </div>
              <div className="row flow">
                <input
                  required
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6-digit code"
                />
                <button type="submit" disabled={busy} className="btn compact">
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
