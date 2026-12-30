import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import {
  getTtsProviderConfig,
  isEnhancedTtsConfigured,
} from "@/lib/tts/config";
import { getTtsAdapter } from "@/lib/tts/registry";
import {
  checkEnhancedAudioPass,
  getMonthlyTtsUsage,
} from "@/lib/tts/service";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  const configured = isEnhancedTtsConfigured();
  const cfg = getTtsProviderConfig();

  // Never send ELEVENLABS_API_KEY or any secret to the browser.
  if (!configured) {
    return NextResponse.json(
      {
        configured: false,
        provider: cfg.provider,
        hasPass: false,
        passReason: user.isGuest ? "guest" : user.voicePassReason,
        enhancedEnabled: false,
        supportedLanguages: [],
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const db = readDb();
  const passStatus = checkEnhancedAudioPass(db, user.email);
  let supportedLanguages: string[] = [];
  try {
    const adapter = getTtsAdapter();
    supportedLanguages = adapter.getSupportedLanguages();
  } catch {
    supportedLanguages = [];
  }

  const monthlyUsage = passStatus.active
    ? getMonthlyTtsUsage(db, { userEmail: user.email })
    : undefined;

  return NextResponse.json(
    {
      configured: true,
      provider: cfg.provider,
      hasPass: passStatus.active,
      passReason: passStatus.reason,
      enhancedEnabled: Boolean(passStatus.active && user.readAloudEnhanced),
      supportedLanguages,
      ...(monthlyUsage ? { monthlyUsage } : {}),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
