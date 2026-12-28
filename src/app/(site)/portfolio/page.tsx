import Link from "next/link";
import { PortfolioHub } from "@/components/PortfolioHub";
import { createPortfolioTranslator } from "@/lib/portfolioI18n";
import { getLearnerPortfolioView } from "@/lib/portfolios";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export default async function PortfolioPage() {
  const user = await getSessionUser();
  if (user.isGuest) {
    const { t } = createPortfolioTranslator("en");
    return (
      <section className="panel space-y-3">
        <h1>{t("pageHeading")}</h1>
        <p>{t("signInPrompt")}</p>
        <Link href="/signin?next=/portfolio" className="btn">
          {t("signInButton")}
        </Link>
      </section>
    );
  }

  const db = readDb();
  const initialPortfolio = getLearnerPortfolioView(db, user.email);

  return (
    <PortfolioHub
      initialPortfolio={initialPortfolio}
      userEmail={user.email}
      preferredLanguage={user.preferredLanguage}
    />
  );
}
