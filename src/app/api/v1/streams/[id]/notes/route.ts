import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { canViewStream, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/streams/{id}/notes",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const text = typeof data.text === "string" ? data.text.trim() : "";
      if (!text) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "Note text is required.",
        );
      }

      const stream = ctx.db.streams.find((s) => s.id === id);
      if (!stream || !canViewStream(ctx.db, stream, ctx.user.email)) {
        throw new ApiHttpError(404, "NOT_FOUND", "Lecture stream not found.");
      }

      if (
        stream.ownerEmail !== ctx.user.email &&
        !isApprovedCreator(ctx.db, ctx.user.email)
      ) {
        throw new ApiHttpError(
          403,
          "CREATOR_NOT_APPROVED",
          "Your account is pending administrator vetting. You can take notes on your own private streams, but must be approved to post notes on others' streams.",
        );
      }

      const note = {
        id: `n-${Math.random().toString(36).slice(2, 8)}`,
        authorName: ctx.user.name,
        timestamp:
          (typeof data.timestamp === "string" && data.timestamp.trim()) ||
          "LIVE",
        text,
      };
      stream.streamNotes.push(note);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "stream",
        targetId: stream.id,
        summary: `Added note to lecture stream "${stream.title}"`,
      });

      return { status: 201, body: { note, stream } };
    },
  );
}
