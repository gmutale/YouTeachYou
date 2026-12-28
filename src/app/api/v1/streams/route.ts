import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { parseAllowPreview, parseScheduleWindow } from "@/lib/schedule";
import type { LectureStream, StreamMode } from "@/lib/types";
import { viewStream } from "@/lib/vetting";

export const dynamic = "force-dynamic";

const VALID_MODES: readonly StreamMode[] = [
  "live-impromptu",
  "scheduled",
  "recorded",
];

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/streams", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const { searchParams } = new URL(req.url);
      const mode = searchParams.get("mode")?.trim();
      const discipline = searchParams.get("discipline")?.trim();
      const q = searchParams.get("q")?.trim().toLowerCase();
      const mineOnly = searchParams.get("mine") === "true";

      let streams = ctx.db.streams
        .map((s) => viewStream(ctx.db, s, ctx.user.email))
        .filter((s) => s !== null);

      if (mineOnly) {
        streams = streams.filter((s) => s.ownerEmail === ctx.user.email);
      }
      if (mode && mode !== "all") {
        streams = streams.filter((s) => s.mode === mode);
      }
      if (discipline && discipline !== "all") {
        streams = streams.filter((s) => s.discipline === discipline);
      }
      if (q) {
        streams = streams.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.authorName.toLowerCase().includes(q) ||
            s.topic.toLowerCase().includes(q) ||
            s.discipline.toLowerCase().includes(q),
        );
      }

      return {
        status: 200,
        body: paginate(streams, pagination),
      };
    },
  );
}

export async function POST(req: Request) {
  return handleApiV1(
    req,
    {
      route: "/api/v1/streams",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const title = typeof data.title === "string" ? data.title.trim() : "";
      const discipline =
        typeof data.discipline === "string" ? data.discipline.trim() : "";
      if (!title || !discipline) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "title and discipline are required.",
        );
      }

      if (data.visibility !== undefined && data.visibility !== "private") {
        if (!ctx.hasScope("publish")) {
          throw new ApiHttpError(
            403,
            "INSUFFICIENT_SCOPE",
            'This token does not have the "publish" scope. Lecture streams created through the API always start private.',
            { requiredScope: "publish" },
          );
        }
        throw new ApiHttpError(
          400,
          "DRAFT_REQUIRED",
          "Lecture streams created through the API always start private. Publish them afterwards with PATCH /api/v1/streams/{id}.",
        );
      }

      const mode: StreamMode =
        typeof data.mode === "string" &&
        (VALID_MODES as readonly string[]).includes(data.mode)
          ? (data.mode as StreamMode)
          : "live-impromptu";

      const schedule = parseScheduleWindow(data.startsAt, data.endsAt);
      const durationMinutes =
        typeof data.durationMinutes === "number" &&
        Number.isFinite(data.durationMinutes) &&
        data.durationMinutes > 0
          ? Math.min(600, Math.round(data.durationMinutes))
          : 45;

      const syllabusPoints = Array.isArray(data.syllabusPoints)
        ? data.syllabusPoints
            .map((p) => (typeof p === "string" ? p.trim() : ""))
            .filter(Boolean)
        : [];

      // Everything created through the API starts private, including live lecture streams.
      const stream: LectureStream = {
        id: `str-${Math.random().toString(36).slice(2, 9)}`,
        title,
        ownerEmail: ctx.user.email,
        visibility: "private",
        authorId: `auth-${ctx.user.email.replace(/[^a-z0-9]/g, "").slice(0, 10)}`,
        authorName: ctx.user.name,
        authorHandle: `@${ctx.user.email.split("@")[0]}`,
        topic:
          typeof data.topic === "string" && data.topic.trim()
            ? data.topic.trim()
            : discipline,
        discipline,
        mode,
        scheduledFor:
          mode === "scheduled"
            ? (typeof data.scheduledFor === "string" && data.scheduledFor.trim()) ||
              "Soon"
            : undefined,
        startsAt: schedule.startsAt,
        endsAt: schedule.endsAt,
        ...(parseAllowPreview(data.allowPreview) ? { allowPreview: true } : {}),
        durationMinutes,
        viewersCount: 0,
        description:
          typeof data.description === "string" && data.description.trim()
            ? data.description.trim()
            : "Community-led lecture stream on You Teach You.",
        syllabusPoints:
          syllabusPoints.length > 0
            ? syllabusPoints
            : ["Open inquiry & live Q&A"],
        streamNotes: [],
        createdAt: new Date().toISOString(),
      };

      ctx.db.streams.unshift(stream);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "stream",
        targetId: stream.id,
        summary: `Created private lecture stream "${stream.title}"`,
      });

      return { status: 201, body: { stream } };
    },
  );
}
