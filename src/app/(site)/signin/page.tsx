import { demoEnabled, isGoogleOAuthConfigured } from "@/auth";
import { SignInClient } from "@/components/SignInClient";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const destination =
    typeof next === "string" &&
    /^\/university\?(new=1|id=[a-zA-Z0-9-]+(&course=[a-zA-Z0-9-]+)?)$/.test(
      next,
    )
      ? next
      : "/";
  return (
    <SignInClient
      demoEnabled={demoEnabled}
      googleEnabled={isGoogleOAuthConfigured}
      destination={destination}
    />
  );
}
