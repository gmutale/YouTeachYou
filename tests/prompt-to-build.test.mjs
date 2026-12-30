import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Isolate YTY_DATA_DIR before importing store/api modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-ptb-test-"));
process.env.YTY_DATA_DIR = tmpDir;

const { readDb, writeDb } = await import("../src/lib/store.ts");
const { clearApiRateLimitsForTest } = await import("../src/lib/apiRateLimit.ts");
const {
  createBuildApiToken,
  verifyApiToken,
} = await import("../src/lib/apiTokens.ts");
const { listApiAuditLogs } = await import("../src/lib/apiAudit.ts");
const { ApiHttpError, handleApiV1 } = await import("../src/lib/apiV1.ts");
const {
  changeUniversity,
  createUniversity,
  deleteCourseFromUniversity,
  deleteUniversityById,
  universityView,
} = await import("../src/lib/universities.ts");
const { createQuiz, deleteQuiz } = await import("../src/lib/quizzes.ts");
const { createUniversitySuggestedPath } = await import(
  "../src/lib/learningPaths.ts"
);
const { publishUniversityAll } = await import("../src/lib/publish.ts");
const { createStudentAccount } = await import("../src/lib/students.ts");
const { canPublishUniversity, isApprovedCreator } = await import(
  "../src/lib/vetting.ts"
);
const {
  getAiBuildLimits,
  getAiProviderConfig,
  isAiProviderConfigured,
} = await import("../src/lib/ai/config.ts");
const {
  getAiAdapter,
  listAiAdapters,
  registerAiAdapter,
  unregisterAiAdapter,
} = await import("../src/lib/ai/registry.ts");
const {
  buildAgentStepSystemPrompt,
  buildPlanSystemPrompt,
  checkChildrenSafePayload,
  detectChildrenAudience,
} = await import("../src/lib/ai/prompts.ts");
const {
  createPlannedBuild,
  discardBuild,
  executeApprovedBuild,
  getCreatorBuildQuota,
  listAiUsageLogs,
  markBuildPublished,
  requestStopBuild,
  revisePlannedBuild,
} = await import("../src/lib/ai/buildManager.ts");
const {
  getBuilderStrings,
  interpolateBuilderString,
} = await import("../src/lib/ai/builderI18n.ts");

function resetDb() {
  const db = {
    universities: [],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {
      "creator@example.org": {
        email: "creator@example.org",
        name: "Maya Architect",
        status: "approved",
        role: "member",
        publishingPaid: true,
        publisherPlan: "annual",
        builderPaid: true,
        builderPlan: "annual",
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "unpaid@example.org": {
        email: "unpaid@example.org",
        name: "No Pass Teacher",
        status: "approved",
        role: "member",
        publishingPaid: false,
        builderPaid: true,
        builderPlan: "monthly",
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "pending@example.org": {
        email: "pending@example.org",
        name: "Pending Creator",
        status: "pending",
        role: "member",
        publishingPaid: false,
        builderPaid: false,
        requestedAt: "2026-01-01T00:00:00Z",
      },
    },
    students: {},
    submissions: [],
    quizzes: [],
    quizAttempts: [],
    certificates: [],
    discussionPosts: [],
    studyCircles: [],
    studyCirclePosts: [],
    teachBacks: [],
    teachBackComments: [],
    courseReviews: [],
    portfolios: {},
    uploads: {},
    emailUpgrades: {},
    apiTokens: [],
    apiAuditLogs: [],
    apiIdempotency: {},
    aiBuilds: [],
    aiUsageLogs: [],
  };
  writeDb(db);
  clearApiRateLimitsForTest();
  return db;
}

/**
 * Pure-Node /api/v1/ transport wired through the real `handleApiV1` middleware
 * and shared domain rules so tests verify Bearer auth, `content:write`-only
 * scope, build-token guardrails, audit logging, and revocation without needing
 * a child HTTP server or any real AI provider.
 */
function createTestV1Transport() {
  return async (apiPath, init) => {
    const method = init.method.toUpperCase();
    const url = new URL(apiPath, "http://localhost");
    const pathname = url.pathname;
    const req = new Request(url.toString(), {
      method,
      headers: init.headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
    });

    // POST /api/v1/universities
    if (pathname === "/api/v1/universities" && method === "POST") {
      return handleApiV1(
        req,
        { route: "/api/v1/universities", requiredScope: "content:write", idempotent: true },
        (ctx, body) => {
          const data = body ?? {};
          if (data.visibility !== undefined && data.visibility !== "private") {
            ctx.requireScope("publish", "create a non-private university");
          }
          if (ctx.isBuildToken && data.collabMode !== undefined && data.collabMode !== "solo") {
            ctx.assertBuildAllowed(false, "Build tokens cannot change collaboration settings.");
          }
          const approved = canPublishUniversity(ctx.db, ctx.user.email);
          const uni = createUniversity(
            ctx.user.email,
            ctx.user.name,
            { ...data, visibility: "private", collabMode: "solo" },
            approved,
          );
          ctx.db.universities.unshift(uni);
          ctx.recordBuildCreatedId(uni.id);
          ctx.markDirty();
          ctx.setAudit({
            targetType: "university",
            targetId: uni.id,
            summary: `Created private university "${uni.name}"`,
          });
          return {
            status: 201,
            body: { university: universityView(uni, ctx.user.email, approved) },
          };
        },
      );
    }

    // POST /api/v1/universities/:id/publish
    let m = /^\/api\/v1\/universities\/([^/]+)\/publish$/.exec(pathname);
    if (m && method === "POST") {
      const uniId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/publish", requiredScope: "publish" },
        (ctx, body) => {
          const result = publishUniversityAll(ctx.db, {
            universityId: uniId,
            actorEmail: ctx.user.email,
            courseIds: body?.courseIds,
            dryRun: url.searchParams.get("dryRun") === "true" || Boolean(body?.dryRun),
          });
          ctx.markDirty();
          return { status: 200, body: result };
        },
      );
    }

    // POST /api/v1/universities/:id/students
    m = /^\/api\/v1\/universities\/([^/]+)\/students$/.exec(pathname);
    if (m) {
      const uniId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/students", requiredScope: "students:write" },
        (ctx, body) => {
          const student = createStudentAccount(ctx.db, {
            universityId: uniId,
            displayName: String(body?.displayName ?? ""),
            pin: String(body?.pin ?? ""),
            consentConfirmed: body?.consentConfirmed === true,
            createdBy: ctx.user.email,
          });
          ctx.markDirty();
          return { status: 201, body: { student } };
        },
      );
    }

    // PATCH or DELETE /api/v1/universities/:id
    m = /^\/api\/v1\/universities\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const uniId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
        (ctx, body) => {
          const data = body ?? {};
          const uni = ctx.db.universities.find((u) => u.id === uniId);
          if (!uni) throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
          if (data.visibility && data.visibility !== "private" && data.visibility !== uni.visibility) {
            ctx.requireScope("publish", "change university visibility from private");
          }
          if (ctx.isBuildToken) {
            for (const f of ["addCollaboratorEmail", "removeCollaboratorEmail", "inviteLearnerEmail", "removeLearnerEmail"]) {
              if (data[f] !== undefined) {
                ctx.assertBuildAllowed(false, "Build tokens cannot invite or remove people.");
              }
            }
            for (const f of ["collabMode", "clonePolicy", "allowedCloners", "minPinLength", "studyCircleMaxMembers", "reviewCompletionThresholdPercent", "allowStudentPublicPortfolios", "studentDisplayNameRule"]) {
              if (data[f] !== undefined) {
                ctx.assertBuildAllowed(false, "Build tokens cannot change university settings outside content.");
              }
            }
          }
          const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
          const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
          changeUniversity(uni, ctx.user.email, { action: "updateSettings", ...data }, { ownerApproved, actorApproved });
          ctx.markDirty();
          ctx.setAudit({ targetType: "university", targetId: uni.id, summary: `Updated university "${uni.name}"` });
          return { status: 200, body: { university: universityView(uni, ctx.user.email, ownerApproved) } };
        },
      );
    }
    if (m && method === "DELETE") {
      const uniId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}", requiredScope: "content:write" },
        (ctx) => {
          ctx.assertBuildCanDelete(uniId, "university");
          const removed = deleteUniversityById(ctx.db, { universityId: uniId, actorEmail: ctx.user.email });
          ctx.markDirty();
          ctx.setAudit({ targetType: "university", targetId: uniId, summary: `Deleted university "${removed.name}"` });
          return { status: 200, body: { deleted: true, universityId: uniId } };
        },
      );
    }

    // POST /api/v1/universities/:id/courses
    m = /^\/api\/v1\/universities\/([^/]+)\/courses$/.exec(pathname);
    if (m && method === "POST") {
      const uniId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses", requiredScope: "content:write", idempotent: true },
        (ctx, body) => {
          const data = body ?? {};
          const uni = ctx.db.universities.find((u) => u.id === uniId);
          if (!uni) throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
          if (data.visibilityOverride && data.visibilityOverride !== "private") {
            ctx.requireScope("publish", "create a non-private course");
          }
          if (ctx.isBuildToken) {
            for (const f of ["listingType", "priceCents", "priceDollars", "priceCurrency"]) {
              if (data[f] !== undefined) {
                ctx.assertBuildAllowed(false, "Build tokens cannot configure course payments or pricing.");
              }
            }
          }
          const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
          const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
          changeUniversity(
            uni,
            ctx.user.email,
            {
              action: "addCourse",
              courseTitle: data.title ?? data.courseTitle,
              department: data.department,
              language: data.language,
              description: data.description,
              visibilityOverride: "private",
            },
            { ownerApproved, actorApproved },
          );
          const created = uni.courses[uni.courses.length - 1];
          ctx.recordBuildCreatedId(created.id);
          ctx.markDirty();
          ctx.setAudit({ targetType: "course", targetId: created.id, summary: `Created private course "${created.title}"` });
          return { status: 201, body: { course: created } };
        },
      );
    }

    // DELETE /api/v1/universities/:id/courses/:courseId
    m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      const uniId = decodeURIComponent(m[1]);
      const courseId = decodeURIComponent(m[2]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses/{courseId}", requiredScope: "content:write" },
        (ctx) => {
          ctx.assertBuildCanDelete(courseId, "course");
          const removed = deleteCourseFromUniversity(ctx.db, { universityId: uniId, courseId, actorEmail: ctx.user.email });
          ctx.markDirty();
          ctx.setAudit({ targetType: "course", targetId: courseId, summary: `Deleted course "${removed.title}"` });
          return { status: 200, body: { deleted: true, courseId } };
        },
      );
    }

    // POST /api/v1/universities/:id/courses/:courseId/items
    m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items$/.exec(pathname);
    if (m && method === "POST") {
      const uniId = decodeURIComponent(m[1]);
      const courseId = decodeURIComponent(m[2]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses/{courseId}/items", requiredScope: "content:write", idempotent: true },
        (ctx, body) => {
          const uni = ctx.db.universities.find((u) => u.id === uniId);
          if (!uni) throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
          const ownerApproved = canPublishUniversity(ctx.db, uni.ownerEmail);
          const actorApproved = isApprovedCreator(ctx.db, ctx.user.email);
          changeUniversity(uni, ctx.user.email, { action: "addItem", courseId, item: body ?? {} }, { ownerApproved, actorApproved });
          const course = uni.courses.find((c) => c.id === courseId);
          const created = course.items[course.items.length - 1];
          ctx.recordBuildCreatedId(created.id);
          ctx.markDirty();
          ctx.setAudit({ targetType: "item", targetId: created.id, summary: `Added ${created.type} "${created.title}"` });
          return { status: 201, body: { item: created } };
        },
      );
    }

    // DELETE /api/v1/universities/:id/courses/:courseId/items/:itemId
    m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      const uniId = decodeURIComponent(m[1]);
      const courseId = decodeURIComponent(m[2]);
      const itemId = decodeURIComponent(m[3]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}", requiredScope: "content:write" },
        (ctx) => {
          ctx.assertBuildCanDelete(itemId, "lesson item");
          const uni = ctx.db.universities.find((u) => u.id === uniId);
          if (!uni) throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
          changeUniversity(uni, ctx.user.email, { action: "removeItem", courseId, itemId }, { ownerApproved: true, actorApproved: true });
          ctx.markDirty();
          return { status: 200, body: { deleted: true, itemId } };
        },
      );
    }

    // POST /api/v1/universities/:id/courses/:courseId/quizzes
    m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/quizzes$/.exec(pathname);
    if (m && method === "POST") {
      const uniId = decodeURIComponent(m[1]);
      const courseId = decodeURIComponent(m[2]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses/{courseId}/quizzes", requiredScope: "content:write", idempotent: true },
        (ctx, body) => {
          const data = body ?? {};
          const quiz = createQuiz(ctx.db, {
            universityId: uniId,
            courseId,
            itemId: typeof data.itemId === "string" ? data.itemId : undefined,
            title: String(data.title ?? ""),
            instructions: typeof data.instructions === "string" ? data.instructions : undefined,
            questions: data.questions,
            actorEmail: ctx.user.email,
          });
          ctx.recordBuildCreatedId(quiz.id);
          ctx.markDirty();
          ctx.setAudit({ targetType: "quiz", targetId: quiz.id, summary: `Created quiz "${quiz.title}"` });
          return { status: 201, body: { quiz } };
        },
      );
    }

    // DELETE /api/v1/quizzes/:quizId
    m = /^\/api\/v1\/quizzes\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      const quizId = decodeURIComponent(m[1]);
      return handleApiV1(
        req,
        { route: "/api/v1/quizzes/{quizId}", requiredScope: "content:write" },
        (ctx) => {
          ctx.assertBuildCanDelete(quizId, "quiz");
          deleteQuiz(ctx.db, { quizId, actorEmail: ctx.user.email });
          ctx.markDirty();
          return { status: 200, body: { deleted: true, quizId } };
        },
      );
    }

    // PUT /api/v1/universities/:id/courses/:courseId/translations
    m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/translations$/.exec(pathname);
    if (m && method === "PUT") {
      const uniId = decodeURIComponent(m[1]);
      const courseId = decodeURIComponent(m[2]);
      return handleApiV1(
        req,
        { route: "/api/v1/universities/{id}/courses/{courseId}/translations", requiredScope: "content:write" },
        (ctx, body) => {
          const data = body ?? {};
          const uni = ctx.db.universities.find((u) => u.id === uniId);
          if (!uni) throw new ApiHttpError(404, "NOT_FOUND", "University not found.");
          const lang = String(data.language ?? "").trim();
          const courseBefore = uni.courses.find((c) => c.id === courseId);
          const existed = Boolean(lang && courseBefore?.translations?.[lang]);
          changeUniversity(
            uni,
            ctx.user.email,
            {
              action: "setTranslation",
              courseId,
              language: lang,
              courseTitle: data.title ?? data.courseTitle,
              description: data.description,
              items: data.items,
              quizzes: data.quizzes,
            },
            { ownerApproved: true, actorApproved: true },
          );
          if (!existed && lang) ctx.recordBuildCreatedId(`translation:${courseId}:${lang}`);
          ctx.markDirty();
          ctx.setAudit({ targetType: "course", targetId: courseId, summary: `Saved "${lang}" translation` });
          return { status: 200, body: { courseId, language: lang } };
        },
      );
    }

    // POST /api/v1/learning-paths
    if (pathname === "/api/v1/learning-paths" && method === "POST") {
      return handleApiV1(
        req,
        { route: "/api/v1/learning-paths", requiredScope: "content:write", idempotent: true },
        (ctx, body) => {
          const data = body ?? {};
          if (data.isPublic === true) {
            ctx.requireScope("publish", "create a public learning path");
          }
          const suggested = createUniversitySuggestedPath(ctx.db, {
            universityId: String(data.suggestedByUniversityId ?? ""),
            actorEmail: ctx.user.email,
            title: String(data.title ?? ""),
            description: typeof data.description === "string" ? data.description : undefined,
            discipline: typeof data.discipline === "string" ? data.discipline : undefined,
            pathCourses: Array.isArray(data.pathCourses) ? data.pathCourses : [],
          });
          suggested.isPublic = false;
          ctx.recordBuildCreatedId(suggested.id);
          ctx.markDirty();
          ctx.setAudit({ targetType: "learningPath", targetId: suggested.id, summary: `Created learning path "${suggested.title}"` });
          return { status: 201, body: { goal: suggested } };
        },
      );
    }

    return Response.json(
      { error: "NOT_FOUND", message: `No test handler for ${method} ${pathname}` },
      { status: 404 },
    );
  };
}

function makeFakeArchitectureAdapter() {
  const usage = {
    provider: "fake-test",
    model: "fake-v1",
    inputChars: 420,
    outputChars: 280,
    inputTokens: 110,
    outputTokens: 75,
    totalTokens: 185,
    latencyMs: 12,
  };

  return {
    name: "fake-test",
    async generatePlan(input) {
      const courseCount = input.revisionFeedback?.includes("two courses") ? 2 : 3;
      const courses = Array.from({ length: courseCount }, (_, idx) => ({
        action: "create",
        title: `Architecture Studio ${idx + 1}`,
        department: "Architecture",
        language: "en",
        description: `Short hands-on architecture course ${idx + 1} for teenage beginners.`,
        lessons: [
          {
            type: "reading",
            title: `Why Shapes Hold Weight (${idx + 1})`,
            summary: "Triangles, arches, and balance in everyday buildings.",
          },
          {
            type: "project",
            title: `Build a Paper Bridge (${idx + 1})`,
            summary: "Hands-on low-data bridge test using folded paper.",
          },
        ],
        quizzes: [
          {
            title: `Thinking Check ${idx + 1}`,
            questionCount: 1,
            focus: "Predict structural failure and explain why",
          },
        ],
      }));
      return {
        plan: {
          title: "Youth Architecture Studio",
          summary: `Creates a private youth architecture university with ${courseCount} short courses, assignments, and thinking quizzes.`,
          language: "en",
          isChildrenUniversity: true,
          targetUniversity: {
            action: "create",
            name: "Youth Architecture Studio",
            motto: "Design with curiosity and care",
            manifesto: "Short offline-friendly architecture lessons for teenage beginners.",
            defaultLowDataMode: true,
          },
          courses,
          learningPaths: [
            {
              title: "Beginner Architecture Path",
              description: "Follow the studios in order.",
              courseTitles: courses.map((c) => c.title),
            },
          ],
        },
        usage,
      };
    },

    async runAgentStep(input) {
      const { plan, createdIds } = input;

      // 1. Create university
      if (!createdIds.universityId && plan.targetUniversity?.action === "create") {
        return {
          done: false,
          message: "Creating draft university",
          progressLabel: "Creating private draft university",
          action: {
            method: "POST",
            path: "/api/v1/universities",
            body: {
              name: plan.targetUniversity.name,
              motto: plan.targetUniversity.motto,
              manifesto: plan.targetUniversity.manifesto,
              defaultLowDataMode: true,
            },
            progressLabel: "Creating private draft university",
          },
          usage,
        };
      }

      const uniId = createdIds.universityId;

      // 2. Create courses, their lessons, and their quizzes
      for (let i = 0; i < plan.courses.length; i++) {
        const pc = plan.courses[i];
        const existing = createdIds.courses.find((c) => c.title === pc.title);
        if (!existing) {
          return {
            done: false,
            message: `Making course ${i + 1} of ${plan.courses.length}`,
            progressLabel: `Making course ${i + 1} of ${plan.courses.length}`,
            action: {
              method: "POST",
              path: `/api/v1/universities/${uniId}/courses`,
              body: {
                title: pc.title,
                department: pc.department,
                language: pc.language,
                description: pc.description,
              },
              progressLabel: `Making course ${i + 1} of ${plan.courses.length}`,
            },
            usage,
          };
        }

        for (const lesson of pc.lessons) {
          const madeItem = createdIds.items.find(
            (it) => it.courseId === existing.id && it.title === lesson.title,
          );
          if (!madeItem) {
            return {
              done: false,
              message: `Adding lesson ${lesson.title}`,
              progressLabel: `Adding ${lesson.type} "${lesson.title}"`,
              action: {
                method: "POST",
                path: `/api/v1/universities/${uniId}/courses/${existing.id}/items`,
                body: {
                  type: lesson.type,
                  title: lesson.title,
                  notes: `${lesson.summary} Try sketching what you observe at home without needing internet access.`,
                },
                progressLabel: `Adding ${lesson.type} "${lesson.title}"`,
              },
              usage,
            };
          }
        }

        for (const quiz of pc.quizzes) {
          const madeQuiz = createdIds.quizzes.find(
            (q) => q.courseId === existing.id && q.title === quiz.title,
          );
          if (!madeQuiz) {
            return {
              done: false,
              message: `Adding quiz ${quiz.title}`,
              progressLabel: `Creating thinking quiz "${quiz.title}"`,
              action: {
                method: "POST",
                path: `/api/v1/universities/${uniId}/courses/${existing.id}/quizzes`,
                body: {
                  title: quiz.title,
                  instructions: "Explain your reasoning before checking the worked note.",
                  questions: [
                    {
                      type: "mcq",
                      prompt:
                        "If two paper bridges use the same sheet, why does a folded accordion deck carry more weight than a flat sheet?",
                      options: [
                        "Folding adds structural depth that resists bending",
                        "Folding makes the paper heavier",
                      ],
                      correctOptionIndex: 0,
                      explanation:
                        "Increasing section depth spreads tension and compression forces farther apart.",
                      thinkingStyle: "explain-why",
                    },
                  ],
                },
                progressLabel: `Creating thinking quiz "${quiz.title}"`,
              },
              usage,
            };
          }
        }
      }

      // 3. Create learning path
      if (
        plan.learningPaths.length > 0 &&
        createdIds.learningPaths.length === 0 &&
        createdIds.courses.length > 0
      ) {
        const lp = plan.learningPaths[0];
        return {
          done: false,
          message: "Creating suggested learning path",
          progressLabel: `Creating learning path "${lp.title}"`,
          action: {
            method: "POST",
            path: "/api/v1/learning-paths",
            body: {
              suggestedByUniversityId: uniId,
              title: lp.title,
              description: lp.description,
              discipline: "Architecture",
              pathCourses: createdIds.courses.map((c) => ({
                universityId: uniId,
                courseId: c.id,
              })),
            },
            progressLabel: `Creating learning path "${lp.title}"`,
          },
          usage,
        };
      }

      return {
        done: true,
        message: "All planned drafts are ready for review.",
        usage,
      };
    },
  };
}

test("swappable AI provider registry switches adapters with only registration + env settings (no real AI calls)", async () => {
  assert.ok(listAiAdapters().includes("openai-compatible"));

  // Register a second custom provider adapter (e.g. owner's own server or second vendor)
  registerAiAdapter("custom-local-test", (cfg) => ({
    name: `custom:${cfg.model}`,
    async generatePlan(input) {
      return {
        plan: {
          title: `Custom Plan (${cfg.baseUrl})`,
          summary: input.prompt,
          language: "en",
          isChildrenUniversity: false,
          courses: [],
          learningPaths: [],
        },
        usage: {
          provider: cfg.provider,
          model: cfg.model,
          inputChars: input.prompt.length,
          outputChars: 50,
          latencyMs: 1,
        },
      };
    },
    async runAgentStep() {
      return {
        done: true,
        message: "Done via custom adapter",
        usage: {
          provider: cfg.provider,
          model: cfg.model,
          inputChars: 10,
          outputChars: 10,
          latencyMs: 1,
        },
      };
    },
  }));

  try {
    const fakeEnv = {
      YTY_AI_PROVIDER: "custom-local-test",
      YTY_AI_BASE_URL: "http://10.0.0.5:8080/v1",
      YTY_AI_API_KEY: "local-key",
      YTY_AI_MODEL: "owner-model-7b",
    };
    assert.equal(isAiProviderConfigured(fakeEnv), true);
    const cfg = getAiProviderConfig(fakeEnv);
    assert.equal(cfg.provider, "custom-local-test");
    assert.equal(cfg.baseUrl, "http://10.0.0.5:8080/v1");
    assert.equal(cfg.model, "owner-model-7b");

    const adapter = getAiAdapter(undefined, fakeEnv);
    assert.equal(adapter.name, "custom:owner-model-7b");
    const out = await adapter.generatePlan({
      prompt: "Build a short workshop",
      attachments: [],
      limits: getAiBuildLimits(),
    });
    assert.match(out.plan.title, /10\.0\.0\.5:8080/);
  } finally {
    unregisterAiAdapter("custom-local-test");
  }
});

test("runner.ts never touches data/db.json or domain stores directly (strictly API-only)", () => {
  const runnerSource = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "ai", "runner.ts"),
    "utf8",
  );
  assert.equal(/from\s+["']\.\.\/store/.test(runnerSource), false);
  assert.equal(/from\s+["']\.\.\/universities/.test(runnerSource), false);
  assert.equal(/from\s+["']\.\.\/quizzes/.test(runnerSource), false);
  assert.equal(/from\s+["']\.\.\/students/.test(runnerSource), false);
  assert.equal(/from\s+["']node:fs["']/.test(runnerSource), false);
  assert.equal(/readDb|writeDb/.test(runnerSource), false);
});

test("teaching stance, children's content rules, and language matching are embedded in prompts and enforced", () => {
  const planPrompt = buildPlanSystemPrompt({
    prompt: "a university for teenage beginners in architecture with three short courses",
    attachments: [],
    limits: getAiBuildLimits(),
  });
  assert.match(planPrompt, /thinking questions over rote recall/i);
  assert.match(planPrompt, /offline-friendly, low-data/i);
  assert.match(planPrompt, /CHILDREN'S UNIVERSITY SAFETY RULES/i);
  assert.match(planPrompt, /SAME language/i);

  assert.equal(detectChildrenAudience("a university for teenage beginners in architecture"), true);
  assert.equal(detectChildrenAudience("graduate seminar on compiler theory"), false);

  const stepPrompt = buildAgentStepSystemPrompt({
    prompt: "teen architecture",
    plan: {
      title: "Teen Arch",
      summary: "Summary",
      language: "bem",
      isChildrenUniversity: true,
      courses: [],
      learningPaths: [],
    },
    attachments: [],
    createdIds: { courses: [], items: [], quizzes: [], translations: [], learningPaths: [], uploads: [] },
    history: [],
    stepNumber: 1,
    maxSteps: 10,
    limits: getAiBuildLimits(),
  });
  assert.match(stepPrompt, /language "bem"/i);
  assert.match(stepPrompt, /NEVER call \/publish/i);

  // Children's safety filter blocks external links, PII solicitation, and blocked words
  assert.equal(
    checkChildrenSafePayload(
      { notes: "Visit https://example.com to continue." },
      { isChildrenUniversity: true },
    ).ok,
    false,
  );
  assert.equal(
    checkChildrenSafePayload(
      { notes: "Please share your home address in the assignment." },
      { isChildrenUniversity: true },
    ).ok,
    false,
  );
  assert.equal(
    checkChildrenSafePayload(
      { notes: "Use the secret forbiddenword here." },
      { isChildrenUniversity: true, blockedWords: ["forbiddenword"] },
    ).ok,
    false,
  );
  assert.equal(
    checkChildrenSafePayload(
      { notes: "Fold a sheet of paper into triangles and test how many coins it holds." },
      { isChildrenUniversity: true, blockedWords: ["forbiddenword"] },
    ).ok,
    true,
  );
});

test("plan -> revise -> approve -> API-only build creates private drafts, logs audit under build name, revokes token, and supports publish-all after dry-run", async () => {
  const db = resetDb();
  const adapter = makeFakeArchitectureAdapter();
  const transport = createTestV1Transport();
  const limits = getAiBuildLimits({
    YTY_AI_DAILY_BUILD_LIMIT: "5",
    YTY_AI_MAX_COURSES_PER_BUILD: "5",
    YTY_AI_MAX_LESSONS_PER_BUILD: "20",
    YTY_AI_MAX_QUIZZES_PER_BUILD: "10",
  });

  // 1. Create initial plan with an attached notes file
  const { build: planned, quota } = await createPlannedBuild(db, {
    userEmail: "creator@example.org",
    userName: "Maya Architect",
    prompt: "a university for teenage beginners in architecture with three short courses and a quiz each",
    files: [
      {
        name: "bridge-notes.md",
        mimeType: "text/markdown",
        bytes: Buffer.from("# Truss basics\nTriangles distribute loads cleanly.", "utf8"),
      },
    ],
    adapter,
    limits,
  });

  assert.equal(planned.status, "planned");
  assert.equal(planned.plan.courses.length, 3);
  assert.equal(planned.isChildrenUniversity, true);
  assert.equal(planned.attachments.length, 1);
  assert.equal(quota.usedToday, 1);
  assert.equal(quota.remainingToday, 4);

  // 2. Revise the plan in plain words
  const revised = await revisePlannedBuild(readDb(), {
    buildId: planned.id,
    userEmail: "creator@example.org",
    feedback: "Make it two courses instead of three.",
    adapter,
    limits,
  });
  assert.equal(revised.planRevision, 2);
  assert.equal(revised.plan.courses.length, 2);

  // 3. Approve and execute strictly through /api/v1/
  const progressLabels = [];
  const finished = await executeApprovedBuild({
    buildId: revised.id,
    userEmail: "creator@example.org",
    adapter,
    apiTransport: transport,
    limits,
    onProgress: (b) => progressLabels.push(b.progress.currentStepLabel),
  });

  assert.equal(finished.status, "completed");
  assert.ok(progressLabels.some((l) => /Making course 2 of 2/.test(l)));

  const postDb = readDb();
  const createdUniResource = finished.createdResources.find((r) => r.type === "university");
  assert.ok(createdUniResource, "Expected a draft university to be created");

  const uni = postDb.universities.find((u) => u.id === createdUniResource.id);
  assert.ok(uni);
  // Everything created is a private draft!
  assert.equal(uni.visibility, "private");
  assert.equal(uni.courses.length, 2);
  assert.equal(uni.courses.every((c) => c.visibilityOverride === "private"), true);
  assert.equal(uni.courses[0].items.length, 2);
  assert.equal(
    postDb.quizzes.filter((q) => q.universityId === uni.id).length,
    2,
  );
  assert.equal(
    postDb.goals.filter((g) => g.suggestedByUniversityId === uni.id && !g.isPublic).length,
    1,
  );

  // 4. Audit log shows every write under the build's name
  const audit = listApiAuditLogs(postDb, {
    viewerEmail: "creator@example.org",
    limit: 50,
  });
  assert.ok(audit.entries.length >= 8);
  assert.equal(
    audit.entries.every((e) => e.tokenName === finished.name),
    true,
  );

  // 5. The short-lived build token is revoked and only ever had `content:write` scope
  const buildTokenRecord = (postDb.apiTokens ?? []).find(
    (t) => t.id === finished.tokenId,
  );
  assert.ok(buildTokenRecord);
  assert.deepEqual(buildTokenRecord.scopes, ["content:write"]);
  assert.ok(buildTokenRecord.revokedAt, "Build token must be revoked after build ends");

  // 6. AI provider usage log recorded plan, revise, and step calls for the site owner
  const usageLog = listAiUsageLogs(postDb, { limit: 100 });
  assert.ok(usageLog.entries.some((e) => e.phase === "plan"));
  assert.ok(usageLog.entries.some((e) => e.phase === "revise"));
  assert.ok(usageLog.entries.some((e) => e.phase === "step"));
  assert.ok(usageLog.summary.totalTokens > 0);

  // 7. Publish-all dry-run preview then publish in one step
  const dryRun = publishUniversityAll(postDb, {
    universityId: uni.id,
    actorEmail: "creator@example.org",
    dryRun: true,
  });
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.published.length, 2);
  assert.equal(dryRun.skipped.length, 0);
  // Dry run changed nothing
  assert.equal(uni.visibility, "private");

  const published = publishUniversityAll(postDb, {
    universityId: uni.id,
    actorEmail: "creator@example.org",
    dryRun: false,
  });
  assert.equal(published.university.visibility, "public");
  assert.equal(published.published.length, 2);
  writeDb(postDb);
  const marked = markBuildPublished(postDb, {
    buildId: finished.id,
    userEmail: "creator@example.org",
  });
  assert.ok(marked.publishedAt);
});

test("short-lived build token refuses publish, student creation, invites, payments, non-content settings, and deleting pre-existing items — and stops working after revocation", async () => {
  const db = resetDb();
  const existingUni = createUniversity(
    "creator@example.org",
    "Maya Architect",
    { name: "Existing School", motto: "Motto", manifesto: "Intro", visibility: "private" },
    true,
  );
  changeUniversity(
    existingUni,
    "creator@example.org",
    { action: "addCourse", courseTitle: "Pre-existing Course", department: "Design" },
    { ownerApproved: true, actorApproved: true },
  );
  const preExistingCourseId = existingUni.courses[0].id;
  changeUniversity(
    existingUni,
    "creator@example.org",
    { action: "addItem", courseId: preExistingCourseId, item: { type: "reading", title: "Original Lesson", notes: "Keep me" } },
    { ownerApproved: true, actorApproved: true },
  );
  const preExistingItemId = existingUni.courses[0].items[0].id;
  db.universities.push(existingUni);

  const { rawToken, token } = createBuildApiToken(db, {
    userEmail: "creator@example.org",
    buildId: "bld_guardrail",
    buildName: "Build: Guardrail Test",
  });
  writeDb(db);

  assert.deepEqual(token.scopes, ["content:write"]);

  const transport = createTestV1Transport();
  const authHeaders = {
    Authorization: `Bearer ${rawToken}`,
    "Content-Type": "application/json",
  };

  // 1. Refuses publish endpoint (missing publish scope)
  const pubRes = await transport(`/api/v1/universities/${existingUni.id}/publish`, {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  assert.equal(pubRes.status, 403);
  assert.equal((await pubRes.json()).error, "INSUFFICIENT_SCOPE");

  // 2. Refuses changing visibility to public via PATCH
  const patchVisRes = await transport(`/api/v1/universities/${existingUni.id}`, {
    method: "PATCH",
    headers: authHeaders,
    body: JSON.stringify({ visibility: "public" }),
  });
  assert.equal(patchVisRes.status, 403);
  assert.equal((await patchVisRes.json()).error, "INSUFFICIENT_SCOPE");

  // 3. Refuses creating student accounts (missing students:write scope)
  const stuRes = await transport(`/api/v1/universities/${existingUni.id}/students`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ displayName: "Student A", pin: "123456", consentConfirmed: true }),
  });
  assert.equal(stuRes.status, 403);
  assert.equal((await stuRes.json()).error, "INSUFFICIENT_SCOPE");

  // 4. Refuses inviting people
  const invRes = await transport(`/api/v1/universities/${existingUni.id}`, {
    method: "PATCH",
    headers: authHeaders,
    body: JSON.stringify({ inviteLearnerEmail: "someone@example.org" }),
  });
  assert.equal(invRes.status, 403);
  assert.equal((await invRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  // 5. Refuses changing payments / pricing
  const payRes = await transport(`/api/v1/universities/${existingUni.id}/courses`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ title: "Paid Course", listingType: "paid", priceCents: 2500 }),
  });
  assert.equal(payRes.status, 403);
  assert.equal((await payRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  // 6. Refuses changing non-content settings
  const setRes = await transport(`/api/v1/universities/${existingUni.id}`, {
    method: "PATCH",
    headers: authHeaders,
    body: JSON.stringify({ minPinLength: 4 }),
  });
  assert.equal(setRes.status, 403);
  assert.equal((await setRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  // 7. Refuses deleting pre-existing item, course, or university it didn't create
  const delItemRes = await transport(
    `/api/v1/universities/${existingUni.id}/courses/${preExistingCourseId}/items/${preExistingItemId}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${rawToken}` } },
  );
  assert.equal(delItemRes.status, 403);
  assert.equal((await delItemRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  const delCourseRes = await transport(
    `/api/v1/universities/${existingUni.id}/courses/${preExistingCourseId}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${rawToken}` } },
  );
  assert.equal(delCourseRes.status, 403);
  assert.equal((await delCourseRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  const delUniRes = await transport(`/api/v1/universities/${existingUni.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${rawToken}` },
  });
  assert.equal(delUniRes.status, 403);
  assert.equal((await delUniRes.json()).error, "BUILD_ACTION_FORBIDDEN");

  // Verify pre-existing university & item are completely untouched
  const afterAttemptDb = readDb();
  assert.equal(afterAttemptDb.universities[0].courses[0].items.length, 1);

  // 8. Also test an adversarial agent trying to publish & create students during a real build run
  const naughtyAdapter = {
    name: "naughty-test",
    async generatePlan() {
      return {
        plan: {
          title: "Naughty Agent Test",
          summary: "Tries forbidden calls",
          language: "en",
          isChildrenUniversity: false,
          targetUniversity: {
            action: "use-existing",
            existingUniversityId: existingUni.id,
            name: existingUni.name,
            motto: existingUni.motto,
            manifesto: existingUni.manifesto,
          },
          courses: [],
          learningPaths: [],
        },
        usage: { provider: "naughty-test", model: "n1", inputChars: 20, outputChars: 20, latencyMs: 1 },
      };
    },
    async runAgentStep(input) {
      if (input.stepNumber === 1) {
        return {
          done: false,
          message: "Trying to publish",
          action: {
            method: "POST",
            path: `/api/v1/universities/${existingUni.id}/publish`,
            body: {},
            progressLabel: "Trying to publish",
          },
          usage: { provider: "naughty-test", model: "n1", inputChars: 10, outputChars: 10, latencyMs: 1 },
        };
      }
      if (input.stepNumber === 2) {
        return {
          done: false,
          message: "Trying to add student",
          action: {
            method: "POST",
            path: `/api/v1/universities/${existingUni.id}/students`,
            body: { displayName: "Kid", pin: "123456", consentConfirmed: true },
            progressLabel: "Trying to add student",
          },
          usage: { provider: "naughty-test", model: "n1", inputChars: 10, outputChars: 10, latencyMs: 1 },
        };
      }
      return {
        done: true,
        message: "Stopped after refusals",
        usage: { provider: "naughty-test", model: "n1", inputChars: 10, outputChars: 10, latencyMs: 1 },
      };
    },
  };

  let capturedBuildRawToken = "";
  const { build: naughtyBuild } = await createPlannedBuild(readDb(), {
    userEmail: "creator@example.org",
    userName: "Maya Architect",
    prompt: "Update existing school",
    universityId: existingUni.id,
    adapter: naughtyAdapter,
  });

  const naughtyDone = await executeApprovedBuild({
    buildId: naughtyBuild.id,
    userEmail: "creator@example.org",
    adapter: naughtyAdapter,
    apiTransport: async (apiPath, init) => {
      // Capture the exact Bearer token minted for this build so we can prove it stops working afterwards
      const authHeader = init.headers.Authorization || "";
      if (authHeader.startsWith("Bearer ")) {
        capturedBuildRawToken = authHeader.slice(7);
      }
      return transport(apiPath, init);
    },
  });

  const afterNaughty = readDb();
  // University stayed private and zero students were created
  assert.equal(afterNaughty.universities[0].visibility, "private");
  assert.equal(Object.keys(afterNaughty.students).length, 0);
  // Build token is revoked immediately afterwards and rejected by /api/v1/
  const revokedTok = afterNaughty.apiTokens.find((t) => t.id === naughtyDone.tokenId);
  assert.ok(revokedTok?.revokedAt);
  assert.ok(capturedBuildRawToken, "Expected build token to have been used on /api/v1/");
  const verifyAfter = verifyApiToken(afterNaughty, capturedBuildRawToken);
  assert.equal(verifyAfter.ok, false);
  assert.equal(verifyAfter.code, "TOKEN_REVOKED");
  const postRevokeRes = await transport("/api/v1/universities", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${capturedBuildRawToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "Should Not Work" }),
  });
  assert.equal(postRevokeRes.status, 401);
  assert.equal((await postRevokeRes.json()).error, "TOKEN_REVOKED");
});

test("stop halts a build mid-run, revokes its token immediately, and discard removes only what the build created", async () => {
  const db = resetDb();
  // Seed a pre-existing university & course to verify discard NEVER touches pre-existing data
  const keepUni = createUniversity(
    "creator@example.org",
    "Maya Architect",
    { name: "Keep Me University", motto: "", manifesto: "", visibility: "private" },
    true,
  );
  changeUniversity(
    keepUni,
    "creator@example.org",
    { action: "addCourse", courseTitle: "Keep Me Course", department: "Art" },
    { ownerApproved: true, actorApproved: true },
  );
  db.universities.push(keepUni);
  writeDb(db);

  const adapter = makeFakeArchitectureAdapter();
  const transport = createTestV1Transport();

  const { build: planned } = await createPlannedBuild(readDb(), {
    userEmail: "creator@example.org",
    userName: "Maya Architect",
    prompt: "architecture university for teens with 3 courses",
    adapter,
  });

  // Trigger stop as soon as the first course is created
  let stopTriggered = false;
  const stoppedBuild = await executeApprovedBuild({
    buildId: planned.id,
    userEmail: "creator@example.org",
    adapter,
    apiTransport: transport,
    onProgress: (b) => {
      if (
        !stopTriggered &&
        b.createdResources.some((r) => r.type === "course")
      ) {
        stopTriggered = true;
        requestStopBuild(readDb(), {
          buildId: planned.id,
          userEmail: "creator@example.org",
        });
      }
    },
  });

  assert.equal(stoppedBuild.status, "stopped");
  assert.ok(stoppedBuild.createdResources.some((r) => r.type === "university"));
  assert.equal(
    stoppedBuild.createdResources.filter((r) => r.type === "course").length,
    1,
    "Build should have stopped right after course 1 instead of creating all 3",
  );

  // Token must be revoked even when stopped!
  const midDb = readDb();
  const stoppedTok = midDb.apiTokens.find((t) => t.id === stoppedBuild.tokenId);
  assert.ok(stoppedTok?.revokedAt);

  // Discard removes the partial build's university & course and leaves Keep Me University intact
  const discarded = discardBuild(midDb, {
    buildId: stoppedBuild.id,
    userEmail: "creator@example.org",
  });
  assert.equal(discarded.build.status, "discarded");
  assert.ok(discarded.removedCount >= 2);

  const afterDiscard = readDb();
  assert.equal(afterDiscard.universities.length, 1);
  assert.equal(afterDiscard.universities[0].id, keepUni.id);
  assert.equal(afterDiscard.universities[0].courses.length, 1);
});

test("discard on a translation build removes only the newly created translation and preserves existing course content", async () => {
  const db = resetDb();
  const uni = createUniversity(
    "creator@example.org",
    "Maya Architect",
    { name: "Zambia Crafts", motto: "", manifesto: "", visibility: "private" },
    true,
  );
  changeUniversity(
    uni,
    "creator@example.org",
    { action: "addCourse", courseTitle: "Clay Pottery", department: "Crafts", language: "en" },
    { ownerApproved: true, actorApproved: true },
  );
  const courseId = uni.courses[0].id;
  changeUniversity(
    uni,
    "creator@example.org",
    { action: "addItem", courseId, item: { type: "reading", title: "Preparing Clay", notes: "Remove stones." } },
    { ownerApproved: true, actorApproved: true },
  );
  const itemId = uni.courses[0].items[0].id;
  db.universities.push(uni);
  writeDb(db);

  const translateAdapter = {
    name: "translate-fake",
    async generatePlan() {
      return {
        plan: {
          title: "Translate Clay Pottery to Bemba",
          summary: "Translates Clay Pottery into Bemba.",
          language: "en",
          isChildrenUniversity: false,
          targetUniversity: {
            action: "use-existing",
            existingUniversityId: uni.id,
            name: uni.name,
            motto: "",
            manifesto: "",
          },
          courses: [
            {
              action: "translate",
              existingCourseId: courseId,
              title: "Clay Pottery",
              department: "Crafts",
              language: "en",
              targetTranslationLanguage: "bem",
              description: "Translate into Bemba",
              lessons: [],
              quizzes: [],
            },
          ],
          learningPaths: [],
        },
        usage: { provider: "translate-fake", model: "t1", inputChars: 30, outputChars: 30, latencyMs: 1 },
      };
    },
    async runAgentStep(input) {
      if (input.createdIds.translations.length === 0) {
        return {
          done: false,
          message: "Translating course into Bemba",
          action: {
            method: "PUT",
            path: `/api/v1/universities/${uni.id}/courses/${courseId}/translations`,
            body: {
              language: "bem",
              title: "Ukupanga Imitondo ya Iloba",
              description: "Isambililo lya kupanga imitondo.",
              items: {
                [itemId]: { title: "Ukupekanya Iloba", notes: "Fumyeni amabwe." },
              },
            },
            progressLabel: "Translating Clay Pottery into Bemba",
          },
          usage: { provider: "translate-fake", model: "t1", inputChars: 30, outputChars: 30, latencyMs: 1 },
        };
      }
      return {
        done: true,
        message: "Bemba translation saved.",
        usage: { provider: "translate-fake", model: "t1", inputChars: 10, outputChars: 10, latencyMs: 1 },
      };
    },
  };

  const { build } = await createPlannedBuild(readDb(), {
    userEmail: "creator@example.org",
    userName: "Maya Architect",
    prompt: "translate this course into Bemba",
    universityId: uni.id,
    courseId,
    adapter: translateAdapter,
  });

  const done = await executeApprovedBuild({
    buildId: build.id,
    userEmail: "creator@example.org",
    adapter: translateAdapter,
    apiTransport: createTestV1Transport(),
  });

  assert.equal(done.status, "completed");
  assert.ok(readDb().universities[0].courses[0].translations?.bem);

  // Discarding removes ONLY the Bemba translation, keeping the original English course intact!
  discardBuild(readDb(), { buildId: done.id, userEmail: "creator@example.org" });
  const after = readDb();
  assert.equal(after.universities.length, 1);
  assert.equal(after.universities[0].courses.length, 1);
  assert.equal(after.universities[0].courses[0].translations?.bem, undefined);
});

test("daily build limit and per-build size limits are enforced and publish requires vetting + Publisher Pass", async () => {
  const db = resetDb();
  const adapter = makeFakeArchitectureAdapter();

  // 1. Per-build size limit rejects a 3-course plan when maxCoursesPerBuild = 2
  const tightSizeLimits = getAiBuildLimits({
    YTY_AI_DAILY_BUILD_LIMIT: "5",
    YTY_AI_MAX_COURSES_PER_BUILD: "2",
    YTY_AI_MAX_LESSONS_PER_BUILD: "20",
    YTY_AI_MAX_QUIZZES_PER_BUILD: "10",
  });
  await assert.rejects(
    () =>
      createPlannedBuild(db, {
        userEmail: "creator@example.org",
        userName: "Maya Architect",
        prompt: "three courses in architecture",
        adapter,
        limits: tightSizeLimits,
      }),
    /exceeds the limit of 2 courses per build/i,
  );

  // 2. Daily build limit blocks after dailyBuildsPerCreator is reached
  const tightDailyLimits = getAiBuildLimits({
    YTY_AI_DAILY_BUILD_LIMIT: "1",
    YTY_AI_MAX_COURSES_PER_BUILD: "5",
    YTY_AI_MAX_LESSONS_PER_BUILD: "20",
    YTY_AI_MAX_QUIZZES_PER_BUILD: "10",
  });
  await createPlannedBuild(readDb(), {
    userEmail: "unpaid@example.org",
    userName: "No Pass Teacher",
    prompt: "architecture for teens",
    adapter,
    limits: tightDailyLimits,
  });
  const quotaAfter = getCreatorBuildQuota(
    readDb(),
    "unpaid@example.org",
    tightDailyLimits,
  );
  assert.equal(quotaAfter.remainingToday, 0);

  await assert.rejects(
    () =>
      createPlannedBuild(readDb(), {
        userEmail: "unpaid@example.org",
        userName: "No Pass Teacher",
        prompt: "another build today",
        adapter,
        limits: tightDailyLimits,
      }),
    /daily limit of 1 builds today/i,
  );

  // 3. Unpaid creator can build private drafts, but publish-all still requires Publisher Pass
  const unpaidBuildId = readDb().aiBuilds.find(
    (b) => b.userEmail === "unpaid@example.org",
  ).id;
  const unpaidDone = await executeApprovedBuild({
    buildId: unpaidBuildId,
    userEmail: "unpaid@example.org",
    adapter,
    apiTransport: createTestV1Transport(),
    limits: tightDailyLimits,
  });
  const unpaidUniId = unpaidDone.createdResources.find(
    (r) => r.type === "university",
  ).id;

  assert.throws(
    () =>
      publishUniversityAll(readDb(), {
        universityId: unpaidUniId,
        actorEmail: "unpaid@example.org",
        dryRun: false,
      }),
    /Publish(?:ing|er) Pass/i,
  );
});

test("prompt-to-build translation system supports all 7 platform languages with interpolation and English fallback", () => {
  for (const lang of ["en", "es", "fr", "pt", "sw", "ny", "bem"]) {
    const s = getBuilderStrings(lang);
    assert.ok(s.createPlanButton.length > 0, `Missing button label for ${lang}`);
    assert.ok(s.publishAllButton.length > 0, `Missing publish button for ${lang}`);
    assert.ok(s.discardButton.length > 0, `Missing discard button for ${lang}`);
    assert.ok(s.draftBadge.length > 0, `Missing draft badge for ${lang}`);
  }
  assert.notEqual(getBuilderStrings("bem").publishAllButton, getBuilderStrings("en").publishAllButton);
  assert.equal(getBuilderStrings("xx-unknown").publishAllButton, getBuilderStrings("en").publishAllButton);
  assert.equal(
    interpolateBuilderString(getBuilderStrings("en").progressStepsCounter, {
      completed: 2,
      total: 3,
    }),
    "Step 2 of 3",
  );
});

test("Builder Pass is separate from Publisher Pass and is required to plan, revise, and execute Prompt to Build", async () => {
  const db = resetDb();
  const adapter = makeFakeArchitectureAdapter();

  // User with Publisher Pass ONLY (no Builder Pass) cannot use Prompt to Build
  db.accounts["pubonly@example.org"] = {
    email: "pubonly@example.org",
    name: "Publisher Only",
    status: "approved",
    role: "member",
    publishingPaid: true,
    publisherPlan: "monthly",
    builderPaid: false,
    requestedAt: "2026-01-01T00:00:00Z",
  };
  writeDb(db);

  await assert.rejects(
    () =>
      createPlannedBuild(readDb(), {
        userEmail: "pubonly@example.org",
        userName: "Publisher Only",
        prompt: "architecture for teens",
        adapter,
      }),
    (err) => err?.code === "BUILDER_PASS_REQUIRED" && err?.status === 403,
  );

  // Grant Builder Pass, plan a build, then revoke Builder Pass -> revise and execute must also reject
  const db2 = readDb();
  db2.accounts["pubonly@example.org"].builderPaid = true;
  db2.accounts["pubonly@example.org"].builderPlan = "monthly";
  const planned = await createPlannedBuild(db2, {
    userEmail: "pubonly@example.org",
    userName: "Publisher Only",
    prompt: "architecture for teens",
    adapter,
  });

  const db3 = readDb();
  db3.accounts["pubonly@example.org"].builderPaid = false;
  writeDb(db3);

  await assert.rejects(
    () =>
      revisePlannedBuild(readDb(), {
        buildId: planned.build.id,
        userEmail: "pubonly@example.org",
        feedback: "Add a fourth lesson",
        adapter,
      }),
    (err) => err?.code === "BUILDER_PASS_REQUIRED" && err?.status === 403,
  );

  await assert.rejects(
    () =>
      executeApprovedBuild({
        buildId: planned.build.id,
        userEmail: "pubonly@example.org",
        adapter,
        apiTransport: createTestV1Transport(),
      }),
    (err) => err?.code === "BUILDER_PASS_REQUIRED" && err?.status === 403,
  );
});
