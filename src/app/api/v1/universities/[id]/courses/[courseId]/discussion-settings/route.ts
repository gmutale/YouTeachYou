import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import {
  effectiveDiscussionVisibility,
  setLearnerDiscussionPaused,
  setLessonThreadLocked,
  updateCourseDiscussionSettings,
} from "@/lib/discussions";
import { courseHasChildStudentAccounts } from "@/lib/students";
import type { DiscussionVisibility } from "@/lib/types";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/discussion-settings",
      requiredScope: "read",
    },
    (ctx) => {
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const course = uni.courses.find((c) => c.id === courseId);
      if (!course) {
        throw new ApiHttpError(404, "NOT_FOUND", "Course not found.");
      }
      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      if (!view?.editor && !ctx.user.isAdmin) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only course editors can view course discussion settings.",
        );
      }

      const hasChildStudents = courseHasChildStudentAccounts(
        ctx.db,
        uni,
        course,
      );
      return {
        status: 200,
        body: {
          courseId,
          settings: {
            visibility: effectiveDiscussionVisibility(ctx.db, uni, course),
            allowStudentLinks: Boolean(
              course.discussionSettings?.allowStudentLinks,
            ),
            allowStudentImages: Boolean(
              course.discussionSettings?.allowStudentImages,
            ),
            blockedWords: course.discussionSettings?.blockedWords ?? [],
            hasChildStudentAccounts: hasChildStudents,
            lockedItemIds: Object.entries(course.lockedDiscussionItems ?? {})
              .filter(([, v]) => v.locked)
              .map(([itemId]) => itemId),
          },
        },
      };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/discussion-settings",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      if (data.visibility === "public") {
        ctx.requireScope("publish", "set course discussions to public");
      }

      const hasSettingsFields =
        data.visibility !== undefined ||
        data.allowStudentLinks !== undefined ||
        data.allowStudentImages !== undefined ||
        data.blockedWords !== undefined;

      let settings;
      if (hasSettingsFields) {
        settings = updateCourseDiscussionSettings(ctx.db, {
          universityId: id,
          courseId,
          visibility: data.visibility as DiscussionVisibility | undefined,
          allowStudentLinks:
            typeof data.allowStudentLinks === "boolean"
              ? data.allowStudentLinks
              : undefined,
          allowStudentImages:
            typeof data.allowStudentImages === "boolean"
              ? data.allowStudentImages
              : undefined,
          blockedWords: data.blockedWords as string[] | string | undefined,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      let threadLockResult;
      if (typeof data.lockItemId === "string" && typeof data.locked === "boolean") {
        threadLockResult = setLessonThreadLocked(ctx.db, {
          universityId: id,
          courseId,
          itemId: data.lockItemId,
          locked: data.locked,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      let pauseResult;
      if (
        typeof data.pauseLearnerEmail === "string" &&
        typeof data.paused === "boolean"
      ) {
        pauseResult = setLearnerDiscussionPaused(ctx.db, {
          universityId: id,
          learnerEmail: data.pauseLearnerEmail,
          paused: data.paused,
          reason: typeof data.reason === "string" ? data.reason : undefined,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "discussion",
        targetId: courseId,
        summary: "Updated course discussion settings",
      });

      const uni = ctx.db.universities.find((u) => u.id === id)!;
      const course = uni.courses.find((c) => c.id === courseId)!;
      return {
        status: 200,
        body: {
          courseId,
          settings: settings ?? {
            visibility: effectiveDiscussionVisibility(ctx.db, uni, course),
            allowStudentLinks: Boolean(
              course.discussionSettings?.allowStudentLinks,
            ),
            allowStudentImages: Boolean(
              course.discussionSettings?.allowStudentImages,
            ),
            blockedWords: course.discussionSettings?.blockedWords ?? [],
          },
          ...(threadLockResult ? { threadLock: threadLockResult } : {}),
          ...(pauseResult ? { learnerPause: pauseResult } : {}),
        },
      };
    },
  );
}
