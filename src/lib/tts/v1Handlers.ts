import { ApiHttpError, handleApiV1 } from "../apiV1.ts";
import { universityView } from "../universities.ts";
import { canPublishUniversity } from "../vetting.ts";
import { isEnhancedTtsConfigured } from "./config.ts";
import {
  checkEnhancedAudioPass,
  generateCourseEnhancedAudio,
  getCourseTtsStatus,
  getLessonTtsStatus,
  getMonthlyTtsUsage,
  resolveOrGenerateLessonAudio,
  syncCourseTtsAudioStaleness,
  verifyLessonReadAccess,
} from "./service.ts";

export async function handleV1CourseAudioGet(
  req: Request,
  id: string,
  courseId: string,
): Promise<Response> {
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/audio",
      requiredScope: "read",
    },
    (ctx) => {
      const passStatus = checkEnhancedAudioPass(ctx.db, ctx.user.email);
      if (!passStatus.active) {
        throw new ApiHttpError(
          403,
          passStatus.reason === "expired"
            ? "TTS_PASS_EXPIRED"
            : "TTS_PASS_REQUIRED",
          passStatus.reason === "expired"
            ? "Your Enhanced Voice Pass has ended. Renew your Enhanced Voice Pass to use enhanced audio."
            : "An active Enhanced Voice Pass is required to access enhanced audio.",
        );
      }

      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      const course = view?.courses.find((c) => c.id === courseId);
      if (
        !view ||
        !course ||
        (!view.editor && !course.study && !ctx.user.isAdmin)
      ) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }

      const language =
        new URL(req.url).searchParams.get("language")?.trim() || "default";
      const marked = syncCourseTtsAudioStaleness(ctx.db, id, courseId);
      if (marked > 0) ctx.markDirty();

      const summary = getCourseTtsStatus(ctx.db, {
        universityId: id,
        courseId,
        languageKey: language,
      });
      if (!summary) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }

      return {
        status: 200,
        body: {
          configured: isEnhancedTtsConfigured(),
          course: summary,
        },
      };
    },
  );
}

export async function handleV1CourseAudioPost(
  req: Request,
  id: string,
  courseId: string,
): Promise<Response> {
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/audio",
      requiredScope: "content:write",
      idempotent: true,
    },
    async (ctx, body) => {
      const data = body ?? {};
      const language =
        typeof data.language === "string" && data.language.trim()
          ? data.language.trim()
          : "default";
      const voiceId =
        typeof data.voiceId === "string" && data.voiceId.trim()
          ? data.voiceId.trim()
          : undefined;
      const estimateOnly = Boolean(data.estimateOnly);

      const result = await generateCourseEnhancedAudio(ctx.db, {
        universityId: id,
        courseId,
        languageKey: language,
        voiceId,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
        estimateOnly,
      });

      ctx.markDirty();

      if (!result.ok) {
        throw new ApiHttpError(result.httpStatus, result.code, result.message, {
          fallbackToDevice: true,
          ...(result.usage ? { usage: result.usage } : {}),
        });
      }

      ctx.setAudit({
        targetType: "course",
        targetId: courseId,
        summary: estimateOnly
          ? `Estimated enhanced audio (${result.summary.estimatedCharsToGenerate} chars) for course ${courseId}`
          : `Generated enhanced audio for course ${courseId} (${result.generatedCount} generated, ${result.cachedCount} cached)`,
      });

      return {
        status: estimateOnly ? 200 : 201,
        body: {
          estimateOnly: result.estimateOnly,
          course: result.summary,
          generatedCount: result.generatedCount,
          cachedCount: result.cachedCount,
          skippedCount: result.skippedCount,
          failedCount: result.failedCount,
          failures: result.failures,
          usage: result.usage,
        },
      };
    },
  );
}

export async function handleV1LessonAudioGet(
  req: Request,
  id: string,
  courseId: string,
  itemId: string,
): Promise<Response> {
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}/audio",
      requiredScope: "read",
    },
    (ctx) => {
      const passStatus = checkEnhancedAudioPass(ctx.db, ctx.user.email);
      if (!passStatus.active) {
        throw new ApiHttpError(
          403,
          passStatus.reason === "expired"
            ? "TTS_PASS_EXPIRED"
            : "TTS_PASS_REQUIRED",
          passStatus.reason === "expired"
            ? "Your Enhanced Voice Pass has ended. Renew your Enhanced Voice Pass to use enhanced audio."
            : "An active Enhanced Voice Pass is required to access enhanced audio.",
        );
      }

      const access = verifyLessonReadAccess(ctx.db, {
        universityId: id,
        courseId,
        itemId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });
      if (!access.ok) {
        throw new ApiHttpError(
          access.status,
          access.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
          access.error,
        );
      }

      const language =
        new URL(req.url).searchParams.get("language")?.trim() || "default";
      const marked = syncCourseTtsAudioStaleness(ctx.db, id, courseId);
      if (marked > 0) ctx.markDirty();

      const status = getLessonTtsStatus(ctx.db, {
        universityId: id,
        courseId,
        itemId,
        languageKey: language,
      });
      if (!status) {
        throw new ApiHttpError(404, "NOT_FOUND", "Lesson not found.");
      }

      return {
        status: 200,
        body: {
          configured: isEnhancedTtsConfigured(),
          lesson: status,
        },
      };
    },
  );
}

export async function handleV1LessonAudioPost(
  req: Request,
  id: string,
  courseId: string,
  itemId: string,
): Promise<Response> {
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}/audio",
      requiredScope: "content:write",
      idempotent: true,
    },
    async (ctx, body) => {
      const data = body ?? {};
      const language =
        typeof data.language === "string" && data.language.trim()
          ? data.language.trim()
          : "default";
      const voiceId =
        typeof data.voiceId === "string" && data.voiceId.trim()
          ? data.voiceId.trim()
          : undefined;
      const estimateOnly = Boolean(data.estimateOnly);
      const regenerate = Boolean(data.regenerate);

      if (estimateOnly) {
        const passStatus = checkEnhancedAudioPass(ctx.db, ctx.user.email);
        if (!passStatus.active) {
          throw new ApiHttpError(
            403,
            passStatus.reason === "expired"
              ? "TTS_PASS_EXPIRED"
              : "TTS_PASS_REQUIRED",
            passStatus.reason === "expired"
              ? "Your pass has ended. Renew your pass to use enhanced audio."
              : "An active pass is required to make enhanced audio.",
          );
        }
        const access = verifyLessonReadAccess(ctx.db, {
          universityId: id,
          courseId,
          itemId,
          viewerEmail: ctx.user.email,
          viewerIsAdmin: ctx.user.isAdmin,
          requireEditor: regenerate,
        });
        if (!access.ok) {
          throw new ApiHttpError(
            access.status,
            access.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
            access.error,
          );
        }
        const marked = syncCourseTtsAudioStaleness(ctx.db, id, courseId);
        if (marked > 0) ctx.markDirty();
        const status = getLessonTtsStatus(ctx.db, {
          universityId: id,
          courseId,
          itemId,
          languageKey: language,
          voiceId,
        });
        if (!status) {
          throw new ApiHttpError(404, "NOT_FOUND", "Lesson not found.");
        }
        const usage = getMonthlyTtsUsage(ctx.db, { userEmail: ctx.user.email });
        return {
          status: 200,
          body: {
            estimateOnly: true,
            estimatedChars: status.status === "ready" ? 0 : status.charCount,
            lesson: status,
            usage,
          },
        };
      }

      const result = await resolveOrGenerateLessonAudio(ctx.db, {
        universityId: id,
        courseId,
        itemId,
        languageKey: language,
        voiceId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
        regenerate,
      });

      ctx.markDirty();

      if (!result.ok) {
        throw new ApiHttpError(result.httpStatus, result.code, result.message, {
          fallbackToDevice: true,
          ...(result.lessonStatus ? { lesson: result.lessonStatus } : {}),
          ...(result.usage ? { usage: result.usage } : {}),
        });
      }

      ctx.setAudit({
        targetType: "item",
        targetId: itemId,
        summary: result.cached
          ? `Returned cached enhanced audio for lesson ${itemId} (${result.status.languageTag})`
          : `Generated enhanced audio for lesson ${itemId} (${result.status.languageTag}, ${result.status.charCount} chars)`,
      });

      return {
        status: result.cached ? 200 : 201,
        body: {
          cached: result.cached,
          lesson: result.status,
          usage: result.usage,
        },
      };
    },
  );
}
