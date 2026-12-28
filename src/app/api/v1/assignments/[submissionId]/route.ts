import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { effectiveScheduleWindow, evaluateSchedule } from "@/lib/schedule";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ submissionId: string }> },
) {
  const { submissionId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/assignments/{submissionId}",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const submission = (ctx.db.submissions ?? []).find(
        (s) => s.id === submissionId,
      );
      if (!submission) {
        throw new ApiHttpError(
          404,
          "NOT_FOUND",
          "Assignment submission not found.",
        );
      }
      const uni = ctx.db.universities.find(
        (u) => u.id === submission.universityId,
      );
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      const isEditor = Boolean(view?.editor) || ctx.user.isAdmin;

      if (
        data.status === "submitted" &&
        submission.learnerEmail === ctx.user.email &&
        !isEditor
      ) {
        const rawCourse = uni.courses.find((c) => c.id === submission.courseId);
        const targetItem = rawCourse?.items.find(
          (i) => i.id === submission.itemId,
        );
        const scheduleStatus = evaluateSchedule(
          effectiveScheduleWindow(uni, rawCourse, targetItem),
        );
        if (!scheduleStatus.active) {
          throw new ApiHttpError(
            403,
            "OUTSIDE_SCHEDULE_WINDOW",
            scheduleStatus.reason ||
              "This assignment is outside its scheduled availability window.",
          );
        }
        submission.status = "submitted";
        ctx.markDirty();
        ctx.setAudit({
          targetType: "assignment",
          targetId: submission.id,
          summary: "Resubmitted assignment hand-in",
        });
        return { status: 200, body: { submission } };
      }

      if (!isEditor) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only course editors can review or return hand-ins.",
        );
      }

      if (typeof data.teacherComment === "string") {
        submission.teacherComment = data.teacherComment.trim();
      }
      const nextStatus =
        data.status === "returned"
          ? "returned"
          : data.status === "reviewed"
            ? "reviewed"
            : undefined;
      if (data.status !== undefined && !nextStatus) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          'status must be "reviewed" or "returned".',
        );
      }
      if (nextStatus) {
        submission.status = nextStatus;
        submission.reviewedBy = ctx.user.email;
        submission.reviewedAt = new Date().toISOString();
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "assignment",
        targetId: submission.id,
        summary: `Updated assignment hand-in${nextStatus ? ` (${nextStatus})` : ""}`,
      });

      return { status: 200, body: { submission } };
    },
  );
}
