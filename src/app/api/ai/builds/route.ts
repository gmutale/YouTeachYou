import { NextResponse } from "next/server";
import {
  BuildManagerError,
  createPlannedBuild,
  getCreatorBuildQuota,
  listBuildsForUser,
} from "@/lib/ai/buildManager";
import {
  getAiBuildLimits,
  getAiProviderConfig,
  isAiProviderConfigured,
} from "@/lib/ai/config";
import { getAiAdapter } from "@/lib/ai/registry";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { getPassStatus } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || undefined;

  const db = readDb();
  const limits = getAiBuildLimits();
  const quota = getCreatorBuildQuota(db, user.email, limits);
  const builds = listBuildsForUser(db, user.email, universityId);
  const providerConfig = getAiProviderConfig();

  const builderPass = getPassStatus(db, user.email, "builder");
  return NextResponse.json({
    configured: isAiProviderConfigured(),
    builderPaid: builderPass.active,
    builderPassReason: builderPass.reason,
    builderPassExpiresAt: builderPass.expiresAt ?? null,
    provider: providerConfig.provider,
    quota,
    builds,
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  if (!isAiProviderConfigured()) {
    return NextResponse.json(
      {
        error:
          "Prompt-to-build is not configured on this server yet. Set YTY_AI_API_KEY (or YTY_AI_BASE_URL for a self-hosted model) in the server environment.",
        code: "AI_NOT_CONFIGURED",
      },
      { status: 503 },
    );
  }

  let prompt = "";
  let universityId: string | undefined;
  let courseId: string | undefined;
  const files: { name: string; mimeType: string; bytes: Buffer }[] = [];

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "Could not read form data." },
        { status: 400 },
      );
    }
    prompt = typeof form.get("prompt") === "string" ? String(form.get("prompt")) : "";
    const uId = form.get("universityId");
    const cId = form.get("courseId");
    universityId = typeof uId === "string" && uId.trim() ? uId.trim() : undefined;
    courseId = typeof cId === "string" && cId.trim() ? cId.trim() : undefined;

    for (const entry of form.getAll("files")) {
      if (entry instanceof File && entry.size > 0) {
        files.push({
          name: entry.name || "attachment",
          mimeType: entry.type || "",
          bytes: Buffer.from(await entry.arrayBuffer()),
        });
      }
    }
  } else {
    const body = (await req.json().catch(() => null)) as {
      prompt?: string;
      universityId?: string;
      courseId?: string;
    } | null;
    prompt = typeof body?.prompt === "string" ? body.prompt : "";
    universityId =
      typeof body?.universityId === "string" && body.universityId.trim()
        ? body.universityId.trim()
        : undefined;
    courseId =
      typeof body?.courseId === "string" && body.courseId.trim()
        ? body.courseId.trim()
        : undefined;
  }

  try {
    const db = readDb();
    const adapter = getAiAdapter();
    const result = await createPlannedBuild(db, {
      userEmail: user.email,
      userName: user.name,
      prompt,
      preferredLanguage: user.preferredLanguage,
      universityId,
      courseId,
      files,
      adapter,
      limits: getAiBuildLimits(),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof BuildManagerError) {
      return NextResponse.json(
        { error: err.message, code: err.code, details: err.details },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not create build plan." },
      { status: 500 },
    );
  }
}
