import type { Database, Offer, Visibility } from "./types.ts";
import { getPassStatus, isApprovedCreator } from "./vetting.ts";

export class PublishError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "PUBLISH_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface PublishedCourseSummary {
  courseId: string;
  title: string;
  itemCount: number;
  previousVisibility: Offer;
  visibility: Offer;
}

export interface SkippedCourseSummary {
  courseId: string;
  title?: string;
  code: "NO_ITEMS" | "ALREADY_PUBLIC" | "COURSE_NOT_FOUND";
  reason: string;
}

export interface PublishUniversityResult {
  dryRun: boolean;
  university: {
    id: string;
    name: string;
    previousVisibility: Visibility;
    visibility: Visibility;
    changed: boolean;
  };
  published: PublishedCourseSummary[];
  skipped: SkippedCourseSummary[];
}

const VALID_PUBLISH_OFFERS: readonly Offer[] = [
  "public",
  "inherit",
  "university",
  "standalone",
];

/**
 * Publishes a university and its eligible courses (or a chosen subset of courseIds)
 * in a single step, enforcing the exact same ownership, vetting, and Publisher Pass
 * checks as the website. With `dryRun: true`, makes no changes and returns the exact
 * preview of what would be published or skipped.
 */
export function publishUniversityAll(
  db: Database,
  params: {
    universityId: string;
    actorEmail: string;
    courseIds?: string[];
    courseVisibility?: Offer;
    dryRun?: boolean;
    now?: Date | number;
  },
): PublishUniversityResult {
  const actorEmail = params.actorEmail.trim().toLowerCase();
  if (!actorEmail) {
    throw new PublishError("Sign in first.", 401, "UNAUTHORIZED");
  }

  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) {
    throw new PublishError("University not found.", 404, "NOT_FOUND");
  }

  if (uni.ownerEmail.toLowerCase() !== actorEmail) {
    throw new PublishError(
      "Only the university owner can publish this university.",
      403,
      "FORBIDDEN",
    );
  }

  if (!isApprovedCreator(db, uni.ownerEmail)) {
    throw new PublishError(
      "Your account must be vetted and approved by an administrator before publishing a university.",
      403,
      "CREATOR_NOT_APPROVED",
    );
  }

  const publishPass = getPassStatus(
    db,
    uni.ownerEmail,
    "publishing",
    params.now,
  );
  if (!publishPass.active) {
    if (publishPass.reason === "expired") {
      throw new PublishError(
        "Your Publishing Pass has ended. Renew your Publishing Pass before publishing a university.",
        403,
        "PUBLISHER_PASS_REQUIRED",
      );
    }
    throw new PublishError(
      "Activate a Publishing Pass before publishing a university.",
      403,
      "PUBLISHER_PASS_REQUIRED",
    );
  }

  const targetOffer: Offer = params.courseVisibility ?? "public";
  if (!VALID_PUBLISH_OFFERS.includes(targetOffer)) {
    throw new PublishError(
      'courseVisibility must be "public", "inherit", "university", or "standalone".',
      400,
      "VALIDATION_ERROR",
    );
  }

  let selectedCourses = uni.courses;
  const missingIds: string[] = [];

  if (params.courseIds !== undefined) {
    if (!Array.isArray(params.courseIds)) {
      throw new PublishError(
        "courseIds must be an array of course IDs.",
        400,
        "VALIDATION_ERROR",
      );
    }
    const uniqueIds = [
      ...new Set(
        params.courseIds
          .map((id) => (typeof id === "string" ? id.trim() : ""))
          .filter(Boolean),
      ),
    ];
    selectedCourses = [];
    for (const cid of uniqueIds) {
      const found = uni.courses.find((c) => c.id === cid);
      if (found) {
        selectedCourses.push(found);
      } else {
        missingIds.push(cid);
      }
    }
  }

  const dryRun = Boolean(params.dryRun);
  const previousUniVisibility = uni.visibility;
  const uniChanged = previousUniVisibility !== "public";

  const published: PublishedCourseSummary[] = [];
  const skipped: SkippedCourseSummary[] = [];

  for (const cid of missingIds) {
    skipped.push({
      courseId: cid,
      code: "COURSE_NOT_FOUND",
      reason: "Course not found in this university.",
    });
  }

  for (const course of selectedCourses) {
    if (!course.items || course.items.length === 0) {
      skipped.push({
        courseId: course.id,
        title: course.title,
        code: "NO_ITEMS",
        reason: "This course has no lessons or materials yet.",
      });
      continue;
    }

    if (
      previousUniVisibility === "public" &&
      course.visibilityOverride === targetOffer
    ) {
      skipped.push({
        courseId: course.id,
        title: course.title,
        code: "ALREADY_PUBLIC",
        reason: "This course is already public.",
      });
      continue;
    }

    const prevOffer = course.visibilityOverride;
    if (!dryRun) {
      course.visibilityOverride = targetOffer;
    }
    published.push({
      courseId: course.id,
      title: course.title,
      itemCount: course.items.length,
      previousVisibility: prevOffer,
      visibility: targetOffer,
    });
  }

  if (!dryRun) {
    uni.visibility = "public";
  }

  return {
    dryRun,
    university: {
      id: uni.id,
      name: uni.name,
      previousVisibility: previousUniVisibility,
      visibility: "public",
      changed: uniChanged,
    },
    published,
    skipped,
  };
}
