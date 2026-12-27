import { isGoogleOAuthConfigured } from "@/auth";
import { SignInClient } from "@/components/SignInClient";

export default function SignInPage() {
  return <SignInClient googleEnabled={isGoogleOAuthConfigured} />;
}
