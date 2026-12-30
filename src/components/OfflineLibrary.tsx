"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  Compass,
  Download,
  FileText,
  FolderKanban,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Share2,
  Trash2,
  Upload,
  UserCheck,
  Users,
  WifiOff,
} from "lucide-react";
import { createCircleTranslator } from "@/lib/circleI18n";
import {
  type LearningPathView as LearningPathViewData,
  learningPathViewToOfflineSnapshot,
  offlineSnapshotToPathView,
} from "@/lib/learningPathsShared";
import {
  loadOfflineLearningPathsWithReport,
  removeOfflineLearningPath,
  syncOfflineLearningPaths,
} from "@/lib/offlinePaths";
import {
  loadOfflinePortfolioWithReport,
  saveOfflinePortfolio,
} from "@/lib/offlinePortfolio";
import { createPortfolioTranslator } from "@/lib/portfolioI18n";
import { downloadPortfolioPdfInBrowser } from "@/lib/portfolioPdf";
import {
  type LearnerPortfolioView,
  portfolioViewToOfflineSnapshot,
} from "@/lib/portfoliosShared";
import {
  createPathTranslator,
  SUPPORTED_PATH_UI_LANGUAGES,
} from "@/lib/pathI18n";
import {
  estimatePackageBytes,
  formatBytes,
  loadOfflineCoursesWithReport,
  type OfflineCoursePackage,
  removeOfflineCourse,
  saveOfflineCourse,
  shareOrDownloadCoursePackage,
} from "@/lib/offline";
import {
  loadOfflineCirclesWithReport,
  mergeOfflineCircles,
  removeOfflineCircle,
} from "@/lib/offlineCircles";
import {
  formatMeetupInTimeZone,
  getMeetupReminderStatus,
  type UpcomingMeetupReminder,
} from "@/lib/studyCirclesShared";
import type {
  OfflineLearningPath,
  OfflinePortfolioSnapshot,
  OfflineStudyCircle,
} from "@/lib/types";
import {
  changeOfflinePin,
  listOfflineAccounts,
  lockAllOfflineKeys,
  OFFLINE_MIN_PIN_LENGTH,
  OFFLINE_RECOMMENDED_PIN_LENGTH,
  type OfflineAccountSummary,
  registerOfflineAccount,
  removeUnreadableOfflineRecords,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { loadSubmissionQueueWithReport } from "@/lib/offlineQueue";
import {
  confirmForgottenOfflinePinReset,
  type ForgottenPinResetPlanOk,
  prepareForgottenOfflinePinReset,
} from "@/lib/offlineRecovery";
import {
  hasUniversityBranding,
  universityBrandStyle,
} from "@/lib/branding";
import { effectiveScheduleWindow, evaluateSchedule } from "@/lib/schedule";
import {
  formatLanguageName,
  normalizeLanguageTag,
  type TeacherAudioOption,
} from "@/lib/readAloud";
import { AssignmentPanel } from "./AssignmentPanel";
import { CertificatesPanel } from "./CertificatesPanel";
import { DiscussionPanel } from "./DiscussionPanel";
import { LearningPathView } from "./LearningPathView";
import { MarkdownContent } from "./MarkdownContent";
import { MeetupReminderBanner } from "./MeetupReminderBanner";
import { QuizPanel } from "./QuizPanel";
import { TeachBackPanel } from "./TeachBackPanel";
import { StudyCircleView } from "./StudyCircleView";
import { UniversityFooterBar } from "./UniversityFooterBar";
import {
  ReadAloudBlock,
  type ReadAloudLanguageOption,
  ReadAloudSettings,
} from "./ReadAloud";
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
  const [savedCircles, setSavedCircles] = useState<OfflineStudyCircle[]>([]);
  const [savedPaths, setSavedPaths] = useState<OfflineLearningPath[]>([]);
  const [savedPortfolio, setSavedPortfolio] =
    useState<OfflinePortfolioSnapshot | null>(null);
  const [offlinePathLang, setOfflinePathLang] = useState<string>("en");
  const [syncingPaths, setSyncingPaths] = useState(false);
  const [syncingPortfolio, setSyncingPortfolio] = useState(false);
  const [activeCircleId, setActiveCircleId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const match = window.location.pathname.match(/\/circles\/([^/?#]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
    return new URLSearchParams(window.location.search).get("circle");
  });
  const [unreadableCounts, setUnreadableCounts] = useState({
    courses: 0,
    queue: 0,
  });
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

  // Change offline PIN (asks for current PIN and re-encrypts all offline data)
  const [showChangePin, setShowChangePin] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [changePinError, setChangePinError] = useState<string | null>(null);
  const [changingPin, setChangingPin] = useState(false);

  // Forgotten offline PIN reset (verifies online session, tries to send queued
  // hand-ins first, then warns plainly before removing any offline data)
  const [resetPlan, setResetPlan] = useState<ForgottenPinResetPlanOk | null>(
    null,
  );
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetNeedsSignIn, setResetNeedsSignIn] = useState(false);
  const [resetConfirmed, setResetConfirmed] = useState(false);
  const [resetNewPin, setResetNewPin] = useState("");
  const [resetConfirmNewPin, setResetConfirmNewPin] = useState("");
  const [resettingPin, setResettingPin] = useState(false);

  const refreshAccounts = useCallback(async () => {
    const list = await listOfflineAccounts();
    setAccounts(list);
    setSelectedEmail((prev) =>
      prev && list.some((a) => a.email === prev) ? prev : (list[0]?.email ?? ""),
    );
  }, []);

  const refreshUnlockedData = useCallback(
    async (email: string, key: CryptoKey) => {
      const [courseReport, circleReport, pathReport, portfolioReport, queueReport] =
        await Promise.all([
          loadOfflineCoursesWithReport(email, key),
          loadOfflineCirclesWithReport(email, key),
          loadOfflineLearningPathsWithReport(email, key),
          loadOfflinePortfolioWithReport(email, key),
          loadSubmissionQueueWithReport(email, key),
        ]);
      setCourses(courseReport.courses);
      const fromPackages = courseReport.courses.flatMap(
        (c) => c.studyCircles ?? [],
      );
      setSavedCircles(mergeOfflineCircles(circleReport.circles, fromPackages));
      setSavedPaths(pathReport.paths);
      setSavedPortfolio(portfolioReport.portfolio);
      const preferred =
        courseReport.courses[0]?.preferredLanguage ||
        courseReport.courses[0]?.language;
      if (preferred) setOfflinePathLang(preferred);
      setUnreadableCounts({
        courses: courseReport.unreadableCount,
        queue: queueReport.unreadableCount,
      });
    },
    [],
  );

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
    void Promise.all([
      loadOfflineCoursesWithReport(unlocked.email, unlockedKey),
      loadOfflineCirclesWithReport(unlocked.email, unlockedKey),
      loadOfflineLearningPathsWithReport(unlocked.email, unlockedKey),
      loadOfflinePortfolioWithReport(unlocked.email, unlockedKey),
      loadSubmissionQueueWithReport(unlocked.email, unlockedKey),
    ]).then(([courseReport, circleReport, pathReport, portfolioReport, queueReport]) => {
      if (!active) return;
      setCourses(courseReport.courses);
      const fromPackages = courseReport.courses.flatMap(
        (c) => c.studyCircles ?? [],
      );
      setSavedCircles(mergeOfflineCircles(circleReport.circles, fromPackages));
      setSavedPaths(pathReport.paths);
      setSavedPortfolio(portfolioReport.portfolio);
      const preferred =
        courseReport.courses[0]?.preferredLanguage ||
        courseReport.courses[0]?.language;
      if (preferred) setOfflinePathLang(preferred);
      setUnreadableCounts({
        courses: courseReport.unreadableCount,
        queue: queueReport.unreadableCount,
      });
    });
    return () => {
      active = false;
    };
  }, [unlocked, unlockedKey]);

  const handleSyncOfflinePathsFromServer = useCallback(async () => {
    if (!unlocked?.email || !unlockedKey) return;
    setSyncingPaths(true);
    try {
      const res = await fetch("/api/goals", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        myPathViews?: LearningPathViewData[];
      };
      const snapshots = (data.myPathViews ?? [])
        .filter((pv) => pv.steps.length > 0)
        .map((pv) => learningPathViewToOfflineSnapshot(pv));
      const updated = await syncOfflineLearningPaths(
        snapshots,
        unlocked.email,
        unlockedKey,
      );
      setSavedPaths(updated);
      setNotice(
        `Saved ${updated.length} learning path${updated.length === 1 ? "" : "s"} encrypted for offline use.`,
      );
    } catch {
      // Offline — keep existing encrypted IndexedDB snapshot
    } finally {
      setSyncingPaths(false);
    }
  }, [unlocked, unlockedKey]);

  const handleSyncOfflinePortfolioFromServer = useCallback(async () => {
    if (!unlocked?.email || !unlockedKey) return;
    setSyncingPortfolio(true);
    try {
      const res = await fetch("/api/portfolio", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        portfolio?: LearnerPortfolioView;
      };
      if (!data.portfolio) return;
      const snapshot = portfolioViewToOfflineSnapshot(
        data.portfolio,
        offlinePathLang,
      );
      const saved = await saveOfflinePortfolio(
        snapshot,
        unlocked.email,
        unlockedKey,
      );
      setSavedPortfolio(saved);
      setNotice("Saved encrypted portfolio copy for offline viewing.");
    } catch {
      // Offline — keep existing encrypted IndexedDB snapshot
    } finally {
      setSyncingPortfolio(false);
    }
  }, [unlocked, unlockedKey, offlinePathLang]);

  function clearResetFlow() {
    setResetPlan(null);
    setResetError(null);
    setResetNeedsSignIn(false);
    setResetConfirmed(false);
    setResetNewPin("");
    setResetConfirmNewPin("");
  }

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
      clearResetFlow();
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
      const { account, key, unreadableCourses, unreadableQueue } =
        await registerOfflineAccount({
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
      const cleanedMsg =
        unreadableCourses > 0 || unreadableQueue > 0
          ? ` Cleaned up ${unreadableCourses} unreadable offline course(s) and ${unreadableQueue} unreadable queued hand-in(s) left over from before.`
          : "";
      setNotice(
        `Device offline PIN saved for ${account.displayName}. Your offline courses and hand-ins on this device are encrypted with this separate PIN.${cleanedMsg}`,
      );
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : "Could not save offline PIN.",
      );
    }
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault();
    if (!unlocked?.email) return;
    setChangePinError(null);
    if (newPin.trim() !== confirmNewPin.trim()) {
      setChangePinError("The two new offline PIN entries do not match.");
      return;
    }
    setChangingPin(true);
    try {
      const res = await changeOfflinePin({
        email: unlocked.email,
        currentOfflinePin: currentPin,
        newOfflinePin: newPin,
        displayName: unlocked.displayName,
        studentId: unlocked.studentId,
      });
      if (!res.ok) {
        setChangePinError(res.error);
        setCurrentPin("");
        return;
      }
      setUnlocked(res.account);
      setUnlockedKey(res.key);
      setCurrentPin("");
      setNewPin("");
      setConfirmNewPin("");
      setShowChangePin(false);
      await refreshAccounts();
      await refreshUnlockedData(res.account.email, res.key);
      const unreadableMsg =
        res.unreadableCourses > 0 || res.unreadableQueue > 0
          ? ` Removed ${res.unreadableCourses} unreadable course(s) and ${res.unreadableQueue} unreadable queued hand-in(s) that could not be decrypted.`
          : "";
      setNotice(
        `Device offline PIN updated. Re-encrypted ${res.reencryptedCourses} offline course${res.reencryptedCourses === 1 ? "" : "s"} and ${res.reencryptedQueue} queued hand-in${res.reencryptedQueue === 1 ? "" : "s"}.${unreadableMsg}`,
      );
    } finally {
      setChangingPin(false);
    }
  }

  async function handleStartForgottenReset(targetEmail: string, key?: CryptoKey | null) {
    if (!targetEmail) return;
    setResetLoading(true);
    setResetError(null);
    setResetNeedsSignIn(false);
    setResetConfirmed(false);
    setResetNewPin("");
    setResetConfirmNewPin("");
    try {
      const plan = await prepareForgottenOfflinePinReset({
        email: targetEmail,
        key: key ?? undefined,
      });
      if (!plan.ok) {
        setResetPlan(null);
        setResetError(plan.error);
        setResetNeedsSignIn(Boolean(plan.requiresOnlineSignIn));
        return;
      }
      setResetPlan(plan);
    } finally {
      setResetLoading(false);
    }
  }

  async function handleConfirmForgottenReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetPlan) return;
    setResetError(null);
    if (resetNewPin.trim() !== resetConfirmNewPin.trim()) {
      setResetError("The two new offline PIN entries do not match.");
      return;
    }
    const willRemoveData =
      resetPlan.coursesToRemove.length > 0 ||
      resetPlan.unsentSubmissionsToRemove.length > 0;
    if (willRemoveData && !resetConfirmed) {
      setResetError(
        "Tick the confirmation box first to confirm you understand the listed offline data will be removed.",
      );
      return;
    }
    setResettingPin(true);
    try {
      const res = await confirmForgottenOfflinePinReset({
        email: resetPlan.email,
        newOfflinePin: resetNewPin,
        confirmed: resetConfirmed || !willRemoveData,
      });
      if (!res.ok) {
        setResetError(res.error);
        setResetNeedsSignIn(Boolean(res.requiresOnlineSignIn));
        return;
      }
      await refreshAccounts();
      setSelectedEmail(res.account.email);
      setUnlocked(res.account);
      setUnlockedKey(res.key);
      setShowChangePin(false);
      clearResetFlow();
      await refreshUnlockedData(res.account.email, res.key);
      const sentPart =
        resetPlan.sentCount > 0
          ? ` Sent ${resetPlan.sentCount} queued hand-in${resetPlan.sentCount === 1 ? "" : "s"} before resetting.`
          : "";
      setNotice(
        `Device offline PIN reset for ${res.account.displayName}.${sentPart} Removed ${res.removedCourses} offline course${res.removedCourses === 1 ? "" : "s"} and ${res.removedQueue} unsent hand-in${res.removedQueue === 1 ? "" : "s"}.`,
      );
    } finally {
      setResettingPin(false);
    }
  }

  async function handleRemoveUnreadable() {
    if (!unlocked?.email || !unlockedKey) return;
    const { removedCourses, removedQueue } =
      await removeUnreadableOfflineRecords(unlocked.email, unlockedKey);
    await refreshUnlockedData(unlocked.email, unlockedKey);
    setNotice(
      `Removed ${removedCourses} unreadable offline course${removedCourses === 1 ? "" : "s"} and ${removedQueue} unreadable queued hand-in${removedQueue === 1 ? "" : "s"}.`,
    );
  }

  function handleSwitchUser() {
    lockAllOfflineKeys();
    setUnlocked(null);
    setUnlockedKey(null);
    setCourses([]);
    setSavedCircles([]);
    setSavedPaths([]);
    setSavedPortfolio(null);
    setActiveCircleId(null);
    setUnreadableCounts({ courses: 0, queue: 0 });
    setPin("");
    setUnlockError(null);
    setNotice(null);
    setShowChangePin(false);
    clearResetFlow();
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

  const resetPanel = (resetError || resetPlan) && (
    <section className="panel space-y-3" role="region" aria-label="Reset forgotten offline PIN">
      <div className="row between flow">
        <div className="kicker">
          <AlertTriangle className="inline h-3.5 w-3.5 mr-1 text-[#8A1F11]" />
          Reset forgotten offline PIN
        </div>
        <button type="button" className="text-link text-xs" onClick={clearResetFlow}>
          Cancel
        </button>
      </div>

      {resetError && !resetPlan && (
        <div className="space-y-2 text-xs text-[#8A1F11]" role="alert">
          <p>{resetError}</p>
          {resetNeedsSignIn && (
            <Link className="btn compact" href="/signin?next=/offline">
              Sign in online
            </Link>
          )}
        </div>
      )}

      {resetPlan && (
        <form onSubmit={handleConfirmForgottenReset} className="fields space-y-3">
          {resetPlan.sentCount > 0 && (
            <div className="panel text-xs" role="status">
              Sent {resetPlan.sentCount} queued hand-in
              {resetPlan.sentCount === 1 ? "" : "s"} to the server while signed
              in online.
            </div>
          )}
          {resetPlan.droppedErrors.length > 0 && (
            <div className="panel text-xs text-[#8A1F11]" role="alert">
              {resetPlan.droppedErrors.join(" ")}
            </div>
          )}

          {resetPlan.coursesToRemove.length === 0 &&
          resetPlan.unsentSubmissionsToRemove.length === 0 ? (
            <p className="text-xs opacity-85">
              No saved offline courses or unsent hand-ins will be lost on this
              device. Choose a new separate offline PIN below.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border border-[#d6b2aa] bg-[#fdf6f4] p-3 text-xs">
              <p className="font-semibold text-[#8A1F11]">
                Resetting your forgotten offline PIN will permanently remove the
                following offline data from this device:
              </p>

              {resetPlan.unsentSubmissionsToRemove.length > 0 && (
                <div className="space-y-1">
                  <div className="font-semibold">
                    Unsent hand-ins ({resetPlan.unsentSubmissionsToRemove.length}):
                  </div>
                  <ul className="list-disc pl-5 space-y-1">
                    {resetPlan.unsentSubmissionsToRemove.map((item) => (
                      <li key={item.localId}>
                        <strong>
                          {item.itemTitle || item.itemId || "Queued hand-in"}
                        </strong>
                        {item.courseTitle || item.courseId
                          ? ` in ${item.courseTitle || item.courseId}`
                          : ""}
                        {item.queuedAt
                          ? ` (saved ${new Date(item.queuedAt).toLocaleString()})`
                          : ""}
                        {" — "}
                        {item.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {resetPlan.coursesToRemove.length > 0 && (
                <div className="space-y-1">
                  <div className="font-semibold">
                    Offline courses ({resetPlan.coursesToRemove.length}, can be
                    downloaded again while online):
                  </div>
                  <ul className="list-disc pl-5 space-y-1">
                    {resetPlan.coursesToRemove.map((c) => (
                      <li key={c.storageKey}>
                        <strong>{c.title}</strong>
                        {c.universityName ? ` (${c.universityName})` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <label className="flex items-start gap-2 pt-1 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetConfirmed}
                  onChange={(e) => setResetConfirmed(e.target.checked)}
                />
                <span>
                  I understand these offline courses and unsent hand-ins will be
                  removed from this device when my offline PIN is reset.
                </span>
              </label>
            </div>
          )}

          <label>
            New device offline PIN or passphrase (min {OFFLINE_MIN_PIN_LENGTH}{" "}
            chars, {OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended)
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={OFFLINE_MIN_PIN_LENGTH}
              value={resetNewPin}
              onChange={(e) => setResetNewPin(e.target.value)}
              placeholder="Different from your online sign-in PIN"
            />
          </label>
          <label>
            Confirm new device offline PIN
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={OFFLINE_MIN_PIN_LENGTH}
              value={resetConfirmNewPin}
              onChange={(e) => setResetConfirmNewPin(e.target.value)}
              placeholder="Re-enter your new device offline PIN"
            />
          </label>

          {resetError && (
            <div className="text-xs text-[#8A1F11]" role="alert">
              {resetError}
            </div>
          )}

          <div className="row flow">
            <button
              type="submit"
              disabled={resettingPin}
              className="btn compact"
            >
              {resettingPin
                ? "Resetting..."
                : resetPlan.coursesToRemove.length > 0 ||
                    resetPlan.unsentSubmissionsToRemove.length > 0
                  ? "Remove listed data & set new offline PIN"
                  : "Set new offline PIN"}
            </button>
          </div>
        </form>
      )}
    </section>
  );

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
                          clearResetFlow();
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

              <div className="row flow">
                <button
                  type="submit"
                  disabled={unlocking || !selectedEmail}
                  className="btn compact"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {unlocking ? "Unlocking..." : "Unlock offline library"}
                </button>
                <button
                  type="button"
                  disabled={resetLoading || !selectedEmail}
                  className="text-link text-xs"
                  onClick={() => void handleStartForgottenReset(selectedEmail)}
                >
                  {resetLoading ? "Checking offline data..." : "Forgot offline PIN?"}
                </button>
              </div>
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

        {resetPanel}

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
        <div className="row flow">
          <button
            type="button"
            className="btn compact pale"
            onClick={() => {
              setShowChangePin((prev) => !prev);
              setChangePinError(null);
              clearResetFlow();
            }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Change offline PIN
          </button>
          <button
            type="button"
            className="btn compact pale"
            onClick={handleSwitchUser}
          >
            <LogOut className="h-3.5 w-3.5" />
            Switch user
          </button>
        </div>
      </section>

      {showChangePin && (
        <section className="panel space-y-3">
          <div className="kicker">Change device offline PIN</div>
          <p className="text-xs opacity-85">
            Enter your current device offline PIN so all of your saved offline
            courses and queued hand-ins can be re-encrypted with your new PIN
            without losing any offline work.
          </p>
          <form onSubmit={handleChangePin} className="fields">
            <label>
              Current device offline PIN
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                placeholder="Your current device offline PIN"
              />
            </label>
            <label>
              New device offline PIN or passphrase (min {OFFLINE_MIN_PIN_LENGTH}{" "}
              chars, {OFFLINE_RECOMMENDED_PIN_LENGTH}+ recommended)
              <input
                type="password"
                required
                autoComplete="new-password"
                minLength={OFFLINE_MIN_PIN_LENGTH}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="Different from your online sign-in PIN"
              />
            </label>
            <label>
              Confirm new device offline PIN
              <input
                type="password"
                required
                autoComplete="new-password"
                minLength={OFFLINE_MIN_PIN_LENGTH}
                value={confirmNewPin}
                onChange={(e) => setConfirmNewPin(e.target.value)}
                placeholder="Re-enter your new device offline PIN"
              />
            </label>
            {changePinError && (
              <div className="text-xs text-[#8A1F11]" role="alert">
                {changePinError}
              </div>
            )}
            <div className="row flow">
              <button
                type="submit"
                disabled={changingPin}
                className="btn compact"
              >
                {changingPin
                  ? "Re-encrypting offline data..."
                  : "Update offline PIN"}
              </button>
              <button
                type="button"
                className="text-link text-xs"
                onClick={() => {
                  setShowChangePin(false);
                  setChangePinError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetLoading}
                className="text-link text-xs"
                onClick={() =>
                  void handleStartForgottenReset(unlocked.email, unlockedKey)
                }
              >
                {resetLoading
                  ? "Checking offline data..."
                  : "Forgot current offline PIN?"}
              </button>
            </div>
          </form>
        </section>
      )}

      {resetPanel}

      {(unreadableCounts.courses > 0 || unreadableCounts.queue > 0) && (
        <section className="panel space-y-2 text-xs text-[#8A1F11]" role="alert">
          <div className="row between flow">
            <span>
              <AlertTriangle className="inline h-3.5 w-3.5 mr-1" />
              <strong>Unreadable offline records found:</strong>{" "}
              {unreadableCounts.courses} offline course
              {unreadableCounts.courses === 1 ? "" : "s"} and{" "}
              {unreadableCounts.queue} queued hand-in
              {unreadableCounts.queue === 1 ? "" : "s"} on this device could not
              be decrypted with your current offline PIN.
            </span>
            <button
              type="button"
              className="btn compact pale"
              onClick={() => void handleRemoveUnreadable()}
            >
              Remove unreadable records
            </button>
          </div>
        </section>
      )}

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

      <ReadAloudSettings isGuest />

      {/* Saved Encrypted Learning Paths */}
      {(() => {
        const { t: tPath } = createPathTranslator(offlinePathLang);
        const downloadedCourseKeys = new Set(
          courses.map((c) => `${c.universityId}::${c.courseId}`),
        );
        const canRefreshOnline = Boolean(
          onlineProfile?.signedIn &&
            onlineProfile.email?.toLowerCase() ===
              unlocked.email.toLowerCase(),
        );
        if (savedPaths.length === 0 && !canRefreshOnline) return null;

        return (
          <section className="panel space-y-4">
            <div className="row between flow">
              <div className="kicker">
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                {tPath("savedPathsOfflineHeading")} ({savedPaths.length})
              </div>
              <div className="row flow">
                <select
                  aria-label={tPath("languageLabel")}
                  value={offlinePathLang}
                  onChange={(e) => setOfflinePathLang(e.target.value)}
                  className="rounded-md border border-[#b6c5bd] bg-white px-2 py-1 text-xs"
                >
                  {SUPPORTED_PATH_UI_LANGUAGES.map((opt) => (
                    <option key={opt.tag} value={opt.tag}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {canRefreshOnline && (
                  <button
                    type="button"
                    disabled={syncingPaths}
                    onClick={() => void handleSyncOfflinePathsFromServer()}
                    className="btn compact pale"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {tPath("syncPathsOffline")}
                  </button>
                )}
              </div>
            </div>

            {savedPaths.length === 0 ? (
              <p className="text-xs opacity-85">
                No learning paths saved offline yet. Create a path in{" "}
                <Link href="/goals" className="underline font-semibold">
                  Goals
                </Link>{" "}
                and tap <strong>{tPath("syncPathsOffline")}</strong> to store it
                encrypted on this device.
              </p>
            ) : (
              <div className="space-y-4">
                {savedPaths.map((snapshot) => {
                  const pathView = offlineSnapshotToPathView(
                    snapshot,
                    offlinePathLang,
                  );
                  return (
                    <article
                      key={snapshot.goalId}
                      className="rounded-xl border border-[#d9ded6] bg-white p-4 space-y-3"
                    >
                      <div className="row between flow">
                        <div>
                          <div className="kicker">{snapshot.discipline}</div>
                          <h3 className="!my-0.5 text-base font-bold text-[#173e38]">
                            {pathView.translatedTitle}
                          </h3>
                          {pathView.translatedDescription && (
                            <p className="!my-0.5 text-xs text-[#506763]">
                              {pathView.translatedDescription}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          className="text-link text-xs"
                          aria-label={`${tPath("deletePath")}: ${pathView.translatedTitle}`}
                          onClick={async () => {
                            await removeOfflineLearningPath(
                              unlocked.email,
                              snapshot.goalId,
                              unlockedKey ?? undefined,
                            );
                            await refreshUnlockedData(
                              unlocked.email,
                              unlockedKey!,
                            );
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <LearningPathView
                        path={pathView}
                        languageTag={offlinePathLang}
                        offlineMode
                        downloadedCourseKeys={downloadedCourseKeys}
                        onOpenOfflineCourse={(uId, cId) => {
                          const el = document.getElementById(
                            `offline-course-${uId}-${cId}`,
                          );
                          if (el) {
                            el.scrollIntoView({ behavior: "smooth" });
                            el.focus?.();
                          }
                        }}
                      />
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {(() => {
        const { t: tPortfolio } = createPortfolioTranslator(
          savedPortfolio?.language || offlinePathLang,
        );
        return (
          <section
            className="panel space-y-3"
            aria-labelledby="offline-portfolio-heading"
          >
            <div className="row between flow">
              <div className="kicker">
                <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                <span id="offline-portfolio-heading">
                  {tPortfolio("savedPortfolioOfflineHeading")}
                </span>
              </div>
              <div className="row flow">
                {savedPortfolio && (
                  <button
                    type="button"
                    className="btn compact pale"
                    onClick={() =>
                      downloadPortfolioPdfInBrowser({
                        displayName: savedPortfolio.displayName,
                        bio: savedPortfolio.bio,
                        items: savedPortfolio.items,
                      })
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {tPortfolio("downloadPublicPdf")}
                  </button>
                )}
                {onlineProfile?.signedIn && (
                  <button
                    type="button"
                    className="btn compact pale"
                    disabled={syncingPortfolio}
                    onClick={() => void handleSyncOfflinePortfolioFromServer()}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncingPortfolio ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    {tPortfolio("syncOfflineButton")}
                  </button>
                )}
              </div>
            </div>

            {!savedPortfolio ? (
              <p className="m-0 text-xs">
                {tPortfolio("savedPortfolioOfflineEmpty")}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 space-y-1">
                  <div className="font-semibold text-base text-[#172f31]">
                    {savedPortfolio.displayName}
                  </div>
                  {savedPortfolio.bio && (
                    <p className="m-0 text-xs text-[#39504d]">
                      {savedPortfolio.bio}
                    </p>
                  )}
                  <small className="block">
                    {savedPortfolio.items.length}{" "}
                    {savedPortfolio.items.length === 1 ? "item" : "items"} ·
                    Saved {savedPortfolio.savedAt.slice(0, 10)}
                  </small>
                </div>

                {savedPortfolio.items.length === 0 ? (
                  <p className="m-0 text-xs">{tPortfolio("emptyItemsNotice")}</p>
                ) : (
                  <ol className="list-none space-y-2 p-0 m-0">
                    {savedPortfolio.items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-3 space-y-1.5"
                      >
                        <div className="row between flow text-xs">
                          <span className="font-semibold uppercase tracking-wide text-[#164a43]">
                            {item.kind === "project"
                              ? tPortfolio("kindProject")
                              : item.kind === "submission"
                                ? tPortfolio("kindSubmission")
                                : item.kind === "teachback"
                                  ? tPortfolio("kindTeachBack")
                                  : tPortfolio("kindCertificate")}
                          </span>
                          <span className="text-[#506763]">
                            {item.isPublic
                              ? tPortfolio("itemShownBadge")
                              : tPortfolio("itemPrivateBadge")}
                          </span>
                        </div>
                        <div className="font-semibold text-sm text-[#172f31]">
                          {item.title}
                        </div>
                        {item.note && (
                          <MarkdownContent
                            text={item.note}
                            className="text-xs text-[#39504d]"
                          />
                        )}
                        {item.projectSummary && (
                          <MarkdownContent
                            text={item.projectSummary}
                            className="text-xs text-[#39504d]"
                          />
                        )}
                        {item.answerText && (
                          <MarkdownContent
                            text={item.answerText}
                            className="text-xs text-[#39504d]"
                          />
                        )}
                        {item.teachBackBody && (
                          <MarkdownContent
                            text={item.teachBackBody}
                            className="text-xs text-[#39504d]"
                          />
                        )}
                        {item.teachBackTranscript && (
                          <p className="m-0 text-xs text-[#506763]">
                            {item.teachBackTranscript}
                          </p>
                        )}
                        {item.certificateId && (
                          <div className="row between flow pt-1 border-t border-[#ecefe8] text-xs">
                            <span>
                              {tPortfolio("certificateIdLabel")}:{" "}
                              <code className="font-mono font-semibold text-[#164a43]">
                                {item.certificateId}
                              </code>
                            </span>
                            {item.verifyPath && (
                              <Link
                                href={item.verifyPath}
                                className="text-link text-xs"
                              >
                                {tPortfolio("verifyCertificateLink")}
                              </Link>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {(() => {
        const activeCircle = activeCircleId
          ? savedCircles.find((c) => c.circleId === activeCircleId)
          : undefined;
        const { t: tCircle, lang: circleUiLang } = createCircleTranslator(
          courses[0]?.preferredLanguage || courses[0]?.language || "en",
        );
        const localTz =
          typeof Intl !== "undefined"
            ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
            : "UTC";
        const offlineReminders: UpcomingMeetupReminder[] = savedCircles
          .flatMap((c): UpcomingMeetupReminder[] => {
            if (!c.nextMeetup) return [];
            const status = getMeetupReminderStatus(c.nextMeetup);
            if (
              !status.showReminder ||
              (status.state !== "soon" && status.state !== "now")
            ) {
              return [];
            }
            return [
              {
                circleId: c.circleId,
                circleName: c.name,
                universityId: c.universityId,
                courseId: c.courseId,
                courseTitle: c.courseTitle,
                startsAt: c.nextMeetup.startsAt,
                mode: c.nextMeetup.mode,
                note: c.nextMeetup.note,
                state: status.state,
                minutesUntilStart: status.minutesUntilStart,
              },
            ];
          });

        return (
          <>
            {offlineReminders.length > 0 && !activeCircle && (
              <MeetupReminderBanner
                reminders={offlineReminders}
                languageTag={circleUiLang}
                offlineMode
                onSelectOfflineCircle={(id) => setActiveCircleId(id)}
              />
            )}

            {activeCircle ? (
              <StudyCircleView
                offlineCircle={activeCircle}
                ownerEmail={unlocked.email}
                preferredLanguage={
                  courses.find((c) => c.courseId === activeCircle.courseId)
                    ?.preferredLanguage || activeCircle.language
                }
                offlineKey={unlockedKey}
                onNotice={setNotice}
                onBack={() => setActiveCircleId(null)}
              />
            ) : savedCircles.length > 0 ? (
              <section className="panel space-y-3">
                <div className="kicker">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {tCircle("savedCirclesHeading")} ({savedCircles.length})
                </div>
                <div className="space-y-2">
                  {savedCircles.map((c) => {
                    const nextFmt = c.nextMeetup
                      ? formatMeetupInTimeZone(
                          c.nextMeetup.startsAt,
                          localTz,
                          circleUiLang,
                        )
                      : null;
                    return (
                      <article
                        key={c.circleId}
                        className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 row between flow"
                      >
                        <div className="space-y-0.5 text-xs">
                          <div className="kicker">
                            {c.universityName} · {c.courseTitle}
                          </div>
                          <strong className="text-sm block">{c.name}</strong>
                          <div>
                            {tCircle("memberCount", {
                              count: c.members.length,
                              max: c.maxMembers,
                            })}
                            {nextFmt ? ` · ${nextFmt.formatted}` : ""}
                          </div>
                        </div>
                        <div className="row flow">
                          <button
                            type="button"
                            className="btn compact"
                            onClick={() => setActiveCircleId(c.circleId)}
                          >
                            {tCircle("openCircle")}
                          </button>
                          <button
                            type="button"
                            className="text-link text-xs"
                            aria-label={`${tCircle("removePost")} ${c.name}`}
                            onClick={async () => {
                              await removeOfflineCircle(
                                unlocked.email,
                                c.circleId,
                                unlockedKey ?? undefined,
                              );
                              await refreshUnlockedData(
                                unlocked.email,
                                unlockedKey!,
                              );
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        );
      })()}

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
            const originalLangTag = normalizeLanguageTag(pkg.language, "en");
            const activeLangTag =
              activeLang !== "default"
                ? normalizeLanguageTag(activeLang, originalLangTag)
                : originalLangTag;
            const selectCourseLang = (nextLang: string) =>
              setLangByCourse((prev) => ({
                ...prev,
                [pkg.courseId]: nextLang,
              }));
            const courseLangOptions: ReadAloudLanguageOption[] = [
              {
                key: "default",
                tag: originalLangTag,
                label: formatLanguageName(originalLangTag),
              },
              ...langs.map((code) => ({
                key: code,
                tag: normalizeLanguageTag(code),
                label: formatLanguageName(code),
              })),
            ];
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

            const brandInput = {
              brandPrimary: pkg.universityBrandPrimary,
              brandAccent: pkg.universityBrandAccent,
              brandFont: pkg.universityBrandFont,
              logoUrl: pkg.universityLogoDataUrl || pkg.universityLogoUrl,
              iconUrl: pkg.universityIconDataUrl || pkg.universityIconUrl,
              footerText: pkg.universityFooterText,
              footerLinks: pkg.universityFooterLinks,
            };
            const branded = hasUniversityBranding(brandInput);
            const brandStyle = universityBrandStyle(brandInput);

            return (
              <section
                key={pkg.courseId}
                id={`offline-course-${pkg.universityId}-${pkg.courseId}`}
                tabIndex={-1}
                className={branded ? "panel uni-branded space-y-4" : "panel space-y-4"}
                style={brandStyle}
              >
                <div className="row between flow">
                  <div>
                    <div className="kicker">
                      {brandInput.logoUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={brandInput.logoUrl}
                          alt=""
                          width={20}
                          height={20}
                          className="uni-logo h-5 w-5"
                        />
                      )}
                      {pkg.universityName} · {pkg.department} ·{" "}
                      {pkg.packageMode === "light"
                        ? "Light package"
                        : pkg.packageMode === "custom"
                          ? "Custom package"
                          : "Full package"}{" "}
                      · {sizeLabel}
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
                      <div className="mt-1.5">
                        <ReadAloudBlock
                          contentType="lesson"
                          text={tr?.description || pkg.description || ""}
                          languageTag={activeLangTag}
                          label="Listen"
                          ariaLabel={`Listen to overview for ${tr?.title || pkg.title}`}
                          compact
                          isGuest
                          textClassName="text-sm opacity-85 whitespace-pre-wrap"
                          availableLanguages={courseLangOptions}
                          onSelectLanguage={selectCourseLang}
                        />
                      </div>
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
                        <option value="default">
                          Original ({formatLanguageName(originalLangTag)})
                        </option>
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
                        const itemDisplayTitle = trItem?.title || item.title;
                        const itemDisplayNotes = trItem?.notes || item.notes;
                        const rawOfflineTeacherAudio =
                          activeLang !== "default"
                            ? item.teacherAudioByLang?.[activeLang]
                            : item.teacherAudio;
                        const offlineEnhancedAudio =
                          activeLang !== "default"
                            ? item.enhancedAudioByLang?.[activeLang]
                            : item.enhancedAudio;
                        const offlineTeacherAudio:
                          | TeacherAudioOption
                          | undefined = rawOfflineTeacherAudio?.dataUrl
                          ? {
                              url: rawOfflineTeacherAudio.dataUrl,
                              fileName: rawOfflineTeacherAudio.fileName,
                              mimeType: rawOfflineTeacherAudio.mimeType,
                              size: rawOfflineTeacherAudio.size,
                              languageTag: activeLangTag,
                              languageLabel: formatLanguageName(activeLangTag),
                            }
                          : undefined;
                        const itemLangOptions: ReadAloudLanguageOption[] = [
                          {
                            key: "default",
                            tag: originalLangTag,
                            label: formatLanguageName(originalLangTag),
                            teacherAudio: item.teacherAudio?.dataUrl
                              ? {
                                  url: item.teacherAudio.dataUrl,
                                  fileName: item.teacherAudio.fileName,
                                  mimeType: item.teacherAudio.mimeType,
                                  size: item.teacherAudio.size,
                                  languageTag: originalLangTag,
                                  languageLabel:
                                    formatLanguageName(originalLangTag),
                                }
                              : undefined,
                          },
                          ...langs.map((code) => {
                            const norm = normalizeLanguageTag(code);
                            const langAudio = item.teacherAudioByLang?.[code];
                            return {
                              key: code,
                              tag: norm,
                              label: formatLanguageName(code),
                              teacherAudio: langAudio?.dataUrl
                                ? {
                                    url: langAudio.dataUrl,
                                    fileName: langAudio.fileName,
                                    mimeType: langAudio.mimeType,
                                    size: langAudio.size,
                                    languageTag: norm,
                                    languageLabel: formatLanguageName(code),
                                  }
                                : undefined,
                            };
                          }),
                        ];
                        return (
                          <article key={item.id} className="entry">
                            <div className="kicker">{item.type}</div>
                            <div className="font-semibold">
                              {itemDisplayTitle}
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
                                {(itemDisplayNotes ||
                                  offlineTeacherAudio ||
                                  itemDisplayTitle) && (
                                  <div className="mt-1.5">
                                    <ReadAloudBlock
                                      contentType={
                                        item.type === "project"
                                          ? "assignment-instructions"
                                          : "lesson"
                                      }
                                      text={
                                        itemDisplayNotes || itemDisplayTitle
                                      }
                                      languageTag={activeLangTag}
                                      label={
                                        item.type === "project"
                                          ? "Listen to instructions"
                                          : "Listen"
                                      }
                                      ariaLabel={
                                        item.type === "project"
                                          ? `Listen to assignment instructions for ${itemDisplayTitle}`
                                          : `Listen to ${itemDisplayTitle}`
                                      }
                                      compact
                                      isGuest
                                      renderText={Boolean(itemDisplayNotes)}
                                      textClassName="text-xs opacity-85 whitespace-pre-wrap"
                                      teacherAudio={offlineTeacherAudio}
                                      offlineEnhancedAudio={offlineEnhancedAudio}
                                      availableLanguages={itemLangOptions}
                                      onSelectLanguage={selectCourseLang}
                                    />
                                  </div>
                                )}
                                {(item.embeddedDataUrl ||
                                  item.variantLabel ||
                                  trItem?.transcript ||
                                  item.transcript) && (
                                  <div className="mt-2 space-y-2 rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-2.5">
                                    {item.variantLabel && (
                                      <div className="row between flow text-xs">
                                        <span className="inline-flex items-center rounded-full bg-[#e2e9df] px-2 py-0.5 font-semibold text-[#164a43]">
                                          {item.variantLabel}
                                        </span>
                                        {item.embeddedDataUrl && (
                                          <a
                                            href={item.embeddedDataUrl}
                                            download={
                                              item.fileName || "attachment"
                                            }
                                            className="inline-flex items-center gap-1 text-xs underline"
                                          >
                                            <Download className="h-3 w-3" />
                                            {item.fileName ||
                                              "Save offline copy"}
                                          </a>
                                        )}
                                      </div>
                                    )}
                                    {item.embeddedDataUrl &&
                                      item.selectedVariant !== "transcript" && (
                                        <div>
                                          {item.mimeType?.startsWith(
                                            "video/",
                                          ) ? (
                                            <video
                                              controls
                                              src={item.embeddedDataUrl}
                                              className="w-full max-h-[380px] rounded bg-black"
                                              aria-label={`${trItem?.title || item.title} (${item.variantLabel || "offline video"})`}
                                            />
                                          ) : item.mimeType?.startsWith(
                                              "audio/",
                                            ) ? (
                                            <audio
                                              controls
                                              src={item.embeddedDataUrl}
                                              className="w-full"
                                              aria-label={`${trItem?.title || item.title} (${item.variantLabel || "offline audio"})`}
                                            />
                                          ) : item.mimeType?.startsWith(
                                              "image/",
                                            ) ? (
                                            <Image
                                              src={item.embeddedDataUrl}
                                              alt={trItem?.title || item.title}
                                              width={800}
                                              height={600}
                                              unoptimized
                                              className="h-auto w-auto max-w-full max-h-[380px] rounded border border-[#d9ded6]"
                                            />
                                          ) : !item.variantLabel ? (
                                            <a
                                              href={item.embeddedDataUrl}
                                              download={
                                                item.fileName || "attachment"
                                              }
                                              className="inline-flex items-center gap-1 text-xs underline"
                                            >
                                              <Download className="h-3 w-3" />
                                              {item.fileName ||
                                                "Open offline attachment"}
                                            </a>
                                          ) : null}
                                        </div>
                                      )}
                                    {(trItem?.transcript || item.transcript) && (
                                      <section
                                        aria-label={`Transcript for ${itemDisplayTitle}`}
                                        className="rounded border border-[#d9ded6] bg-white p-2.5 space-y-1"
                                      >
                                        <div className="row gap-1 text-xs font-semibold text-[#164a43]">
                                          <FileText
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                          Transcript
                                          {trItem?.transcript &&
                                            activeLang !== "default" && (
                                              <span className="rounded bg-[#e2e9df] px-1.5 py-0.5 text-[11px]">
                                                {activeLang}
                                              </span>
                                            )}
                                        </div>
                                        <ReadAloudBlock
                                          contentType="transcript"
                                          text={
                                            trItem?.transcript ||
                                            item.transcript ||
                                            ""
                                          }
                                          languageTag={
                                            trItem?.transcript &&
                                            activeLang !== "default"
                                              ? activeLangTag
                                              : originalLangTag
                                          }
                                          label="Listen to transcript"
                                          ariaLabel={`Listen to transcript for ${itemDisplayTitle}`}
                                          compact
                                          isGuest
                                          textClassName="whitespace-pre-wrap text-xs leading-relaxed text-[#172f31]"
                                          availableLanguages={itemLangOptions}
                                          onSelectLanguage={selectCourseLang}
                                        />
                                      </section>
                                    )}
                                  </div>
                                )}
                                {item.type === "project" && (
                                  <AssignmentPanel
                                    ownerEmail={unlocked.email}
                                    offlineKey={unlockedKey}
                                    universityId={pkg.universityId}
                                    courseId={pkg.courseId}
                                    itemId={item.id}
                                    instructions={itemDisplayNotes}
                                    languageTag={activeLangTag}
                                    availableLanguages={itemLangOptions}
                                    onSelectLanguage={selectCourseLang}
                                    isEditor={false}
                                    onNotice={setNotice}
                                  />
                                )}
                                <QuizPanel
                                  universityId={pkg.universityId}
                                  courseId={pkg.courseId}
                                  itemId={item.id}
                                  ownerEmail={unlocked.email}
                                  offlineKey={unlockedKey}
                                  offlineQuizzes={pkg.quizzes ?? []}
                                  isEditor={false}
                                  translation={tr}
                                  languageTag={activeLangTag}
                                  availableLanguages={courseLangOptions}
                                  onSelectLanguage={selectCourseLang}
                                  onNotice={setNotice}
                                />
                                <TeachBackPanel
                                  universityId={pkg.universityId}
                                  courseId={pkg.courseId}
                                  itemId={item.id}
                                  ownerEmail={unlocked.email}
                                  offlineKey={unlockedKey}
                                  taskEnabled={Boolean(
                                    item.teachBackTask?.enabled,
                                  )}
                                  taskPrompt={
                                    trItem?.teachBackPrompt ||
                                    item.teachBackTask?.prompt
                                  }
                                  offlineTeachBacks={
                                    pkg.teachBacks?.[item.id] ?? []
                                  }
                                  isEditor={false}
                                  languageTag={activeLangTag}
                                  availableLanguages={courseLangOptions}
                                  onSelectLanguage={selectCourseLang}
                                  onNotice={setNotice}
                                />
                                <DiscussionPanel
                                  universityId={pkg.universityId}
                                  courseId={pkg.courseId}
                                  itemId={item.id}
                                  ownerEmail={unlocked.email}
                                  offlineKey={unlockedKey}
                                  offlinePosts={pkg.discussions?.[item.id] ?? []}
                                  isEditor={false}
                                  languageTag={activeLangTag}
                                  availableLanguages={courseLangOptions}
                                  onSelectLanguage={selectCourseLang}
                                  onNotice={setNotice}
                                />
                              </>
                            )}
                          </article>
                        );
                      })}
                    </div>
                    <QuizPanel
                      universityId={pkg.universityId}
                      courseId={pkg.courseId}
                      ownerEmail={unlocked.email}
                      offlineKey={unlockedKey}
                      offlineQuizzes={pkg.quizzes ?? []}
                      isEditor={false}
                      translation={tr}
                      languageTag={activeLangTag}
                      availableLanguages={courseLangOptions}
                      onSelectLanguage={selectCourseLang}
                      onNotice={setNotice}
                    />
                    {pkg.certificates && pkg.certificates.length > 0 && (
                      <div className="border-t pt-3 space-y-2">
                        <div className="kicker">Saved certificates</div>
                        <CertificatesPanel
                          initialCertificates={pkg.certificates}
                          offlineMode
                          onNotice={setNotice}
                        />
                      </div>
                    )}
                    <UniversityFooterBar
                      universityName={pkg.universityName}
                      footerText={pkg.universityFooterText}
                      footerLinks={pkg.universityFooterLinks}
                    />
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
