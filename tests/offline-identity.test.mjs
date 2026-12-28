import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { idbGet, idbGetAll, useMemoryIdbForTest } from "../src/lib/idb.ts";
import { loadOfflineCourses, saveOfflineCourse } from "../src/lib/offline.ts";
import {
  GENERIC_OFFLINE_UNLOCK_ERROR,
  listOfflineAccounts,
  lockAllOfflineKeys,
  migrateOfflineIdentity,
  OFFLINE_LOCKOUT_MS,
  OFFLINE_MAX_PIN_ATTEMPTS,
  OFFLINE_MIN_PIN_LENGTH,
  registerOfflineAccount,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  loadSubmissionQueue,
} from "../src/lib/offlineQueue.ts";

function makeCourse(courseId, title, secretNote) {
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
        notes: secretNote,
      },
    ],
  };
}

test("separate offline PIN requires >= 8 chars and online sign-in never writes to offline storage", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    // Rejects short offline PINs
    await assert.rejects(
      () =>
        registerOfflineAccount({
          email: "student:stu-1000",
          displayName: "Short Pin",
          offlinePin: "123456",
        }),
      new RegExp(`${OFFLINE_MIN_PIN_LENGTH}`),
    );

    // SignInClient must never call registerOfflineAccount or touch offlineAuth
    const signInSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/SignInClient.tsx"),
      "utf8",
    );
    assert.equal(signInSrc.includes("registerOfflineAccount"), false);
    assert.equal(signInSrc.includes("offlineAuth"), false);
    assert.equal(signInSrc.includes("offline-profile"), false);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("offline courses and queued hand-ins are AES-GCM encrypted per account and unreadable from raw storage", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const pinA = "river-oak-4829";
    const pinB = "cedar-hill-7391";
    const emailA = "student:stu-1001";
    const emailB = "student:stu-1002";

    const regA = await registerOfflineAccount({
      email: emailA,
      displayName: "Student One",
      studentId: "STU-1001",
      offlinePin: pinA,
    });
    const regB = await registerOfflineAccount({
      email: emailB,
      displayName: "Student Two",
      studentId: "STU-1002",
      offlinePin: pinB,
    });

    // Stored account records contain only domain-separated salts & hashes, never plaintext PINs.
    const rawA = await idbGet("accounts", emailA);
    const rawB = await idbGet("accounts", emailB);
    assert.ok(rawA && rawB);
    assert.equal(JSON.stringify(rawA).includes(pinA), false);
    assert.equal(JSON.stringify(rawB).includes(pinB), false);
    assert.notEqual(rawA.pinSalt, rawA.encSalt);
    assert.notEqual(rawA.encSalt, rawB.encSalt);

    // Picker lists accounts without exposing hashes or salts.
    const listed = await listOfflineAccounts();
    assert.equal(listed.length, 2);
    assert.equal("pinHash" in listed[0], false);
    assert.equal("encSalt" in listed[0], false);

    // Save separate offline courses and queued hand-ins (with attachment Blob) per student.
    await saveOfflineCourse(
      makeCourse("c-math", "Private Algebra Course", "CONFIDENTIAL-ALGEBRA-NOTE"),
      emailA,
      regA.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: emailA,
        universityId: "uni-1",
        courseId: "c-math",
        itemId: "item-c-math",
        answerText: "SECRET-STUDENT-ONE-ANSWER",
        attachmentName: "secret-homework.txt",
        attachmentFile: new Blob(["SECRET-BLOB-BYTES-ONE"], {
          type: "text/plain",
        }),
      },
      regA.key,
    );

    await saveOfflineCourse(
      makeCourse("c-bio", "Private Biology Course", "CONFIDENTIAL-BIO-NOTE"),
      emailB,
      regB.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: emailB,
        universityId: "uni-1",
        courseId: "c-bio",
        itemId: "item-c-bio",
        answerText: "SECRET-STUDENT-TWO-ANSWER",
      },
      regB.key,
    );

    // Inspect raw IndexedDB storage directly: NO plaintext titles, notes, answers, or blob bytes exist!
    const rawCourses = JSON.stringify(await idbGetAll("courses"));
    const rawQueue = JSON.stringify(await idbGetAll("queue"));
    assert.equal(rawCourses.includes("Private Algebra Course"), false);
    assert.equal(rawCourses.includes("CONFIDENTIAL-ALGEBRA-NOTE"), false);
    assert.equal(rawCourses.includes("Private Biology Course"), false);
    assert.equal(rawQueue.includes("SECRET-STUDENT-ONE-ANSWER"), false);
    assert.equal(rawQueue.includes("SECRET-BLOB-BYTES-ONE"), false);
    assert.equal(rawQueue.includes("secret-homework.txt"), false);
    assert.equal(rawQueue.includes("SECRET-STUDENT-TWO-ANSWER"), false);

    // Lock keys (simulating Switch user / fresh page load)
    lockAllOfflineKeys();
    assert.deepEqual(await loadOfflineCourses(emailA), []);
    assert.deepEqual(await loadSubmissionQueue(emailA), []);

    // Student A cannot unlock with Student B's PIN.
    const wrongForA = await unlockOfflineAccount(emailA, pinB);
    assert.equal(wrongForA.ok, false);

    // Student B's key CANNOT decrypt Student A's stored records even if passed directly!
    const unlockB = await unlockOfflineAccount(emailB, pinB);
    assert.equal(unlockB.ok, true);
    if (unlockB.ok) {
      assert.deepEqual(await loadOfflineCourses(emailA, unlockB.key), []);
      assert.deepEqual(await loadSubmissionQueue(emailA, unlockB.key), []);

      // Student B sees only Student B's decrypted data.
      const coursesB = await loadOfflineCourses(emailB, unlockB.key);
      const queueB = await loadSubmissionQueue(emailB, unlockB.key);
      assert.deepEqual(
        coursesB.map((c) => c.title),
        ["Private Biology Course"],
      );
      assert.deepEqual(
        queueB.map((q) => q.answerText),
        ["SECRET-STUDENT-TWO-ANSWER"],
      );
    }

    // Student A unlocks with Student A's PIN and decrypts their course, answer, and attachment Blob.
    const unlockA = await unlockOfflineAccount(emailA, pinA);
    assert.equal(unlockA.ok, true);
    if (unlockA.ok) {
      const coursesA = await loadOfflineCourses(emailA, unlockA.key);
      const queueA = await loadSubmissionQueue(emailA, unlockA.key);
      assert.deepEqual(
        coursesA.map((c) => c.title),
        ["Private Algebra Course"],
      );
      assert.equal(coursesA[0].items[0].notes, "CONFIDENTIAL-ALGEBRA-NOTE");
      assert.equal(queueA[0].answerText, "SECRET-STUDENT-ONE-ANSWER");
      assert.equal(queueA[0].attachmentName, "secret-homework.txt");
      assert.equal(
        await queueA[0].attachmentFile?.text(),
        "SECRET-BLOB-BYTES-ONE",
      );
    }

    // Third person who never registered cannot unlock and sees nothing.
    const unlockThird = await unlockOfflineAccount(
      "student:stu-9999",
      "other-pass-9999",
    );
    assert.equal(unlockThird.ok, false);
    assert.deepEqual(await loadOfflineCourses("student:stu-9999"), []);
    assert.deepEqual(await loadSubmissionQueue("student:stu-9999"), []);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("offline PIN unlock locks out after 5 wrong attempts and recovers after lockout expires", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const email = "student:stu-3000";
    const pin = "pine-valley-6543";
    const startMs = 1_700_000_000_000;

    await registerOfflineAccount({
      email,
      displayName: "Locked Student",
      studentId: "STU-3000",
      offlinePin: pin,
    });
    lockAllOfflineKeys();

    for (let i = 0; i < OFFLINE_MAX_PIN_ATTEMPTS; i++) {
      const res = await unlockOfflineAccount(
        email,
        "wrong-pin-0000",
        startMs + i * 10,
      );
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
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("migrateOfflineIdentity moves encrypted account, courses, and queued hand-ins cleanly", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const oldEmail = "student:stu-4000";
    const newEmail = "learner@example.org";
    const pin = "meadow-stone-1122";
    const reg = await registerOfflineAccount({
      email: oldEmail,
      displayName: "Upgraded Learner",
      studentId: "STU-4000",
      offlinePin: pin,
    });
    await saveOfflineCourse(
      makeCourse("c-1", "History", "Encrypted history note"),
      oldEmail,
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: oldEmail,
        universityId: "uni-1",
        courseId: "c-1",
        itemId: "item-c-1",
        answerText: "Queued before upgrade",
      },
      reg.key,
    );

    lockAllOfflineKeys();
    await migrateOfflineIdentity(oldEmail, newEmail);

    assert.equal((await unlockOfflineAccount(oldEmail, pin)).ok, false);
    const unlocked = await unlockOfflineAccount(newEmail, pin);
    assert.equal(unlocked.ok, true);
    if (unlocked.ok) {
      const courses = await loadOfflineCourses(newEmail, unlocked.key);
      const queue = await loadSubmissionQueue(newEmail, unlocked.key);
      assert.equal(courses.length, 1);
      assert.equal(courses[0].title, "History");
      assert.equal(queue.length, 1);
      assert.equal(queue[0].answerText, "Queued before upgrade");
    }
  } finally {
    lockAllOfflineKeys();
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
