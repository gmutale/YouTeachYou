import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { parseAllowPreview, resolveUpdatedSchedule } from "@/lib/schedule";
import type { StreamMode } from "@/lib/types";
import { isApprovedCreator, viewStream } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/streams/{id}", requiredScope: "read" },
    (ctx) => {
      const stream = ctx.db.streams.find((s) => s.id === id);
      if (!stream) {
        throw new ApiHttpError(404, "NOT_FOUND", "Lecture stream not found.");
      }
      const view = viewStream(ctx.db, stream, ctx.user.email);
      if (!view) {
        throw new ApiHttpError(404, "NOT_FOUND", "Lecture stream not found.");
      }
      return { status: 200, body: { stream: view } };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/streams/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const data = body ?? {};
      const stream = ctx.db.streams.find((s) => s.id === id);
      if (!stream) {
        throw new ApiHttpError(404, "NOT_FOUND", "Lecture stream not found.");
      }
      if (stream.ownerEmail !== ctx.user.email && !ctx.user.isAdmin) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only the stream owner or a site admin can edit this lecture stream.",
        );
      }

      if (data.visibility === "public" && stream.visibility !== "public") {
        ctx.requireScope("publish", "publish a lecture stream");
      }

      if (data.startsAt !== undefined || data.endsAt !== undefined) {
        const schedule = resolveUpdatedSchedule(stream, data);
        stream.startsAt = schedule.startsAt;
        stream.endsAt = schedule.endsAt;
      }
      if (data.allowPreview !== undefined) {
        stream.allowPreview = parseAllowPreview(data.allowPreview)
          ? true
          : undefined;
      }
      if (typeof data.title === "string" && data.title.trim()) {
        stream.title = data.title.trim();
      }
      if (typeof data.description === "string") {
        stream.description = data.description.trim();
      }
      if (
        data.mode === "live-impromptu" ||
        data.mode === "scheduled" ||
        data.mode === "recorded"
      ) {
        stream.mode = data.mode as StreamMode;
      }
      if (typeof data.scheduledFor === "string") {
        stream.scheduledFor = data.scheduledFor.trim() || undefined;
      }
      if (data.visibility === "private" || data.visibility === "public") {
        if (
          data.visibility === "public" &&
          !isApprovedCreator(ctx.db, ctx.user.email)
        ) {
          throw new ApiHttpError(
            403,
            "CREATOR_NOT_APPROVED",
            "Your account is pending administrator vetting. You must be approved before publishing lectures publicly.",
          );
        }
        stream.visibility = data.visibility;
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "stream",
        targetId: stream.id,
        summary: `Updated lecture stream "${stream.title}"`,
      });

      return { status: 200, body: { stream } };
    },
  );
}
