#!/usr/bin/env node
/**
 * Runs the plain-language guide's curl and JavaScript (Node 22) examples
 * verbatim against a clean local You Teach You server and verifies every step.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createApiToken, revokeApiToken } from "../src/lib/apiTokens.ts";

const ROOT = process.cwd();
const GUIDE_PATH = path.join(ROOT, "docs", "api", "README.md");

function extractTaggedBlock(markdown, tag) {
  const regex = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(regex)) {
    const body = match[1] ?? "";
    if (body.includes(tag)) {
      return body;
    }
  }
  throw new Error(`Could not find fenced code block tagged "${tag}" in ${GUIDE_PATH}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 3456;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(baseUrl, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/openapi.json`);
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for local server at ${baseUrl}`);
}

function createInitialTestDb() {
  return {
    universities: [],
    streams: [],
    authors: [],
    goals: [],
    preferences: {},
    accounts: {
      "elena@example.org": {
        email: "elena@example.org",
        name: "Dr. Elena Vance",
        status: "approved",
        role: "member",
        publishingPaid: true,
        publisherPlan: "annual",
        requestedAt: "2026-01-01T00:00:00Z",
      },
      "pending@example.org": {
        email: "pending@example.org",
        name: "Pending Teacher",
        status: "pending",
        role: "member",
        publishingPaid: false,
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
}

async function main() {
  const guide = fs.readFileSync(GUIDE_PATH, "utf8");
  const curlDraftBlock = extractTaggedBlock(guide, "docs-check:curl-draft");
  const curlPublishBlock = extractTaggedBlock(guide, "docs-check:curl-publish");
  const nodeWalkthroughBlock = extractTaggedBlock(
    guide,
    "docs-check:node-walkthrough",
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yty-docs-check-"));
  const dbPath = path.join(tmpDir, "db.json");

  const db = createInitialTestDb();
  const draftToken = createApiToken(db, {
    userEmail: "elena@example.org",
    name: "Docs check drafts",
    scopes: ["read", "content:write"],
  });
  const publishToken = createApiToken(db, {
    userEmail: "elena@example.org",
    name: "Docs check publisher",
    scopes: ["read", "content:write", "publish"],
  });
  const pendingToken = createApiToken(db, {
    userEmail: "pending@example.org",
    name: "Pending user token",
    scopes: ["read", "content:write", "publish"],
  });
  const revokeToken = createApiToken(db, {
    userEmail: "elena@example.org",
    name: "Revocation check token",
    scopes: ["read"],
  });
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), "utf8");

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const hasBuild = fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"));
  const nextBin = path.join(ROOT, "node_modules", ".bin", "next");
  const nextArgs = hasBuild
    ? ["start", "-H", "127.0.0.1", "-p", String(port)]
    : ["dev", "-H", "127.0.0.1", "-p", String(port)];

  console.log(
    `[docs:check] Starting local Next.js server (${hasBuild ? "next start" : "next dev"}) on ${baseUrl}...`,
  );

  let serverLogs = "";
  const server = spawn(nextBin, nextArgs, {
    cwd: ROOT,
    env: {
      ...process.env,
      YTY_DATA_DIR: tmpDir,
      AUTH_SECRET: process.env.AUTH_SECRET || "docs-check-ephemeral-secret",
      NODE_ENV: hasBuild ? "production" : "development",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });

  try {
    await waitForServer(baseUrl);
    console.log("[docs:check] Server ready.");

    // 1. Verify /api/v1/openapi.json and /developers page
    const specRes = await fetch(`${baseUrl}/api/v1/openapi.json`);
    assert.equal(specRes.status, 200);
    const specJson = await specRes.json();
    assert.equal(specJson.openapi, "3.1.0");
    assert.ok(Object.keys(specJson.paths).length >= 30);

    const devPageRes = await fetch(`${baseUrl}/developers`);
    assert.equal(devPageRes.status, 200);

    // 2. Run curl-draft walkthrough verbatim with content:write + read ONLY
    console.log("[docs:check] Running curl draft walkthrough...");
    const curlDraftResult = spawnSync("bash", ["-c", curlDraftBlock], {
      env: {
        ...process.env,
        YTY_BASE_URL: baseUrl,
        YTY_TOKEN: draftToken.rawToken,
      },
      encoding: "utf8",
    });
    if (curlDraftResult.status !== 0) {
      throw new Error(
        `curl-draft walkthrough failed (exit ${curlDraftResult.status}):\nSTDOUT:\n${curlDraftResult.stdout}\nSTDERR:\n${curlDraftResult.stderr}`,
      );
    }
    const uniMatch = /Created private university:\s*(\S+)/.exec(
      curlDraftResult.stdout,
    );
    assert.ok(uniMatch?.[1], `Could not parse UNIVERSITY_ID from output:\n${curlDraftResult.stdout}`);
    const curlUniversityId = uniMatch[1];
    assert.match(curlDraftResult.stdout, /visibility:\s*private/);

    // 3. Verify draftToken (no publish scope) is blocked from publishing
    const deniedPublish = await fetch(
      `${baseUrl}/api/v1/universities/${curlUniversityId}/publish`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${draftToken.rawToken}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    assert.equal(deniedPublish.status, 403);
    assert.equal((await deniedPublish.json()).error, "INSUFFICIENT_SCOPE");

    // 4. Run curl-publish walkthrough verbatim with publish token
    console.log("[docs:check] Running curl dry-run + publish walkthrough...");
    const curlPublishResult = spawnSync("bash", ["-c", curlPublishBlock], {
      env: {
        ...process.env,
        YTY_BASE_URL: baseUrl,
        YTY_TOKEN: publishToken.rawToken,
        UNIVERSITY_ID: curlUniversityId,
      },
      encoding: "utf8",
    });
    if (curlPublishResult.status !== 0) {
      throw new Error(
        `curl-publish walkthrough failed (exit ${curlPublishResult.status}):\nSTDOUT:\n${curlPublishResult.stdout}\nSTDERR:\n${curlPublishResult.stderr}`,
      );
    }
    assert.match(curlPublishResult.stdout, /Dry run -> would publish: 1 skipped: 0/);
    assert.match(
      curlPublishResult.stdout,
      /Published -> university: public \| courses published: 1/,
    );

    // 5. Run Node 22 JavaScript walkthrough verbatim
    console.log("[docs:check] Running JavaScript (Node 22) walkthrough...");
    const jsFile = path.join(tmpDir, "quickstart.mjs");
    fs.writeFileSync(jsFile, nodeWalkthroughBlock, "utf8");
    const nodeResult = spawnSync(process.execPath, [jsFile], {
      env: {
        ...process.env,
        YTY_BASE_URL: baseUrl,
        YTY_TOKEN: publishToken.rawToken,
      },
      encoding: "utf8",
    });
    if (nodeResult.status !== 0) {
      throw new Error(
        `Node walkthrough failed (exit ${nodeResult.status}):\nSTDOUT:\n${nodeResult.stdout}\nSTDERR:\n${nodeResult.stderr}`,
      );
    }
    assert.match(nodeResult.stdout, /Draft visibility: private/);
    assert.match(nodeResult.stdout, /Published university: public \| courses: 1/);

    // 6. Verify live lecture streams start private even for approved creators
    const streamRes = await fetch(`${baseUrl}/api/v1/streams`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${publishToken.rawToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Impromptu Solar Wiring Q&A",
        discipline: "Renewable Energy",
        mode: "live-impromptu",
      }),
    });
    assert.equal(streamRes.status, 201);
    const streamData = await streamRes.json();
    assert.equal(streamData.stream.visibility, "private");

    // 7. Verify pending creator cannot publish even with a publish-scoped token
    const pendingCreate = await fetch(`${baseUrl}/api/v1/universities`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pendingToken.rawToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Pending Draft School" }),
    });
    assert.equal(pendingCreate.status, 201);
    const pendingUniId = (await pendingCreate.json()).university.id;
    const pendingPub = await fetch(
      `${baseUrl}/api/v1/universities/${pendingUniId}/publish`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${pendingToken.rawToken}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    assert.equal(pendingPub.status, 403);
    assert.equal((await pendingPub.json()).error, "CREATOR_NOT_APPROVED");

    // 8. Verify URL token rejection, student scope block, audit log, and instant revocation
    const urlTokenRes = await fetch(
      `${baseUrl}/api/v1/me?token=${encodeURIComponent(draftToken.rawToken)}`,
    );
    assert.equal(urlTokenRes.status, 400);
    assert.equal((await urlTokenRes.json()).error, "TOKEN_IN_URL");

    const stuDenied = await fetch(
      `${baseUrl}/api/v1/universities/${curlUniversityId}/students`,
      { headers: { Authorization: `Bearer ${publishToken.rawToken}` } },
    );
    assert.equal(stuDenied.status, 403);
    assert.equal((await stuDenied.json()).error, "INSUFFICIENT_SCOPE");

    const auditRes = await fetch(`${baseUrl}/api/v1/audit?limit=50`, {
      headers: { Authorization: `Bearer ${publishToken.rawToken}` },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = await auditRes.json();
    assert.ok(auditJson.data.length >= 10, "Expected recorded API write audit entries");
    assert.equal(
      JSON.stringify(auditJson).includes(publishToken.rawToken),
      false,
      "Audit response must never include token values",
    );

    // Revoke token and verify immediate rejection
    const liveDb = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    revokeApiToken(liveDb, {
      tokenId: revokeToken.token.id,
      actorEmail: "elena@example.org",
    });
    fs.writeFileSync(dbPath, JSON.stringify(liveDb, null, 2), "utf8");
    const revokedRes = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${revokeToken.rawToken}` },
    });
    assert.equal(revokedRes.status, 401);
    assert.equal((await revokedRes.json()).error, "TOKEN_REVOKED");

    console.log("[docs:check] All guide examples and API invariants passed!");
  } catch (err) {
    console.error("[docs:check] FAILED:", err);
    if (serverLogs) {
      console.error("[docs:check] Server output:\n", serverLogs.slice(-2000));
    }
    process.exitCode = 1;
  } finally {
    server.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    if (!server.killed) server.kill("SIGKILL");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

await main();
