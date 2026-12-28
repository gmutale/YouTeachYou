import {
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import {
  createStudyCircle,
  getCircleMaxMembers,
  getStudyCircleView,
  listCourseStudyCircles,
} from "@/lib/studyCircles";
import type { StudyCircleJoinPolicy } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/courses/{courseId}/circles",
      requiredScope: "read",
    },
    (ctx) => {
      const pagination = parsePagination(req);
      const data = listCourseStudyCircles(ctx.db, {
        universityId: id,
        courseId,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });
      const uni = ctx.db.universities.find((u) => u.id === id);
      return {
        status: 200,
        body: {
          ...paginate(data.circles, pagination),
          maxMembers: uni ? getCircleMaxMembers(uni) : data.maxMembers,
        },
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
      route: "/api/v1/universities/{id}/courses/{courseId}/circles",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const created = createStudyCircle(ctx.db, {
        universityId: id,
        courseId,
        name: typeof data.name === "string" ? data.name : "",
        description:
          typeof data.description === "string" ? data.description : undefined,
        joinPolicy: data.joinPolicy as StudyCircleJoinPolicy | undefined,
        progressSharingEnabled: Boolean(data.progressSharingEnabled),
        creatorEmail: ctx.user.email,
        creatorDisplayName: ctx.user.name,
        creatorIsAdmin: ctx.user.isAdmin,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "circle",
        targetId: created.id,
        summary: `Created study circle "${created.name}"`,
      });

      const view = getStudyCircleView(ctx.db, {
        circleId: created.id,
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });

      return { status: 201, body: { circle: view } };
    },
  );
}
