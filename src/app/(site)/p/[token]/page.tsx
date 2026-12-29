import type { Metadata } from "next";
import Link from "next/link";
import { PublicPortfolioView } from "@/components/PublicPortfolioView";
import { getPublicUserCreditBalanceCents } from "@/lib/credits";
import { createPortfolioTranslator } from "@/lib/portfolioI18n";
import { lookupPublicPortfolioByToken } from "@/lib/portfolios";
import { getPortfolioRobotsMetadata } from "@/lib/portfoliosShared";
import { readDb } from "@/lib/store";

type PageProps = {
  params: Promise<{ token: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { token } = await params;
  const db = readDb();
  const res = lookupPublicPortfolioByToken(db, {
    token: decodeURIComponent(token),
    skipRateLimit: true,
  });

  if (res.status !== "ok") {
    const robots = getPortfolioRobotsMetadata(null);
    return {
      title: "Portfolio unavailable — You Teach You",
      robots: {
        index: robots.index,
        follow: robots.follow,
        nocache: robots.nocache,
        googleBot: robots.googleBot,
      },
    };
  }

  const robots = getPortfolioRobotsMetadata(res.portfolio);
  return {
    title: `${res.portfolio.displayName} — Learner Portfolio — You Teach You`,
    description:
      res.portfolio.bio ||
      `Selected projects, teach-backs, and certificates by ${res.portfolio.displayName}.`,
    robots: {
      index: robots.index,
      follow: robots.follow,
      nocache: robots.nocache,
      googleBot: robots.googleBot,
    },
  };
}

export default async function PublicPortfolioPage({ params }: PageProps) {
  const { token } = await params;
  const decoded = decodeURIComponent(token);
  const db = readDb();
  const res = lookupPublicPortfolioByToken(db, {
    token: decoded,
    skipRateLimit: true,
  });

  if (res.status !== "ok") {
    const { t } = createPortfolioTranslator("en");
    return (
      <section className="panel space-y-3" role="status">
        <h1>{t("publicPageUnavailable")}</h1>
        <p>{t("publicPageUnavailableDetail")}</p>
        <Link href="/" className="btn compact pale">
          You Teach You
        </Link>
      </section>
    );
  }

  const rawPortfolio = Object.values(db.portfolios ?? {}).find(
    (p) => p.shareToken === decoded,
  );
  const ownerCreditBalanceCents = rawPortfolio
    ? getPublicUserCreditBalanceCents(db, rawPortfolio.ownerEmail)
    : null;

  return (
    <PublicPortfolioView
      portfolio={res.portfolio}
      publicToken={decoded}
      ownerCreditBalanceCents={ownerCreditBalanceCents}
    />
  );
}
