"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Globe,
  HardDriveDownload,
  Languages,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  getUnlockedOfflineKey,
  hasOfflineAccount,
  unlockOfflineAccount,
} from "@/lib/offlineAuth";
import { saveOfflinePortfolio } from "@/lib/offlinePortfolio";
import {
  createPortfolioTranslator,
  SUPPORTED_PORTFOLIO_UI_LANGUAGES,
} from "@/lib/portfolioI18n";
import { downloadPortfolioPdfInBrowser } from "@/lib/portfolioPdf";
import {
  type HydratedPortfolioItem,
  type LearnerPortfolioView,
  portfolioViewToOfflineSnapshot,
} from "@/lib/portfoliosShared";
import type { PortfolioItemKind } from "@/lib/types";
import { PortfolioItemCardContent } from "./PublicPortfolioView";

interface PortfolioHubProps {
  initialPortfolio: LearnerPortfolioView;
  userEmail: string;
  preferredLanguage?: string;
}

export function PortfolioHub({
  initialPortfolio,
  userEmail,
  preferredLanguage,
}: PortfolioHubProps) {
  const [lang, setLang] = useState(preferredLanguage || "en");
  const { t } = createPortfolioTranslator(lang);

  const [portfolio, setPortfolio] =
    useState<LearnerPortfolioView>(initialPortfolio);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState(initialPortfolio.displayName);
  const [bio, setBio] = useState(initialPortfolio.bio);

  // Offline save state
  const [hasDeviceAccount, setHasDeviceAccount] = useState(false);
  const [showOfflineUnlock, setShowOfflineUnlock] = useState(false);
  const [offlinePin, setOfflinePin] = useState("");
  const [offlineError, setOfflineError] = useState<string | null>(null);

  // Add item form state
  const [addTab, setAddTab] = useState<PortfolioItemKind>("project");
  const [newTitle, setNewTitle] = useState("");
  const [newNote, setNewNote] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [newExternalUrl, setNewExternalUrl] = useState("");
  const [newFileUrl, setNewFileUrl] = useState("");
  const [newFileName, setNewFileName] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [selectedSourceId, setSelectedSourceId] = useState("");

  // Edit item state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editExternalUrl, setEditExternalUrl] = useState("");

  const [copied, setCopied] = useState(false);

  const syncOfflineIfUnlocked = useCallback(
    async (view: LearnerPortfolioView, languageTag: string) => {
      if (!userEmail) return false;
      const key = getUnlockedOfflineKey(userEmail);
      if (!key) return false;
      try {
        await saveOfflinePortfolio(
          portfolioViewToOfflineSnapshot(view, languageTag),
          userEmail,
          key,
        );
        return true;
      } catch {
        return false;
      }
    },
    [userEmail],
  );

  useEffect(() => {
    if (!userEmail) return;
    void hasOfflineAccount(userEmail).then(setHasDeviceAccount);
    void syncOfflineIfUnlocked(portfolio, lang);
  }, [userEmail, portfolio, lang, syncOfflineIfUnlocked]);

  async function mutatePortfolio(
    payload: Record<string, unknown>,
    successMsg?: string,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/portfolio", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        portfolio?: LearnerPortfolioView;
        error?: string;
      };
      if (!res.ok || !data.portfolio) {
        setError(data.error || "Could not update portfolio.");
        return false;
      }
      setPortfolio(data.portfolio);
      setDisplayName(data.portfolio.displayName);
      setBio(data.portfolio.bio);
      if (successMsg) setNotice(successMsg);
      return true;
    } catch {
      setError("Network error while updating portfolio.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    await mutatePortfolio(
      {
        action: "updateSettings",
        ...(portfolio.canChooseDisplayName ? { displayName } : {}),
        bio,
      },
      "Portfolio profile saved.",
    );
  }

  async function handleProjectFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("scope", "portfolio");
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = (await res.json()) as {
        url?: string;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.error || "File upload failed.");
        return;
      }
      setNewFileUrl(data.url);
      setNewFileName(data.fileName || file.name);
    } catch {
      setError("Network error while uploading file.");
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      action: "addItem",
      kind: addTab,
      title: newTitle || undefined,
      note: newNote || undefined,
    };
    if (addTab === "project") {
      payload.projectSummary = newSummary || undefined;
      payload.externalUrl = newExternalUrl || undefined;
      if (newFileUrl) {
        payload.fileUrl = newFileUrl;
        payload.fileName = newFileName || undefined;
      }
    } else {
      payload.sourceId = selectedSourceId;
    }
    const ok = await mutatePortfolio(payload, "Added as a private portfolio item.");
    if (ok) {
      setNewTitle("");
      setNewNote("");
      setNewSummary("");
      setNewExternalUrl("");
      setNewFileUrl("");
      setNewFileName("");
      setSelectedSourceId("");
    }
  }

  function startEditing(item: HydratedPortfolioItem) {
    setEditingItemId(item.id);
    setEditTitle(item.title);
    setEditNote(item.note ?? "");
    setEditSummary(item.projectSummary ?? "");
    setEditExternalUrl(item.externalUrl ?? "");
  }

  async function handleSaveEdit(item: HydratedPortfolioItem, e: React.FormEvent) {
    e.preventDefault();
    const ok = await mutatePortfolio(
      {
        action: "updateItem",
        itemId: item.id,
        title: editTitle,
        note: editNote,
        ...(item.kind === "project"
          ? {
              projectSummary: editSummary,
              externalUrl: editExternalUrl.trim() || null,
            }
          : {}),
      },
      "Portfolio item updated.",
    );
    if (ok) {
      setEditingItemId(null);
    }
  }

  async function handleCopyShareLink() {
    if (!portfolio.sharePath) return;
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${portfolio.sharePath}`
        : portfolio.sharePath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setNotice(t("copiedLinkNotice"));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice(fullUrl);
    }
  }

  async function handleSaveOfflineClick() {
    setOfflineError(null);
    const saved = await syncOfflineIfUnlocked(portfolio, lang);
    if (saved) {
      setNotice(t("savedOfflineNotice"));
      return;
    }
    if (hasDeviceAccount) {
      setShowOfflineUnlock(true);
    } else {
      setOfflineError(t("unlockOfflineHint"));
    }
  }

  async function handleUnlockAndSaveOffline(e: React.FormEvent) {
    e.preventDefault();
    setOfflineError(null);
    const res = await unlockOfflineAccount(userEmail, offlinePin);
    if (!res.ok) {
      setOfflineError(res.error);
      return;
    }
    setOfflinePin("");
    setShowOfflineUnlock(false);
    await saveOfflinePortfolio(
      portfolioViewToOfflineSnapshot(portfolio, lang),
      userEmail,
      res.key,
    );
    setNotice(t("savedOfflineNotice"));
  }

  const publicCount = portfolio.items.filter((i) => i.isPublic).length;
  const fullShareUrl =
    portfolio.sharePath && typeof window !== "undefined"
      ? `${window.location.origin}${portfolio.sharePath}`
      : portfolio.sharePath || "";

  const statusText = portfolio.effectivelyPublic
    ? t("statusPublic")
    : portfolio.isPublic &&
        portfolio.isUniversityManagedStudent &&
        !portfolio.universityAllowsPublicPortfolios
      ? t("statusHiddenByUniversity")
      : portfolio.shareInUniversity
        ? t("statusUniversityOnly")
        : t("statusPrivate");

  return (
    <div className="space-y-6">
      <section className="panel space-y-3">
        <div className="row between flow">
          <div className="kicker">
            <FolderKanban className="h-4 w-4" aria-hidden="true" />
            {t("pageHeading")}
          </div>
          <label className="row text-xs">
            <Languages className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">{t("languageLabel")}</span>
            <select
              aria-label={t("languageLabel")}
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="rounded border border-[#d9ded6] bg-[#faf9f4] px-2 py-1 text-xs"
            >
              {SUPPORTED_PORTFOLIO_UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <h1 className="m-0">{t("pageHeading")}</h1>
        <p className="m-0 max-w-2xl">{t("pageSubtitle")}</p>

        <div className="row flow pt-2">
          <button
            type="button"
            className="btn compact"
            onClick={() =>
              downloadPortfolioPdfInBrowser({
                displayName: portfolio.displayName,
                bio: portfolio.bio || undefined,
                items: portfolio.items,
              })
            }
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("exportPdfAllButton")}
          </button>
          <button
            type="button"
            className="btn compact pale"
            disabled={publicCount === 0}
            onClick={() =>
              downloadPortfolioPdfInBrowser({
                displayName: portfolio.displayName,
                bio: portfolio.bio || undefined,
                items: portfolio.items.filter((i) => i.isPublic),
              })
            }
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("exportPdfPublicButton")}
          </button>
          <button
            type="button"
            className="btn compact pale"
            onClick={() => void handleSaveOfflineClick()}
          >
            <HardDriveDownload className="h-4 w-4" aria-hidden="true" />
            {t("saveOfflineButton")}
          </button>
          <Link href="/offline" className="text-link text-xs">
            {t("openOfflinePageLink")}
          </Link>
        </div>

        {showOfflineUnlock && (
          <form
            onSubmit={handleUnlockAndSaveOffline}
            className="fields mt-3 rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4"
          >
            <label>
              {t("unlockOfflinePinLabel")}
              <input
                type="password"
                required
                value={offlinePin}
                onChange={(e) => setOfflinePin(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            <div className="row flow">
              <button type="submit" className="btn compact">
                {t("unlockAndSaveButton")}
              </button>
              <button
                type="button"
                className="btn compact pale"
                onClick={() => setShowOfflineUnlock(false)}
              >
                {t("cancelButton")}
              </button>
            </div>
          </form>
        )}

        {offlineError && (
          <div className="text-xs text-[#8A1F11]" role="alert">
            {offlineError}{" "}
            <Link href="/offline" className="underline font-semibold">
              {t("openOfflinePageLink")}
            </Link>
          </div>
        )}
      </section>

      {error && (
        <div
          className="rounded-lg border border-[#e3b5ab] bg-[#fdf2f0] p-3 text-sm text-[#8A1F11]"
          role="alert"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          className="rounded-lg border border-[#c6d8ce] bg-[#eef5f0] p-3 text-sm text-[#164a43]"
          role="status"
          aria-live="polite"
        >
          {notice}
        </div>
      )}

      <div className="columns">
        <section className="space-y-6">
          {/* Add item section */}
          <section className="panel space-y-4" aria-labelledby="add-item-heading">
            <h2 id="add-item-heading" className="m-0">
              {t("addItemHeading")}
            </h2>

            <div
              role="tablist"
              aria-label={t("addItemHeading")}
              className="row flow"
            >
              {(
                [
                  ["project", t("tabProject"), FolderKanban],
                  ["submission", t("tabSubmission"), FileText],
                  ["teachback", t("tabTeachBack"), BookOpen],
                  ["certificate", t("tabCertificate"), Award],
                ] as const
              ).map(([kind, label, Icon]) => {
                const selected = addTab === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={selected ? "btn compact" : "btn compact pale"}
                    onClick={() => {
                      setAddTab(kind);
                      setSelectedSourceId("");
                      setError(null);
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAddItem} className="fields space-y-3">
              {addTab === "submission" && (
                <>
                  {portfolio.sources.submissions.length === 0 ? (
                    <p className="m-0 text-sm">{t("noSubmissionsYet")}</p>
                  ) : (
                    <label>
                      {t("chooseSubmissionLabel")}
                      <select
                        required
                        value={selectedSourceId}
                        onChange={(e) => {
                          setSelectedSourceId(e.target.value);
                          const match = portfolio.sources.submissions.find(
                            (s) => s.id === e.target.value,
                          );
                          if (match && !newTitle) {
                            setNewTitle(match.itemTitle);
                          }
                        }}
                      >
                        <option value="">—</option>
                        {portfolio.sources.submissions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.itemTitle} · {s.courseTitle} ({s.universityName})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <small>{t("teacherFeedbackExcludedNote")}</small>
                </>
              )}

              {addTab === "teachback" && (
                <>
                  {portfolio.sources.teachBacks.length === 0 ? (
                    <p className="m-0 text-sm">{t("noTeachBacksYet")}</p>
                  ) : (
                    <label>
                      {t("chooseTeachBackLabel")}
                      <select
                        required
                        value={selectedSourceId}
                        onChange={(e) => {
                          setSelectedSourceId(e.target.value);
                          const match = portfolio.sources.teachBacks.find(
                            (tb) => tb.id === e.target.value,
                          );
                          if (match && !newTitle) {
                            setNewTitle(match.title);
                          }
                        }}
                      >
                        <option value="">—</option>
                        {portfolio.sources.teachBacks.map((tb) => (
                          <option key={tb.id} value={tb.id}>
                            {tb.title} · {tb.courseTitle} ({tb.universityName})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <small>{t("teacherFeedbackExcludedNote")}</small>
                </>
              )}

              {addTab === "certificate" && (
                <>
                  {portfolio.sources.certificates.length === 0 ? (
                    <p className="m-0 text-sm">{t("noCertificatesYet")}</p>
                  ) : (
                    <label>
                      {t("chooseCertificateLabel")}
                      <select
                        required
                        value={selectedSourceId}
                        onChange={(e) => {
                          setSelectedSourceId(e.target.value);
                          const match = portfolio.sources.certificates.find(
                            (c) => c.id === e.target.value,
                          );
                          if (match && !newTitle) {
                            setNewTitle(match.courseTitle);
                          }
                        }}
                      >
                        <option value="">—</option>
                        {portfolio.sources.certificates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.courseTitle} · {c.universityName} ({c.id})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}

              <label>
                {t("itemTitleLabel")}
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required={addTab === "project"}
                  maxLength={160}
                  placeholder={t("itemTitlePlaceholder")}
                />
              </label>

              <label>
                {t("itemNoteLabel")}
                <textarea
                  rows={3}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  maxLength={2000}
                  placeholder={t("itemNotePlaceholder")}
                />
              </label>

              {addTab === "project" && (
                <>
                  <label>
                    {t("projectSummaryLabel")}
                    <textarea
                      rows={3}
                      value={newSummary}
                      onChange={(e) => setNewSummary(e.target.value)}
                      maxLength={4000}
                      placeholder={t("projectSummaryPlaceholder")}
                    />
                  </label>
                  <label>
                    {t("projectLinkLabel")}
                    <input
                      type="url"
                      value={newExternalUrl}
                      onChange={(e) => setNewExternalUrl(e.target.value)}
                      placeholder="https://..."
                    />
                  </label>
                  <div className="space-y-2">
                    <div className="text-sm font-semibold">
                      {t("projectFileLabel")}
                    </div>
                    <div className="row flow">
                      <label className="btn compact pale cursor-pointer">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {uploadingFile
                          ? t("uploadingFile")
                          : t("uploadFileButton")}
                        <input
                          type="file"
                          onChange={handleProjectFileUpload}
                          className="hidden"
                        />
                      </label>
                      {newFileName && (
                        <>
                          <small>{newFileName}</small>
                          <button
                            type="button"
                            className="text-link text-xs"
                            onClick={() => {
                              setNewFileUrl("");
                              setNewFileName("");
                            }}
                          >
                            {t("removeFileButton")}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                className="btn compact"
                disabled={
                  busy ||
                  uploadingFile ||
                  (addTab === "submission" &&
                    portfolio.sources.submissions.length === 0) ||
                  (addTab === "teachback" &&
                    portfolio.sources.teachBacks.length === 0) ||
                  (addTab === "certificate" &&
                    portfolio.sources.certificates.length === 0)
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("addItemButton")}
              </button>
            </form>
          </section>

          {/* Portfolio items list */}
          <section className="space-y-4" aria-labelledby="items-heading">
            <div className="section-head">
              <h2 id="items-heading" className="m-0">
                {t("itemsHeading")}
              </h2>
              <small>
                {t("publicItemCount", {
                  publicCount,
                  totalCount: portfolio.items.length,
                })}
              </small>
            </div>

            {portfolio.items.length === 0 ? (
              <div className="panel">
                <p className="m-0">{t("emptyItemsNotice")}</p>
              </div>
            ) : (
              <ol className="list-none space-y-4 p-0 m-0">
                {portfolio.items.map((item, idx) => (
                  <li key={item.id}>
                    <article className="rounded-xl border border-[#d9ded6] bg-[#fffefa] p-5 space-y-4">
                      {/* Item controls bar */}
                      <div className="row between flow border-b border-[#ecefe8] pb-3">
                        <span
                          className={
                            item.isPublic
                              ? "inline-flex items-center gap-1.5 rounded-full bg-[#e0f0e7] px-2.5 py-0.5 text-xs font-semibold text-[#164a43]"
                              : "inline-flex items-center gap-1.5 rounded-full bg-[#eceee8] px-2.5 py-0.5 text-xs font-semibold text-[#506763]"
                          }
                        >
                          {item.isPublic ? (
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {item.isPublic
                            ? t("itemShownBadge")
                            : t("itemPrivateBadge")}
                        </span>

                        <div className="row flow">
                          <button
                            type="button"
                            className="btn compact pale"
                            disabled={busy}
                            onClick={() =>
                              void mutatePortfolio({
                                action: "updateItem",
                                itemId: item.id,
                                isPublic: !item.isPublic,
                              })
                            }
                          >
                            {item.isPublic ? (
                              <>
                                <EyeOff
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {t("hideItemButton")}
                              </>
                            ) : (
                              <>
                                <Eye
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {t("showItemButton")}
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            className="btn compact pale"
                            disabled={busy || idx === 0}
                            aria-label={`${t("moveUpButton")}: ${item.title}`}
                            onClick={() =>
                              void mutatePortfolio({
                                action: "moveItem",
                                itemId: item.id,
                                direction: "up",
                              })
                            }
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            className="btn compact pale"
                            disabled={busy || idx === portfolio.items.length - 1}
                            aria-label={`${t("moveDownButton")}: ${item.title}`}
                            onClick={() =>
                              void mutatePortfolio({
                                action: "moveItem",
                                itemId: item.id,
                                direction: "down",
                              })
                            }
                          >
                            <ArrowDown
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </button>

                          <button
                            type="button"
                            className="btn compact pale"
                            disabled={busy}
                            onClick={() =>
                              editingItemId === item.id
                                ? setEditingItemId(null)
                                : startEditing(item)
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("editItemButton")}
                          </button>

                          <button
                            type="button"
                            className="text-link text-xs"
                            disabled={busy}
                            aria-label={`${t("removeItemButton")}: ${item.title}`}
                            onClick={() => {
                              if (confirm(t("removeItemConfirm"))) {
                                void mutatePortfolio(
                                  { action: "removeItem", itemId: item.id },
                                  "Item removed from portfolio.",
                                );
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {t("removeItemButton")}
                          </button>
                        </div>
                      </div>

                      {editingItemId === item.id ? (
                        <form
                          onSubmit={(e) => void handleSaveEdit(item, e)}
                          className="fields space-y-3"
                        >
                          <label>
                            {t("itemTitleLabel")}
                            <input
                              required
                              maxLength={160}
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                            />
                          </label>
                          <label>
                            {t("itemNoteLabel")}
                            <textarea
                              rows={3}
                              maxLength={2000}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                            />
                          </label>
                          {item.kind === "project" && (
                            <>
                              <label>
                                {t("projectSummaryLabel")}
                                <textarea
                                  rows={3}
                                  maxLength={4000}
                                  value={editSummary}
                                  onChange={(e) =>
                                    setEditSummary(e.target.value)
                                  }
                                />
                              </label>
                              <label>
                                {t("projectLinkLabel")}
                                <input
                                  type="url"
                                  value={editExternalUrl}
                                  onChange={(e) =>
                                    setEditExternalUrl(e.target.value)
                                  }
                                />
                              </label>
                            </>
                          )}
                          <div className="row flow">
                            <button
                              type="submit"
                              className="btn compact"
                              disabled={busy}
                            >
                              {t("saveItemButton")}
                            </button>
                            <button
                              type="button"
                              className="btn compact pale"
                              onClick={() => setEditingItemId(null)}
                            >
                              {t("cancelButton")}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <PortfolioItemCardContent
                          item={item}
                          t={t}
                          languageTag={lang}
                        />
                      )}
                    </article>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </section>

        {/* Sidebar: Profile + Privacy & Sharing */}
        <aside className="space-y-4">
          <section className="panel space-y-3" aria-labelledby="profile-heading">
            <h2 id="profile-heading" className="m-0 text-2xl">
              {t("displayNameLabel")}
            </h2>
            <form onSubmit={handleSaveProfile} className="fields space-y-3">
              <label>
                {t("displayNameLabel")}
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={!portfolio.canChooseDisplayName}
                  required
                  maxLength={80}
                />
              </label>
              <small>
                {portfolio.canChooseDisplayName
                  ? t("displayNameHint")
                  : t("displayNameManagedNotice")}
              </small>
              <label>
                {t("bioLabel")}
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={400}
                  placeholder={t("bioPlaceholder")}
                />
              </label>
              <button type="submit" className="btn compact" disabled={busy}>
                {t("saveProfileButton")}
              </button>
            </form>
          </section>

          <section className="panel space-y-4" aria-labelledby="sharing-heading">
            <div className="row between flow">
              <h2 id="sharing-heading" className="m-0 text-2xl">
                {t("sharingHeading")}
              </h2>
            </div>

            <div className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3 text-sm font-semibold text-[#164a43] row">
              {portfolio.effectivelyPublic ? (
                <Globe className="h-4 w-4" aria-hidden="true" />
              ) : portfolio.shareInUniversity ? (
                <Users className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{statusText}</span>
            </div>

            {/* Inside university sharing */}
            <div className="space-y-1 border-t border-[#d9ded6] pt-3">
              <label className="row items-start text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={portfolio.shareInUniversity}
                  disabled={busy}
                  onChange={(e) =>
                    void mutatePortfolio({
                      action: "updateSettings",
                      shareInUniversity: e.target.checked,
                    })
                  }
                />
                <span>{t("shareInUniversityLabel")}</span>
              </label>
              <small className="block">{t("shareInUniversityHint")}</small>
            </div>

            {/* Public link section */}
            <div className="space-y-3 border-t border-[#d9ded6] pt-3">
              <div className="text-sm font-semibold">{t("publicLinkLabel")}</div>

              {portfolio.isUniversityManagedStudent &&
              !portfolio.universityAllowsPublicPortfolios ? (
                <div
                  className="rounded-lg border border-[#e3d4c2] bg-[#faf5ec] p-3 text-xs text-[#6a441a] space-y-1"
                  role="status"
                >
                  <div className="row font-semibold">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    <span>{t("statusHiddenByUniversity")}</span>
                  </div>
                  <p className="m-0 text-xs text-[#6a441a]">
                    {t("studentPublicBlockedNotice")}
                  </p>
                </div>
              ) : (
                <>
                  {portfolio.isUniversityManagedStudent && (
                    <small className="block">
                      {t("studentPublicAllowedNotice")}
                    </small>
                  )}

                  {portfolio.effectivelyPublic && portfolio.sharePath ? (
                    <div className="space-y-2">
                      <div className="rounded border border-[#d9ded6] bg-[#faf9f4] p-2 font-mono text-xs break-all">
                        {fullShareUrl}
                      </div>
                      <div className="row flow">
                        <button
                          type="button"
                          className="btn compact"
                          onClick={() => void handleCopyShareLink()}
                        >
                          {copied ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {t("copyLinkButton")}
                        </button>
                        <Link
                          href={portfolio.sharePath}
                          className="btn compact pale"
                        >
                          <ExternalLink
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {t("viewPublicPageLink")}
                        </Link>
                      </div>
                      <div className="row flow pt-1">
                        <button
                          type="button"
                          className="btn compact pale"
                          disabled={busy}
                          onClick={() =>
                            void mutatePortfolio(
                              {
                                action: "updateSettings",
                                regenerateLink: true,
                              },
                              "Created a new portfolio link. The old link no longer works.",
                            )
                          }
                        >
                          <RefreshCw
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {t("newLinkButton")}
                        </button>
                        <button
                          type="button"
                          className="text-link text-xs"
                          disabled={busy}
                          onClick={() =>
                            void mutatePortfolio(
                              {
                                action: "updateSettings",
                                revokeLink: true,
                              },
                              "Public link turned off and revoked.",
                            )
                          }
                        >
                          {t("revokeLinkButton")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn compact"
                      disabled={busy}
                      onClick={() =>
                        void mutatePortfolio(
                          { action: "updateSettings", isPublic: true },
                          "Public portfolio link turned on.",
                        )
                      }
                    >
                      <Globe className="h-4 w-4" aria-hidden="true" />
                      {t("makePublicButton")}
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Search-engine listing */}
            <div className="space-y-1 border-t border-[#d9ded6] pt-3">
              {portfolio.canEnableSearchIndexing ? (
                <>
                  <label className="row items-start text-sm font-semibold">
                    <input
                      type="checkbox"
                      checked={portfolio.allowSearchIndexing}
                      disabled={busy}
                      onChange={(e) =>
                        void mutatePortfolio({
                          action: "updateSettings",
                          allowSearchIndexing: e.target.checked,
                        })
                      }
                    />
                    <span>{t("searchIndexingLabel")}</span>
                  </label>
                  <small className="block">
                    {portfolio.allowSearchIndexing
                      ? t("searchIndexingOnHint")
                      : t("searchIndexingOffHint")}
                  </small>
                </>
              ) : (
                <small className="block">{t("studentNoSearchNotice")}</small>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
