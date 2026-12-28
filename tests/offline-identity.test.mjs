import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  idbGet,
  idbGetAll,
  idbPut,
  useMemoryIdbForTest,
} from "../src/lib/idb.ts";
import {
  loadOfflineCourses,
  loadOfflineCoursesWithReport,
  saveOfflineCourse,
} from "../src/lib/offline.ts";
import {
  changeOfflinePin,
  GENERIC_OFFLINE_UNLOCK_ERROR,
  listOfflineAccounts,
  lockAllOfflineKeys,
  migrateOfflineIdentity,
  OFFLINE_LOCKOUT_MS,
  OFFLINE_MAX_PIN_ATTEMPTS,
  OFFLINE_MIN_PIN_LENGTH,
  registerOfflineAccount,
  removeUnreadableOfflineRecords,
  unlockOfflineAccount,
} from "../src/lib/offlineAuth.ts";
import {
  enqueueSubmission,
  flushSubmissionQueue,
  loadSubmissionQueue,
  loadSubmissionQueueWithReport,
} from "../src/lib/offlineQueue.ts";
import {
  confirmForgottenOfflinePinReset,
  prepareForgottenOfflinePinReset,
} from "../src/lib/offlineRecovery.ts";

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

test("changing offline PIN refuses blind overwrite and re-encrypts all offline courses and queued hand-ins", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const email = "student:stu-5001";
    const oldPin = "cedar-brook-1234";
    const newPin = "willow-ridge-9876";

    const reg = await registerOfflineAccount({
      email,
      displayName: "Pin Changer",
      studentId: "STU-5001",
      offlinePin: oldPin,
    });
    const beforeAccount = await idbGet("accounts", email);

    await saveOfflineCourse(
      makeCourse("c-alg", "Algebra I", "SECRET-ALGEBRA-NOTES"),
      email,
      reg.key,
    );
    await saveOfflineCourse(
      makeCourse("c-geo", "Geometry I", "SECRET-GEOMETRY-NOTES"),
      email,
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "c-alg",
        itemId: "item-c-alg",
        answerText: "MY-UNSENT-ALGEBRA-WORK",
        attachmentName: "diagram.txt",
        attachmentFile: new Blob(["BINARY-DIAGRAM-DATA"], {
          type: "text/plain",
        }),
      },
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "c-geo",
        itemId: "item-c-geo",
        answerText: "MY-UNSENT-GEOMETRY-WORK",
      },
      reg.key,
    );

    // Calling registerOfflineAccount without currentOfflinePin MUST NOT overwrite!
    await assert.rejects(
      () =>
        registerOfflineAccount({
          email,
          displayName: "Pin Changer",
          studentId: "STU-5001",
          offlinePin: newPin,
        }),
      /current offline PIN/i,
    );

    // Wrong current PIN fails and keeps old data intact
    const wrongChange = await changeOfflinePin({
      email,
      currentOfflinePin: "wrong-old-pin-00",
      newOfflinePin: newPin,
    });
    assert.equal(wrongChange.ok, false);

    // Correct current PIN re-encrypts every course and queued hand-in
    const changed = await changeOfflinePin({
      email,
      currentOfflinePin: oldPin,
      newOfflinePin: newPin,
    });
    assert.equal(changed.ok, true);
    if (changed.ok) {
      assert.equal(changed.reencryptedCourses, 2);
      assert.equal(changed.reencryptedQueue, 2);
      assert.equal(changed.unreadableCourses, 0);
      assert.equal(changed.unreadableQueue, 0);
    }

    const afterAccount = await idbGet("accounts", email);
    assert.notEqual(afterAccount.pinSalt, beforeAccount.pinSalt);
    assert.notEqual(afterAccount.encSalt, beforeAccount.encSalt);

    // Lock keys and verify old PIN fails while new PIN decrypts all courses & queue
    lockAllOfflineKeys();
    assert.equal((await unlockOfflineAccount(email, oldPin)).ok, false);

    const unlocked = await unlockOfflineAccount(email, newPin);
    assert.equal(unlocked.ok, true);
    if (unlocked.ok) {
      const courseReport = await loadOfflineCoursesWithReport(
        email,
        unlocked.key,
      );
      const queueReport = await loadSubmissionQueueWithReport(
        email,
        unlocked.key,
      );
      assert.equal(courseReport.unreadableCount, 0);
      assert.equal(queueReport.unreadableCount, 0);
      assert.deepEqual(
        courseReport.courses.map((c) => c.title).sort(),
        ["Algebra I", "Geometry I"],
      );
      assert.deepEqual(
        queueReport.submissions.map((q) => q.answerText).sort(),
        ["MY-UNSENT-ALGEBRA-WORK", "MY-UNSENT-GEOMETRY-WORK"],
      );
      const withFile = queueReport.submissions.find(
        (q) => q.attachmentName === "diagram.txt",
      );
      assert.equal(await withFile?.attachmentFile?.text(), "BINARY-DIAGRAM-DATA");
    }

    // Raw storage still contains no plaintext secrets
    const rawCourses = JSON.stringify(await idbGetAll("courses"));
    const rawQueue = JSON.stringify(await idbGetAll("queue"));
    assert.equal(rawCourses.includes("SECRET-ALGEBRA-NOTES"), false);
    assert.equal(rawQueue.includes("MY-UNSENT-ALGEBRA-WORK"), false);
    assert.equal(rawQueue.includes("BINARY-DIAGRAM-DATA"), false);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("forgotten offline PIN tries to send queued hand-ins online, warns plainly before reset, and removes old encrypted records", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const email = "student:stu-6001";
    const oldPin = "forest-lake-4455";
    const newPin = "summit-trail-8899";

    const reg = await registerOfflineAccount({
      email,
      displayName: "Forgetful Learner",
      studentId: "STU-6001",
      offlinePin: oldPin,
    });
    await saveOfflineCourse(
      makeCourse("c-phys", "Intro Physics", "Physics notes"),
      email,
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "c-phys",
        itemId: "item-c-phys",
        answerText: "Lab report 1",
      },
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "c-phys",
        itemId: "item-c-phys-2",
        answerText: "Lab report 2 (server error)",
      },
      reg.key,
    );

    // 1. Refuses reset when not signed in online (or signed in as another user)
    const guestFetch = async (url) => {
      if (String(url).includes("/api/account/offline-profile")) {
        return new Response(JSON.stringify({ signedIn: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not found", { status: 404 });
    };
    const blockedPlan = await prepareForgottenOfflinePinReset({
      email,
      fetcher: guestFetch,
    });
    assert.equal(blockedPlan.ok, false);
    if (!blockedPlan.ok) {
      assert.equal(blockedPlan.requiresOnlineSignIn, true);
    }

    // 2. When signed in online and unlocked in memory, sends queued hand-ins first,
    //    then reports remaining unsent hand-ins and offline courses before resetting.
    const sentBodies = [];
    const onlineFetch = async (url, init) => {
      const u = String(url);
      if (u.includes("/api/account/offline-profile")) {
        return new Response(
          JSON.stringify({
            signedIn: true,
            email,
            displayName: "Forgetful Learner",
            studentId: "STU-6001",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/api/universities")) {
        return new Response(
          JSON.stringify({
            universities: [
              {
                id: "uni-1",
                name: "Community College",
                courses: [
                  {
                    id: "c-phys",
                    title: "Intro Physics",
                    items: [
                      { id: "item-c-phys", title: "Lab 1" },
                      { id: "item-c-phys-2", title: "Lab 2" },
                    ],
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/api/assignments")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.itemId === "item-c-phys") {
          sentBodies.push(body);
          return new Response(JSON.stringify({ ok: true }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "Temporary outage" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not found", { status: 404 });
    };

    const unlockedPlan = await prepareForgottenOfflinePinReset({
      email,
      fetcher: onlineFetch,
      key: reg.key,
    });
    assert.equal(unlockedPlan.ok, true);
    if (unlockedPlan.ok) {
      assert.equal(unlockedPlan.sentCount, 1);
      assert.equal(sentBodies.length, 1);
      assert.equal(unlockedPlan.coursesToRemove.length, 1);
      assert.equal(unlockedPlan.coursesToRemove[0].title, "Intro Physics");
      assert.equal(unlockedPlan.unsentSubmissionsToRemove.length, 1);
      assert.equal(
        unlockedPlan.unsentSubmissionsToRemove[0].itemTitle,
        "Lab 2",
      );
    }

    // 3. After reload (locked, key NOT in memory), prepareForgottenOfflinePinReset
    //    still identifies the locked course and unsent hand-in using server titles.
    lockAllOfflineKeys();
    const lockedPlan = await prepareForgottenOfflinePinReset({
      email,
      fetcher: onlineFetch,
    });
    assert.equal(lockedPlan.ok, true);
    if (lockedPlan.ok) {
      assert.equal(lockedPlan.sentCount, 0);
      assert.equal(lockedPlan.lockedQueueCount, 1);
      assert.equal(lockedPlan.coursesToRemove.length, 1);
      assert.equal(lockedPlan.coursesToRemove[0].title, "Intro Physics");
      assert.equal(lockedPlan.unsentSubmissionsToRemove.length, 1);
      assert.equal(
        lockedPlan.unsentSubmissionsToRemove[0].courseTitle,
        "Intro Physics",
      );
      assert.equal(
        lockedPlan.unsentSubmissionsToRemove[0].itemTitle,
        "Lab 2",
      );
    }

    // Confirming WITHOUT explicit confirmation must be refused when data exists
    const unconfirmed = await confirmForgottenOfflinePinReset({
      email,
      newOfflinePin: newPin,
      confirmed: false,
      fetcher: onlineFetch,
    });
    assert.equal(unconfirmed.ok, false);
    assert.equal((await idbGetAll("courses")).length, 1);
    assert.equal((await idbGetAll("queue")).length, 1);

    // Confirmed reset removes all old encrypted records and sets new PIN cleanly
    const confirmed = await confirmForgottenOfflinePinReset({
      email,
      newOfflinePin: newPin,
      confirmed: true,
      fetcher: onlineFetch,
    });
    assert.equal(confirmed.ok, true);
    if (confirmed.ok) {
      assert.equal(confirmed.removedCourses, 1);
      assert.equal(confirmed.removedQueue, 1);
      // Zero undecryptable leftovers remain in IndexedDB
      const remainingCourses = await loadOfflineCoursesWithReport(
        email,
        confirmed.key,
      );
      const remainingQueue = await loadSubmissionQueueWithReport(
        email,
        confirmed.key,
      );
      assert.equal(remainingCourses.courses.length, 0);
      assert.equal(remainingCourses.unreadableCount, 0);
      assert.equal(remainingQueue.submissions.length, 0);
      assert.equal(remainingQueue.unreadableCount, 0);
    }
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});

test("undecryptable offline records are counted, reported, and cleanly removable", async () => {
  useMemoryIdbForTest(true);
  lockAllOfflineKeys();
  try {
    const email = "student:stu-7001";
    const pin = "harbor-wind-3344";
    const reg = await registerOfflineAccount({
      email,
      displayName: "Integrity Tester",
      offlinePin: pin,
    });

    await saveOfflineCourse(
      makeCourse("c-good", "Good Course", "Valid note"),
      email,
      reg.key,
    );
    await enqueueSubmission(
      {
        ownerEmail: email,
        universityId: "uni-1",
        courseId: "c-good",
        itemId: "item-c-good",
        answerText: "Good submission",
      },
      reg.key,
    );

    // Inject corrupted/wrong-key records for the same user
    await idbPut("courses", {
      storageKey: `${email}::uni-1::c-corrupt`,
      ownerEmail: email,
      v: 1,
      iv: "00112233445566778899aabb",
      ciphertext: "bm90LXZhbGlkLWNpcGhlcnRleHQ=",
    });
    await idbPut("queue", {
      localId: "q-corrupt-1",
      ownerEmail: email,
      v: 1,
      iv: "00112233445566778899aabb",
      ciphertext: "bm90LXZhbGlkLWNpcGhlcnRleHQ=",
    });

    const courseReport = await loadOfflineCoursesWithReport(email, reg.key);
    assert.equal(courseReport.courses.length, 1);
    assert.equal(courseReport.unreadableCount, 1);
    assert.deepEqual(courseReport.unreadableKeys, [`${email}::uni-1::c-corrupt`]);

    const queueReport = await loadSubmissionQueueWithReport(email, reg.key);
    assert.equal(queueReport.submissions.length, 1);
    assert.equal(queueReport.unreadableCount, 1);
    assert.deepEqual(queueReport.unreadableIds, ["q-corrupt-1"]);

    const flush = await flushSubmissionQueue(
      email,
      async () => new Response(JSON.stringify({ error: "offline" }), { status: 503 }),
      reg.key,
    );
    assert.equal(flush.unreadableCount, 1);

    const removed = await removeUnreadableOfflineRecords(email, reg.key);
    assert.equal(removed.removedCourses, 1);
    assert.equal(removed.removedQueue, 1);

    const afterCourses = await loadOfflineCoursesWithReport(email, reg.key);
    const afterQueue = await loadSubmissionQueueWithReport(email, reg.key);
    assert.equal(afterCourses.courses.length, 1);
    assert.equal(afterCourses.unreadableCount, 0);
    assert.equal(afterQueue.submissions.length, 1);
    assert.equal(afterQueue.unreadableCount, 0);
  } finally {
    lockAllOfflineKeys();
    useMemoryIdbForTest(false);
  }
});
