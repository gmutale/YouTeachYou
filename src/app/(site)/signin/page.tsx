import { headers } from "next/headers";
import { demoEnabled, isGoogleOAuthConfigured } from "@/auth";
import { SignInClient } from "@/components/SignInClient";
import { isEmailSignInEnabled } from "@/lib/emailSignIn";
import { pickPreferredSignInLanguage } from "@/lib/signInI18n";

function safeDestination(next?: string): string {
  if (typeof next !== "string") return "/";
  if (
    /^\/(university(\?(new=1|id=[a-zA-Z0-9-]+(&course=[a-zA-Z0-9-]+)?))?|account|goals|portfolio|discover|streams|publish|admin)?$/.test(
      next,
    )
  ) {
    return next || "/";
  }
  return "/";
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; lang?: string }>;
}) {
  const { next, lang } = await searchParams;
  const reqHeaders = await headers();
  const initialLanguage = pickPreferredSignInLanguage(
    reqHeaders.get("accept-language"),
    lang,
  );
  const emailSignInEnabled = isEmailSignInEnabled();

  return (
    <SignInClient
      demoEnabled={demoEnabled}
      googleEnabled={isGoogleOAuthConfigured}
      emailSignInEnabled={emailSignInEnabled}
      destination={safeDestination(next)}
      initialLanguage={initialLanguage}
    />
  );
}
