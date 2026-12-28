import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { changeUniversity, CourseError, universityView } from "@/lib/universities";
import { validateCourseAudioUrl } from "@/lib/uploads";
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
      route: "/api/v1/universities/{id}/courses/{courseId}/translations",
      requiredScope: "read",
    },
    (ctx) => {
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
      if (!course) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }
      return {
        status: 200,
        body: {
          courseId,
          baseLanguage: course.language ?? null,
          translations: course.translations ?? {},
        },
      };
    },
  );
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/translations",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      if (data.items && typeof data.items === "object") {
        for (const entry of Object.values(
          data.items as Record<string, unknown>,
        )) {
          if (!entry || typeof entry !== "object") continue;
          const ta = (entry as Record<string, unknown>).teacherAudio;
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
        }
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
      const langKey = String(data.language ?? "").trim();
      const existingCourseBefore = uni.courses.find((c) => c.id === courseId);
      const translationExistedBefore = Boolean(
        langKey && existingCourseBefore?.translations?.[langKey],
      );

      changeUniversity(
        uni,
        ctx.user.email,
        {
          action: "setTranslation",
          courseId,
          language: data.language,
          courseTitle: data.title ?? data.courseTitle,
          description: data.description,
          items: data.items,
          quizzes: data.quizzes,
          certificateSummary: data.certificateSummary,
        },
        { ownerApproved, actorApproved },
      );

      const course = uni.courses.find((c) => c.id === courseId);
      const lang = String(data.language ?? "").trim();
      if (!translationExistedBefore && lang) {
        ctx.recordBuildCreatedId(`translation:${courseId}:${lang}`);
      }
      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: courseId,
        summary: `Saved "${lang}" translation for course "${course?.title ?? courseId}"`,
      });

      return {
        status: 200,
        body: {
          courseId,
          language: lang,
          translation: course?.translations?.[lang] ?? null,
        },
      };
    },
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/translations",
      requiredScope: "content:write",
    },
    (ctx) => {
      const lang = new URL(req.url).searchParams.get("language")?.trim() || "";
      if (!lang) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          "Pass ?language=<code> to choose which translation to delete.",
        );
      }
      ctx.assertBuildCanDelete(`translation:${courseId}:${lang}`, "translation");
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
      const langKey = String(data.language ?? "").trim();
      const existingCourseBefore = uni.courses.find((c) => c.id === courseId);
      const translationExistedBefore = Boolean(
        langKey && existingCourseBefore?.translations?.[langKey],
      );

      changeUniversity(
        uni,
        ctx.user.email,
        { action: "removeTranslation", courseId, language: lang },
        { ownerApproved, actorApproved },
      );

      ctx.markDirty();
      ctx.setAudit({
        targetType: "course",
        targetId: courseId,
        summary: `Deleted "${lang}" translation`,
      });

      return {
        status: 200,
        body: { deleted: true, courseId, language: lang },
      };
    },
  );
}
