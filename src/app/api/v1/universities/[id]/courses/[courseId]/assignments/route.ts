import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { studentIdentifier } from "@/lib/students";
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
      route: "/api/v1/universities/{id}/courses/{courseId}/assignments",
      requiredScope: "read",
    },
    (ctx) => {
      const pagination = parsePagination(req);
      const itemId = new URL(req.url).searchParams.get("itemId")?.trim();
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      if (!view) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have access to assignments in this university.",
        );
      }

      const canReadStudents = ctx.hasScope("students:write");
      const studentIdents = new Set(
        Object.values(ctx.db.students ?? {})
          .filter((s) => s.universityId === id)
          .map((s) => studentIdentifier(s)),
      );

      const list = (ctx.db.submissions ?? []).filter((s) => {
        if (s.universityId !== id || s.courseId !== courseId) return false;
        if (itemId && s.itemId !== itemId) return false;
        if (view.editor || ctx.user.isAdmin) {
          return (
            canReadStudents ||
            s.learnerEmail === ctx.user.email ||
            !studentIdents.has(s.learnerEmail)
          );
        }
        return s.learnerEmail === ctx.user.email;
      });

      return {
        status: 200,
        body: paginate(list, pagination),
      };
    },
  );
}
