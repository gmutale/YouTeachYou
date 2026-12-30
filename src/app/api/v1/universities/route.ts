import {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} from "@/lib/apiV1";
import { getOrCreatePreferences } from "@/lib/store";
import { isChildStudentAccount, studentIdentifier } from "@/lib/students";
import {
  catalogue,
  createUniversity,
  universityView,
} from "@/lib/universities";
import { canPublishUniversity, getUniversityPassStatus } from "@/lib/vetting";

export const dynamic = "force-dynamic";

function stripStudentAccountsFromRoster(
  db: Parameters<typeof isChildStudentAccount>[0],
  view: ReturnType<typeof universityView>,
  includeStudentAccounts: boolean,
) {
  if (!view || includeStudentAccounts || !view.roster) return view;
  const studentIdents = new Set(
    Object.values(db.students ?? {})
      .filter((s) => s.universityId === view.id)
      .map((s) => studentIdentifier(s)),
  );
  return {
    ...view,
    roster: {
      ...view.roster,
      learners: view.roster.learners.filter((l) => !studentIdents.has(l.email)),
    },
  };
}

export async function GET(req: Request) {
  return handleApiV1(
    req,
    { route: "/api/v1/universities", requiredScope: "read" },
    (ctx) => {
      const pagination = parsePagination(req);
      const { searchParams } = new URL(req.url);
      const mineOnly = searchParams.get("mine") === "true";
      const includeStudents = ctx.hasScope("students:write");

      let list = catalogue(
        ctx.db.universities,
        ctx.user.email,
        (owner) => canPublishUniversity(ctx.db, owner),
        Date.now(),
        (u) => getUniversityPassStatus(ctx.db, u.id, "branding"),
      ).map((u) => stripStudentAccountsFromRoster(ctx.db, u, includeStudents)!);

      if (mineOnly) {
        list = list.filter((u) => u.mine);
      }

      return {
        status: 200,
        body: paginate(list, pagination),
      };
    },
  );
}

export async function POST(req: Request) {
  return handleApiV1(
    req,
    {
      route: "/api/v1/universities",
      requiredScope: "content:write",
      idempotent: true,
    },
    (ctx, body) => {
      const data = body ?? {};
      if (data.visibility !== undefined && data.visibility !== "private") {
        if (!ctx.hasScope("publish")) {
          throw new ApiHttpError(
            403,
            "INSUFFICIENT_SCOPE",
            'This token does not have the "publish" scope. Everything created through the API starts private.',
            { requiredScope: "publish" },
          );
        }
        throw new ApiHttpError(
          400,
          "DRAFT_REQUIRED",
          "Universities created through the API always start private. Publish them in a separate step using PATCH or POST /api/v1/universities/{id}/publish.",
        );
      }

      const approved = canPublishUniversity(ctx.db, ctx.user.email);
      if (ctx.isBuildToken && data.collabMode !== undefined && data.collabMode !== "solo") {
        ctx.assertBuildAllowed(false, "Build tokens cannot change collaboration settings.");
      }
      const uni = createUniversity(
        ctx.user.email,
        ctx.user.name,
        {
          ...data,
          visibility: "private",
          collabMode: ctx.isBuildToken ? "solo" : (data.collabMode ?? "solo"),
        },
        approved,
      );

      ctx.db.universities.unshift(uni);
      getOrCreatePreferences(ctx.db, ctx.user.email).activeUniversityId =
        uni.id;
      ctx.recordBuildCreatedId(uni.id);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "university",
        targetId: uni.id,
        summary: `Created private university "${uni.name}"`,
      });

      const view = universityView(uni, ctx.user.email, approved, Date.now(), {
        brandingPassStatus: getUniversityPassStatus(ctx.db, uni.id, "branding"),
      });
      return {
        status: 201,
        body: { university: view },
      };
    },
  );
}
