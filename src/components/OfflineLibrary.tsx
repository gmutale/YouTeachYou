"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Download,
  Lock,
  LogOut,
  Share2,
  Trash2,
  Upload,
  UserCheck,
  WifiOff,
} from "lucide-react";
import {
  estimatePackageBytes,
  formatBytes,
  loadOfflineCourses,
  type OfflineCoursePackage,
  removeOfflineCourse,
  saveOfflineCourse,
  shareOrDownloadCoursePackage,
} from "@/lib/offline";
import {
  listOfflineAccounts,
  OFFLINE_MIN_PIN_LENGTH,
  type OfflineAccountSummary,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { AssignmentPanel } from "./AssignmentPanel";

interface OnlineProfile {
  signedIn: boolean;
  email?: string;
  displayName?: string;
  studentId?: string;
}

export function OfflineLibrary() {
  const [accounts, setAccounts] = useState<OfflineAccountSummary[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<string>("");
  const [pin, setPin] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [unlocked, setUnlocked] = useState<OfflineAccountSummary | null>(null);
  const [courses, setCourses] = useState<OfflineCoursePackage[]>([]);
  const [langByCourse, setLangByCourse] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // Optional online-only check so a user who signed in with Google (no PIN)
  // can set a device offline PIN to unlock their downloaded courses offline.
  const [onlineProfile, setOnlineProfile] = useState<OnlineProfile | null>(
    null,
  );
  const [setupPin, setSetupPin] = useState("");
  const [setupError, setSetupError] = useState<string | null>(null);

  const refreshAccounts = useCallback(async () => {
    const list = await listOfflineAccounts();
    setAccounts(list);
    setSelectedEmail((prev) =>
      prev && list.some((a) => a.email === prev) ? prev : (list[0]?.email ?? ""),
    );
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refreshAccounts());
    fetch("/api/account/offline-profile", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<OnlineProfile>) : null))
      .then((data) => {
        if (data?.signedIn && data.email) setOnlineProfile(data);
      })
      .catch(() => {
        // Offline — picker works entirely from IndexedDB
      });
  }, [refreshAccounts]);

  useEffect(() => {
    if (!unlocked?.email) return;
    let active = true;
    void loadOfflineCourses(unlocked.email).then((list) => {
      if (active) setCourses(list);
    });
    return () => {
      active = false;
    };
  }, [unlocked]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmail || !pin.trim()) {
      setUnlockError("Choose your account and enter your PIN.");
      return;
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      const result = await unlockOfflineAccount(selectedEmail, pin);
      if (!result.ok) {
        setUnlockError(result.error);
        setPin("");
        await refreshAccounts();
        return;
      }
      setUnlocked(result.account);
      setPin("");
      setNotice(null);
    } finally {
      setUnlocking(false);
    }
  }

  async function handleSetupDevicePin(e: React.FormEvent) {
    e.preventDefault();
    if (!onlineProfile?.signedIn || !onlineProfile.email) return;
    setSetupError(null);
    try {
      const saved = await registerOfflineAccount({
        email: onlineProfile.email,
        displayName: onlineProfile.displayName || onlineProfile.email,
        studentId: onlineProfile.studentId,
        pin: setupPin,
      });
      setSetupPin("");
      await refreshAccounts();
      setSelectedEmail(saved.email);
      setNotice(
        `Offline PIN saved on this device for ${saved.displayName}. Pick your account and enter your PIN to unlock.`,
      );
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : "Could not save offline PIN.",
      );
    }
  }

  function handleSwitchUser() {
    setUnlocked(null);
    setCourses([]);
    setPin("");
    setUnlockError(null);
    setNotice(null);
    void refreshAccounts();
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !unlocked?.email) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as OfflineCoursePackage;
      if (parsed.format !== "youteachyou-course-v1" || !parsed.courseId) {
        setNotice("Not a valid You Teach You course package.");
        return;
      }
      const next = await saveOfflineCourse(parsed, unlocked.email);
      setCourses(next);
      setNotice(`Imported “${parsed.title}” for offline study.`);
    } catch {
      setNotice("Could not read that course package file.");
    } finally {
      e.target.value = "";
    }
  }

  const needsOnlinePinSetup =
    Boolean(onlineProfile?.signedIn && onlineProfile.email) &&
    !accounts.some(
      (a) => a.email === onlineProfile?.email?.toLowerCase(),
    );

  if (!unlocked) {
    return (
      <div className="space-y-6 max-w-xl">
        <section className="panel space-y-4">
          <div className="kicker">
            <WifiOff className="inline h-3.5 w-3.5 mr-1" />
            Offline Library
          </div>
          <h1>Unlock your offline courses</h1>
          <p className="text-sm opacity-85">
            On shared devices, each person&apos;s downloaded courses and queued
            hand-ins stay private until unlocked with their own PIN.
          </p>

          {notice && (
            <div className="panel text-xs" role="status">
              {notice}
            </div>
          )}

          {accounts.length > 0 ? (
            <form onSubmit={handleUnlock} className="fields">
              <div className="w-full space-y-2">
                <div className="text-xs font-semibold">
                  Choose an account on this device
                </div>
                <div className="space-y-2">
                  {accounts.map((acc) => {
                    const active = selectedEmail === acc.email;
                    return (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => {
                          setSelectedEmail(acc.email);
                          setUnlockError(null);
                        }}
                        className={`w-full text-left rounded-lg border px-3 py-2 text-sm transition ${
                          active
                            ? "border-[#164a43] bg-white font-semibold"
                            : "border-[#d9ded6] bg-[#faf9f4]"
                        }`}
                      >
                        <div>
                          {acc.displayName}
                          {acc.studentId ? (
                            <span className="ml-2 font-mono text-xs opacity-75">
                              ({acc.studentId})
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label>
                Enter your PIN
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Your PIN or password"
                />
              </label>

              {unlockError && (
                <div className="text-xs text-[#8A1F11]" role="alert">
                  {unlockError}
                </div>
              )}

              <button
                type="submit"
                disabled={unlocking || !selectedEmail}
                className="btn compact"
              >
                <Lock className="h-3.5 w-3.5" />
                {unlocking ? "Checking PIN..." : "Unlock offline library"}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-sm opacity-85">
                No accounts have been unlocked for offline study on this device
                yet. Sign in while online with your Student ID and PIN to save
                courses for offline use.
              </p>
              <Link className="btn compact" href="/signin?next=/offline">
                Sign in
              </Link>
            </div>
          )}

          {accounts.length > 0 && (
            <div className="pt-2 border-t text-xs opacity-80">
              Not listed?{" "}
              <Link className="underline" href="/signin?next=/offline">
                Sign in online
              </Link>{" "}
              to add your account to this device.
            </div>
          )}
        </section>

        {needsOnlinePinSetup && onlineProfile && (
          <section className="panel space-y-3">
            <div className="kicker">Set an offline PIN for this device</div>
            <p className="text-xs opacity-85">
              Signed in online as <strong>{onlineProfile.displayName}</strong>.
              Set a PIN (at least {OFFLINE_MIN_PIN_LENGTH} characters) to unlock
              your saved courses on this device when offline. Only a salted hash
              is stored on the device.
            </p>
            <form onSubmit={handleSetupDevicePin} className="fields">
              <label>
                Device offline PIN
                <input
                  type="password"
                  required
                  minLength={OFFLINE_MIN_PIN_LENGTH}
                  value={setupPin}
                  onChange={(e) => setSetupPin(e.target.value)}
                  placeholder="Choose a PIN"
                />
              </label>
              {setupError && (
                <div className="text-xs text-[#8A1F11]" role="alert">
                  {setupError}
                </div>
              )}
              <button type="submit" className="btn compact pale">
                Save device offline PIN
              </button>
            </form>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="panel row between flow">
        <div className="row text-sm">
          <UserCheck className="h-4 w-4 text-[#164a43]" />
          <span>
            Unlocked offline as <strong>{unlocked.displayName}</strong>
            {unlocked.studentId ? (
              <span className="ml-1 font-mono text-xs opacity-75">
                ({unlocked.studentId})
              </span>
            ) : null}
          </span>
        </div>
        <button
          type="button"
          className="btn compact pale"
          onClick={handleSwitchUser}
        >
          <LogOut className="h-3.5 w-3.5" />
          Switch user
        </button>
      </section>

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
                            unlocked.email,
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
                            ownerEmail={unlocked.email}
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
