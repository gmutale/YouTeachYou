import { effectiveScheduleWindow, evaluateSchedule } from "./schedule.ts";
import { isChildStudentAccount, studentIdentifier } from "./students.ts";
import type {
  CourseModule,
  Database,
  TeachBack,
  TeachBackVisibility,
  University,
} from "./types.ts";
import { universityView } from "./universities.ts";
import { canPublishUniversity } from "./vetting.ts";

/**
 * Returns true if the account is a university-made student account or a child
 * account. University-made student teach-backs always require teacher approval
 * before anyone else can see them and can NEVER be public.
 */
export function isTeachBackChildOrUniversityStudent(
  db: Database,
  authorEmail: string,
  universityId?: string,
): boolean {
  const norm = authorEmail.trim().toLowerCase();
  if (!norm) return false;
  if (isChildStudentAccount(db, norm)) return true;
  return Object.values(db.students ?? {}).some(
    (s) =>
      studentIdentifier(s) === norm &&
      (!universityId || s.universityId === universityId),
  );
}

/**
 * Defense-in-depth visibility resolver: even if stored data was manually
 * altered to "public", a child/university-made student teach-back is clamped
 * away from public.
 */
export function effectiveTeachBackVisibility(
  db: Database,
  tb: Pick<
    TeachBack,
    "visibility" | "requiresTeacherApproval" | "authorEmail" | "universityId"
  >,
): TeachBackVisibility {
  const restricted =
    tb.requiresTeacherApproval ||
    isTeachBackChildOrUniversityStudent(db, tb.authorEmail, tb.universityId);
  if (restricted) {
    return tb.visibility === "university" ? "university" : "class";
  }
  if (
    tb.visibility === "class" ||
    tb.visibility === "university" ||
    tb.visibility === "public"
  ) {
    return tb.visibility;
  }
  return "class";
}

export interface TeachBackCourseAccessContext {
  uni: University;
  rawCourse: CourseModule;
  normEmail: string;
  isModerator: boolean;
  isClassMember: boolean;
  isUniversityMember: boolean;
  isPubliclyVisible: boolean;
}

export function getTeachBackCourseAccessContext(
  db: Database,
  universityId: string,
  courseId: string,
  viewerEmail: string,
  viewerIsAdmin = false,
  now: Date | number = Date.now(),
): TeachBackCourseAccessContext | null {
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) return null;
  const rawCourse = uni.courses.find((c) => c.id === courseId);
  if (!rawCourse) return null;

  const normEmail = viewerEmail.trim().toLowerCase();
  const ownerApproved = canPublishUniversity(db, uni.ownerEmail);
  const view = universityView(uni, normEmail, ownerApproved, now);
  const courseView = view?.courses.find((c) => c.id === courseId);
  const isModerator = Boolean(view?.editor || viewerIsAdmin);
  const isClassMember = Boolean(isModerator || (courseView?.study && !courseView.locked));
  const isUniversityMember = Boolean(
    isClassMember ||
      view?.enrolled ||
      (normEmail && uni.courses.some((c) => c.learners?.includes(normEmail))),
  );
  const isPubliclyVisible = Boolean(
    view && courseView && !courseView.locked && uni.visibility === "public",
  );

  return {
    uni,
    rawCourse,
    normEmail,
    isModerator,
    isClassMember,
    isUniversityMember,
    isPubliclyVisible,
  };
}

/**
 * Single source of truth for whether a viewer can see a teach-back (and its
 * private photo/audio uploads).
 * - Removed teach-backs are never visible.
 * - Teachers/moderators/admins can see all non-removed teach-backs in their course.
 * - Non-moderators are gated by the item's schedule window.
 * - Authors can see their own published, pending-approval, or held teach-backs.
 * - Hidden teach-backs are only visible to moderators/admins.
 * - Everyone else can only see "published" teach-backs within the effective
 *   visibility boundary (class / university / public), with children's accounts
 *   clamped so they can never be public.
 */
export function canViewTeachBack(
  db: Database,
  tb: TeachBack,
  viewerEmail: string,
  viewerIsAdmin = false,
  now: Date | number = Date.now(),
): boolean {
  if (tb.status === "removed") return false;
  const ctx = getTeachBackCourseAccessContext(
    db,
    tb.universityId,
    tb.courseId,
    viewerEmail,
    viewerIsAdmin,
    now,
  );
  if (!ctx) return false;
  const item = ctx.rawCourse.items.find((i) => i.id === tb.itemId);
  if (!item) return false;

  if (ctx.isModerator) return true;

  const scheduleStatus = evaluateSchedule(
    effectiveScheduleWindow(ctx.uni, ctx.rawCourse, item),
    now,
  );
  if (!scheduleStatus.active) return false;

  const isAuthor = Boolean(
    ctx.normEmail && tb.authorEmail.toLowerCase() === ctx.normEmail,
  );
  if (isAuthor) {
    return (
      tb.status === "published" ||
      tb.status === "pending-approval" ||
      tb.status === "held"
    );
  }

  if (tb.status !== "published") return false;

  const effVis = effectiveTeachBackVisibility(db, tb);
  if (effVis === "class") return ctx.isClassMember;
  if (effVis === "university") return ctx.isUniversityMember;
  return ctx.isClassMember || ctx.isUniversityMember || ctx.isPubliclyVisible;
}
