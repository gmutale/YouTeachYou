# You Teach You Public API Guide

Welcome to the You Teach You REST API (`/api/v1`). Everything a creator can build and manage in the website — universities, courses, lessons, uploads, transcripts, translations, quizzes, assignments, learning paths, lecture streams, discussion settings, study circles, certificates, and student accounts — can also be managed through this API under the exact same rules.

- **Full machine-readable reference:** [`openapi.yaml`](./openapi.yaml) (also served live at `GET /api/v1/openapi.json` and browsable on `/developers`).
- **Building with an AI agent?** See the short [Guide for Agents](./agents.md).
- **Planned for later:** An official MCP (Model Context Protocol) server wrapping this API so AI tools can connect directly without writing HTTP code.

---

## 1. What is an API token?

When you use the You Teach You website in a browser, the browser remembers who you are using a sign-in cookie. When a script, terminal command, or AI agent talks to the API on your behalf, it uses a **personal API token** instead.

Think of a token like a spare key with a label and specific locks it can open:

- **It acts only as you.** A token can never do more than your account can do in the website. The exact same ownership, collaborator, creator vetting, four separate passes (Publishing, Enhanced Voice, Certificate, and Builder), visibility, consent, and children's-account safeguards apply.
- **It only opens the locks (scopes) you choose:**
  - `read` — read your universities, courses, lessons, quizzes, learning paths, lecture streams, certificates, audit log, and creator-visible enrolments, hand-ins, and progress.
  - `content:write` — create, edit, reorder, and delete drafts (universities, courses, lessons, uploads, transcripts, translations, quizzes, learning paths, lecture streams, discussion and study circle settings, certificates, and hand-in reviews).
  - `publish` — change visibility from private to invite-only or public, publish a whole university at once, or turn on public certificate verification. **A token without `publish` can never make anything public.**
  - `students:write` — list, create, reset PINs, and confirm emails for university-made student accounts. **A token without `students:write` can never create, change, or read student accounts**, and creating a student still requires `consentConfirmed: true`.
- **It expires automatically.** Default lifetime is **90 days**; the maximum is **1 year (365 days)**.

---

## 2. How to make a token (and keep it safe)

1. Sign in to You Teach You and open your **Account** page (`/account`).
2. Under **API tokens**, enter a clear name (for example `Course draft script`), tick only the scopes you need, and pick an expiry in days (default `90`, max `365`).
3. Click **Create API token** and copy the token immediately. **It is shown once.** You Teach You stores only a cryptographic hash plus the last 4 characters so you can identify it later.
4. Store the token in an environment variable — never hardcode it into scripts, never commit it to git, and **never put it in a URL**:

```bash
export YTY_BASE_URL=https://youteachyou.com
export YTY_TOKEN=yty_paste_your_token_here
```

If you ever think a token leaked, open `/account` and click **Revoke now**. It stops working immediately.

Every API write is recorded in your **API activity** audit log on `/account` (showing the time, token name, route, target, and status — never the token value). Site administrators can review all platform API writes on `/account` and `/admin`.

---

## 3. How drafts and publishing work

- **Everything created through the API starts private.** Universities, courses, learning paths, certificates, and even live lecture streams start as private drafts when created via `/api/v1`.
- **Publishing requires two things:**
  1. Your token must include the `publish` scope.
  2. Your account must be eligible to publish in the website (approved by administrator vetting, plus an active **Publishing Pass** for universities).
- **Four separate passes checked on the server:**
  - **Publishing Pass** (`passes.publishing`, requires creator approval): publishing and sharing universities and courses, student ID & PIN accounts, and course uploads.
  - **Enhanced Voice Pass** (`passes.voice`, pass only): reading/generating ElevenLabs enhanced audio (`/api/v1/universities/{id}/courses/{courseId}/audio` and lesson audio).
  - **Certificate Pass** (`passes.certificates`, requires creator approval): issuing new certificates (`POST /api/v1/certificates`, checked against the university owner's pass; already-issued certificates always stay valid and verifiable).
  - **Builder Pass** (`passes.builder`, pass only): Prompt-to-Build and its short-lived build tokens.
  - **Branding Pass** (per university, returned as `university.brandingPass` on `/api/v1/universities` and `/api/v1/universities/{id}`): custom logo, tab/shortcut icon, contrast-checked main and accent colours, home page banner image, bundled font pairing (`classic`, `modern`, `editorial`, `humanist`, `technical`), custom footer line and up to three `https://` links, and branded student sign-in (`/signin?university={id}`). Each university needs its own Branding Pass; saving branding fields without an active pass returns `403 BRANDING_PASS_REQUIRED`.
  - Approved not-for-profit accounts receive all passes free (including Branding Pass for every university they own). Site admins' universities are covered too. Student ID & PIN accounts never hold passes.

### Checking and updating university branding (`GET` / `PATCH /api/v1/universities/{id}`)

Every university response includes `brandingPass` (`active`, `reason`, `plan`, `expiresAt`, `isGracePeriod`). Universities without an active Branding Pass omit displayed branding fields and refuse branding writes with `403` (`code: "BRANDING_PASS_REQUIRED"`):

```bash
# Check a university's Branding Pass status and expiry
curl -sS --fail-with-body "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.university.brandingPass);'

# Update branding settings (requires an active Branding Pass for this university)
curl -sS --fail-with-body -X PATCH "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "brandPrimary": "#174B41",
    "brandAccent": "#8C3517",
    "brandFont": "editorial",
    "footerText": "Open Solar Workshop · Lusaka",
    "footerLinks": [
      { "kind": "website", "label": "Website", "url": "https://opensolar.example.org" },
      { "kind": "privacy", "label": "Privacy", "url": "https://opensolar.example.org/privacy" }
    ]
  }'
```

```javascript
const res = await fetch(`${process.env.YTY_BASE_URL}/api/v1/universities/${universityId}`, {
  method: "PATCH",
  headers: {
    Authorization: `Bearer ${process.env.YTY_TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    brandPrimary: "#174B41",
    brandAccent: "#8C3517",
    brandFont: "editorial",
    footerText: "Open Solar Workshop · Lusaka",
    footerLinks: [
      { kind: "website", label: "Website", url: "https://opensolar.example.org" },
    ],
  }),
});
const payload = await res.json();
if (res.status === 403 && payload.error === "BRANDING_PASS_REQUIRED") {
  console.error("This university needs an active Branding Pass first.");
}
```

### Checking your passes (`GET /api/v1/me`)

Call `GET /api/v1/me` to inspect each pass's status (`active`, `expired`, `no-pass`, `not-approved`, `student-account`), plan, and expiry timestamp:

```bash
curl -sS --fail-with-body "$YTY_BASE_URL/api/v1/me" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.user.passes);'
```

```javascript
const res = await fetch(`${process.env.YTY_BASE_URL}/api/v1/me`, {
  headers: { Authorization: `Bearer ${process.env.YTY_TOKEN}` },
});
const { user } = await res.json();
for (const [kind, info] of Object.entries(user.passes)) {
  console.log(kind, info.status, info.plan, info.expiresAt ?? "no expiry");
}
```
- **Publish a whole university in one call:** `POST /api/v1/universities/{id}/publish` sets the university to `public` and publishes every course that has at least one lesson or material (or a chosen list of `courseIds`), reporting what was published and anything skipped (such as empty courses).
- **Always preview first with `?dryRun=true`:** `POST /api/v1/universities/{id}/publish?dryRun=true` changes nothing and returns the exact list of courses that would be published or skipped. The same **Publish everything** button with a course-by-course confirmation also appears in your university's **Settings** panel in the website.

---

## 4. Your first course in 5 minutes (curl)

Set `YTY_BASE_URL` and `YTY_TOKEN` (a token with `read` and `content:write` scopes to build drafts, plus `publish` if you want to run the publish step with the same token). Every command below runs as pasted.

### Step 1–5: Create a university, course, lesson, and quiz (all private) and preview it

```bash
# docs-check:curl-draft
set -euo pipefail

# 1. Create a private university (Idempotency-Key makes retries safe)
UNIVERSITY_ID=$(curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: quickstart-uni-001" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Open Solar Workshop",
    "motto": "Practical clean energy for everyone",
    "manifesto": "Hands-on guides for sizing and wiring small off-grid solar systems."
  }' | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.university.id);')

echo "Created private university: $UNIVERSITY_ID"

# 2. Add a private course inside that university
COURSE_ID=$(curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: quickstart-course-001" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Foundations of Solar Wiring",
    "department": "Renewable Energy",
    "language": "en",
    "description": "Size panels, charge controllers, and batteries safely."
  }' | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.course.id);')

echo "Created private course: $COURSE_ID"

# 3. Add a lesson item to the course
ITEM_ID=$(curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/items" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: quickstart-item-001" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "reading",
    "title": "Lesson 1: How a Charge Controller Protects Your Battery",
    "notes": "Connect the battery to the charge controller first, then connect the solar panel, and finally connect your load.",
    "transcript": "In this lesson we trace the safe connection order for a 12-volt off-grid solar kit."
  }' | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.item.id);')

echo "Created lesson item: $ITEM_ID"

# 4. Add a thinking quiz attached to the lesson
QUIZ_ID=$(curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/quizzes" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: quickstart-quiz-001" \
  -H "Content-Type: application/json" \
  -d "{
    \"itemId\": \"$ITEM_ID\",
    \"title\": \"Check Your Wiring Order\",
    \"instructions\": \"Pick the safest answer and read the explanation.\",
    \"questions\": [
      {
        \"type\": \"mcq\",
        \"prompt\": \"Why should you connect the battery to the charge controller before the solar panel?\",
        \"options\": [
          \"So the controller detects system voltage and is not damaged by unregulated panel voltage\",
          \"Because solar panels only work after midnight\"
        ],
        \"correctOptionIndex\": 0,
        \"explanation\": \"Connecting the battery first lets the controller auto-detect 12V or 24V safely.\"
      }
    ]
  }" | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.quiz.id);')

echo "Created quiz: $QUIZ_ID"

# 5. Preview the private university draft
curl -sS --fail-with-body "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log("Preview:", d.university.name, "| visibility:", d.university.visibility, "| courses:", d.university.courses.length);'
```

### Step 6–7: Dry-run and publish the whole university in one step

Make sure `YTY_TOKEN` has the `publish` scope (and your account is vetted with an active Publisher Pass), then run:

```bash
# docs-check:curl-publish
set -euo pipefail

# 6. Dry run: changes nothing, shows what will be published and what will be skipped
curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/publish?dryRun=true" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}' \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log("Dry run -> would publish:", d.published.length, "skipped:", d.skipped.length);'

# 7. Publish the university and all eligible courses in one call
curl -sS --fail-with-body -X POST "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/publish" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}' \
  | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log("Published -> university:", d.university.visibility, "| courses published:", d.published.length);'
```

---

## 5. The same walk-through in JavaScript (Node 22, built-in `fetch`, no packages)

Save this as `quickstart.mjs` and run `node quickstart.mjs` after exporting `YTY_BASE_URL` and `YTY_TOKEN` (with `read`, `content:write`, and `publish` scopes):

```javascript
// docs-check:node-walkthrough
const BASE = process.env.YTY_BASE_URL;
const TOKEN = process.env.YTY_TOKEN;

if (!BASE || !TOKEN) {
  throw new Error("Set YTY_BASE_URL and YTY_TOKEN before running this script.");
}

async function api(method, path, body, extraHeaders = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`${res.status} ${data.error}: ${data.message}`);
  }
  return data;
}

// 1. Create a private university
const { university } = await api(
  "POST",
  "/api/v1/universities",
  {
    name: "Open Solar Workshop (JS)",
    motto: "Practical clean energy for everyone",
    manifesto: "Hands-on guides for sizing and wiring small off-grid solar systems.",
  },
  { "Idempotency-Key": "js-quickstart-uni-001" },
);

// 2. Create a private course
const { course } = await api(
  "POST",
  `/api/v1/universities/${university.id}/courses`,
  {
    title: "Foundations of Solar Wiring",
    department: "Renewable Energy",
    language: "en",
    description: "Size panels, charge controllers, and batteries safely.",
  },
  { "Idempotency-Key": "js-quickstart-course-001" },
);

// 3. Add a lesson item
const { item } = await api(
  "POST",
  `/api/v1/universities/${university.id}/courses/${course.id}/items`,
  {
    type: "reading",
    title: "Lesson 1: How a Charge Controller Protects Your Battery",
    notes: "Connect the battery first, then the solar panel, then the load.",
  },
  { "Idempotency-Key": "js-quickstart-item-001" },
);

// 4. Add a thinking quiz
const { quiz } = await api(
  "POST",
  `/api/v1/universities/${university.id}/courses/${course.id}/quizzes`,
  {
    itemId: item.id,
    title: "Check Your Wiring Order",
    questions: [
      {
        type: "mcq",
        prompt: "Why connect the battery before the solar panel?",
        options: [
          "So the controller safely detects system voltage",
          "Because solar panels only work at night",
        ],
        correctOptionIndex: 0,
        explanation: "Battery-first connection protects the charge controller.",
      },
    ],
  },
  { "Idempotency-Key": "js-quickstart-quiz-001" },
);

// 5. Preview the private draft
const preview = await api("GET", `/api/v1/universities/${university.id}`);
console.log("Draft visibility:", preview.university.visibility, "| Quiz:", quiz.id);

// 6. Dry-run publishing
const dryRun = await api(
  "POST",
  `/api/v1/universities/${university.id}/publish?dryRun=true`,
  {},
);
console.log("Dry run would publish:", dryRun.published.map((c) => c.title));

// 7. Publish everything in one call
const published = await api(
  "POST",
  `/api/v1/universities/${university.id}/publish`,
  {},
);
console.log(
  "Published university:",
  published.university.visibility,
  "| courses:",
  published.published.length,
);
```

---

## 6. Pagination, errors, rate limits, and retries

### Pagination
Every list endpoint accepts `?limit=20&offset=0` (`limit` is `1` to `100`, default `20`; `offset` is `0` or greater) and returns:

```json
{
  "data": [],
  "pagination": {
    "total": 42,
    "limit": 20,
    "offset": 0,
    "hasMore": true,
    "nextOffset": 20
  }
}
```

### Error shape
Every error across `/api/v1/` uses the same JSON shape with a plain-language `message`:

```json
{
  "error": "INSUFFICIENT_SCOPE",
  "message": "This token does not have the \"publish\" scope required to publish this university.",
  "details": {
    "requiredScope": "publish"
  }
}
```

### Rate limits
Limits are enforced both **per token** and **per user**:

| Environment variable | Default | Meaning |
| --- | --- | --- |
| `YTY_API_TOKEN_RATE_LIMIT_MAX` | `120` | Max requests per token in one window |
| `YTY_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS` | `60` | Token window length in seconds |
| `YTY_API_USER_RATE_LIMIT_MAX` | `300` | Max requests across all of a user's tokens in one window |
| `YTY_API_USER_RATE_LIMIT_WINDOW_SECONDS` | `60` | User window length in seconds |

When a limit is reached, the API returns HTTP `429 Too Many Requests` with a `Retry-After` header (in seconds) plus `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`.

### Safe retries (`Idempotency-Key`)
All create endpoints (`POST`) accept an optional `Idempotency-Key` header (1 to 128 characters, no spaces). Retrying the same request with the same key and body replays the original response (`Idempotency-Replayed: true`) without creating a duplicate. Reusing the same key with a different request body returns `409 IDEMPOTENCY_CONFLICT`.

---

## 7. Built-in Prompt-to-Build and short-lived build tokens

You Teach You's built-in **Prompt-to-build** feature (on the creator dashboard and inside any university you can edit) uses this exact `/api/v1` API rather than touching the database directly:

- For each approved build, the server mints a short-lived API token scoped strictly to `content:write` and named after that build (for example `Build: Youth Architecture Studio`).
- Every change made by the build appears in your **API activity** audit log on `/account` under that build's name.
- Build tokens are additionally restricted at the API boundary so they can never publish content, create or modify student accounts, invite people, change course pricing/payments or non-content university settings, or delete resources (`DELETE /api/v1/universities/{id}`, `DELETE /api/v1/universities/{id}/courses/{courseId}`, items, quizzes, translations, or learning paths) that were not created during that same build.
- As soon as the build completes, stops, or errors, the build token is revoked immediately (`401 TOKEN_REVOKED` on any later call).
- Publishing remains a creator action using the university's dry-run and one-step publish flow (`POST /api/v1/universities/{id}/publish?dryRun=true` then `POST /api/v1/universities/{id}/publish`), still requiring creator vetting and an active Publisher Pass.
- To configure or swap the AI provider behind Prompt-to-build, see [Swappable AI provider layer](../ai-providers.md).

---

## 8. Enhanced audio (ElevenLabs) endpoints

When `ELEVENLABS_API_KEY` is configured on the server, pass holders (paid Publisher Pass or approved not-for-profit pass) can inspect enhanced audio readiness and request generation for a single lesson or an entire course using the same personal API tokens and permissions (`read` to check status, `content:write` to estimate or generate).

### Check status and estimate character count for a course (`curl`)

```bash
# Check per-lesson enhanced audio status for a course
curl -sS --fail-with-body \
  "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/audio?language=en" \
  -H "Authorization: Bearer $YTY_TOKEN"

# Preview estimated character count before spending provider quota
curl -sS --fail-with-body -X POST \
  "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/audio" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "language": "en", "estimateOnly": true }'

# Generate enhanced audio for all missing or out-of-date lessons in the course
curl -sS --fail-with-body -X POST \
  "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/audio" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: course-audio-001" \
  -H "Content-Type: application/json" \
  -d '{ "language": "en" }'
```

### Check status or generate enhanced audio for a single lesson (`curl`)

```bash
# Check enhanced audio status for one lesson
curl -sS --fail-with-body \
  "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/items/$ITEM_ID/audio?language=en" \
  -H "Authorization: Bearer $YTY_TOKEN"

# Generate (or reuse cached) enhanced audio for one lesson
# Pass "regenerate": true as a course editor after editing lesson text
curl -sS --fail-with-body -X POST \
  "$YTY_BASE_URL/api/v1/universities/$UNIVERSITY_ID/courses/$COURSE_ID/items/$ITEM_ID/audio" \
  -H "Authorization: Bearer $YTY_TOKEN" \
  -H "Idempotency-Key: lesson-audio-001" \
  -H "Content-Type: application/json" \
  -d '{ "language": "en", "regenerate": false }'
```

### Same workflow in JavaScript (Node 22 `fetch`)

```javascript
const status = await api(
  "GET",
  `/api/v1/universities/${universityId}/courses/${courseId}/audio?language=en`,
);
console.log(
  "Ready:",
  status.course.readyCount,
  "Out of date:",
  status.course.outOfDateCount,
  "Estimated chars:",
  status.course.estimatedCharsToGenerate,
);

// Preview estimate first, then generate
const estimate = await api(
  "POST",
  `/api/v1/universities/${universityId}/courses/${courseId}/audio`,
  { language: "en", estimateOnly: true },
);
console.log("Will synthesize chars:", estimate.course.estimatedCharsToGenerate);

const generated = await api(
  "POST",
  `/api/v1/universities/${universityId}/courses/${courseId}/audio`,
  { language: "en" },
  { "Idempotency-Key": `audio-${courseId}-en` },
);
console.log("Generated:", generated.generatedCount, "Cached:", generated.cachedCount);
```

All enhanced-audio endpoints enforce the server-side pass check (`403 TTS_PASS_REQUIRED` / `TTS_PASS_EXPIRED` when missing or expired), reject unsupported languages (`422 TTS_UNSUPPORTED_LANGUAGE`), refuse stale audio (`409 TTS_OUT_OF_DATE` unless regenerated by an editor), and enforce per-pass and platform monthly character limits (`429 TTS_LIMIT_REACHED`, while saved cached audio continues to be returned).
