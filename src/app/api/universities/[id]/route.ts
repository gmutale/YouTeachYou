import { hasBrandingFieldsInPayload } from "@/lib/branding";
import {
  attachMediaVariantsToUniversityView,
  getUploadDir,
  readTranscriptVariantText,
  saveTranscriptVariant,
} from "@/lib/mediaProcessing";
import { attachRemixNoticesToUniversityView } from "@/lib/remix";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { syncCourseTtsAudioStaleness } from "@/lib/tts/service";
import {
  attachCourseDeletionEligibilityToUniversityView,
  attachCourseWithdrawalsToUniversityView,
  changeUniversity,
  CourseError,
  deleteCourseFromUniversity,
  input,
  universityView,
  withdrawCourseFromUniversity,
} from "@/lib/universities";
import {
  extractUploadFilename,
  validateCourseAudioUrl,
  validateUniversityBannerUrl,
  validateUniversityIconUrl,
  validateUniversityLogoUrl,
} from "@/lib/uploads";
import {
  canPublishUniversity,
  getUniversityPassStatus,
  isApprovedCreator,
} from "@/lib/vetting";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest)
    return Response.json({ error: "Sign in first." }, { status: 401 });
  try {
    const body = input(await req.json().catch(() => null));
    const db = readDb();
    const uni = db.universities.find((u) => u.id === id);
    if (!uni) throw new CourseError("University unavailable.", 404);
    const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
    const actorApproved = isApprovedCreator(db, user.email);
    const brandingStatus = getUniversityPassStatus(db, uni.id, "branding");
    if (body.action === "updateSettings" && hasBrandingFieldsInPayload(body)) {
      if (!brandingStatus.active) {
        return Response.json(
          {
            error:
              "Branding settings require an active Branding Pass for this university.",
            code: "BRANDING_PASS_REQUIRED",
          },
          { status: 403 },
        );
      }
      if (typeof body.logoUrl === "string" && body.logoUrl.trim()) {
        const logoCheck = validateUniversityLogoUrl(db, uni.id, body.logoUrl);
        if (!logoCheck.ok) {
          throw new CourseError(logoCheck.error, logoCheck.status);
        }
      }
      if (typeof body.iconUrl === "string" && body.iconUrl.trim()) {
        const iconCheck = validateUniversityIconUrl(db, uni.id, body.iconUrl);
        if (!iconCheck.ok) {
          throw new CourseError(iconCheck.error, iconCheck.status);
        }
      }
      if (typeof body.bannerUrl === "string" && body.bannerUrl.trim()) {
        const bannerCheck = validateUniversityBannerUrl(
          db,
          uni.id,
          body.bannerUrl,
        );
        if (!bannerCheck.ok) {
          throw new CourseError(bannerCheck.error, bannerCheck.status);
        }
      }
    }
    if (
      (body.action === "addItem" || body.action === "updateItem") &&
      typeof body.courseId === "string" &&
      body.item &&
      typeof body.item === "object"
    ) {
      const ta = (body.item as Record<string, unknown>).teacherAudio;
      if (ta && typeof ta === "object" && !Array.isArray(ta)) {
        const audioUrl = (ta as Record<string, unknown>).fileUrl;
        if (typeof audioUrl === "string" && audioUrl.trim()) {
          const check = validateCourseAudioUrl(db, uni.id, body.courseId, audioUrl);
          if (!check.ok) {
            throw new CourseError(check.error, check.status);
          }
        }
      }
    }
    if (
      body.action === "setTranslation" &&
      typeof body.courseId === "string" &&
      body.items &&
      typeof body.items === "object"
    ) {
      for (const entry of Object.values(body.items as Record<string, unknown>)) {
        if (!entry || typeof entry !== "object") continue;
        const ta = (entry as Record<string, unknown>).teacherAudio;
        if (ta && typeof ta === "object" && !Array.isArray(ta)) {
          const audioUrl = (ta as Record<string, unknown>).fileUrl;
          if (typeof audioUrl === "string" && audioUrl.trim()) {
            const check = validateCourseAudioUrl(
              db,
              uni.id,
              body.courseId,
              audioUrl,
            );
            if (!check.ok) {
              throw new CourseError(check.error, check.status);
            }
          }
        }
      }
    }
    if (body.action === "deleteCourse") {
      if (typeof body.courseId !== "string" || !body.courseId.trim()) {
        throw new CourseError("Course ID is required.", 400);
      }
      deleteCourseFromUniversity(db, {
        universityId: uni.id,
        courseId: body.courseId,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
    } else if (body.action === "withdrawCourse") {
      if (typeof body.courseId !== "string" || !body.courseId.trim()) {
        throw new CourseError("Course ID is required.", 400);
      }
      withdrawCourseFromUniversity(db, {
        universityId: uni.id,
        courseId: body.courseId,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
        reason: typeof body.reason === "string" ? body.reason : undefined,
      });
    } else {
      changeUniversity(uni, user.email, body, {
        ownerApproved,
        actorApproved,
        brandingActive: brandingStatus.active,
      });
    }

    // Keep linked transcript upload records synchronized when teachers add or edit transcripts
    if (
      (body.action === "setItemTranscript" ||
        body.action === "addItem" ||
        body.action === "updateItem") &&
      typeof body.courseId === "string"
    ) {
      const course = uni.courses.find((c) => c.id === body.courseId);
      const targetItem =
        body.action === "addItem"
          ? course?.items[course.items.length - 1]
          : course?.items.find((i) => i.id === body.itemId);
      const originalName = extractUploadFilename(targetItem?.fileUrl);
      if (targetItem && originalName && db.uploads?.[originalName]) {
        const uploadDir = getUploadDir();
        if (
          body.action === "setItemTranscript" ||
          (body.item &&
            typeof body.item === "object" &&
            "transcript" in (body.item as Record<string, unknown>))
        ) {
          saveTranscriptVariant(
            db,
            uploadDir,
            originalName,
            targetItem.transcript ?? "",
          );
        } else if (!targetItem.transcript) {
          const existingStt = readTranscriptVariantText(
            db,
            uploadDir,
            originalName,
          );
          if (existingStt) {
            targetItem.transcript = existingStt;
          }
        }
      }
    }

    if (
      typeof body.courseId === "string" &&
      (body.action === "updateItem" ||
        body.action === "removeItem" ||
        body.action === "setTranslation" ||
        body.action === "removeTranslation" ||
        body.action === "updateCourse")
    ) {
      syncCourseTtsAudioStaleness(db, uni.id, body.courseId);
    }

    writeDb(db);
    return Response.json({
      university: attachCourseWithdrawalsToUniversityView(
        attachCourseDeletionEligibilityToUniversityView(
          attachRemixNoticesToUniversityView(
            attachMediaVariantsToUniversityView(
              universityView(uni, user.email, ownerApproved, Date.now(), {
                brandingPassStatus: getUniversityPassStatus(
                  db,
                  uni.id,
                  "branding",
                ),
              }),
              db,
            ),
            db,
            user.email,
          ),
          db,
        ),
        db,
        user.email,
      ),
    });
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    return Response.json({ error: error.message }, { status: error.status });
  }
}
