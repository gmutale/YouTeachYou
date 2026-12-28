import assert from "node:assert/strict";
import test from "node:test";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import {
  applyPathMutationToGoal,
  buildLearningPathView,
  canEditGoalOrPath,
  copyGoalOrSuggestedPath,
  createUniversitySuggestedPath,
  getAvailableCoursesForLearner,
  getTeacherLearnerPathProgress,
  getVisibleSuggestedPaths,
  LearningPathError,
  validateAndBuildPathSteps,
} from "../src/lib/learningPaths.ts";
import {
  computeLearningPathMapLayout,
  hasPrerequisiteCycle,
  learningPathViewToOfflineSnapshot,
  offlineSnapshotToPathView,
} from "../src/lib/learningPathsShared.ts";
import {
  changeOfflinePin,
  lockAllOfflineKeys,
  migrateOfflineIdentity,
  registerOfflineAccount,
  resetOfflineAccountPin,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  loadOfflineLearningPaths,
  removeOfflineLearningPath,
  saveOfflineLearningPath,
  syncOfflineLearningPaths,
} from "../src/lib/offlinePaths.ts";
import {
  createPathTranslator,
  resolvePathLanguage,
} from "../src/lib/pathI18n.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { changeUniversity, universityView } from "../src/lib/universities.ts";

function makeFixtureDb() {
  const db = JSON.parse(JSON.stringify(INITIAL_DB));

  // Two distinct public universities with courses (and translations) so a learner
  // can build a 4-course path spanning two universities.
  db.accounts["teacher-a@example.org"] = {
    email: "teacher-a@example.org",
    name: "Teacher A",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-01-01T00:00:00Z",
  };
  db.accounts["teacher-b@example.org"] = {
    email: "teacher-b@example.org",
    name: "Teacher B",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-01-01T00:00:00Z",
  };
  db.accounts["learner@example.org"] = {
    email: "learner@example.org",
    name: "Sam Learner",
    status: "approved",
    role: "member",
    publishingPaid: false,
    requestedAt: "2026-01-01T00:00:00Z",
  };
  db.accounts["other@example.org"] = {
    email: "other@example.org",
    name: "Other Learner",
    status: "approved",
    role: "member",
    publishingPaid: false,
    requestedAt: "2026-01-01T00:00:00Z",
  };

  db.universities.push(
    {
      id: "uni-arch",
      ownerEmail: "teacher-a@example.org",
      ownerName: "Teacher A",
      name: "Civic Architecture Workshop",
      motto: "Design spaces that last",
      manifesto: "Hands-on architectural foundations.",
      visibility: "public",
      collabMode: "solo",
      collaborators: [],
      learners: ["learner@example.org"],
      progress: {},
      progressSharing: {},
      courses: [
        {
          id: "course-draw",
          title: "Architectural Drawing",
          department: "Architecture",
          language: "en",
          visibilityOverride: "public",
          description: "Plans, sections, and elevations.",
          translations: {
            es: { title: "Dibujo Arquitectónico" },
            fr: { title: "Dessin d'architecture" },
          },
          items: [
            {
              id: "item-draw-1",
              type: "reading",
              title: "Orthographic projection",
              completed: false,
              addedAt: "2026-01-01T00:00:00Z",
            },
            {
              id: "item-draw-2",
              type: "project",
              title: "Sketch a room plan",
              completed: false,
              addedAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
        {
          id: "course-struct",
          title: "Structural Statics",
          department: "Architecture",
          language: "en",
          visibilityOverride: "public",
          description: "Loads, trusses, and equilibrium.",
          translations: {
            es: { title: "Estática Estructural" },
          },
          items: [
            {
              id: "item-struct-1",
              type: "reading",
              title: "Force equilibrium",
              completed: false,
              addedAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
        {
          id: "course-hidden-draft",
          title: "Unpublished Staff Draft",
          department: "Architecture",
          language: "en",
          visibilityOverride: "private",
          description: "Not offered to learners.",
          items: [],
        },
      ],
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "uni-materials",
      ownerEmail: "teacher-b@example.org",
      ownerName: "Teacher B",
      name: "Earth & Timber Institute",
      motto: "Materials grounded in place",
      manifesto: "Low-carbon building materials and climate design.",
      visibility: "public",
      collabMode: "solo",
      collaborators: [],
      learners: ["learner@example.org"],
      progress: {},
      progressSharing: {},
      courses: [
        {
          id: "course-timber",
          title: "Timber Joinery",
          department: "Materials",
          language: "en",
          visibilityOverride: "public",
          description: "Traditional and modern timber connections.",
          translations: {
            es: { title: "Ensamblaje en Madera" },
          },
          items: [
            {
              id: "item-timber-1",
              type: "reading",
              title: "Mortise and tenon",
              completed: false,
              addedAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
        {
          id: "course-climate",
          title: "Passive Climate Design",
          department: "Environment",
          language: "en",
          visibilityOverride: "public",
          description: "Shade, airflow, and thermal mass.",
          translations: {
            es: { title: "Diseño Climático Pasivo" },
          },
          items: [
            {
              id: "item-climate-1",
              type: "project",
              title: "Sun path study",
              completed: false,
              addedAt: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "uni-private",
      ownerEmail: "teacher-b@example.org",
      ownerName: "Teacher B",
      name: "Private Research Studio",
      motto: "Internal only",
      manifesto: "Not public.",
      visibility: "private",
      collabMode: "solo",
      collaborators: [],
      courses: [
        {
          id: "course-secret",
          title: "Internal Only Course",
          department: "Research",
          visibilityOverride: "public",
          items: [],
        },
      ],
      createdAt: "2026-01-01T00:00:00Z",
    },
  );

  return db;
}

test("learner builds a 4-course path across two universities, reorders, renames, deletes, and keeps classic goals working", () => {
  const db = makeFixtureDb();

  // Existing classic goal without pathCourses keeps working
  const classicGoal = db.goals[0];
  const classicView = buildLearningPathView(db, classicGoal, classicGoal.ownerEmail);
  assert.equal(classicView.steps.length, 0);
  assert.equal(classicView.totalCoursesCount, 0);

  // Learner can see public courses from both universities, but not private ones
  const available = getAvailableCoursesForLearner(db, "learner@example.org");
  assert.ok(available.some((c) => c.universityId === "uni-arch" && c.courseId === "course-draw"));
  assert.ok(available.some((c) => c.universityId === "uni-materials" && c.courseId === "course-climate"));
  assert.equal(
    available.some((c) => c.courseId === "course-hidden-draft" || c.courseId === "course-secret"),
    false,
  );

  // Attempting to add a hidden course is rejected
  assert.throws(
    () =>
      validateAndBuildPathSteps(
        db,
        [{ universityId: "uni-private", courseId: "course-secret" }],
        "learner@example.org",
      ),
    (err) => err instanceof LearningPathError && err.status === 403,
  );

  // Build 4-course path across two universities with branching prerequisites:
  // Drawing -> Statics, Drawing -> Timber, Statics & Timber -> Climate
  const steps = validateAndBuildPathSteps(
    db,
    [
      { id: "s1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "s2",
        universityId: "uni-arch",
        courseId: "course-struct",
        prerequisiteStepIds: ["s1"],
      },
      {
        id: "s3",
        universityId: "uni-materials",
        courseId: "course-timber",
        prerequisiteStepIds: ["s1"],
      },
      {
        id: "s4",
        universityId: "uni-materials",
        courseId: "course-climate",
        prerequisiteStepIds: ["s2", "s3"],
      },
    ],
    "learner@example.org",
  );
  assert.equal(steps.length, 4);

  const pathGoal = {
    id: "goal-arch-path",
    ownerEmail: "learner@example.org",
    title: "My architecture path",
    description: "Four courses across two universities.",
    discipline: "Architecture",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: steps,
    createdAt: "2026-01-02T00:00:00Z",
  };
  db.goals.unshift(pathGoal);

  // Another learner cannot edit it
  assert.equal(canEditGoalOrPath(db, pathGoal, "other@example.org"), false);
  assert.equal(canEditGoalOrPath(db, pathGoal, "learner@example.org"), true);

  // Rename and reorder (move step s3 up before s2)
  applyPathMutationToGoal(db, pathGoal, "learner@example.org", {
    title: "My Sustainable Architecture Path",
    movePathCourse: { stepId: "s3", direction: "up" },
  });
  assert.equal(pathGoal.title, "My Sustainable Architecture Path");
  assert.deepEqual(
    pathGoal.pathCourses.map((s) => s.id),
    ["s1", "s3", "s2", "s4"],
  );

  // Radial map layout puts goal at centre and produces valid coordinates + edges for all 4 courses
  const view = buildLearningPathView(db, pathGoal, "learner@example.org");
  const layout = computeLearningPathMapLayout(view.steps);
  assert.equal(layout.nodes.length, 4);
  assert.equal(layout.center.xPct, 50);
  assert.equal(layout.center.yPct, 50);
  assert.ok(layout.edges.some((e) => e.from === "goal" && e.to === "s1"));
  assert.ok(layout.edges.some((e) => e.from === "s1" && e.to === "s2"));
  assert.ok(layout.edges.some((e) => e.from === "s2" && e.to === "s4"));
  assert.ok(layout.edges.some((e) => e.from === "s3" && e.to === "s4"));

  // Removing a step cleans up dangling prerequisite references
  applyPathMutationToGoal(db, pathGoal, "learner@example.org", {
    removePathCourseStepId: "s2",
  });
  assert.equal(pathGoal.pathCourses.length, 3);
  assert.deepEqual(
    pathGoal.pathCourses.find((s) => s.id === "s4")?.prerequisiteStepIds,
    ["s3"],
  );

  // Deleting the path removes it from db.goals
  db.goals = db.goals.filter((g) => g.id !== pathGoal.id);
  assert.equal(db.goals.some((g) => g.id === pathGoal.id), false);
});

test("university publishes a suggested path and a learner copies and edits it without changing the original", () => {
  const db = makeFixtureDb();

  // Non-editor cannot publish a suggested path for uni-arch
  assert.throws(
    () =>
      createUniversitySuggestedPath(db, {
        universityId: "uni-arch",
        actorEmail: "learner@example.org",
        title: "Unauthorized Track",
        pathCourses: [{ universityId: "uni-arch", courseId: "course-draw" }],
      }),
    (err) => err instanceof LearningPathError && err.status === 403,
  );

  // University owner publishes a suggested path with translations
  const suggested = createUniversitySuggestedPath(db, {
    universityId: "uni-arch",
    actorEmail: "teacher-a@example.org",
    title: "Architecture Foundations Track",
    description: "Recommended starting sequence.",
    discipline: "Architecture",
    translations: {
      es: {
        title: "Ruta de Fundamentos de Arquitectura",
        description: "Secuencia inicial recomendada.",
      },
    },
    pathCourses: [
      { id: "orig-1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "orig-2",
        universityId: "uni-arch",
        courseId: "course-struct",
        prerequisiteStepIds: ["orig-1"],
      },
    ],
  });

  // Private university suggested path stays hidden from learners
  const privateSuggested = createUniversitySuggestedPath(db, {
    universityId: "uni-private",
    actorEmail: "teacher-b@example.org",
    title: "Internal Track",
    pathCourses: [{ universityId: "uni-private", courseId: "course-secret" }],
  });

  const visibleToLearner = getVisibleSuggestedPaths(db, "learner@example.org");
  assert.equal(visibleToLearner.some((p) => p.goalId === suggested.id), true);
  assert.equal(
    visibleToLearner.some((p) => p.goalId === privateSuggested.id),
    false,
  );

  // Learner cannot edit university's original suggested path directly
  assert.equal(canEditGoalOrPath(db, suggested, "learner@example.org"), false);

  // Learner copies the suggested path into their own private path
  const learnerCopy = copyGoalOrSuggestedPath(db, {
    sourceGoalId: suggested.id,
    learnerEmail: "learner@example.org",
  });
  assert.notEqual(learnerCopy.id, suggested.id);
  assert.equal(learnerCopy.ownerEmail, "learner@example.org");
  assert.equal(learnerCopy.suggestedByUniversityId, undefined);
  assert.equal(learnerCopy.isPublic, false);
  assert.equal(learnerCopy.copiedFromGoalId, suggested.id);
  assert.equal(learnerCopy.copiedFromUniversityName, "Civic Architecture Workshop");
  assert.equal(learnerCopy.pathCourses?.length, 2);
  // Step IDs are freshly generated and prerequisite reference remapped
  assert.notEqual(learnerCopy.pathCourses[0].id, suggested.pathCourses[0].id);
  assert.deepEqual(learnerCopy.pathCourses[1].prerequisiteStepIds, [
    learnerCopy.pathCourses[0].id,
  ]);

  // Learner renames, adds a course from another university, and reorders their copy
  applyPathMutationToGoal(db, learnerCopy, "learner@example.org", {
    title: "My Custom Architecture Path",
    addPathCourse: {
      universityId: "uni-materials",
      courseId: "course-timber",
      prerequisiteStepIds: [learnerCopy.pathCourses[1].id],
    },
  });
  applyPathMutationToGoal(db, learnerCopy, "learner@example.org", {
    movePathCourse: { stepId: learnerCopy.pathCourses[1].id, direction: "up" },
  });

  // Original university suggested path is completely untouched
  assert.equal(suggested.title, "Architecture Foundations Track");
  assert.equal(suggested.pathCourses.length, 2);
  assert.deepEqual(
    suggested.pathCourses.map((s) => s.courseId),
    ["course-draw", "course-struct"],
  );
  assert.equal(learnerCopy.title, "My Custom Architecture Path");
  assert.equal(learnerCopy.pathCourses.length, 3);
});

test("prerequisites are advisory only, reject cycles, and never block opening or studying a course", () => {
  const db = makeFixtureDb();

  // Cycle detection rejects circular prerequisites
  assert.equal(
    hasPrerequisiteCycle([
      { id: "a", prerequisiteStepIds: ["b"] },
      { id: "b", prerequisiteStepIds: ["a"] },
    ]),
    true,
  );
  assert.throws(
    () =>
      validateAndBuildPathSteps(
        db,
        [
          {
            id: "a",
            universityId: "uni-arch",
            courseId: "course-draw",
            prerequisiteStepIds: ["b"],
          },
          {
            id: "b",
            universityId: "uni-arch",
            courseId: "course-struct",
            prerequisiteStepIds: ["a"],
          },
        ],
        "learner@example.org",
      ),
    (err) => err instanceof LearningPathError && err.status === 400,
  );

  // Path where Structural Statics suggests Architectural Drawing first
  const goal = {
    id: "goal-advisory",
    ownerEmail: "learner@example.org",
    title: "Advisory Prereq Path",
    description: "",
    discipline: "Architecture",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: [
      { id: "step-1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "step-2",
        universityId: "uni-arch",
        courseId: "course-struct",
        prerequisiteStepIds: ["step-1"],
      },
    ],
    createdAt: "2026-01-02T00:00:00Z",
  };
  db.goals.push(goal);

  const view = buildLearningPathView(db, goal, "learner@example.org");
  const step1 = view.steps[0];
  const step2 = view.steps[1];

  // Step 1 is Next; Step 2 is Waiting (faded) but STILL available and openable
  assert.equal(step1.status, "next");
  assert.equal(step1.isPrimaryNext, true);
  assert.equal(step2.status, "waiting");
  assert.deepEqual(step2.unmetPrerequisiteStepIds, ["step-1"]);
  assert.equal(step2.available, true);
  assert.equal(
    step2.href,
    "/university?id=uni-arch&course=course-struct#course-struct",
  );

  // Learner can open and complete items in Step 2 even though Step 1 is NOT done!
  const uniArch = db.universities.find((u) => u.id === "uni-arch");
  const uView = universityView(uniArch, "learner@example.org", true);
  const structCourse = uView.courses.find((c) => c.id === "course-struct");
  assert.equal(structCourse.study, true);
  assert.equal(structCourse.locked, false);

  changeUniversity(uniArch, "learner@example.org", {
    action: "toggleItem",
    courseId: "course-struct",
    itemId: "item-struct-1",
  });
  const afterView = buildLearningPathView(db, goal, "learner@example.org");
  assert.equal(afterView.steps[0].status, "next");
  assert.equal(afterView.steps[1].status, "done");
  assert.equal(afterView.steps[1].isCompleted, true);
});

test("path progress is computed from existing course completion across universities", () => {
  const db = makeFixtureDb();
  const uniArch = db.universities.find((u) => u.id === "uni-arch");
  const uniMat = db.universities.find((u) => u.id === "uni-materials");

  const goal = {
    id: "goal-prog",
    ownerEmail: "learner@example.org",
    title: "Four-Course Cross-University Path",
    description: "",
    discipline: "Architecture",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: [
      { id: "s1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "s2",
        universityId: "uni-arch",
        courseId: "course-struct",
        prerequisiteStepIds: ["s1"],
      },
      {
        id: "s3",
        universityId: "uni-materials",
        courseId: "course-timber",
        prerequisiteStepIds: ["s1"],
      },
      {
        id: "s4",
        universityId: "uni-materials",
        courseId: "course-climate",
        prerequisiteStepIds: ["s2", "s3"],
      },
    ],
    createdAt: "2026-01-02T00:00:00Z",
  };
  db.goals.push(goal);

  // Partial progress on s1 (1 of 2 items): still "next", not "done"
  uniArch.progress["learner@example.org"] = ["item-draw-1"];
  let view = buildLearningPathView(db, goal, "learner@example.org");
  assert.equal(view.completedCoursesCount, 0);
  assert.equal(view.steps[0].completedCount, 1);
  assert.equal(view.steps[0].totalCount, 2);
  assert.equal(view.steps[0].status, "next");
  assert.equal(view.steps[1].status, "waiting");
  assert.equal(view.steps[2].status, "waiting");
  assert.equal(view.steps[3].status, "waiting");

  // Complete s1 (2 of 2 items): s1 becomes "done", both s2 and s3 become "next", s4 stays "waiting"
  uniArch.progress["learner@example.org"] = ["item-draw-1", "item-draw-2"];
  view = buildLearningPathView(db, goal, "learner@example.org");
  assert.equal(view.completedCoursesCount, 1);
  assert.equal(view.steps[0].status, "done");
  assert.equal(view.steps[1].status, "next");
  assert.equal(view.steps[2].status, "next");
  assert.equal(view.steps[3].status, "waiting");
  assert.deepEqual(view.nextStepIds, ["s2", "s3"]);

  // Complete s2 (in uni-arch) and s3 (in uni-materials): s4 becomes "next"
  uniArch.progress["learner@example.org"].push("item-struct-1");
  uniMat.progress["learner@example.org"] = ["item-timber-1"];
  view = buildLearningPathView(db, goal, "learner@example.org");
  assert.equal(view.completedCoursesCount, 3);
  assert.equal(view.steps[3].status, "next");
  assert.equal(view.steps[3].isPrimaryNext, true);

  // Complete s4: all 4 courses done
  uniMat.progress["learner@example.org"].push("item-climate-1");
  view = buildLearningPathView(db, goal, "learner@example.org");
  assert.equal(view.completedCoursesCount, 4);
  assert.equal(view.totalCoursesCount, 4);
  assert.deepEqual(view.nextStepIds, []);
});

test("teacher view of learner path progress requires mutual consent and never leaks other universities", () => {
  const db = makeFixtureDb();
  const uniArch = db.universities.find((u) => u.id === "uni-arch");
  const uniMat = db.universities.find((u) => u.id === "uni-materials");

  uniArch.progress["learner@example.org"] = ["item-draw-1", "item-draw-2"];
  uniMat.progress["learner@example.org"] = ["item-timber-1"];

  db.goals.push({
    id: "goal-private-path",
    ownerEmail: "learner@example.org",
    title: "Learner Cross-Uni Path",
    description: "",
    discipline: "Architecture",
    scaffoldingLevel: 50,
    isPublic: false,
    milestones: [],
    pathCourses: [
      { id: "s1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "s2",
        universityId: "uni-materials",
        courseId: "course-timber",
        prerequisiteStepIds: ["s1"],
      },
    ],
    createdAt: "2026-01-02T00:00:00Z",
  });

  // Non-teacher gets 403
  assert.throws(
    () =>
      getTeacherLearnerPathProgress(db, {
        universityId: "uni-arch",
        learnerEmail: "learner@example.org",
        actorEmail: "other@example.org",
      }),
    (err) => err instanceof LearningPathError && err.status === 403,
  );

  // 1. Default (neither agreed): null
  assert.equal(
    getTeacherLearnerPathProgress(db, {
      universityId: "uni-arch",
      learnerEmail: "learner@example.org",
      actorEmail: "teacher-a@example.org",
    }),
    null,
  );

  // 2. Only teacher requested: still null
  uniArch.progressSharing["learner@example.org"] = {
    teacherRequested: true,
    learnerApproved: false,
  };
  assert.equal(
    getTeacherLearnerPathProgress(db, {
      universityId: "uni-arch",
      learnerEmail: "learner@example.org",
      actorEmail: "teacher-a@example.org",
    }),
    null,
  );

  // 3. Only learner approved: still null
  uniArch.progressSharing["learner@example.org"] = {
    teacherRequested: false,
    learnerApproved: true,
  };
  assert.equal(
    getTeacherLearnerPathProgress(db, {
      universityId: "uni-arch",
      learnerEmail: "learner@example.org",
      actorEmail: "teacher-a@example.org",
    }),
    null,
  );

  // 4. Both agreed on uni-arch: Teacher A sees progress on uni-arch,
  //    but learner's completion at uni-materials remains strictly private!
  uniArch.progressSharing["learner@example.org"] = {
    teacherRequested: true,
    learnerApproved: true,
  };
  const shared = getTeacherLearnerPathProgress(db, {
    universityId: "uni-arch",
    learnerEmail: "learner@example.org",
    actorEmail: "teacher-a@example.org",
  });
  assert.ok(Array.isArray(shared));
  assert.equal(shared.length, 1);
  assert.equal(shared[0].title, "Learner Cross-Uni Path");
  assert.equal(shared[0].sharedCoursesCompleted, 1);
  assert.equal(shared[0].sharedCoursesTotal, 1);

  const archStep = shared[0].steps.find((s) => s.universityId === "uni-arch");
  const matStep = shared[0].steps.find((s) => s.universityId === "uni-materials");
  assert.equal(archStep.progressShared, true);
  assert.equal(archStep.completedCount, 2);
  assert.equal(archStep.totalCount, 2);
  assert.equal(archStep.status, "done");

  assert.equal(matStep.progressShared, false);
  assert.equal(matStep.completedCount, null);
  assert.equal(matStep.totalCount, null);
  assert.equal(matStep.status, "private");
});

test("paths are stored encrypted per account offline, survive device restart, and support PIN change & identity migration", async () => {
  useMemoryIdbForTest(true);
  try {
    const db = makeFixtureDb();
    const uniArch = db.universities.find((u) => u.id === "uni-arch");
    uniArch.progress["learner@example.org"] = ["item-draw-1", "item-draw-2"];

    const goal = {
      id: "goal-offline-1",
      ownerEmail: "learner@example.org",
      title: "My Offline Path",
      description: "Works without internet.",
      discipline: "Architecture",
      scaffoldingLevel: 50,
      isPublic: false,
      milestones: [],
      pathCourses: [
        { id: "s1", universityId: "uni-arch", courseId: "course-draw" },
        {
          id: "s2",
          universityId: "uni-materials",
          courseId: "course-timber",
          prerequisiteStepIds: ["s1"],
        },
        {
          id: "s3",
          universityId: "uni-materials",
          courseId: "course-climate",
          prerequisiteStepIds: ["s2"],
        },
      ],
      createdAt: "2026-01-02T00:00:00Z",
    };
    const pathView = buildLearningPathView(db, goal, "learner@example.org");
    const snapshot = learningPathViewToOfflineSnapshot(pathView);

    // Register two separate offline accounts on the same shared device
    const regA = await registerOfflineAccount({
      email: "learner@example.org",
      displayName: "Sam Learner",
      offlinePin: "offline-passphrase-1",
    });
    const regB = await registerOfflineAccount({
      email: "other@example.org",
      displayName: "Other Learner",
      offlinePin: "different-passphrase-2",
    });

    await saveOfflineLearningPath(snapshot, "learner@example.org", regA.key);

    // Raw record in IndexedDB must be encrypted ciphertext (no plaintext title!)
    const rawRecords = await idbGetAll("paths");
    assert.equal(rawRecords.length, 1);
    assert.equal(JSON.stringify(rawRecords[0]).includes("My Offline Path"), false);
    assert.equal(JSON.stringify(rawRecords[0]).includes("Architectural Drawing"), false);

    // Other account cannot see Sam's paths
    const otherPaths = await loadOfflineLearningPaths("other@example.org", regB.key);
    assert.equal(otherPaths.length, 0);

    // Simulate full device restart: clear all volatile keys in memory, then re-unlock with offline PIN
    lockAllOfflineKeys();
    assert.equal(
      (await loadOfflineLearningPaths("learner@example.org")).length,
      0,
    );

    const unlocked = await unlockOfflineAccount(
      "learner@example.org",
      "offline-passphrase-1",
    );
    assert.equal(unlocked.ok, true);
    const reloaded = await loadOfflineLearningPaths(
      "learner@example.org",
      unlocked.key,
    );
    assert.equal(reloaded.length, 1);
    assert.equal(reloaded[0].goalId, "goal-offline-1");

    // Reconstruct path view offline in Spanish (verifying progress + translations offline!)
    const offlineViewEs = offlineSnapshotToPathView(reloaded[0], "es");
    assert.equal(offlineViewEs.steps[0].status, "done");
    assert.equal(offlineViewEs.steps[0].translatedTitle, "Dibujo Arquitectónico");
    assert.equal(offlineViewEs.steps[1].status, "next");
    assert.equal(offlineViewEs.steps[1].translatedTitle, "Ensamblaje en Madera");
    assert.equal(offlineViewEs.steps[2].status, "waiting");
    assert.equal(offlineViewEs.steps[2].translatedTitle, "Diseño Climático Pasivo");

    // Changing offline PIN re-encrypts saved paths cleanly
    const changed = await changeOfflinePin({
      email: "learner@example.org",
      currentOfflinePin: "offline-passphrase-1",
      newOfflinePin: "brand-new-passphrase-9",
    });
    assert.equal(changed.ok, true);
    const afterChange = await loadOfflineLearningPaths(
      "learner@example.org",
      changed.key,
    );
    assert.equal(afterChange.length, 1);
    assert.equal(afterChange[0].title, "My Offline Path");

    // Sync removes deleted paths
    await syncOfflineLearningPaths([reloaded[0]], "learner@example.org", changed.key);
    await removeOfflineLearningPath("learner@example.org", "goal-offline-1", changed.key);
    assert.equal(
      (await loadOfflineLearningPaths("learner@example.org", changed.key)).length,
      0,
    );

    // Re-save, migrate offline identity, and confirm reset removes old encrypted path records
    await saveOfflineLearningPath(snapshot, "learner@example.org", changed.key);
    await migrateOfflineIdentity("learner@example.org", "sam-new@example.org");
    const migrated = await loadOfflineLearningPaths("sam-new@example.org");
    assert.equal(migrated.length, 1);

    await resetOfflineAccountPin({
      email: "sam-new@example.org",
      displayName: "Sam Learner",
      newOfflinePin: "reset-passphrase-77",
    });
    const afterReset = await loadOfflineLearningPaths("sam-new@example.org");
    assert.equal(afterReset.length, 0);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("learning path labels and course titles follow the learner's language with English fallback", () => {
  const db = makeFixtureDb();

  assert.equal(resolvePathLanguage("es-MX"), "es");
  assert.equal(resolvePathLanguage("fr"), "fr");
  assert.equal(resolvePathLanguage("sw-KE"), "sw");
  assert.equal(resolvePathLanguage("xx-unknown"), "en");

  const { t: tEs } = createPathTranslator("es-AR");
  assert.equal(tEs("statusDone"), "Completado");
  assert.equal(tEs("statusNext"), "Siguiente");
  assert.equal(tEs("statusWaiting"), "En espera");
  assert.equal(
    tEs("coursesCompleted", { done: 2, total: 4 }),
    "2 de 4 cursos completados",
  );

  const suggested = createUniversitySuggestedPath(db, {
    universityId: "uni-arch",
    actorEmail: "teacher-a@example.org",
    title: "Architecture Foundations",
    description: "Start here.",
    translations: {
      es: {
        title: "Fundamentos de Arquitectura",
        description: "Empieza aquí.",
      },
    },
    pathCourses: [
      { id: "s1", universityId: "uni-arch", courseId: "course-draw" },
      {
        id: "s2",
        universityId: "uni-materials",
        courseId: "course-timber",
        prerequisiteStepIds: ["s1"],
      },
    ],
  });

  const esView = buildLearningPathView(db, suggested, "learner@example.org", {
    preferredLanguage: "es-ES",
  });
  assert.equal(esView.translatedTitle, "Fundamentos de Arquitectura");
  assert.equal(esView.translatedDescription, "Empieza aquí.");
  assert.equal(esView.steps[0].translatedTitle, "Dibujo Arquitectónico");
  assert.equal(esView.steps[1].translatedTitle, "Ensamblaje en Madera");

  // Falls back cleanly to original when no translation exists for the language
  const frView = buildLearningPathView(db, suggested, "learner@example.org", {
    preferredLanguage: "fr",
  });
  assert.equal(frView.translatedTitle, "Architecture Foundations");
  assert.equal(frView.steps[0].translatedTitle, "Dessin d'architecture");
  assert.equal(frView.steps[1].translatedTitle, "Timber Joinery");
});
