import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import {
  attachMediaVariantsToUniversityView,
  getUploadDir,
  saveTranscriptVariant,
} from "@/lib/mediaProcessing";
import { syncCourseTtsAudioStaleness } from "@/lib/tts/service";
import { changeUniversity, CourseError, universityView } from "@/lib/universities";
import { extractUploadFilename, validateCourseAudioUrl } from "@/lib/uploads";
import { canPublishUniversity, isApprovedCreator } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string; itemId: string }> },
) {
  const { id, courseId, itemId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
      requiredScope: "read",
    },
    (ctx) => {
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
      const item = view?.courses
        .find((c) => c.id === courseId)
        ?.items.find((i) => i.id === itemId);
      if (!item) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course item not found.");
      }
      return { status: 200, body: { item } };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string; itemId: string }> },
) {
  const { id, courseId, itemId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const course = uni.courses.find((c) => c.id === courseId);
      const existing = course?.items.find((i) => i.id === itemId);
      if (!course || !existing) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course item not found.");
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);

      const isTranscriptOnly =
        "transcript" in data &&
        Object.keys(data).every(
          (k) => k === "transcript" || k === "moveDirection",
        );

      if (isTranscriptOnly) {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "setItemTranscript",
            courseId,
            itemId,
            transcript: data.transcript,
          },
          { ownerApproved, actorApproved },
        );
      } else {
        const mergedItem: Record<string, unknown> = {
          type: data.type ?? existing.type,
          title: data.title ?? existing.title,
          notes: data.notes !== undefined ? data.notes : existing.notes,
          url: data.url !== undefined ? data.url : existing.url,
          fileUrl: data.fileUrl !== undefined ? data.fileUrl : existing.fileUrl,
          fileName:
            data.fileName !== undefined ? data.fileName : existing.fileName,
          fileSize:
            data.fileSize !== undefined ? data.fileSize : existing.fileSize,
          mimeType:
            data.mimeType !== undefined ? data.mimeType : existing.mimeType,
          ...(data.transcript !== undefined
            ? { transcript: data.transcript }
            : {}),
          ...(data.teacherAudio !== undefined
            ? { teacherAudio: data.teacherAudio }
            : {}),
          ...(data.teachBackTask !== undefined
            ? { teachBackTask: data.teachBackTask }
            : {}),
          ...(data.startsAt !== undefined ? { startsAt: data.startsAt } : {}),
          ...(data.endsAt !== undefined ? { endsAt: data.endsAt } : {}),
          ...(data.allowPreview !== undefined
            ? { allowPreview: data.allowPreview }
            : {}),
        };

        const ta = mergedItem.teacherAudio;
        if (ta && typeof ta === "object" && !Array.isArray(ta)) {
          const audioUrl = (ta as Record<string, unknown>).fileUrl;
          if (typeof audioUrl === "string" && audioUrl.trim()) {
            const check = validateCourseAudioUrl(
              ctx.db,
              uni.id,
              courseId,
              audioUrl,
            );
            if (!check.ok) {
              throw new CourseError(check.error, check.status);
            }
          }
        }

        changeUniversity(
          uni,
          ctx.user.email,
          { action: "updateItem", courseId, itemId, item: mergedItem },
          { ownerApproved, actorApproved },
        );
      }

      if (data.moveDirection === "up" || data.moveDirection === "down") {
        changeUniversity(
          uni,
          ctx.user.email,
          {
            action: "moveItem",
            courseId,
            itemId,
            direction: data.moveDirection,
          },
          { ownerApproved, actorApproved },
        );
      }

      syncCourseTtsAudioStaleness(ctx.db, uni.id, courseId);
      const originalName = extractUploadFilename(existing.fileUrl);
      if (
        "transcript" in data &&
        originalName &&
        ctx.db.uploads?.[originalName]
      ) {
        saveTranscriptVariant(
          ctx.db,
          getUploadDir(),
          originalName,
          existing.transcript ?? "",
        );
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "item",
        targetId: itemId,
        summary: `Updated item "${existing.title}"`,
      });

      const view = attachMediaVariantsToUniversityView(
        universityView(uni, ctx.user.email, ownerApproved),
        ctx.db,
      );
      const itemView = view?.courses
        .find((c) => c.id === courseId)
        ?.items.find((i) => i.id === itemId);

      return { status: 200, body: { item: itemView ?? existing } };
    },
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string; itemId: string }> },
) {
  const { id, courseId, itemId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
      requiredScope: "content:write",
    },
    (ctx) => {
      ctx.assertBuildCanDelete(itemId, "lesson item");
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);

      changeUniversity(
        uni,
        ctx.user.email,
        { action: "removeItem", courseId, itemId },
        { ownerApproved, actorApproved },
      );

      syncCourseTtsAudioStaleness(ctx.db, uni.id, courseId);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "item",
        targetId: itemId,
        summary: `Deleted item ${itemId}`,
      });

      return { status: 200, body: { deleted: true, itemId } };
    },
  );
}
