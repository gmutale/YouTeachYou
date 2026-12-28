import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import {
  allowStudyCircleMember,
  getStudyCircleView,
  removeStudyCircleMember,
  setCircleProgressSharingEnabled,
  setStudyCircleMeetup,
  updateStudyCircleSettings,
} from "@/lib/studyCircles";
import type {
  StudyCircleJoinPolicy,
  StudyCircleMeetupMode,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: {
    params: Promise<{ id: string; courseId: string; circleId: string }>;
  },
) {
  const { id, courseId, circleId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/circles/{circleId}",
      requiredScope: "read",
    },
    (ctx) => {
      const raw = (ctx.db.studyCircles ?? []).find(
        (c) =>
          c.id === circleId && c.universityId === id && c.courseId === courseId,
      );
      if (!raw) {
        throw new ApiHttpError(404, "NOT_FOUND", "Study circle not found.");
      }
      const circle = getStudyCircleView(ctx.db, {
        circleId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });
      return { status: 200, body: { circle } };
    },
  );
}

export async function PATCH(
  req: Request,
  context: {
    params: Promise<{ id: string; courseId: string; circleId: string }>;
  },
) {
  const { id, courseId, circleId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/circles/{circleId}",
      requiredScope: "content:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const raw = (ctx.db.studyCircles ?? []).find(
        (c) =>
          c.id === circleId && c.universityId === id && c.courseId === courseId,
      );
      if (!raw) {
        throw new ApiHttpError(404, "NOT_FOUND", "Study circle not found.");
      }

      if (
        data.name !== undefined ||
        data.description !== undefined ||
        data.joinPolicy !== undefined ||
        data.regenerateInviteCode !== undefined
      ) {
        updateStudyCircleSettings(ctx.db, {
          circleId,
          name: typeof data.name === "string" ? data.name : undefined,
          description:
            typeof data.description === "string" ? data.description : undefined,
          joinPolicy: data.joinPolicy as StudyCircleJoinPolicy | undefined,
          regenerateInviteCode: Boolean(data.regenerateInviteCode),
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      if (typeof data.progressSharingEnabled === "boolean") {
        setCircleProgressSharingEnabled(ctx.db, {
          circleId,
          enabled: data.progressSharingEnabled,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      if (data.meetup !== undefined && data.meetup !== null) {
        const m = data.meetup as Record<string, unknown>;
        setStudyCircleMeetup(ctx.db, {
          circleId,
          startsAt: typeof m.startsAt === "string" ? m.startsAt : null,
          mode: m.mode as StudyCircleMeetupMode | undefined,
          note: typeof m.note === "string" ? m.note : undefined,
          actorEmail: ctx.user.email,
          actorDisplayName: ctx.user.name,
          actorIsAdmin: ctx.user.isAdmin,
        });
      } else if (data.meetup === null) {
        setStudyCircleMeetup(ctx.db, {
          circleId,
          startsAt: null,
          actorEmail: ctx.user.email,
          actorDisplayName: ctx.user.name,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      if (typeof data.removeMemberEmail === "string") {
        removeStudyCircleMember(ctx.db, {
          circleId,
          memberEmail: data.removeMemberEmail,
          reason: typeof data.reason === "string" ? data.reason : undefined,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      if (typeof data.allowMemberEmail === "string") {
        allowStudyCircleMember(ctx.db, {
          circleId,
          memberEmail: data.allowMemberEmail,
          actorEmail: ctx.user.email,
          actorIsAdmin: ctx.user.isAdmin,
        });
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "circle",
        targetId: circleId,
        summary: `Updated study circle "${raw.name}"`,
      });

      const circle = getStudyCircleView(ctx.db, {
        circleId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });
      return { status: 200, body: { circle } };
    },
  );
}
