import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import {
  adminConfirmStudentEmail,
  createStudentAccount,
  resetStudentPin,
  studentIdentifier,
} from "@/lib/students";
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
    {
      route: "/api/v1/universities/{id}/students",
      requiredScope: "students:write",
    },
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
          "Only editors of this university can view student accounts.",
        );
      }

      const students = Object.values(ctx.db.students ?? {})
        .filter((s) => s.universityId === id)
        .map((s) => {
          const ident = studentIdentifier(s);
          const sharing = uni.progressSharing?.[ident];
          return {
            id: s.id,
            universityId: s.universityId,
            displayName: s.displayName,
            email: s.email ?? null,
            isChildAccount: s.isChildAccount !== false,
            consentConfirmed: s.consentConfirmed,
            consentAt: s.consentAt,
            createdAt: s.createdAt,
            lastActiveAt: s.lastActiveAt ?? null,
            lockedUntil: s.lockedUntil ?? null,
            teacherRequestedProgress: Boolean(sharing?.teacherRequested),
            learnerApprovedProgress: Boolean(sharing?.learnerApproved),
          };
        });

      return {
        status: 200,
        body: paginate(students, pagination),
      };
    },
  );
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/students",
      requiredScope: "students:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      if (uni.ownerEmail !== ctx.user.email && !ctx.user.isAdmin) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only the university owner or a site admin can create student accounts.",
        );
      }
      if (!ctx.user.isAdmin && !canPublishUniversity(ctx.db, uni.ownerEmail)) {
        throw new ApiHttpError(
          403,
          "PUBLISHER_PASS_REQUIRED",
          "Creating student ID and PIN accounts requires an approved creator account and an active Publishing Pass.",
        );
      }

      const student = createStudentAccount(ctx.db, {
        universityId: id,
        displayName:
          typeof data.displayName === "string" ? data.displayName : "",
        pin: typeof data.pin === "string" ? data.pin : "",
        studentId:
          typeof data.studentId === "string" ? data.studentId : undefined,
        consentConfirmed: data.consentConfirmed === true,
        createdBy: ctx.user.email,
        email: typeof data.email === "string" ? data.email : undefined,
        isChildAccount:
          typeof data.isChildAccount === "boolean"
            ? data.isChildAccount
            : undefined,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "student",
        targetId: student.id,
        summary: `Created student account ${student.id}`,
      });

      return {
        status: 201,
        body: {
          student: {
            id: student.id,
            universityId: student.universityId,
            displayName: student.displayName,
            email: student.email ?? null,
            isChildAccount: student.isChildAccount !== false,
            consentConfirmed: student.consentConfirmed,
            consentAt: student.consentAt,
            createdAt: student.createdAt,
          },
        },
      };
    },
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities/{id}/students",
      requiredScope: "students:write",
    },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = universityView(
        uni,
        ctx.user.email,
        canPublishUniversity(ctx.db, uni.ownerEmail),
      );
      const isEditor = Boolean(view?.editor) || ctx.user.isAdmin;
      if (!isEditor) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "Only editors of this university can update student accounts.",
        );
      }

      const action = typeof data.action === "string" ? data.action : "";
      if (action === "resetPin") {
        const student = resetStudentPin(
          ctx.db,
          id,
          typeof data.studentId === "string" ? data.studentId : "",
          typeof data.newPin === "string" ? data.newPin : "",
        );
        ctx.markDirty();
        ctx.setAudit({
          targetType: "student",
          targetId: student.id,
          summary: `Reset PIN for student ${student.id}`,
        });
        return { status: 200, body: { ok: true, studentId: student.id } };
      }

      if (action === "confirmEmail") {
        if (uni.ownerEmail !== ctx.user.email && !ctx.user.isAdmin) {
          throw new ApiHttpError(
            403,
            "FORBIDDEN",
            "Only the university owner or a site admin can confirm a student's email.",
          );
        }
        const { student } = adminConfirmStudentEmail(
          ctx.db,
          id,
          typeof data.studentId === "string" ? data.studentId : "",
          typeof data.newEmail === "string" ? data.newEmail : "",
        );
        ctx.markDirty();
        ctx.setAudit({
          targetType: "student",
          targetId: student.id,
          summary: `Confirmed email for student ${student.id}`,
        });
        return {
          status: 200,
          body: { ok: true, studentId: student.id, email: student.email },
        };
      }

      if (action === "toggleTeacherProgress") {
        const ident =
          typeof data.learnerIdentifier === "string"
            ? data.learnerIdentifier.trim().toLowerCase()
            : typeof data.email === "string"
              ? data.email.trim().toLowerCase()
              : "";
        if (!ident) {
          throw new ApiHttpError(
            400,
            "VALIDATION_ERROR",
            "learnerIdentifier is required.",
          );
        }
        uni.progressSharing ??= {};
        const current = uni.progressSharing[ident] ?? {};
        const nextVal =
          typeof data.requested === "boolean"
            ? data.requested
            : !current.teacherRequested;
        uni.progressSharing[ident] = {
          ...current,
          teacherRequested: nextVal,
        };
        ctx.markDirty();
        ctx.setAudit({
          targetType: "student",
          targetId: ident,
          summary: `Set teacher progress sharing request to ${String(nextVal)}`,
        });
        return {
          status: 200,
          body: { sharing: uni.progressSharing[ident] },
        };
      }

      throw new ApiHttpError(
        400,
        "VALIDATION_ERROR",
        'action must be "resetPin", "confirmEmail", or "toggleTeacherProgress".',
      );
    },
  );
}
