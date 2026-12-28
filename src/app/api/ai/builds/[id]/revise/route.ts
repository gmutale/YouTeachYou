import { NextResponse } from "next/server";
import { BuildManagerError, revisePlannedBuild } from "@/lib/ai/buildManager";
import { getAiBuildLimits, isAiProviderConfigured } from "@/lib/ai/config";
import { getAiAdapter } from "@/lib/ai/registry";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!isAiProviderConfigured()) {
    return NextResponse.json(
      { error: "AI provider is not configured on this server." },
      { status: 503 },
    );
  }
  const { id } = await context.params;
  const body = (await req.json().catch(() => null)) as {
    feedback?: string;
  } | null;

  try {
    const db = readDb();
    const adapter = getAiAdapter();
    const build = await revisePlannedBuild(db, {
      buildId: id,
      userEmail: user.email,
      feedback: typeof body?.feedback === "string" ? body.feedback : "",
      adapter,
      limits: getAiBuildLimits(),
    });
    return NextResponse.json({ build });
  } catch (err) {
    if (err instanceof BuildManagerError) {
      return NextResponse.json(
        { error: err.message, code: err.code, details: err.details },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not revise plan." },
      { status: 500 },
    );
  }
}
