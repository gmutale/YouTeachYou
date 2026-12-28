import { NextResponse } from "next/server";
import { createServerV1Transport } from "@/app/api/ai/_v1Transport";
import { BuildManagerError, executeApprovedBuild } from "@/lib/ai/buildManager";
import { getAiBuildLimits, isAiProviderConfigured } from "@/lib/ai/config";
import { getAiAdapter } from "@/lib/ai/registry";
import { getSessionUser } from "@/lib/session";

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
  const wantsStream = (req.headers.get("accept") ?? "").includes(
    "text/event-stream",
  );
  const adapter = getAiAdapter();
  const apiTransport = createServerV1Transport();
  const limits = getAiBuildLimits();

  if (!wantsStream) {
    try {
      const build = await executeApprovedBuild({
        buildId: id,
        userEmail: user.email,
        adapter,
        apiTransport,
        limits,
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
        { error: err instanceof Error ? err.message : "Build execution failed." },
        { status: 500 },
      );
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, payload: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`,
            ),
          );
        } catch {
          // Client disconnected
        }
      };

      try {
        const finalBuild = await executeApprovedBuild({
          buildId: id,
          userEmail: user.email,
          adapter,
          apiTransport,
          limits,
          onProgress: (build) => {
            send("progress", { build });
          },
        });
        send("done", { build: finalBuild });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Build execution failed.";
        const code =
          err instanceof BuildManagerError ? err.code : "BUILD_EXECUTION_ERROR";
        send("error", { error: message, code });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
