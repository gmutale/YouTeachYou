import {
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { getVisibleCertificates, issueCertificate } from "@/lib/certificates";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/certificates", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const { searchParams } = new URL(req.url);
      const universityId = searchParams.get("universityId")?.trim() || undefined;
      const courseId = searchParams.get("courseId")?.trim() || undefined;

      const canReadStudents = ctx.hasScope("students:write");
      const certificates = getVisibleCertificates(ctx.db, {
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
        universityId,
        courseId,
      }).filter(
        (c) =>
          canReadStudents ||
          c.learnerEmail === ctx.user.email ||
          !c.isUniversityManagedStudent,
      );

      return {
        status: 200,
        body: paginate(certificates, pagination),
      };
    },
  );
}

export async function POST(req: Request) {
  return handleApiV1(
    req,
    {
      route: "/api/v1/certificates",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      const certificate = issueCertificate(ctx.db, {
        universityId:
          typeof data.universityId === "string" ? data.universityId : "",
        courseId: typeof data.courseId === "string" ? data.courseId : "",
        learnerEmail:
          typeof data.learnerEmail === "string" ? data.learnerEmail : "",
        summary: typeof data.summary === "string" ? data.summary : "",
        language: typeof data.language === "string" ? data.language : undefined,
        completionDate:
          typeof data.completionDate === "string"
            ? data.completionDate
            : undefined,
        actorEmail: ctx.user.email,
        actorName: ctx.user.name,
        actorIsAdmin: ctx.user.isAdmin,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "certificate",
        targetId: certificate.id,
        summary: `Issued certificate ${certificate.id}`,
      });

      return { status: 201, body: { certificate } };
    },
  );
}
