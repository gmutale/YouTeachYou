import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { getTeacherLearnerPathProgress } from "@/lib/learningPaths";
import { studentIdentifier } from "@/lib/students";
import { universityView } from "@/lib/universities";
import { canPublishUniversity } from "@/lib/vetting";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/universities/{id}/enrolments", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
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
          "Only editors of this university can read its enrolments and progress.",
        );
      }

      const canReadStudents = ctx.hasScope("students:write");
      const studentsByIdent = new Map(
        Object.values(ctx.db.students ?? {})
          .filter((s) => s.universityId === id)
          .map((s) => [studentIdentifier(s), s]),
      );

      const allIdents = [
        ...new Set([
          ...(uni.learners ?? []),
          ...uni.courses.flatMap((c) => c.learners ?? []),
          ...(canReadStudents ? [...studentsByIdent.keys()] : []),
        ]),
      ].filter((ident) => canReadStudents || !studentsByIdent.has(ident));

      const records = allIdents.map((ident) => {
        const stu = studentsByIdent.get(ident);
        const acc = ctx.db.accounts?.[ident];
        const sharing = uni.progressSharing?.[ident];
        const bothAgreed = Boolean(
          sharing?.teacherRequested && sharing?.learnerApproved,
        );
        const doneSet = new Set(uni.progress?.[ident] ?? []);

        const progressByCourse = bothAgreed
          ? uni.courses.map((c) => ({
              courseId: c.id,
              courseTitle: c.title,
              completedCount: c.items.filter((i) => doneSet.has(i.id)).length,
              totalCount: c.items.length,
            }))
          : null;

        const handIns = bothAgreed
          ? (ctx.db.submissions ?? [])
              .filter((s) => s.universityId === id && s.learnerEmail === ident)
              .map((s) => ({
                id: s.id,
                courseId: s.courseId,
                itemId: s.itemId,
                status: s.status,
                createdAt: s.createdAt,
              }))
          : null;

        const learningPaths = bothAgreed
          ? getTeacherLearnerPathProgress(ctx.db, {
              universityId: id,
              learnerEmail: ident,
              actorEmail: ctx.user.email,
              actorIsAdmin: ctx.user.isAdmin,
            })
          : null;

        return {
          identifier: ident,
          displayName: stu?.displayName || acc?.name || ident,
          isUniversityMember: Boolean(uni.learners?.includes(ident)),
          enrolledCourseIds: uni.courses
            .filter((c) => c.learners?.includes(ident))
            .map((c) => c.id),
          teacherRequestedProgress: Boolean(sharing?.teacherRequested),
          learnerApprovedProgress: Boolean(sharing?.learnerApproved),
          progressShared: bothAgreed,
          progressByCourse,
          handIns,
          learningPaths,
        };
      });

      return {
        status: 200,
        body: {
          ...paginate(records, pagination),
          studentAccountsIncluded: canReadStudents,
        },
      };
    },
  );
}
