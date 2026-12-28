import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import {
  attachMediaVariantsToUniversityView,
  getUploadDir,
  readTranscriptVariantText,
  saveTranscriptVariant,
} from "@/lib/mediaProcessing";
import { changeUniversity, CourseError, universityView } from "@/lib/universities";
import { extractUploadFilename, validateCourseAudioUrl } from "@/lib/uploads";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items",
      requiredScope: "read",
    },
    (ctx) => {
      const pagination = parsePagination(req);
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = attachMediaVariantsToUniversityView(
        universityView(
          uni,
          ctx.user.email,
          canPublishUniversity(ctx.db, uni.ownerEmail),
        ),
        ctx.db,
      );
      const course = view?.courses.find((c) => c.id === courseId);
      if (!course) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }
      return {
        status: 200,
        body: paginate(course.items, pagination),
      };
    },
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const itemPayload =
        data.item && typeof data.item === "object" && !Array.isArray(data.item)
          ? (data.item as Record<string, unknown>)
          : data;

      const ta = itemPayload.teacherAudio;
      if (ta && typeof ta === "object" && !Array.isArray(ta)) {
        const audioUrl = (ta as Record<string, unknown>).fileUrl;
        if (typeof audioUrl === "string" && audioUrl.trim()) {
          const check = validateCourseAudioUrl(ctx.db, uni.id, courseId, audioUrl);
          if (!check.ok) {
            throw new CourseError(check.error, check.status);
          }
        }
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);

      changeUniversity(
        uni,
        ctx.user.email,
        { action: "addItem", courseId, item: itemPayload },
        { ownerApproved, actorApproved },
      );

      const course = uni.courses.find((c) => c.id === courseId);
      const created = course?.items[course.items.length - 1];
      const originalName = extractUploadFilename(created?.fileUrl);
      if (created && originalName && ctx.db.uploads?.[originalName]) {
        const uploadDir = getUploadDir();
        if ("transcript" in itemPayload) {
          saveTranscriptVariant(
            ctx.db,
            uploadDir,
            originalName,
            created.transcript ?? "",
          );
        } else if (!created.transcript) {
          const existingStt = readTranscriptVariantText(
            ctx.db,
            uploadDir,
            originalName,
          );
          if (existingStt) {
            created.transcript = existingStt;
          }
        }
      }

      ctx.recordBuildCreatedId(created?.id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "item",
        targetId: created?.id,
        summary: `Added ${created?.type ?? "item"} "${created?.title ?? ""}"`,
      });

      const view = attachMediaVariantsToUniversityView(
        universityView(uni, ctx.user.email, ownerApproved),
        ctx.db,
      );
      const itemView = view?.courses
        .find((c) => c.id === courseId)
        ?.items.find((i) => i.id === created?.id);

      return {
        status: 201,
        body: { item: itemView ?? created },
      };
    },
  );
}
