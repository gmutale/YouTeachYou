import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Isolate YTY_DATA_DIR before importing store/apiV1 modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-api-v1-test-"));
process.env.YTY_DATA_DIR = tmpDir;

const { readDb, writeDb } = await import("../src/lib/store.ts");
const {
  createApiToken,
  hashApiToken,
  hasApiScope,
  listApiTokensForUser,
  revokeApiToken,
  verifyApiToken,
} = await import("../src/lib/apiTokens.ts");
const {
  clearApiRateLimitsForTest,
  consumeApiRateLimit,
} = await import("../src/lib/apiRateLimit.ts");
const {
  hashIdempotencyPayload,
  lookupIdempotency,
  saveIdempotency,
} = await import("../src/lib/apiIdempotency.ts");
const { listApiAuditLogs, recordApiAudit } = await import("../src/lib/apiAudit.ts");
const { publishUniversityAll } = await import("../src/lib/publish.ts");
const {
  ApiHttpError,
  handleApiV1,
  paginate,
  parsePagination,
} = await import("../src/lib/apiV1.ts");
const { createUniversity, changeUniversity } = await import("../src/lib/universities.ts");
const { createStudentAccount } = await import("../src/lib/students.ts");
const { updateCourseDiscussionSettings } = await import("../src/lib/discussions.ts");

function resetFreshDb() {
  const db = {
    universities: [],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {
      "owner@example.org": {
        email: "owner@example.org",
        name: "Dr. Ada",
        status: "approved",
        role: "member",
        publishingPaid: true,
        publisherPlan: "annual",
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "pending@example.org": {
        email: "pending@example.org",
        name: "Pending Creator",
        status: "pending",
        role: "member",
        publishingPaid: false,
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "unpaid@example.org": {
        email: "unpaid@example.org",
        name: "Approved Without Pass",
        status: "approved",
        role: "member",
        publishingPaid: false,
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "other@example.org": {
        email: "other@example.org",
        name: "Other Teacher",
        status: "approved",
        role: "member",
        publishingPaid: true,
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "admin@example.org": {
        email: "admin@example.org",
        name: "Platform Admin",
        status: "approved",
        role: "admin",
        publishingPaid: true,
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
  };
  writeDb(db);
  clearApiRateLimitsForTest();
  return db;
}

test("token creation stores only a hash, enforces expiry limits, tracks lastUsedAt, and revokes immediately", () => {
  const db = resetFreshDb();
  const baseMs = Date.parse("2026-06-01T12:00:00Z");

  // Reject expiry > 365 days
  assert.throws(
    () =>
      createApiToken(db, {
        userEmail: "owner@example.org",
        name: "Too long",
        scopes: ["read"],
        expiresInDays: 366,
        nowMs: baseMs,
      }),
    /365/,
  );

  // Reject empty scopes
  assert.throws(
    () =>
      createApiToken(db, {
        userEmail: "owner@example.org",
        name: "No scopes",
        scopes: [],
        nowMs: baseMs,
      }),
    /scope/i,
  );

  // Default 90-day expiry
  const created = createApiToken(db, {
    userEmail: "owner@example.org",
    name: "CLI builder",
    scopes: ["read", "content:write"],
    nowMs: baseMs,
  });

  assert.ok(created.rawToken.startsWith("yty_"));
  assert.equal(created.token.last4, created.rawToken.slice(-4));
  assert.equal(created.token.status, "active");
  assert.equal(
    Date.parse(created.token.expiresAt) - baseMs,
    90 * 24 * 60 * 60 * 1000,
  );

  // Stored record contains hash, never raw token
  const stored = db.apiTokens[0];
  assert.equal(stored.tokenHash, hashApiToken(created.rawToken));
  assert.equal(JSON.stringify(stored).includes(created.rawToken), false);

  // Summary listing never exposes tokenHash
  const list = listApiTokensForUser(db, "owner@example.org", baseMs);
  assert.equal(list.length, 1);
  assert.equal("tokenHash" in list[0], false);

  // Verification succeeds and updates lastUsedAt
  const verified = verifyApiToken(db, created.rawToken, baseMs + 5000);
  assert.equal(verified.ok, true);
  assert.equal(verified.record.lastUsedAt, new Date(baseMs + 5000).toISOString());
  assert.equal(hasApiScope(verified.record, "content:write"), true);
  assert.equal(hasApiScope(verified.record, "publish"), false);

  // Expiry check works
  const expired = verifyApiToken(
    db,
    created.rawToken,
    baseMs + 91 * 24 * 60 * 60 * 1000,
  );
  assert.equal(expired.ok, false);
  assert.equal(expired.code, "TOKEN_EXPIRED");

  // Revocation takes effect immediately
  revokeApiToken(db, {
    tokenId: created.token.id,
    actorEmail: "owner@example.org",
    nowMs: baseMs + 10000,
  });
  const afterRevoke = verifyApiToken(db, created.rawToken, baseMs + 10001);
  assert.equal(afterRevoke.ok, false);
  assert.equal(afterRevoke.code, "TOKEN_REVOKED");
});

test("handleApiV1 rejects tokens in URLs, enforces scopes, returns consistent error shape, and records audit entries", async () => {
  const db = resetFreshDb();
  const { rawToken, token } = createApiToken(db, {
    userEmail: "owner@example.org",
    name: "Drafts only",
    scopes: ["read", "content:write"],
  });
  writeDb(db);

  // 1. Token in URL is rejected with 400 TOKEN_IN_URL
  const urlTokenReq = new Request(
    `http://localhost:3000/api/v1/universities?token=${rawToken}`,
    { method: "GET" },
  );
  const urlRes = await handleApiV1(
    urlTokenReq,
    { route: "/api/v1/universities", requiredScope: "read" },
    () => ({ body: { ok: true } }),
  );
  assert.equal(urlRes.status, 400);
  const urlBody = await urlRes.json();
  assert.equal(urlBody.error, "TOKEN_IN_URL");
  assert.equal(typeof urlBody.message, "string");
  assert.equal(urlBody.message.includes(rawToken), false);

  // 2. Missing publish scope returns 403 INSUFFICIENT_SCOPE with consistent error shape
  const noPublishReq = new Request(
    "http://localhost:3000/api/v1/universities/u1/publish",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    },
  );
  const noPublishRes = await handleApiV1(
    noPublishReq,
    { route: "/api/v1/universities/{id}/publish", requiredScope: "publish" },
    () => ({ body: { ok: true } }),
  );
  assert.equal(noPublishRes.status, 403);
  const noPublishBody = await noPublishRes.json();
  assert.equal(noPublishBody.error, "INSUFFICIENT_SCOPE");
  assert.match(noPublishBody.message, /publish/);

  // 3. Successful write records audit entry without leaking token value
  const writeReq = new Request("http://localhost:3000/api/v1/universities", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${rawToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "Solar Guild" }),
  });
  const writeRes = await handleApiV1(
    writeReq,
    { route: "/api/v1/universities", requiredScope: "content:write" },
    (ctx) => {
      ctx.setAudit({
        targetType: "university",
        targetId: "uni-1",
        summary: 'Created private university "Solar Guild"',
      });
      return { status: 201, body: { university: { id: "uni-1", visibility: "private" } } };
    },
  );
  assert.equal(writeRes.status, 201);

  const afterDb = readDb();
  const userLogs = listApiAuditLogs(afterDb, {
    viewerEmail: "owner@example.org",
    viewerIsAdmin: false,
  });
  assert.ok(userLogs.entries.length >= 2);
  assert.equal(userLogs.entries[0].tokenName, "Drafts only");
  assert.equal(userLogs.entries[0].tokenLast4, token.last4);
  assert.equal(userLogs.entries[0].targetId, "uni-1");
  assert.equal(userLogs.entries[0].status, 201);
  // Raw token never appears anywhere in audit logs
  assert.equal(JSON.stringify(afterDb.apiAuditLogs).includes(rawToken), false);

  // Non-admin cannot see other users' logs; admin can
  recordApiAudit(afterDb, {
    userEmail: "other@example.org",
    tokenId: "tok_other",
    tokenName: "Other token",
    tokenLast4: "9999",
    method: "POST",
    route: "/api/v1/streams",
    path: "/api/v1/streams",
    status: 201,
  });
  const nonAdminView = listApiAuditLogs(afterDb, {
    viewerEmail: "owner@example.org",
    viewerIsAdmin: false,
    all: true,
  });
  assert.equal(
    nonAdminView.entries.every((e) => e.userEmail === "owner@example.org"),
    true,
  );
  const adminView = listApiAuditLogs(afterDb, {
    viewerEmail: "admin@example.org",
    viewerIsAdmin: true,
    all: true,
  });
  assert.equal(
    adminView.entries.some((e) => e.userEmail === "other@example.org"),
    true,
  );
});

test("publishUniversityAll enforces ownership, vetting, Publisher Pass, skips empty courses, and supports dryRun", () => {
  const db = resetFreshDb();
  const uni = createUniversity(
    "owner@example.org",
    "Dr. Ada",
    { name: "Solar Guild" },
    true,
  );
  changeUniversity(uni, "owner@example.org", {
    action: "addCourse",
    courseTitle: "Solar Basics",
  });
  changeUniversity(uni, "owner@example.org", {
    action: "addCourse",
    courseTitle: "Empty Planned Course",
  });
  const readyCourse = uni.courses[0];
  const emptyCourse = uni.courses[1];
  changeUniversity(uni, "owner@example.org", {
    action: "addItem",
    courseId: readyCourse.id,
    item: { type: "reading", title: "Lesson 1", notes: "Read carefully." },
  });
  db.universities.push(uni);

  // Non-owner cannot publish
  assert.throws(
    () =>
      publishUniversityAll(db, {
        universityId: uni.id,
        actorEmail: "other@example.org",
      }),
    /Only the university owner/,
  );

  // Pending creator cannot publish their university
  const pendingUni = createUniversity(
    "pending@example.org",
    "Pending Creator",
    { name: "Pending Uni" },
    false,
  );
  db.universities.push(pendingUni);
  assert.throws(
    () =>
      publishUniversityAll(db, {
        universityId: pendingUni.id,
        actorEmail: "pending@example.org",
      }),
    /vetted and approved/i,
  );

  // Approved creator without Publisher Pass cannot publish
  const unpaidUni = createUniversity(
    "unpaid@example.org",
    "Approved Without Pass",
    { name: "Unpaid Uni" },
    false,
  );
  db.universities.push(unpaidUni);
  assert.throws(
    () =>
      publishUniversityAll(db, {
        universityId: unpaidUni.id,
        actorEmail: "unpaid@example.org",
      }),
    /Publish(?:ing|er) Pass/i,
  );

  // Dry run shows exact publish + skip lists and mutates nothing
  const preview = publishUniversityAll(db, {
    universityId: uni.id,
    actorEmail: "owner@example.org",
    dryRun: true,
  });
  assert.equal(preview.dryRun, true);
  assert.equal(preview.published.length, 1);
  assert.equal(preview.published[0].courseId, readyCourse.id);
  assert.equal(preview.skipped.length, 1);
  assert.equal(preview.skipped[0].courseId, emptyCourse.id);
  assert.equal(preview.skipped[0].code, "NO_ITEMS");
  // State unchanged after dry run
  assert.equal(uni.visibility, "private");
  assert.equal(readyCourse.visibilityOverride, "private");

  // Real publish applies the exact same list
  const published = publishUniversityAll(db, {
    universityId: uni.id,
    actorEmail: "owner@example.org",
    dryRun: false,
  });
  assert.equal(published.dryRun, false);
  assert.deepEqual(
    published.published.map((c) => c.courseId),
    preview.published.map((c) => c.courseId),
  );
  assert.deepEqual(
    published.skipped.map((c) => c.courseId),
    preview.skipped.map((c) => c.courseId),
  );
  assert.equal(uni.visibility, "public");
  assert.equal(readyCourse.visibilityOverride, "public");
  assert.equal(emptyCourse.visibilityOverride, "private");
});

test("consent tick box and children's discussion safeguards hold through shared domain logic", () => {
  const db = resetFreshDb();
  const uni = createUniversity(
    "owner@example.org",
    "Dr. Ada",
    { name: "Youth Workshop" },
    true,
  );
  changeUniversity(uni, "owner@example.org", {
    action: "addCourse",
    courseTitle: "Intro Robotics",
  });
  db.universities.push(uni);

  // Consent tick box must be true
  assert.throws(
    () =>
      createStudentAccount(db, {
        universityId: uni.id,
        displayName: "Amina",
        pin: "123456",
        consentConfirmed: false,
        createdBy: "owner@example.org",
      }),
    /consent/i,
  );

  // With consentConfirmed: true, student defaults to child account
  const stu = createStudentAccount(db, {
    universityId: uni.id,
    displayName: "Amina",
    pin: "123456",
    consentConfirmed: true,
    createdBy: "owner@example.org",
  });
  assert.equal(stu.isChildAccount, true);

  // Course with child student accounts cannot have public discussions
  assert.throws(
    () =>
      updateCourseDiscussionSettings(db, {
        universityId: uni.id,
        courseId: uni.courses[0].id,
        visibility: "public",
        actorEmail: "owner@example.org",
      }),
    /public/i,
  );
});

test("per-token and per-user rate limits return 429 with Retry-After and respect env config", async () => {
  const db = resetFreshDb();
  const now = Date.parse("2026-06-01T12:00:00Z");
  const env = {
    YTY_API_TOKEN_RATE_LIMIT_MAX: "2",
    YTY_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS: "60",
    YTY_API_USER_RATE_LIMIT_MAX: "3",
    YTY_API_USER_RATE_LIMIT_WINDOW_SECONDS: "60",
  };

  // Token 1 hits per-token limit at 3rd request
  assert.equal(
    consumeApiRateLimit({ tokenId: "tok1", userEmail: "owner@example.org", env, nowMs: now }).allowed,
    true,
  );
  assert.equal(
    consumeApiRateLimit({ tokenId: "tok1", userEmail: "owner@example.org", env, nowMs: now + 1000 }).allowed,
    true,
  );
  const tokenBlocked = consumeApiRateLimit({
    tokenId: "tok1",
    userEmail: "owner@example.org",
    env,
    nowMs: now + 2000,
  });
  assert.equal(tokenBlocked.allowed, false);
  assert.equal(tokenBlocked.scope, "token");
  assert.ok(tokenBlocked.retryAfterSeconds >= 58 && tokenBlocked.retryAfterSeconds <= 60);

  // Token 2 for the SAME user consumes the 3rd user slot, then hits per-user limit on 4th
  assert.equal(
    consumeApiRateLimit({ tokenId: "tok2", userEmail: "owner@example.org", env, nowMs: now + 3000 }).allowed,
    true,
  );
  const userBlocked = consumeApiRateLimit({
    tokenId: "tok2",
    userEmail: "owner@example.org",
    env,
    nowMs: now + 4000,
  });
  assert.equal(userBlocked.allowed, false);
  assert.equal(userBlocked.scope, "user");
  assert.ok(userBlocked.retryAfterSeconds > 0);

  // Verify HTTP 429 + Retry-After header from handleApiV1
  const prevMax = process.env.YTY_API_TOKEN_RATE_LIMIT_MAX;
  process.env.YTY_API_TOKEN_RATE_LIMIT_MAX = "1";
  try {
    clearApiRateLimitsForTest();
    const { rawToken } = createApiToken(db, {
      userEmail: "owner@example.org",
      name: "Rate test",
      scopes: ["read"],
    });
    writeDb(db);

    const makeReq = () =>
      new Request("http://localhost:3000/api/v1/me", {
        headers: { Authorization: `Bearer ${rawToken}` },
      });
    const first = await handleApiV1(makeReq(), { route: "/api/v1/me", requiredScope: "read" }, () => ({
      body: { ok: true },
    }));
    assert.equal(first.status, 200);

    const second = await handleApiV1(makeReq(), { route: "/api/v1/me", requiredScope: "read" }, () => ({
      body: { ok: true },
    }));
    assert.equal(second.status, 429);
    assert.ok(Number(second.headers.get("retry-after")) >= 1);
    const body = await second.json();
    assert.equal(body.error, "RATE_LIMITED");
  } finally {
    if (prevMax === undefined) delete process.env.YTY_API_TOKEN_RATE_LIMIT_MAX;
    else process.env.YTY_API_TOKEN_RATE_LIMIT_MAX = prevMax;
    clearApiRateLimitsForTest();
  }
});

test("Idempotency-Key replays identical creates without duplicating and returns 409 on payload mismatch", async () => {
  const db = resetFreshDb();
  const { rawToken } = createApiToken(db, {
    userEmail: "owner@example.org",
    name: "Retry test",
    scopes: ["content:write"],
  });
  writeDb(db);

  let createCalls = 0;
  const runCreate = (payload, key) =>
    handleApiV1(
      new Request("http://localhost:3000/api/v1/universities", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(payload),
      }),
      {
        route: "/api/v1/universities",
        requiredScope: "content:write",
        idempotent: true,
      },
      (_ctx, body) => {
        createCalls += 1;
        return { status: 201, body: { id: `uni-${createCalls}`, name: body?.name } };
      },
    );

  const first = await runCreate({ name: "Idempotent Uni" }, "key-123");
  assert.equal(first.status, 201);
  assert.equal(first.headers.get("idempotency-replayed"), null);
  const firstBody = await first.json();

  const replay = await runCreate({ name: "Idempotent Uni" }, "key-123");
  assert.equal(replay.status, 201);
  assert.equal(replay.headers.get("idempotency-replayed"), "true");
  assert.deepEqual(await replay.json(), firstBody);
  assert.equal(createCalls, 1);

  const conflict = await runCreate({ name: "Different Name" }, "key-123");
  assert.equal(conflict.status, 409);
  const conflictBody = await conflict.json();
  assert.equal(conflictBody.error, "IDEMPOTENCY_CONFLICT");

  // Direct idempotency helper check
  const h = hashIdempotencyPayload({ a: 1, b: 2 });
  assert.equal(h, hashIdempotencyPayload({ b: 2, a: 1 }));
  saveIdempotency(db, {
    userEmail: "owner@example.org",
    method: "POST",
    path: "/api/v1/test",
    key: "k1",
    requestHash: h,
    status: 201,
    body: { ok: true },
  });
  assert.equal(
    lookupIdempotency(db, {
      userEmail: "owner@example.org",
      method: "POST",
      path: "/api/v1/test",
      key: "k1",
      requestHash: h,
    }).state,
    "replay",
  );
});

test("pagination parses defaults, validates bounds, and slices cleanly", () => {
  const reqDefault = new Request("http://localhost:3000/api/v1/universities");
  assert.deepEqual(parsePagination(reqDefault), { limit: 20, offset: 0 });

  const reqCustom = new Request(
    "http://localhost:3000/api/v1/universities?limit=2&offset=2",
  );
  const page = paginate(["a", "b", "c", "d", "e"], parsePagination(reqCustom));
  assert.deepEqual(page.data, ["c", "d"]);
  assert.deepEqual(page.pagination, {
    total: 5,
    limit: 2,
    offset: 2,
    hasMore: true,
    nextOffset: 4,
  });

  assert.throws(
    () =>
      parsePagination(
        new Request("http://localhost:3000/api/v1/universities?limit=500"),
      ),
    (err) => err instanceof ApiHttpError && err.status === 400,
  );
  assert.throws(
    () =>
      parsePagination(
        new Request("http://localhost:3000/api/v1/universities?offset=-1"),
      ),
    (err) => err instanceof ApiHttpError && err.status === 400,
  );
});

test("revoked token stops working at once, drafts-by-default applies to streams, and students:write gates student access", async () => {
  const db = resetFreshDb();
  const { rawToken: contentToken, token: contentMeta } = createApiToken(db, {
    userEmail: "owner@example.org",
    name: "Content only",
    scopes: ["read", "content:write"],
  });
  writeDb(db);

  // 1. Token without students:write is blocked from reading/writing student accounts
  const stuReadRes = await handleApiV1(
    new Request("http://localhost:3000/api/v1/universities/u1/students", {
      method: "GET",
      headers: { Authorization: `Bearer ${contentToken}` },
    }),
    {
      route: "/api/v1/universities/{id}/students",
      requiredScope: "students:write",
    },
    () => ({ body: { data: [] } }),
  );
  assert.equal(stuReadRes.status, 403);
  assert.equal((await stuReadRes.json()).error, "INSUFFICIENT_SCOPE");

  // 2. Streams route source enforces private by default (even for approved creators)
  const streamsRouteSrc = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/v1/streams/route.ts"),
    "utf8",
  );
  assert.match(streamsRouteSrc, /visibility:\s*"private"/);

  // 3. Revoking token immediately blocks the very next request with 401 TOKEN_REVOKED
  const liveDb = readDb();
  revokeApiToken(liveDb, {
    tokenId: contentMeta.id,
    actorEmail: "owner@example.org",
  });
  writeDb(liveDb);

  const afterRevokeRes = await handleApiV1(
    new Request("http://localhost:3000/api/v1/me", {
      headers: { Authorization: `Bearer ${contentToken}` },
    }),
    { route: "/api/v1/me", requiredScope: "read" },
    () => ({ body: { ok: true } }),
  );
  assert.equal(afterRevokeRes.status, 401);
  assert.equal((await afterRevokeRes.json()).error, "TOKEN_REVOKED");
});

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
