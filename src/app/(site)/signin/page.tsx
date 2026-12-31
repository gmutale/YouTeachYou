import type { Metadata } from "next";
import { headers } from "next/headers";
import { demoEnabled, isGoogleOAuthConfigured } from "@/auth";
import { SignInClient } from "@/components/SignInClient";
import {
  extractUniversityIdFromNext,
  getBrandedSignInUniversity,
} from "@/lib/brandedSignIn";
import { isEmailSignInEnabled } from "@/lib/emailSignIn";
import { pickPreferredSignInLanguage } from "@/lib/signInI18n";
import { readDb } from "@/lib/store";

function safeDestination(next?: string, universityId?: string): string {
  if (typeof next === "string") {
    if (
      /^\/(university(\?(new=1|id=[a-zA-Z0-9-]+(&course=[a-zA-Z0-9-]+)?))?|account|goals|portfolio|discover|streams|publish|passes(\/guide|\?pass=[a-z]+(&university=[a-zA-Z0-9-]+)?)?|pricing|credits|admin)?$/.test(
        next,
      )
    ) {
      return next || "/";
    }
  }
  if (universityId && /^[a-zA-Z0-9-]+$/.test(universityId)) {
    return `/university?id=${encodeURIComponent(universityId)}`;
  }
  return "/";
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; university?: string; uni?: string }>;
}): Promise<Metadata> {
  const { next, university, uni } = await searchParams;
  const targetUniId =
    university?.trim() || uni?.trim() || extractUniversityIdFromNext(next);
  if (!targetUniId) {
    return { title: "Sign in — You Teach You" };
  }
  const db = readDb();
  const branded = getBrandedSignInUniversity(db, targetUniId);
  if (!branded) {
    return { title: "Sign in — You Teach You" };
  }
  return {
    title: `Sign in to ${branded.name} — You Teach You`,
    ...(branded.iconUrl
      ? { icons: { icon: branded.iconUrl, apple: branded.iconUrl } }
      : {}),
  };
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    lang?: string;
    university?: string;
    uni?: string;
  }>;
}) {
  const { next, lang, university, uni } = await searchParams;
  const reqHeaders = await headers();
  const initialLanguage = pickPreferredSignInLanguage(
    reqHeaders.get("accept-language"),
    lang,
  );
  const emailSignInEnabled = isEmailSignInEnabled();
  const targetUniId =
    university?.trim() || uni?.trim() || extractUniversityIdFromNext(next);
  const db = readDb();
  const brandedUniversity = getBrandedSignInUniversity(db, targetUniId);

  return (
    <SignInClient
      demoEnabled={demoEnabled}
      googleEnabled={isGoogleOAuthConfigured}
      emailSignInEnabled={emailSignInEnabled}
      destination={safeDestination(next, brandedUniversity?.id)}
      initialLanguage={initialLanguage}
      brandedUniversity={brandedUniversity}
    />
  );
}
