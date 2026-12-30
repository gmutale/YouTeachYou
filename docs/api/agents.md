# Building a University with an AI Agent

This short reference lists the exact call order, required fields, limits, and safety rules for an automated client or AI agent using the You Teach You `/api/v1` API.

> **Planned for later:** An MCP server wrapping `/api/v1` is planned so AI tools can call these actions directly without hand-writing HTTP requests.

## 1. Check account & token permissions first

```text
1. GET /api/v1/me
```

Verify:
- `token.scopes` includes `read` and `content:write` (plus `publish` if you plan to publish, and `students:write` only if managing student accounts).
- `user.passes.publishing.active === true` (`user.canPublish === true`) before attempting to publish a university, create student accounts, or upload course files. If `false`, stop after creating drafts and tell the human to complete administrator vetting or activate a Publishing Pass at `/publish`.
- `user.passes.certificates.active === true` on the university owner before issuing certificates (`POST /api/v1/certificates`).
- `user.passes.voice.active === true` before requesting or generating ElevenLabs enhanced audio endpoints.
- `user.passes.builder.active === true` when running Prompt-to-Build with a build token.

## 2. Standard order of calls to build a full university

Every resource created through `/api/v1` starts **private** (including lecture streams). Send a unique `Idempotency-Key` header on every `POST` request so network retries never create duplicates.

1. **Create the university (private draft)**
   - `POST /api/v1/universities`
   - Required: `name` (1–200 chars). Optional: `motto` (≤200), `manifesto` (≤5000), `startsAt`, `endsAt`, `allowPreview`.
2. **Optional: Upload logo & apply branding / settings**
   - `POST /api/v1/uploads` (`multipart/form-data` with `file`, `scope="logo"`, `universityId`) -> use returned `upload.url`.
   - `PATCH /api/v1/universities/{id}` with `logoUrl`, `brandPrimary`, `brandAccent` (6-digit hex with ≥4.5:1 contrast on ivory `#FAF9F4`), `studyCircleMaxMembers` (2–100), `reviewCompletionThresholdPercent` (1–100), `defaultLowDataMode`.
3. **Create one or more courses (private drafts)**
   - `POST /api/v1/universities/{id}/courses`
   - Required: `title` (1–200 chars). Optional: `department`, `language` (e.g. `en`), `description` (≤2000), `remixSettings` (`{ terms: "not-remixable" | "credit" | "credit-noncommercial", allowFileCopy: boolean }`).
   - Reorder if needed: `POST /api/v1/universities/{id}/courses/reorder` with `{ courseIds: [...] }`.
4. **Upload course files (optional) & add lessons/materials**
   - `POST /api/v1/uploads` (`scope="course"`, `universityId`, `courseId`, `file`). Limits: videos up to `YTY_MAX_VIDEO_UPLOAD_MB` (default 100 MB); images, audio, PDFs, docs up to 10 MB.
   - `POST /api/v1/universities/{id}/courses/{courseId}/items`
   - Required: `type` (`"reading" | "lecture" | "note" | "project"`), `title` (1–200 chars). Optional: `notes` (≤10,000), `url` (`http`/`https`), `fileUrl`, `transcript` (≤50,000), `teachBackTask`, `startsAt`, `endsAt`.
   - Reorder if needed: `POST /api/v1/universities/{id}/courses/{courseId}/items/reorder` with `{ itemIds: [...] }`.
5. **Add quizzes, translations, and course settings**
   - `POST /api/v1/universities/{id}/courses/{courseId}/quizzes` — required: `title`, `questions` (non-empty array of `open`, `mcq`, or `short` questions).
   - `PUT /api/v1/universities/{id}/courses/{courseId}/translations` — required: `language`.
   - `PATCH /api/v1/universities/{id}/courses/{courseId}/discussion-settings` — note: courses with child student accounts can never use `visibility: "public"`.
6. **Optional: Create a suggested learning path**
   - `POST /api/v1/learning-paths` with `suggestedByUniversityId`, `title`, and `pathCourses` (`[{ universityId, courseId, note }]`).
7. **Dry-run publish before making anything live**
   - `POST /api/v1/universities/{id}/publish?dryRun=true` (requires `publish` scope).
   - Inspect `published` and `skipped` (any course with 0 items is skipped with `code: "NO_ITEMS"`).
8. **Publish everything in one call**
   - `POST /api/v1/universities/{id}/publish` (optionally pass `{ courseIds: [...] }` to publish a subset).

## 3. Rules & guardrails for agents

- **Never put tokens in URLs.** Passing `?token=...` or `?api_key=...` is rejected with `400 TOKEN_IN_URL`.
- **Respect `429 RATE_LIMITED`.** Sleep for the number of seconds in the `Retry-After` response header before retrying.
- **Consent rule for student accounts:** `POST /api/v1/universities/{id}/students` requires the `students:write` scope AND `consentConfirmed: true` — only send `true` when the human administrator explicitly confirmed permission.
- **Keep human review in the loop:** Create everything as private drafts first, summarize the `?dryRun=true` output to the human, and only call `POST /api/v1/universities/{id}/publish` after confirmation.
