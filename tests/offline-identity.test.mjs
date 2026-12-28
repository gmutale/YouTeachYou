import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { idbGet, useMemoryIdbForTest } from "../src/lib/idb.ts";
import { loadOfflineCourses, saveOfflineCourse } from "../src/lib/offline.ts";
import {
  GENERIC_OFFLINE_UNLOCK_ERROR,
  listOfflineAccounts,
  migrateOfflineIdentity,
  OFFLINE_LOCKOUT_MS,
  OFFLINE_MAX_PIN_ATTEMPTS,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";

function makeCourse(courseId, title) {
  return {
    format: "youteachyou-course-v1",
    exportedAt: "2026-12-28T09:00:00Z",
    universityId: "uni-1",
    universityName: "Community College",
    ownerName: "Teacher",
    courseId,
    title,
    department: "Science",
    items: [
      {
        id: `item-${courseId}`,
        type: "project",
        title: `Project for ${title}`,
      },
    ],
  };
}

test("two students on a shared device unlock only their own offline courses and hand-ins; a third person sees nothing", async () => {
  useMemoryIdbForTest(true);
  try {
    const pinA = "482910";
    const pinB = "739154";
    const emailA = "student:stu-1001";
    const emailB = "student:stu-1002";

    await registerOfflineAccount({
      email: emailA,
      displayName: "Student One",
      studentId: "STU-1001",
      pin: pinA,
    });
    await registerOfflineAccount({
      email: emailB,
      displayName: "Student Two",
      studentId: "STU-1002",
      pin: pinB,
    });

    // Stored records contain only salted hashes, never the plaintext PIN.
    const rawA = await idbGet("accounts", emailA);
    const rawB = await idbGet("accounts", emailB);
    assert.ok(rawA && rawB);
    assert.equal(JSON.stringify(rawA).includes(pinA), false);
    assert.equal(JSON.stringify(rawB).includes(pinB), false);
    assert.notEqual(rawA.pinSalt, rawB.pinSalt);

    // Picker lists accounts without exposing hashes.
    const listed = await listOfflineAccounts();
    assert.equal(listed.length, 2);
    assert.equal("pinHash" in listed[0], false);
    assert.equal("pinSalt" in listed[0], false);

    // Save separate offline courses and queued hand-ins per student.
    await saveOfflineCourse(makeCourse("c-math", "Algebra"), emailA);
    await enqueueSubmission({
      ownerEmail: emailA,
      universityId: "uni-1",
      courseId: "c-math",
      itemId: "item-c-math",
      answerText: "Student One answer",
    });

    await saveOfflineCourse(makeCourse("c-bio", "Biology"), emailB);
    await enqueueSubmission({
      ownerEmail: emailB,
      universityId: "uni-1",
      courseId: "c-bio",
      itemId: "item-c-bio",
      answerText: "Student Two answer",
    });

    // Student A cannot unlock with Student B's PIN.
    const wrongForA = await unlockOfflineAccount(emailA, pinB);
    assert.equal(wrongForA.ok, false);

    // Student A unlocks with Student A's PIN and sees only Student A's data.
    const unlockA = await unlockOfflineAccount(emailA, pinA);
    assert.equal(unlockA.ok, true);
    if (unlockA.ok) {
      const coursesA = await loadOfflineCourses(unlockA.account.email);
      const queueA = await loadSubmissionQueue(unlockA.account.email);
      assert.deepEqual(
        coursesA.map((c) => c.courseId),
        ["c-math"],
      );
      assert.deepEqual(
        queueA.map((q) => q.answerText),
        ["Student One answer"],
      );
    }

    // Student B unlocks with Student B's PIN and sees only Student B's data.
    const unlockB = await unlockOfflineAccount(emailB, pinB);
    assert.equal(unlockB.ok, true);
    if (unlockB.ok) {
      const coursesB = await loadOfflineCourses(unlockB.account.email);
      const queueB = await loadSubmissionQueue(unlockB.account.email);
      assert.deepEqual(
        coursesB.map((c) => c.courseId),
        ["c-bio"],
      );
      assert.deepEqual(
        queueB.map((q) => q.answerText),
        ["Student Two answer"],
      );
    }

    // Third person who never signed in on this device cannot unlock and has no data.
    const unlockThird = await unlockOfflineAccount(
      "student:stu-9999",
      "000000",
    );
    assert.equal(unlockThird.ok, false);
    assert.deepEqual(await loadOfflineCourses("student:stu-9999"), []);
    assert.deepEqual(await loadSubmissionQueue("student:stu-9999"), []);
  } finally {
    useMemoryIdbForTest(false);
  }
});

test("offline PIN unlock locks out after 5 wrong attempts and recovers after lockout expires", async () => {
  useMemoryIdbForTest(true);
  try {
    const email = "student:stu-3000";
    const pin = "654321";
    const startMs = 1_700_000_000_000;

    await registerOfflineAccount({
      email,
      displayName: "Locked Student",
      studentId: "STU-3000",
      pin,
    });

    for (let i = 0; i < OFFLINE_MAX_PIN_ATTEMPTS; i++) {
      const res = await unlockOfflineAccount(email, "000000", startMs + i * 10);
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.error, GENERIC_OFFLINE_UNLOCK_ERROR);
    }

    // Correct PIN is refused while locked.
    const whileLocked = await unlockOfflineAccount(email, pin, startMs + 5000);
    assert.equal(whileLocked.ok, false);
    if (!whileLocked.ok) {
      assert.equal(whileLocked.locked, true);
    }

    // Correct PIN works once lockout window has passed.
    const afterLock = await unlockOfflineAccount(
      email,
      pin,
      startMs + OFFLINE_LOCKOUT_MS + 1000,
    );
    assert.equal(afterLock.ok, true);
  } finally {
    useMemoryIdbForTest(false);
  }
});

test("migrateOfflineIdentity moves offline account, courses, and queued hand-ins to upgraded email", async () => {
  useMemoryIdbForTest(true);
  try {
    const oldEmail = "student:stu-4000";
    const newEmail = "learner@example.org";
    await registerOfflineAccount({
      email: oldEmail,
      displayName: "Upgraded Learner",
      studentId: "STU-4000",
      pin: "112233",
    });
    await saveOfflineCourse(makeCourse("c-1", "History"), oldEmail);
    await enqueueSubmission({
      ownerEmail: oldEmail,
      universityId: "uni-1",
      courseId: "c-1",
      itemId: "item-c-1",
      answerText: "Queued before upgrade",
    });

    await migrateOfflineIdentity(oldEmail, newEmail);

    assert.equal((await unlockOfflineAccount(oldEmail, "112233")).ok, false);
    assert.equal((await unlockOfflineAccount(newEmail, "112233")).ok, true);
    assert.equal((await loadOfflineCourses(oldEmail)).length, 0);
    assert.equal((await loadOfflineCourses(newEmail)).length, 1);
    assert.equal((await loadSubmissionQueue(oldEmail)).length, 0);
    assert.equal((await loadSubmissionQueue(newEmail)).length, 1);
  } finally {
    useMemoryIdbForTest(false);
  }
});

test("cached /offline route and service worker never bake user identity into HTML", () => {
  const offlinePage = fs.readFileSync(
    path.join(process.cwd(), "src/app/offline/page.tsx"),
    "utf8",
  );
  const offlineLayout = fs.readFileSync(
    path.join(process.cwd(), "src/app/offline/layout.tsx"),
    "utf8",
  );
  const rootLayout = fs.readFileSync(
    path.join(process.cwd(), "src/app/layout.tsx"),
    "utf8",
  );
  const sw = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");

  assert.equal(offlinePage.includes("getSessionUser"), false);
  assert.equal(offlinePage.includes("ownerEmail"), false);
  assert.equal(offlineLayout.includes("getSessionUser"), false);
  assert.equal(rootLayout.includes("getSessionUser"), false);
  assert.ok(sw.includes('credentials: "omit"'));
});
