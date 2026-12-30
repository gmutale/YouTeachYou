"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Award,
  BookOpen,
  Coins,
  Download,
  ExternalLink,
  FileText,
  FolderKanban,
  Languages,
  Paperclip,
  ShieldCheck,
} from "lucide-react";
import { formatCreditsLabel } from "@/lib/creditsShared";
import {
  createPortfolioTranslator,
  SUPPORTED_PORTFOLIO_UI_LANGUAGES,
} from "@/lib/portfolioI18n";
import { downloadPortfolioPdfInBrowser } from "@/lib/portfolioPdf";
import {
  isPortfolioImageMime,
  type PublicPortfolioItem,
  type PublicPortfolioView as PublicPortfolioData,
} from "@/lib/portfoliosShared";
import { MarkdownContent } from "./MarkdownContent";
import { ReadAloudBlock } from "./ReadAloud";

function formatShortDate(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

export function PortfolioItemCardContent({
  item,
  t,
  languageTag,
}: {
  item: PublicPortfolioItem;
  t: ReturnType<typeof createPortfolioTranslator>["t"];
  languageTag: string;
}) {
  const kindMeta =
    item.kind === "project"
      ? { label: t("kindProject"), Icon: FolderKanban }
      : item.kind === "submission"
        ? { label: t("kindSubmission"), Icon: FileText }
        : item.kind === "teachback"
          ? { label: t("kindTeachBack"), Icon: BookOpen }
          : { label: t("kindCertificate"), Icon: Award };

  const KindIcon = kindMeta.Icon;

  const listenParts = [
    item.title,
    item.note,
    item.projectSummary,
    item.answerText,
    item.teachBackBody,
    item.teachBackAudioTranscript,
    item.certificateSummary,
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="row between flow">
        <div className="row flow">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e3ece5] px-2.5 py-0.5 text-xs font-semibold text-[#164a43]">
            <KindIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {kindMeta.label}
          </span>
          {(item.universityName || item.courseTitle) && (
            <small>
              {[item.universityName, item.courseTitle]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
        </div>
        {listenParts.length > 0 && (
          <ReadAloudBlock
            text={listenParts.join(". ")}
            contentType="lesson"
            languageTag={item.teachBackLanguage || item.certificateLanguage || languageTag}
            label={t("listenItem")}
            renderText={false}
            compact
          />
        )}
      </div>

      <h3 className="m-0 text-xl">{item.title}</h3>

      {item.note && (
        <MarkdownContent
          text={item.note}
          className="text-sm text-[#172f31]"
        />
      )}

      {item.kind === "project" && (
        <div className="space-y-2">
          {item.projectSummary && (
            <MarkdownContent
              text={item.projectSummary}
              className="text-sm text-[#39504d]"
            />
          )}
          {item.fileUrl && (
            <div className="space-y-2">
              {isPortfolioImageMime(item.mimeType) ? (
                <figure className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.fileUrl}
                    alt={item.fileName || item.title}
                    className="max-h-72 max-w-full rounded-lg border border-[#d9ded6] object-contain"
                  />
                  {item.fileName && (
                    <figcaption className="text-xs text-[#506763]">
                      {item.fileName}
                    </figcaption>
                  )}
                </figure>
              ) : (
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn compact pale"
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.fileName || t("openAttachment")}
                </a>
              )}
            </div>
          )}
          {item.externalUrl && (
            <div>
              <a
                href={item.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link text-sm"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {item.externalUrl}
              </a>
            </div>
          )}
        </div>
      )}

      {item.kind === "submission" && (
        <div className="space-y-2">
          {item.itemTitle && (
            <small className="block">{item.itemTitle}</small>
          )}
          {item.answerText && (
            <MarkdownContent
              text={item.answerText}
              className="text-sm text-[#39504d]"
            />
          )}
          {item.fileUrl && (
            <div className="space-y-2">
              {isPortfolioImageMime(item.mimeType) ? (
                <figure className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.fileUrl}
                    alt={item.fileName || item.title}
                    className="max-h-72 max-w-full rounded-lg border border-[#d9ded6] object-contain"
                  />
                  {item.fileName && (
                    <figcaption className="text-xs text-[#506763]">
                      {item.fileName}
                    </figcaption>
                  )}
                </figure>
              ) : (
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn compact pale"
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.fileName || t("openAttachment")}
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {item.kind === "teachback" && (
        <div className="space-y-3">
          {item.teachBackBody && (
            <MarkdownContent
              text={item.teachBackBody}
              className="text-sm text-[#39504d]"
            />
          )}
          {item.teachBackPhotos && item.teachBackPhotos.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {item.teachBackPhotos.map((photo, idx) => (
                <figure key={`${photo.fileUrl}-${idx}`} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.fileUrl}
                    alt={photo.altText || photo.fileName || item.title}
                    className="max-h-64 w-full rounded-lg border border-[#d9ded6] object-cover"
                  />
                  {photo.altText && (
                    <figcaption className="text-xs text-[#506763]">
                      {photo.altText}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          )}
          {item.teachBackAudio && (
            <div className="space-y-2 rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-3">
              <audio
                controls
                preload="none"
                src={item.teachBackAudio.fileUrl}
                className="w-full"
              >
                {item.teachBackAudio.fileName || "Teach-back audio"}
              </audio>
              {item.teachBackAudioTranscript && (
                <p className="m-0 text-xs text-[#39504d]">
                  {item.teachBackAudioTranscript}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {item.kind === "certificate" && (
        <div
          className="space-y-2 rounded-lg border-2 bg-[#faf9f4] p-4"
          style={{
            borderColor: item.universityBrandPrimary || "#164a43",
          }}
        >
          <div className="row between flow">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#164a43]">
              {item.universityName}
            </div>
            {item.completionDate && (
              <small>
                {t("completionDateLabel")}: {formatShortDate(item.completionDate)}
              </small>
            )}
          </div>
          {item.certificateSummary && (
            <p className="m-0 text-sm text-[#172f31]">
              {item.certificateSummary}
            </p>
          )}
          {item.certificateWithdrawn && (
            <span className="inline-block rounded bg-[#f9e1dc] px-2 py-0.5 text-xs font-semibold text-[#8A1F11]">
              {t("withdrawnCertificateBadge")}
            </span>
          )}
          {item.certificateId && (
            <div className="row between flow pt-2 border-t border-[#d9ded6]">
              <div className="text-xs">
                <span className="text-[#506763]">{t("certificateIdLabel")}: </span>
                <code className="font-mono font-semibold text-[#164a43]">
                  {item.certificateId}
                </code>
              </div>
              {item.verifyPath && (
                <Link
                  href={item.verifyPath}
                  className="btn compact pale"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("verifyCertificateLink")}
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PublicPortfolioView({
  portfolio,
  initialLanguage = "en",
  publicToken,
  ownerCreditBalanceCents,
}: {
  portfolio: PublicPortfolioData;
  initialLanguage?: string;
  publicToken?: string;
  ownerCreditBalanceCents?: number | null;
}) {
  const [lang, setLang] = useState(initialLanguage);
  const { t } = createPortfolioTranslator(lang);

  return (
    <div className="space-y-6">
      <section className="panel space-y-3">
        <div className="row between flow">
          <div className="kicker">
            <FolderKanban className="h-4 w-4" aria-hidden="true" />
            {t("publicPageHeading")}
          </div>
          <div className="row flow">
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
            <button
              type="button"
              className="btn compact pale"
              onClick={() =>
                downloadPortfolioPdfInBrowser({
                  displayName: portfolio.displayName,
                  bio: portfolio.bio,
                  items: portfolio.items,
                })
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t("downloadPublicPdf")}
            </button>
            {publicToken && (
              <a
                href={`/api/portfolio/public/${encodeURIComponent(publicToken)}/pdf`}
                className="sr-only"
              >
                {t("downloadPublicPdf")}
              </a>
            )}
          </div>
        </div>

        <h1 className="m-0">{portfolio.displayName}</h1>
        {typeof ownerCreditBalanceCents === "number" && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#c6d6cd] bg-[#edf5f0] px-3 py-1 text-xs font-semibold text-[#164a43]">
            <Coins className="h-3.5 w-3.5" aria-hidden="true" />
            {formatCreditsLabel(ownerCreditBalanceCents)}
          </div>
        )}
        {portfolio.bio && (
          <p className="m-0 max-w-2xl text-base text-[#39504d]">
            {portfolio.bio}
          </p>
        )}
      </section>

      {portfolio.items.length === 0 ? (
        <section className="panel">
          <p className="m-0">{t("publicPageEmpty")}</p>
        </section>
      ) : (
        <ol className="list-none space-y-4 p-0 m-0" aria-label={t("itemsHeading")}>
          {portfolio.items.map((item) => (
            <li key={item.id}>
              <article className="rounded-xl border border-[#d9ded6] bg-[#fffefa] p-5 shadow-xs">
                <PortfolioItemCardContent
                  item={item}
                  t={t}
                  languageTag={lang}
                />
              </article>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
