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
  lockAllOfflineKeys,
  OFFLINE_MIN_PIN_LENGTH,
  OFFLINE_RECOMMENDED_PIN_LENGTH,
  type OfflineAccountSummary,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { effectiveScheduleWindow, evaluateSchedule } from "@/lib/schedule";
import { AssignmentPanel } from "./AssignmentPanel";
import { ScheduleBadge } from "./ScheduleControls";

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
  const [unlockedKey, setUnlockedKey] = useState<CryptoKey | null>(null);
  const [courses, setCourses] = useState<OfflineCoursePackage[]>([]);
  const [langByCourse, setLangByCourse] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // Online-only check so a signed-in user can choose a SEPARATE device offline PIN
  // (never reusing their online sign-in PIN) to encrypt and unlock offline records.
  const [onlineProfile, setOnlineProfile] = useState<OnlineProfile | null>(
    null,
  );
  const [setupPin, setSetupPin] = useState("");
  const [setupConfirmPin, setSetupConfirmPin] = useState("");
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
    if (!unlocked?.email || !unlockedKey) return;
    let active = true;
    void loadOfflineCourses(unlocked.email, unlockedKey).then((list) => {
      if (active) setCourses(list);
    });
    return () => {
      active = false;
    };
  }, [unlocked, unlockedKey]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmail || !pin.trim()) {
      setUnlockError("Choose your account and enter your device offline PIN.");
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
      setUnlockedKey(result.key);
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
    if (setupPin.trim() !== setupConfirmPin.trim()) {
      setSetupError("The two offline PIN entries do not match.");
      return;
    }
    try {
      const { account, key } = await registerOfflineAccount({
        email: onlineProfile.email,
        displayName: onlineProfile.displayName || onlineProfile.email,
        studentId: onlineProfile.studentId,
        offlinePin: setupPin,
      });
      setSetupPin("");
      setSetupConfirmPin("");
      await refreshAccounts();
      setSelectedEmail(account.email);
      setUnlocked(account);
      setUnlockedKey(key);
      setNotice(
        `Device offline PIN saved for ${account.displayName}. Your offline courses and hand-ins on this device are encrypted with this separate PIN.`,
      );
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : "Could not save offline PIN.",
      );
    }
  }

  function handleSwitchUser() {
    lockAllOfflineKeys();
    setUnlocked(null);
    setUnlockedKey(null);
    setCourses([]);
    setPin("");
    setUnlockError(null);
    setNotice(null);
    void refreshAccounts();
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !unlocked?.email || !unlockedKey) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as OfflineCoursePackage;
      if (parsed.format !== "youteachyou-course-v1" || !parsed.courseId) {
        setNotice("Not a valid You Teach You course package.");
        return;
      }
      const next = await saveOfflineCourse(parsed, unlocked.email, unlockedKey);
      setCourses(next);
      setNotice(`Imported and encrypted “${parsed.title}” for offline study.`);
    } catch {
      setNotice("Could not read that course package file.");
    } finally {
      e.target.value = "";
    }
  }

  const needsOnlinePinSetup =
    Boolean(onlineProfile?.signedIn && onlineProfile.email) &&
    !accounts.some((a) => a.email === onlineProfile?.email?.toLowerCase());

  if (!unlocked || !unlockedKey) {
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
            hand-ins are encrypted in browser storage with their own separate
            device offline PIN.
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
                Enter your device offline PIN
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Your separate device offline PIN"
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
                {unlocking ? "Unlocking..." : "Unlock offline library"}
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-sm opacity-85">
                No accounts have set up offline storage on this device yet. Sign
                in while online, then choose a separate offline PIN for this
                device to encrypt and save courses for offline study.
              </p>
              {!needsOnlinePinSetup && (
                <Link className="btn compact" href="/signin?next=/offline">
                  Sign in
                </Link>
              )}
            </div>
          )}

          {accounts.length > 0 && (
            <div className="pt-2 border-t text-xs opacity-80">
              Not listed?{" "}
              <Link className="underline" href="/signin?next=/offline">
                Sign in online
              </Link>{" "}
              and set a separate offline PIN for this device.
            </div>
          )}
        </section>

        {needsOnlinePinSetup && onlineProfile && (
          <section className="panel space-y-3">
            <div className="kicker">Set a separate offline PIN for this device</div>
            <p className="text-xs opacity-85">
              Signed in online as <strong>{onlineProfile.displayName}</strong>.
              Choose a <strong>separate offline PIN or passphrase</strong> just
              for this device — <strong>do not reuse your online sign-in PIN</strong>.
              Use at least {OFFLINE_MIN_PIN_LENGTH} characters (
              {OFFLINE_RECOMMENDED_PIN_LENGTH}+ characters or a short passphrase
              is recommended on shared devices). Your offline courses and queued
              hand-ins are encrypted with a key derived from this PIN.
            </p>
            <form onSubmit={handleSetupDevicePin} className="fields">
              <label>
                New device offline PIN or passphrase (min {OFFLINE_MIN_PIN_LENGTH}{" "}
                chars, {OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended)
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  minLength={OFFLINE_MIN_PIN_LENGTH}
                  value={setupPin}
                  onChange={(e) => setSetupPin(e.target.value)}
                  placeholder="Different from your online sign-in PIN"
                />
              </label>
              <label>
                Confirm device offline PIN
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  minLength={OFFLINE_MIN_PIN_LENGTH}
                  value={setupConfirmPin}
                  onChange={(e) => setSetupConfirmPin(e.target.value)}
                  placeholder="Re-enter your device offline PIN"
                />
              </label>
              {setupPin.length >= OFFLINE_MIN_PIN_LENGTH &&
                setupPin.length < OFFLINE_RECOMMENDED_PIN_LENGTH && (
                  <small>
                    Tip: using {OFFLINE_RECOMMENDED_PIN_LENGTH}+ characters or a
                    short passphrase makes your encrypted offline files much
                    stronger on a shared device.
                  </small>
                )}
              {setupError && (
                <div className="text-xs text-[#8A1F11]" role="alert">
                  {setupError}
                </div>
              )}
              <button type="submit" className="btn compact">
                Save separate device offline PIN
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
            save its syllabus, notes, translations, and files encrypted for
            offline use.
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
            const uniWindow = {
              startsAt: pkg.universityStartsAt,
              endsAt: pkg.universityEndsAt,
            };
            const courseEffective = effectiveScheduleWindow(uniWindow, {
              startsAt: pkg.startsAt,
              endsAt: pkg.endsAt,
            });
            const courseStatus = evaluateSchedule(courseEffective);

            return (
              <section key={pkg.courseId} className="panel space-y-4">
                <div className="row between flow">
                  <div>
                    <div className="kicker">
                      {pkg.universityName} · {pkg.department} · {sizeLabel}
                    </div>
                    <h2>{tr?.title || pkg.title}</h2>
                    {(pkg.startsAt ||
                      pkg.endsAt ||
                      pkg.universityStartsAt ||
                      pkg.universityEndsAt) && (
                      <div className="mt-1.5">
                        <ScheduleBadge
                          startsAt={pkg.startsAt}
                          endsAt={pkg.endsAt}
                          parentWindow={uniWindow}
                          compact
                        />
                      </div>
                    )}
                    {courseStatus.active && (tr?.description || pkg.description) && (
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
                            unlockedKey,
                          ),
                        )
                      }
                      aria-label={`Remove ${pkg.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {!courseStatus.active ? (
                  <div className="panel text-xs text-[#8A1F11]" role="status">
                    {courseStatus.reason ||
                      "This offline course is strictly locked outside its scheduled availability window."}
                  </div>
                ) : (
                  <>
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
                        const itemStatus = evaluateSchedule(
                          effectiveScheduleWindow(courseEffective, item),
                        );
                        return (
                          <article key={item.id} className="entry">
                            <div className="kicker">{item.type}</div>
                            <div className="font-semibold">
                              {trItem?.title || item.title}
                            </div>
                            {(item.startsAt || item.endsAt) && (
                              <div className="mt-1">
                                <ScheduleBadge
                                  startsAt={item.startsAt}
                                  endsAt={item.endsAt}
                                  parentWindow={courseEffective}
                                  compact
                                />
                              </div>
                            )}
                            {!itemStatus.active ? (
                              <p className="text-xs text-[#8A1F11] mt-1">
                                {itemStatus.reason ||
                                  "This material is strictly locked outside its scheduled window."}
                              </p>
                            ) : (
                              <>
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
                                    offlineKey={unlockedKey}
                                    universityId={pkg.universityId}
                                    courseId={pkg.courseId}
                                    itemId={item.id}
                                    isEditor={false}
                                    onNotice={setNotice}
                                  />
                                )}
                              </>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
