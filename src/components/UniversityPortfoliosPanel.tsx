"use client";

import { useEffect, useState } from "react";
import { FolderKanban } from "lucide-react";
import { createPortfolioTranslator } from "@/lib/portfolioI18n";
import type { UniversitySharedPortfolioView } from "@/lib/portfoliosShared";
import { PortfolioItemCardContent } from "./PublicPortfolioView";

export function UniversityPortfoliosPanel({
  universityId,
  languageTag,
  guest,
}: {
  universityId: string;
  languageTag?: string;
  guest?: boolean;
}) {
  const { t, language } = createPortfolioTranslator(languageTag);
  const [portfolios, setPortfolios] = useState<UniversitySharedPortfolioView[]>(
    [],
  );
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (guest) return;
    let active = true;
    fetch(`/api/universities/${encodeURIComponent(universityId)}/portfolios`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { portfolios?: UniversitySharedPortfolioView[] } | null) => {
        if (!active) return;
        setPortfolios(data?.portfolios ?? []);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [universityId, guest]);

  if (guest || !loaded) return null;

  return (
    <section
      className="panel mt-6 space-y-3"
      aria-labelledby={`uni-portfolios-${universityId}`}
    >
      <div className="kicker">
        <FolderKanban className="h-4 w-4" aria-hidden="true" />
        {t("universityPortfoliosHeading")}
      </div>
      <h2 id={`uni-portfolios-${universityId}`} className="m-0 text-2xl">
        {t("universityPortfoliosHeading")}
      </h2>
      <p className="m-0 text-sm">{t("universityPortfoliosSubtitle")}</p>

      {portfolios.length === 0 ? (
        <p className="m-0 text-xs">{t("universityPortfoliosEmpty")}</p>
      ) : (
        <div className="space-y-3">
          {portfolios.map((pf) => (
            <details
              key={pf.portfolioId}
              className="rounded-lg border border-[#d9ded6] bg-[#faf9f4] p-4"
            >
              <summary className="font-semibold">
                {pf.displayName} · {pf.items.length}{" "}
                {pf.items.length === 1 ? "item" : "items"}
              </summary>
              <div className="mt-3 space-y-3">
                {pf.bio && (
                  <p className="m-0 text-sm text-[#39504d]">{pf.bio}</p>
                )}
                {pf.items.length === 0 ? (
                  <p className="m-0 text-xs">{t("publicPageEmpty")}</p>
                ) : (
                  <ol className="list-none space-y-3 p-0 m-0">
                    {pf.items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-4"
                      >
                        <PortfolioItemCardContent
                          item={item}
                          t={t}
                          languageTag={language}
                        />
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
