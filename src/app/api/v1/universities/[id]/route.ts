import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { hasBrandingFieldsInPayload } from "@/lib/branding";
import { attachMediaVariantsToUniversityView } from "@/lib/mediaProcessing";
import { attachRemixNoticesToUniversityView } from "@/lib/remix";
import { studentIdentifier } from "@/lib/students";
import {
  changeUniversity,
  CourseError,
  deleteUniversityById,
  universityView,
} from "@/lib/universities";
import {
  validateUniversityBannerUrl,
  validateUniversityIconUrl,
  validateUniversityLogoUrl,
} from "@/lib/uploads";
import {
  canPublishUniversity,
  getUniversityPassStatus,
  isApprovedCreator,
} from "@/lib/vetting";

export const dynamic = "force-dynamic";

function buildSafeUniversityView(
  ctx: Parameters<Parameters<typeof handleApiV1>[2]>[0],
  uni: (typeof ctx.db.universities)[number],
) {
  const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
  const brandingPassStatus = getUniversityPassStatus(ctx.db, uni.id, "branding");
  const raw = attachRemixNoticesToUniversityView(
    attachMediaVariantsToUniversityView(
      universityView(uni, ctx.user.email, ownerApproved, Date.now(), {
        brandingPassStatus,
      }),
      ctx.db,
    ),
    ctx.db,
    ctx.user.email,
  );
  if (!raw) return null;
  if (!ctx.hasScope("students:write") && raw.roster) {
    const studentIdents = new Set(
      Object.values(ctx.db.students ?? {})
        .filter((s) => s.universityId === uni.id)
        .map((s) => studentIdentifier(s)),
    );
    return {
      ...raw,
      roster: {
        ...raw.roster,
        learners: raw.roster.learners.filter(
          (l) => !studentIdents.has(l.email),
        ),
      },
    };
  }
  return raw;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/universities/{id}", requiredScope: "read" },
    (ctx) => {
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      const view = buildSafeUniversityView(ctx, uni);
      if (!view) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }
      return { status: 200, body: { university: view } };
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
    { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
    (ctx, body) => {
      const data = body ?? {};
      const uni = ctx.db.universities.find((u) => u.id === id);
      if (!uni) {
        throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
      }

      if (
        data.visibility !== undefined &&
        data.visibility !== "private" &&
        data.visibility !== uni.visibility
      ) {
        ctx.requireScope("publish", "change university visibility from private");
      }

      if (ctx.isBuildToken) {
        const forbiddenPeopleFields = [
          "addCollaboratorEmail",
          "removeCollaboratorEmail",
          "inviteLearnerEmail",
          "removeLearnerEmail",
        ];
        if (forbiddenPeopleFields.some((k) => data[k] !== undefined)) {
          ctx.assertBuildAllowed(
            false,
            "Build tokens cannot invite or remove collaborators or learners.",
          );
        }
        const forbiddenNonContentFields = [
          "collabMode",
          "clonePolicy",
          "allowedCloners",
          "minPinLength",
          "studyCircleMaxMembers",
          "reviewCompletionThresholdPercent",
          "allowStudentPublicPortfolios",
          "studentDisplayNameRule",
          "logoUrl",
          "iconUrl",
          "bannerUrl",
          "brandPrimary",
          "brandAccent",
          "brandFont",
          "footerText",
          "footerLinks",
        ];
        if (forbiddenNonContentFields.some((k) => data[k] !== undefined)) {
          ctx.assertBuildAllowed(
            false,
            "Build tokens cannot change university settings outside content.",
          );
        }
      }

      const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
      const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
      const brandingPassStatus = getUniversityPassStatus(
        ctx.db,
        uni.id,
        "branding",
      );

      if (hasBrandingFieldsInPayload(data)) {
        if (!brandingPassStatus.active) {
          throw new ApiHttpError(
            403,
            "BRANDING_PASS_REQUIRED",
            "Branding settings require an active Branding Pass for this university.",
            {
              universityId: uni.id,
              brandingPass: brandingPassStatus,
            },
          );
        }
        if (typeof data.logoUrl === "string" && data.logoUrl.trim()) {
          const logoCheck = validateUniversityLogoUrl(ctx.db, uni.id, data.logoUrl);
          if (!logoCheck.ok) {
            throw new CourseError(logoCheck.error, logoCheck.status);
          }
        }
        if (typeof data.iconUrl === "string" && data.iconUrl.trim()) {
          const iconCheck = validateUniversityIconUrl(ctx.db, uni.id, data.iconUrl);
          if (!iconCheck.ok) {
            throw new CourseError(iconCheck.error, iconCheck.status);
          }
        }
        if (typeof data.bannerUrl === "string" && data.bannerUrl.trim()) {
          const bannerCheck = validateUniversityBannerUrl(
            ctx.db,
            uni.id,
            data.bannerUrl,
          );
          if (!bannerCheck.ok) {
            throw new CourseError(bannerCheck.error, bannerCheck.status);
          }
        }
      }

      const settingsFields = [
        "name",
        "motto",
        "manifesto",
        "visibility",
        "collabMode",
        "clonePolicy",
        "allowedCloners",
        "minPinLength",
        "studyCircleMaxMembers",
        "reviewCompletionThresholdPercent",
        "defaultLowDataMode",
        "allowStudentPublicPortfolios",
        "studentDisplayNameRule",
        "logoUrl",
        "iconUrl",
        "bannerUrl",
        "brandPrimary",
        "brandAccent",
        "brandFont",
        "footerText",
        "footerLinks",
        "startsAt",
        "endsAt",
        "allowPreview",
      ];

      const hasSettingsUpdate = settingsFields.some(
        (key) => data[key] !== undefined,
      );
      if (hasSettingsUpdate) {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "updateSettings", ...data },
          {
            ownerApproved,
            actorApproved,
            brandingActive: brandingPassStatus.active,
          },
        );
      }

      if (typeof data.addCollaboratorEmail === "string") {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "inviteCollaborator", email: data.addCollaboratorEmail },
          { ownerApproved, actorApproved },
        );
      }
      if (typeof data.removeCollaboratorEmail === "string") {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "removeCollaborator", email: data.removeCollaboratorEmail },
          { ownerApproved, actorApproved },
        );
      }
      if (typeof data.inviteLearnerEmail === "string") {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "inviteLearner", email: data.inviteLearnerEmail },
          { ownerApproved, actorApproved },
        );
      }
      if (typeof data.removeLearnerEmail === "string") {
        changeUniversity(
          uni,
          ctx.user.email,
          { action: "removeLearner", email: data.removeLearnerEmail },
          { ownerApproved, actorApproved },
        );
      }

      ctx.markDirty();
      ctx.setAudit({
        targetType: "university",
        targetId: uni.id,
        summary: `Updated university "${uni.name}"`,
      });

      const view = buildSafeUniversityView(ctx, uni);
      return { status: 200, body: { university: view } };
    },
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return handleApiV1(
    req,
    { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
    (ctx) => {
      ctx.assertBuildCanDelete(id, "university");
      const removed = deleteUniversityById(ctx.db, {
        universityId: id,
        actorEmail: ctx.user.email,
        actorIsAdmin: ctx.user.isAdmin,
      });
      ctx.markDirty();
      ctx.setAudit({
        targetType: "university",
        targetId: removed.universityId,
        summary: `Deleted university "${removed.name}"`,
      });
      return {
        status: 200,
        body: { deleted: true, universityId: removed.universityId },
      };
    },
  );
}
