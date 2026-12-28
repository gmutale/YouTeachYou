import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import {
  getVisibleCertificates,
  updateCertificateVerification,
} from "@/lib/certificates";
import type { CertificatePublicFields } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/certificates/{id}", requiredScope: "read" },
    (ctx) => {
      const visible = getVisibleCertificates(ctx.db, {
        viewerEmail: ctx.user.email,
        viewerIsAdmin: ctx.user.isAdmin,
      });
      const certificate = visible.find((c) => c.id === id);
      if (
        !certificate ||
        (certificate.isUniversityManagedStudent &&
          certificate.learnerEmail !== ctx.user.email &&
          !ctx.hasScope("students:write"))
      ) {
        throw new ApiHttpError(404, "NOT_FOUND", "Certificate not found.");
      }
      return { status: 200, body: { certificate } };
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
    { route: "/api/v1/certificates/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const data = body ?? {};
      if (data.publicVerificationEnabled === true) {
        ctx.requireScope("publish", "enable public certificate verification");
      }

      const certificate = updateCertificateVerification(ctx.db, {
        certificateId: id,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
        publicVerificationEnabled:
          typeof data.publicVerificationEnabled === "boolean"
            ? data.publicVerificationEnabled
            : undefined,
        publicFields: data.publicFields as
          | Partial<CertificatePublicFields>
          | undefined,
        showTeachBacks:
          typeof data.showTeachBacks === "boolean"
            ? data.showTeachBacks
            : undefined,
        withdraw:
          typeof data.withdraw === "boolean" ? data.withdraw : undefined,
      });

      ctx.markDirty();
      ctx.setAudit({
        targetType: "certificate",
        targetId: certificate.id,
        summary: data.withdraw
          ? `Withdrew certificate ${certificate.id}`
          : `Updated verification settings for certificate ${certificate.id}`,
      });

      return { status: 200, body: { certificate } };
    },
  );
}
