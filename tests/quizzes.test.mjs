import assert from "node:assert/strict";
import test from "node:test";
import { idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import { lockAllOfflineKeys, registerOfflineAccount } from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";
import {
  createQuiz,
  detectRecallQuestion,
  evaluateQuizResponses,
  getVisibleQuizAttempts,
  QuizError,
  reviewQuizOpenResponse,
  submitQuizAttempt,
} from "../src/lib/quizzes.ts";
import { INITIAL_DB } from "../src/lib/seed.ts";
import { changeUniversity, createUniversity } from "../src/lib/universities.ts";

function freshDb() {
  return JSON.parse(JSON.stringify(INITIAL_DB));
}

function setupCourse(db) {
  const teacher = "teacher@example.org";
  const learner = "learner@example.org";
  db.accounts[teacher] = {
    email: teacher,
    name: "Teacher",
    status: "approved",
    role: "member",
    publishingPaid: true,
    requestedAt: "2026-12-01T00:00:00Z",
  };
  const uni = createUniversity(teacher, "Teacher", {
    name: "Thinking University",
    visibility: "public",
    collabMode: "solo",
  });
  changeUniversity(uni, teacher, {
    action: "addCourse",
    courseTitle: "Physics Foundations",
    visibilityOverride: "inherit",
  });
  const course = uni.courses[0];
  changeUniversity(uni, teacher, {
    action: "addItem",
    courseId: course.id,
    item: { type: "reading", title: "Forces and Motion" },
  });
  uni.learners = [learner];
  db.universities.push(uni);
  return { teacher, learner, uni, course, item: course.items[0] };
}

test("recall-question nudge suggests thinking rewrites and 5 styles without ever blocking saving", () => {
  const nudge1 = detectRecallQuestion("What is the capital of Malawi?");
  assert.ok(nudge1);
  assert.equal(nudge1.styles.length, 5);
  assert.deepEqual(
    nudge1.styles.map((s) => s.style),
    ["explain-why", "predict", "spot-mistake", "compare", "apply-real-case"],
  );

  assert.ok(detectRecallQuestion("In what year did the treaty get signed?"));
  assert.ok(detectRecallQuestion("Define osmosis."));

  // Thinking questions do not trigger the recall nudge
  assert.equal(
    detectRecallQuestion(
      "Why does warm air rise above cold air in a closed room?",
    ),
    null,
  );
  assert.equal(
    detectRecallQuestion(
      "Predict what happens to the bulb if you add a second resistor in series.",
    ),
    null,
  );

  // Saving a recall question is NEVER blocked
  const db = freshDb();
  const { teacher, uni, course } = setupCourse(db);
  const quiz = createQuiz(db, {
    universityId: uni.id,
    courseId: course.id,
    title: "Quick check",
    questions: [
      {
        type: "short",
        prompt: "What is the capital of Malawi?",
        acceptedAnswers: ["Lilongwe"],
        explanation: "Lilongwe became the capital in 1975.",
      },
    ],
    actorEmail: teacher,
  });
  assert.equal(quiz.questions[0].prompt, "What is the capital of Malawi?");
});

test("quizzes attach to course or item, evaluate offline with explanations, and enforce mutual-consent privacy", () => {
  const db = freshDb();
  const { teacher, learner, uni, course, item } = setupCourse(db);

  // Course-level quiz and item-level quiz
  const courseQuiz = createQuiz(db, {
    universityId: uni.id,
    courseId: course.id,
    title: "Course synthesis",
    showScoreToTeacher: true,
    questions: [
      {
        id: "q-mcq",
        type: "mcq",
        prompt: "Predict what happens when net force is zero on a moving puck.",
        options: ["It stops instantly", "It keeps moving at constant velocity"],
        correctOptionIndex: 1,
        explanation: "Without a net external force, inertia preserves velocity.",
      },
      {
        id: "q-short",
        type: "short",
        prompt: "What physical quantity resists a change in motion?",
        acceptedAnswers: ["inertia", "mass"],
        explanation: "Inertia (measured by mass) resists acceleration.",
      },
      {
        id: "q-open",
        type: "open",
        prompt: "Explain why seatbelts protect passengers during a sudden stop.",
        allowPhoto: true,
        explanation:
          "Seatbelts apply an opposing force over a longer time to slow your body with the car.",
      },
    ],
    actorEmail: teacher,
  });

  const itemQuiz = createQuiz(db, {
    universityId: uni.id,
    courseId: course.id,
    itemId: item.id,
    title: "Lesson check",
    questions: [
      {
        type: "open",
        prompt: "Spot the mistake in saying heavy objects always fall faster.",
        explanation: "In vacuum, gravitational acceleration is independent of mass.",
      },
    ],
    actorEmail: teacher,
  });
  assert.equal(courseQuiz.itemId, undefined);
  assert.equal(itemQuiz.itemId, item.id);

  // Offline pure evaluation shows "clicked" / "revisit" + worked explanations
  const offlineEval = evaluateQuizResponses(courseQuiz, [
    { questionId: "q-mcq", selectedOptionIndex: 1 },
    { questionId: "q-short", shortAnswer: "velocity" },
    { questionId: "q-open", openText: "Because my body wants to keep moving forward." },
  ]);
  assert.equal(offlineEval.clickedCount, 1);
  assert.equal(offlineEval.revisitCount, 1);
  assert.equal(offlineEval.pendingReviewCount, 1);
  assert.equal(offlineEval.feedback[0].outcome, "clicked");
  assert.match(offlineEval.feedback[0].explanation ?? "", /inertia/i);
  assert.equal(offlineEval.feedback[1].outcome, "revisit");

  // Learner submits attempt online
  const { attempt } = submitQuizAttempt(db, {
    quizId: courseQuiz.id,
    learnerEmail: learner,
    learnerName: "Ada Learner",
    responses: [
      { questionId: "q-mcq", selectedOptionIndex: 1 },
      { questionId: "q-short", shortAnswer: "inertia" },
      {
        questionId: "q-open",
        openText: "Seatbelts decelerate the passenger safely with the car.",
      },
    ],
  });

  // Learner always sees their own attempt (without teacherScore)
  const learnerView = getVisibleQuizAttempts(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: learner,
  });
  assert.equal(learnerView.length, 1);
  assert.equal(learnerView[0].teacherScore, undefined);

  // Teacher CANNOT see results or review open answers until BOTH agree
  assert.equal(
    getVisibleQuizAttempts(db, {
      universityId: uni.id,
      courseId: course.id,
      viewerEmail: teacher,
    }).length,
    0,
  );
  assert.throws(
    () =>
      reviewQuizOpenResponse(db, {
        attemptId: attempt.id,
        questionId: "q-open",
        status: "reviewed",
        teacherComment: "Nice reasoning!",
        actorEmail: teacher,
      }),
    (err) => err instanceof QuizError && err.status === 403,
  );

  // One-sided request is still private
  uni.progressSharing = {
    [learner]: { teacherRequested: true, learnerApproved: false },
  };
  assert.equal(
    getVisibleQuizAttempts(db, {
      universityId: uni.id,
      courseId: course.id,
      viewerEmail: teacher,
    }).length,
    0,
  );

  // Mutual consent enabled -> teacher sees attempt, teacherScore (since showScoreToTeacher=true), and can review open answer
  uni.progressSharing[learner].learnerApproved = true;
  const teacherView = getVisibleQuizAttempts(db, {
    universityId: uni.id,
    courseId: course.id,
    viewerEmail: teacher,
  });
  assert.equal(teacherView.length, 1);
  assert.deepEqual(teacherView[0].teacherScore, {
    clicked: 2,
    totalAutoMarked: 2,
  });

  const reviewed = reviewQuizOpenResponse(db, {
    attemptId: attempt.id,
    questionId: "q-open",
    status: "returned",
    teacherComment: "Mention impulse and stopping time too.",
    actorEmail: teacher,
  });
  assert.equal(
    reviewed.responses.find((r) => r.questionId === "q-open")?.reviewStatus,
    "returned",
  );
  // Learner can mark returned open answer resubmitted
  const resubmitted = reviewQuizOpenResponse(db, {
    attemptId: attempt.id,
    questionId: "q-open",
    status: "submitted",
    actorEmail: learner,
  });
  assert.equal(
    resubmitted.responses.find((r) => r.questionId === "q-open")?.reviewStatus,
    "submitted",
  );
});

test("offline quiz open answers with photos are encrypted in per-account queue and sync when online", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const email = "student:stu-8010";
    const { key } = await registerOfflineAccount({
      email,
      displayName: "Offline Quizzer",
      offlinePin: "river-stone-8010",
    });

    await enqueueSubmission(
      {
        kind: "quiz",
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "course-1",
        itemId: "item-1",
        quizId: "quiz-1",
        quizTitle: "Forces Check",
        quizResponses: [
          { questionId: "q-1", selectedOptionIndex: 1 },
          {
            questionId: "q-2",
            openText: "CONFIDENTIAL-QUIZ-REASONING",
            attachmentName: "sketch.png",
            attachmentFile: new Blob(["SKETCH-PIXELS"], { type: "image/png" }),
          },
        ],
      },
      key,
    );

    // Raw storage must NOT contain plaintext answer or photo bytes
    const rawQueue = JSON.stringify(await idbGetAll("queue"));
    assert.equal(rawQueue.includes("CONFIDENTIAL-QUIZ-REASONING"), false);
    assert.equal(rawQueue.includes("SKETCH-PIXELS"), false);

    // Decrypting with the learner's key restores everything
    const queued = await loadSubmissionQueue(email, key);
    assert.equal(queued.length, 1);
    assert.equal(queued[0].kind, "quiz");
    assert.equal(
      await queued[0].quizResponses?.[1].attachmentFile?.text(),
      "SKETCH-PIXELS",
    );

    // Flushing uploads photo first, then posts to /api/quizzes/attempts
    const calls = [];
    const res = await flushSubmissionQueue(
      email,
      async (url, init) => {
        const u = String(url);
        calls.push(u);
        if (u === "/api/uploads") {
          return new Response(
            JSON.stringify({ url: "/api/uploads/sketch-123.png" }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        if (u === "/api/quizzes/attempts") {
          const body = JSON.parse(String(init?.body ?? "{}"));
          assert.equal(body.quizId, "quiz-1");
          assert.equal(body.expectedOwnerEmail, email);
          assert.equal(
            body.responses[1].attachmentUrl,
            "/api/uploads/sketch-123.png",
          );
          return new Response(JSON.stringify({ ok: true }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      },
      key,
    );
    assert.equal(res.sent, 1);
    assert.equal(res.remaining.length, 0);
    assert.deepEqual(calls, ["/api/uploads", "/api/quizzes/attempts"]);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});
