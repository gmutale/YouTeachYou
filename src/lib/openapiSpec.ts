export interface OpenApiCodeSample {
  lang: "curl" | "javascript";
  label: string;
  source: string;
}

export interface OpenApiOperation {
  operationId: string;
  tags: string[];
  summary: string;
  description: string;
  security: Array<Record<string, string[]>>;
  "x-requiredScopes"?: string[];
  "x-idempotent"?: boolean;
  "x-codeSamples": OpenApiCodeSample[];
  parameters?: Array<Record<string, unknown>>;
  requestBody?: Record<string, unknown>;
  responses: Record<string, Record<string, unknown>>;
}

export interface OpenApiDocument {
  openapi: "3.1.0";
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  tags: Array<{ name: string; description: string }>;
  components: {
    securitySchemes: Record<string, unknown>;
    parameters: Record<string, unknown>;
    schemas: Record<string, unknown>;
    responses: Record<string, unknown>;
  };
  paths: Record<string, Record<string, OpenApiOperation>>;
}

function makeCodeSamples(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  options: {
    body?: Record<string, unknown>;
    query?: string;
    idempotent?: boolean;
    multipart?: boolean;
    publicEndpoint?: boolean;
  } = {},
): OpenApiCodeSample[] {
  const pathWithVars = path.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name: string) => {
    const envVar = name
      .replace(/([a-z])([A-Z])/g, "$1_$2")
      .toUpperCase();
    return `\${${envVar}}`;
  });
  const jsPath = path.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name: string) => {
    const envVar = name
      .replace(/([a-z])([A-Z])/g, "$1_$2")
      .toUpperCase();
    return `\${process.env.${envVar}}`;
  });
  const qs = options.query ? `?${options.query}` : "";
  const urlCurl = `"$YTY_BASE_URL${pathWithVars}${qs}"`;
  const urlJs = `\`\${process.env.YTY_BASE_URL}${jsPath}${qs}\``;

  if (options.multipart) {
    const curl = [
      `curl -sS -X POST ${urlCurl} \\`,
      `  -H "Authorization: Bearer $YTY_TOKEN" \\`,
      `  -F "file=@./lesson-notes.pdf;type=application/pdf" \\`,
      `  -F "scope=course" \\`,
      `  -F "universityId=$UNIVERSITY_ID" \\`,
      `  -F "courseId=$COURSE_ID"`,
    ].join("\n");

    const js = [
      `import fs from "node:fs";`,
      `const form = new FormData();`,
      `form.append("file", new Blob([fs.readFileSync("./lesson-notes.pdf")], { type: "application/pdf" }), "lesson-notes.pdf");`,
      `form.append("scope", "course");`,
      `form.append("universityId", process.env.UNIVERSITY_ID);`,
      `form.append("courseId", process.env.COURSE_ID);`,
      `const res = await fetch(${urlJs}, {`,
      `  method: "POST",`,
      `  headers: { Authorization: \`Bearer \${process.env.YTY_TOKEN}\` },`,
      `  body: form,`,
      `});`,
      `console.log(res.status, await res.json());`,
    ].join("\n");

    return [
      { lang: "curl", label: "curl", source: curl },
      { lang: "javascript", label: "JavaScript (Node 22)", source: js },
    ];
  }

  const curlLines = [`curl -sS -X ${method} ${urlCurl} \\`];
  if (!options.publicEndpoint) {
    curlLines.push(`  -H "Authorization: Bearer $YTY_TOKEN"${options.body || options.idempotent ? " \\" : ""}`);
  }
  if (options.idempotent) {
    curlLines.push(
      `  -H "Idempotency-Key: req-example-001"${options.body ? " \\" : ""}`,
    );
  }
  if (options.body) {
    curlLines.push(`  -H "Content-Type: application/json" \\`);
    curlLines.push(`  -d '${JSON.stringify(options.body)}'`);
  }
  if (options.publicEndpoint) {
    curlLines[0] = `curl -sS ${urlCurl}`;
  }

  const jsHeaders: string[] = [];
  if (!options.publicEndpoint) {
    jsHeaders.push(`    Authorization: \`Bearer \${process.env.YTY_TOKEN}\`,`);
  }
  if (options.idempotent) {
    jsHeaders.push(`    "Idempotency-Key": "req-example-001",`);
  }
  if (options.body) {
    jsHeaders.push(`    "Content-Type": "application/json",`);
  }

  const jsLines = [`const res = await fetch(${urlJs}, {`, `  method: "${method}",`];
  if (jsHeaders.length > 0) {
    jsLines.push(`  headers: {`, ...jsHeaders, `  },`);
  }
  if (options.body) {
    jsLines.push(`  body: JSON.stringify(${JSON.stringify(options.body)}),`);
  }
  jsLines.push(`});`);
  jsLines.push(
    path.endsWith("{filename}")
      ? `console.log(res.status, res.headers.get("content-type"), (await res.arrayBuffer()).byteLength);`
      : `console.log(res.status, await res.json());`,
  );

  return [
    { lang: "curl", label: "curl", source: curlLines.join("\n") },
    { lang: "javascript", label: "JavaScript (Node 22)", source: jsLines.join("\n") },
  ];
}

function errRefs(codes: Array<400 | 401 | 403 | 404 | 409 | 429>) {
  const out: Record<string, Record<string, unknown>> = {};
  for (const code of codes) {
    out[String(code)] = { $ref: `#/components/responses/Error${code}` };
  }
  return out;
}

function pathParam(name: string, description: string, example: string) {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string", example },
  };
}

function queryParam(
  name: string,
  description: string,
  schema: Record<string, unknown>,
  required = false,
) {
  return {
    name,
    in: "query",
    required,
    description,
    schema,
  };
}

function jsonContent(schema: Record<string, unknown>) {
  return {
    "application/json": { schema },
  };
}

const PAGINATION_PARAMS = [
  { $ref: "#/components/parameters/LimitParam" },
  { $ref: "#/components/parameters/OffsetParam" },
];

const IDEMPOTENCY_PARAM = { $ref: "#/components/parameters/IdempotencyKeyParam" };

export function getOpenApiSpec(): OpenApiDocument {
  const paths: OpenApiDocument["paths"] = {
    "/api/v1/openapi.json": {
      get: {
        operationId: "getOpenApiSpec",
        tags: ["Meta"],
        summary: "Download the OpenAPI 3.1 specification as JSON.",
        description:
          "Returns the full machine-readable OpenAPI 3.1 schema for the You Teach You public API. No authentication is required.",
        security: [],
        "x-requiredScopes": [],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/openapi.json", {
          publicEndpoint: true,
        }),
        responses: {
          "200": {
            description: "The OpenAPI 3.1 JSON document.",
            content: jsonContent({
              type: "object",
              description: "OpenAPI 3.1 root object.",
              example: { openapi: "3.1.0", info: { title: "You Teach You Public API", version: "1.0.0" } },
            }),
          },
        },
      },
    },

    "/api/v1/me": {
      get: {
        operationId: "getCurrentAccount",
        tags: ["Account & Audit"],
        summary: "Read the signed-in user account, four-pass statuses, and current API token metadata.",
        description:
          "Returns the account associated with the Bearer token, including creator vetting status, each of the four passes (publishing, voice, certificates, builder) with status, plan, and expiry, and token scopes.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/me"),
        responses: {
          "200": {
            description: "Account and token summary.",
            content: jsonContent({
              type: "object",
              properties: {
                user: { $ref: "#/components/schemas/AccountStatus" },
                token: { $ref: "#/components/schemas/ApiTokenSummary" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
    },

    "/api/v1/audit": {
      get: {
        operationId: "listApiAuditLogs",
        tags: ["Account & Audit"],
        summary: "List recorded API write activity for your account (or all users for site admins).",
        description:
          "Returns a paginated list of API write requests showing user, token name, route, target, HTTP status, and timestamp. Token values are never logged.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          ...PAGINATION_PARAMS,
          queryParam("all", "Site administrators can pass true to view all users' API writes.", {
            type: "boolean",
            example: false,
          }),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/audit", {
          query: "limit=20&offset=0",
        }),
        responses: {
          "200": {
            description: "Paginated audit log entries.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Audit log records in reverse chronological order.",
                  items: { $ref: "#/components/schemas/ApiAuditEntry" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
    },

    "/api/v1/universities": {
      get: {
        operationId: "listUniversities",
        tags: ["Universities"],
        summary: "List universities visible to your account.",
        description:
          "Returns a paginated list of universities you own, edit, are enrolled in, or can browse publicly. Pass mine=true to list only universities you own, edit, or study at.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          ...PAGINATION_PARAMS,
          queryParam("mine", "When true, returns only universities you own, edit, or study at.", {
            type: "boolean",
            example: true,
          }),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities", {
          query: "mine=true&limit=20",
        }),
        responses: {
          "200": {
            description: "Paginated list of universities.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Visible universities.",
                  items: { $ref: "#/components/schemas/University" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
      post: {
        operationId: "createUniversity",
        tags: ["Universities"],
        summary: "Create a new private university draft.",
        description:
          "Creates a university owned by the token's user. Everything created through the API starts private. Pass Idempotency-Key to make retries safe.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [IDEMPOTENCY_PARAM],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["name"],
            properties: {
              name: {
                type: "string",
                description: "Name of the university (1 to 200 characters).",
                example: "Open Craft School",
              },
              motto: {
                type: "string",
                description: "Short motto shown under the university name (up to 200 characters).",
                example: "Learn by building together",
              },
              manifesto: {
                type: "string",
                description: "Longer introduction explaining what the university teaches (up to 5,000 characters).",
                example: "Practical courses built for self-directed learners.",
              },
              startsAt: {
                type: "string",
                format: "date-time",
                description: "Optional ISO-8601 UTC start of the university's scheduled access window.",
                example: "2026-09-01T08:00:00Z",
              },
              endsAt: {
                type: "string",
                format: "date-time",
                description: "Optional ISO-8601 UTC end of the university's scheduled access window.",
                example: "2027-06-01T18:00:00Z",
              },
              allowPreview: {
                type: "boolean",
                description: "When true, upcoming scheduled universities show title and schedule before opening.",
                example: false,
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities", {
          idempotent: true,
          body: {
            name: "Open Craft School",
            motto: "Learn by building together",
            manifesto: "Practical courses built for self-directed learners.",
          },
        }),
        responses: {
          "201": {
            description: "The newly created private university.",
            content: jsonContent({
              type: "object",
              properties: {
                university: { $ref: "#/components/schemas/University" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}": {
      get: {
        operationId: "getUniversity",
        tags: ["Universities"],
        summary: "Read a single university and its visible courses.",
        description:
          "Returns the viewer-safe university representation including settings, branding, and visible courses. University-made student accounts are omitted from roster unless the token also has students:write.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities/{id}"),
        responses: {
          "200": {
            description: "University details.",
            content: jsonContent({
              type: "object",
              properties: {
                university: { $ref: "#/components/schemas/University" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateUniversity",
        tags: ["Universities"],
        summary: "Update a university's details, settings, branding, or invitations.",
        description:
          "Updates owner-managed university settings, contrast-checked brand colours, uploaded logo, study circle cap, review threshold, student portfolio rules, schedule, collaborators, or invitations. Changing visibility from private requires the publish scope and an approved publisher account.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              name: { type: "string", description: "Updated university name.", example: "Open Craft School" },
              motto: { type: "string", description: "Updated motto.", example: "Make and share" },
              manifesto: { type: "string", description: "Updated introduction (up to 5,000 chars).", example: "Hands-on workshops." },
              visibility: {
                type: "string",
                enum: ["private", "invite-only", "public"],
                description: "Who can enrol. Setting invite-only or public requires the publish scope and an approved Publisher Pass.",
                example: "private",
              },
              collabMode: {
                type: "string",
                enum: ["solo", "invite", "open"],
                description: "Who can teach or contribute.",
                example: "solo",
              },
              clonePolicy: {
                type: "string",
                enum: ["none", "selected", "everyone"],
                description: "Who is permitted to clone this university's courses.",
                example: "none",
              },
              allowedCloners: {
                type: "array",
                items: { type: "string" },
                description: "Email addresses allowed to clone when clonePolicy is selected.",
                example: ["partner@example.org"],
              },
              minPinLength: {
                type: "integer",
                description: "Minimum PIN length for university-made student accounts (4 to 32).",
                example: 6,
              },
              studyCircleMaxMembers: {
                type: "integer",
                description: "Maximum learners per study circle (2 to 100, default 8).",
                example: 10,
              },
              reviewCompletionThresholdPercent: {
                type: "integer",
                description: "Share of course items a learner must finish before reviewing (1 to 100, default 50).",
                example: 50,
              },
              defaultLowDataMode: {
                type: "boolean",
                description: "When true, learners receive smaller low-data media versions first.",
                example: true,
              },
              allowStudentPublicPortfolios: {
                type: "boolean",
                description: "When false, university-made student portfolios stay private or inside the university.",
                example: false,
              },
              studentDisplayNameRule: {
                type: "string",
                enum: ["learner-choice", "university-managed"],
                description: "Controls whether students choose their own portfolio display name.",
                example: "learner-choice",
              },
              logoUrl: {
                type: "string",
                description:
                  "Uploaded logo path returned by POST /api/v1/uploads with scope=logo (requires active Branding Pass for this university; no external links).",
                example: "/api/uploads/ab12cd34-logo.png",
              },
              iconUrl: {
                type: "string",
                description:
                  "Uploaded small icon path returned by POST /api/v1/uploads with scope=icon for browser tab and offline app shortcut (requires active Branding Pass).",
                example: "/api/uploads/ab12cd34-icon.png",
              },
              bannerUrl: {
                type: "string",
                description:
                  "Uploaded banner image path returned by POST /api/v1/uploads with scope=banner for the university home page (requires active Branding Pass).",
                example: "/api/uploads/ab12cd34-banner.png",
              },
              brandPrimary: {
                type: "string",
                description:
                  "Primary 6-digit hex colour with at least 4.5:1 contrast across ivory paper, panels, hero banners, white surfaces, and button text (requires active Branding Pass).",
                example: "#174B41",
              },
              brandAccent: {
                type: "string",
                description:
                  "Accent 6-digit hex colour with at least 4.5:1 contrast across all platform surfaces (requires active Branding Pass).",
                example: "#8C3517",
              },
              brandFont: {
                type: "string",
                enum: ["classic", "modern", "editorial", "humanist", "technical"],
                description:
                  "Bundled offline-safe font pairing supporting en, es, fr, pt, sw, ny, and bem (requires active Branding Pass).",
                example: "editorial",
              },
              footerText: {
                type: "string",
                description:
                  "Short footer line (up to 160 characters) shown on the university's pages (requires active Branding Pass).",
                example: "Open Craft School · Lusaka",
              },
              footerLinks: {
                type: "array",
                maxItems: 3,
                description:
                  "Up to 3 plain https:// footer links (website, contact, privacy) shown on the university's pages (requires active Branding Pass).",
                example: [
                  { kind: "website", label: "Website", url: "https://opencraft.example.org" },
                  { kind: "privacy", label: "Privacy", url: "https://opencraft.example.org/privacy" },
                ],
                items: { $ref: "#/components/schemas/UniversityFooterLink" },
              },
              addCollaboratorEmail: {
                type: "string",
                description: "Email address of a collaborator to add.",
                example: "editor@example.org",
              },
              removeCollaboratorEmail: {
                type: "string",
                description: "Email address of a collaborator to remove.",
                example: "editor@example.org",
              },
              inviteLearnerEmail: {
                type: "string",
                description: "Email address of a learner to invite.",
                example: "learner@example.org",
              },
              removeLearnerEmail: {
                type: "string",
                description: "Email address of a learner to remove from the university and its courses.",
                example: "learner@example.org",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/universities/{id}", {
          body: {
            brandPrimary: "#174B41",
            brandAccent: "#8C3517",
            brandFont: "editorial",
            footerText: "Open Craft School · Lusaka",
            footerLinks: [
              { kind: "website", label: "Website", url: "https://opencraft.example.org" },
            ],
            studyCircleMaxMembers: 10,
            defaultLowDataMode: true,
          },
        }),
        responses: {
          "200": {
            description: "Updated university.",
            content: jsonContent({
              type: "object",
              properties: {
                university: { $ref: "#/components/schemas/University" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteUniversity",
        tags: ["Universities"],
        summary: "Delete a university and its courses, quizzes, and suggested paths.",
        description:
          "Permanently removes the university and all courses, quizzes, suggested paths, and course records inside it. Owner (or site admin) only. Build tokens may only delete a university created in that same build.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("id", "University ID.", "uni-1")],
        "x-codeSamples": makeCodeSamples("DELETE", "/api/v1/universities/{id}"),
        responses: {
          "200": {
            description: "University deleted.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when removed.", example: true },
                universityId: { type: "string", description: "Deleted university ID.", example: "uni-1" },
              },
            }),
          },
          ...errRefs([401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/publish": {
      post: {
        operationId: "publishUniversity",
        tags: ["Universities"],
        summary: "Publish a university and its courses in one step, or preview with dryRun=true.",
        description:
          "Checks owner vetting and Publisher Pass, sets the university to public, and publishes all eligible courses (or only the chosen courseIds). Empty courses are skipped with a plain-language reason. Pass ?dryRun=true to preview without changing anything.",
        security: [{ bearerAuth: ["publish"] }],
        "x-requiredScopes": ["publish"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          queryParam(
            "dryRun",
            "When true, checks permissions and returns what would be published or skipped without saving any changes.",
            { type: "boolean", example: true },
          ),
        ],
        requestBody: {
          required: false,
          content: jsonContent({
            type: "object",
            properties: {
              courseIds: {
                type: "array",
                items: { type: "string" },
                description: "Optional list of course IDs to publish. Omit to publish all eligible courses.",
                example: ["course-123"],
              },
              courseVisibility: {
                type: "string",
                enum: ["public", "inherit", "university", "standalone"],
                description: "Visibility offer applied to published courses (defaults to public).",
                example: "public",
              },
              dryRun: {
                type: "boolean",
                description: "Optional body equivalent of ?dryRun=true.",
                example: false,
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities/{id}/publish", {
          query: "dryRun=true",
          body: {},
        }),
        responses: {
          "200": {
            description: "Publish result (or dry-run preview) listing published and skipped courses.",
            content: jsonContent({ $ref: "#/components/schemas/PublishResult" }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/clone": {
      post: {
        operationId: "cloneUniversity",
        tags: ["Universities"],
        summary: "Clone a clonable university into a new private university draft.",
        description:
          "Copies visible courses and materials from a university whose clonePolicy allows you into a new private solo university you own. Learners, progress, and comments are never copied.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Source university ID.", "uni-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: false,
          content: jsonContent({
            type: "object",
            properties: {
              name: {
                type: "string",
                description: "Optional name for your new private copy.",
                example: "My Adapted Craft School",
              },
              motto: {
                type: "string",
                description: "Optional motto override.",
                example: "Local workshop edition",
              },
              manifesto: {
                type: "string",
                description: "Optional introduction override.",
                example: "Adapted for evening study.",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities/{id}/clone", {
          idempotent: true,
          body: { name: "My Adapted Craft School" },
        }),
        responses: {
          "201": {
            description: "The cloned private university.",
            content: jsonContent({
              type: "object",
              properties: {
                university: { $ref: "#/components/schemas/University" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/enrolments": {
      get: {
        operationId: "listUniversityEnrolments",
        tags: ["Enrolments & Students"],
        summary: "List enrolments and mutual-consent learner progress for a university you edit.",
        description:
          "Returns enrolled learners, course enrolments, and progress/hand-ins only when both teacher and learner agreed to progress sharing. University-made student accounts are excluded unless the token also has students:write.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities/{id}/enrolments"),
        responses: {
          "200": {
            description: "Paginated enrolment and mutual-consent progress records.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Enrolment entries.",
                  items: { $ref: "#/components/schemas/EnrolmentRecord" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
                studentAccountsIncluded: {
                  type: "boolean",
                  description: "True when the token has students:write and student accounts are included.",
                  example: false,
                },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/students": {
      get: {
        operationId: "listStudents",
        tags: ["Enrolments & Students"],
        summary: "List university-made student accounts (requires students:write).",
        description:
          "Returns a paginated list of university-made student ID/PIN accounts without exposing PIN hashes. Requires the students:write scope and university editor access.",
        security: [{ bearerAuth: ["students:write"] }],
        "x-requiredScopes": ["students:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities/{id}/students"),
        responses: {
          "200": {
            description: "Paginated student accounts.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Student account summaries.",
                  items: { $ref: "#/components/schemas/StudentAccount" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "createStudent",
        tags: ["Enrolments & Students"],
        summary: "Create a university-made student ID and PIN account (requires consentConfirmed: true).",
        description:
          "Creates a student account owned by the university. Requires the students:write scope, university owner/admin permission, and consentConfirmed: true (enforcing the same consent confirmation rule as the website).",
        security: [{ bearerAuth: ["students:write"] }],
        "x-requiredScopes": ["students:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["displayName", "pin", "consentConfirmed"],
            properties: {
              displayName: {
                type: "string",
                description: "Display name shown inside the university.",
                example: "Samira K.",
              },
              pin: {
                type: "string",
                description: "Initial PIN or password (must meet the university's minPinLength, default 6).",
                example: "748291",
              },
              studentId: {
                type: "string",
                description: "Optional custom student ID (letters, digits, _ or -). Auto-generated if omitted.",
                example: "STU-2045",
              },
              consentConfirmed: {
                type: "boolean",
                description: "Must be true to confirm permission/consent before creating a student account.",
                example: true,
              },
              email: {
                type: "string",
                description: "Optional email address.",
                example: "samira@example.org",
              },
              isChildAccount: {
                type: "boolean",
                description: "Defaults to true (children's safeguards enabled) unless explicitly set false.",
                example: true,
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities/{id}/students", {
          idempotent: true,
          body: {
            displayName: "Samira K.",
            pin: "748291",
            consentConfirmed: true,
          },
        }),
        responses: {
          "201": {
            description: "The created student account (PIN is hashed and never returned).",
            content: jsonContent({
              type: "object",
              properties: {
                student: { $ref: "#/components/schemas/StudentAccount" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
      patch: {
        operationId: "updateStudent",
        tags: ["Enrolments & Students"],
        summary: "Reset a student PIN, confirm a student email in person, or toggle teacher progress request.",
        description:
          "Performs student account maintenance actions using the same rules as the university Students panel. Requires students:write.",
        security: [{ bearerAuth: ["students:write"] }],
        "x-requiredScopes": ["students:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: ["resetPin", "confirmEmail", "toggleTeacherProgress"],
                description: "Student management action to perform.",
                example: "resetPin",
              },
              studentId: {
                type: "string",
                description: "Target student ID (for resetPin or confirmEmail).",
                example: "STU-2045",
              },
              newPin: {
                type: "string",
                description: "Replacement PIN (for resetPin).",
                example: "992314",
              },
              newEmail: {
                type: "string",
                description: "Confirmed email address (for confirmEmail).",
                example: "samira@example.org",
              },
              learnerIdentifier: {
                type: "string",
                description: "Learner identifier or email (for toggleTeacherProgress).",
                example: "student:stu-2045",
              },
              requested: {
                type: "boolean",
                description: "Explicit progress-sharing request state (for toggleTeacherProgress).",
                example: true,
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/universities/{id}/students", {
          body: {
            action: "resetPin",
            studentId: "STU-2045",
            newPin: "992314",
          },
        }),
        responses: {
          "200": {
            description: "Result of the student account action.",
            content: jsonContent({
              type: "object",
              properties: {
                ok: { type: "boolean", description: "True when succeeded.", example: true },
                studentId: { type: "string", description: "Affected student ID.", example: "STU-2045" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses": {
      get: {
        operationId: "listCourses",
        tags: ["Courses"],
        summary: "List visible courses inside a university.",
        description: "Returns a paginated list of courses you can view or edit in this university.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities/{id}/courses"),
        responses: {
          "200": {
            description: "Paginated courses.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Courses in display order.",
                  items: { $ref: "#/components/schemas/Course" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "createCourse",
        tags: ["Courses"],
        summary: "Create a new private course inside a university.",
        description:
          "Creates a course draft with visibilityOverride set to private. Supports department, language tag, schedule window, and remix settings.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["title"],
            properties: {
              title: { type: "string", description: "Course title (1 to 200 characters).", example: "Foundations of Solar Wiring" },
              department: { type: "string", description: "Subject or department name.", example: "Renewable Energy" },
              language: { type: "string", description: "Original course language tag (e.g. en, es, fr, sw).", example: "en" },
              description: { type: "string", description: "Short course overview (up to 2,000 characters).", example: "Learn how to size and wire a small off-grid solar kit." },
              startsAt: { type: "string", format: "date-time", description: "Optional ISO-8601 start date.", example: "2026-09-01T08:00:00Z" },
              endsAt: { type: "string", format: "date-time", description: "Optional ISO-8601 end date.", example: "2026-12-15T18:00:00Z" },
              allowPreview: { type: "boolean", description: "Show title and schedule before start date.", example: false },
              remixSettings: { $ref: "#/components/schemas/CourseRemixSettings" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities/{id}/courses", {
          idempotent: true,
          body: {
            title: "Foundations of Solar Wiring",
            department: "Renewable Energy",
            language: "en",
            description: "Learn how to size and wire a small off-grid solar kit.",
          },
        }),
        responses: {
          "201": {
            description: "The created private course.",
            content: jsonContent({
              type: "object",
              properties: { course: { $ref: "#/components/schemas/Course" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/reorder": {
      post: {
        operationId: "reorderCourses",
        tags: ["Courses"],
        summary: "Reorder courses within a university.",
        description:
          "Reorders the course list using either the full ordered array of courseIds or a single courseId with direction (up or down).",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              courseIds: {
                type: "array",
                items: { type: "string" },
                description: "Complete ordered list of every course ID in the university.",
                example: ["course-2", "course-1"],
              },
              courseId: {
                type: "string",
                description: "Single course ID to move one slot (alternative to courseIds).",
                example: "course-2",
              },
              direction: {
                type: "string",
                enum: ["up", "down"],
                description: "Direction to move courseId.",
                example: "up",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/universities/{id}/courses/reorder", {
          body: { courseId: "course-2", direction: "up" },
        }),
        responses: {
          "200": {
            description: "Updated course order.",
            content: jsonContent({
              type: "object",
              properties: {
                courseIds: {
                  type: "array",
                  items: { type: "string" },
                  description: "Course IDs in their new order.",
                  example: ["course-2", "course-1"],
                },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}": {
      get: {
        operationId: "getCourse",
        tags: ["Courses"],
        summary: "Read a single course with its items, translations, and remix metadata.",
        description: "Returns the viewer-safe course object including media variant info and remix attribution.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/universities/{id}/courses/{courseId}"),
        responses: {
          "200": {
            description: "Course details.",
            content: jsonContent({
              type: "object",
              properties: { course: { $ref: "#/components/schemas/Course" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateCourse",
        tags: ["Courses"],
        summary: "Update a course's metadata, schedule, remix settings, pricing, or visibility.",
        description:
          "Updates course fields under the same owner and editor rules as the website. Changing visibilityOverride away from private requires the publish scope and an approved Publisher Pass.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              title: { type: "string", description: "Updated course title.", example: "Solar Wiring Fundamentals" },
              department: { type: "string", description: "Updated department.", example: "Renewable Energy" },
              language: { type: "string", description: "Updated base language tag.", example: "en" },
              description: { type: "string", description: "Updated course description.", example: "Step-by-step wiring guide." },
              visibilityOverride: {
                type: "string",
                enum: ["private", "inherit", "public", "university", "standalone"],
                description: "Course offer visibility. Non-private values require the publish scope.",
                example: "public",
              },
              startsAt: { type: "string", format: "date-time", description: "Schedule start or null to clear.", example: "2026-09-01T08:00:00Z" },
              endsAt: { type: "string", format: "date-time", description: "Schedule end or null to clear.", example: "2026-12-15T18:00:00Z" },
              allowPreview: { type: "boolean", description: "Allow locked preview before start date.", example: true },
              remixSettings: { $ref: "#/components/schemas/CourseRemixSettings" },
              listingType: { type: "string", enum: ["free", "paid"], description: "Free or paid listing (blocked for noncommercial remixes).", example: "free" },
              priceCents: { type: "integer", description: "Price in minor currency units when listingType is paid.", example: 2500 },
              priceCurrency: { type: "string", description: "3-letter ISO currency code.", example: "USD" },
              moveDirection: { type: "string", enum: ["up", "down"], description: "Optional single-slot course reorder.", example: "up" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/universities/{id}/courses/{courseId}", {
          body: {
            description: "Updated step-by-step solar wiring guide.",
            remixSettings: { terms: "credit", allowFileCopy: false },
          },
        }),
        responses: {
          "200": {
            description: "Updated course.",
            content: jsonContent({
              type: "object",
              properties: { course: { $ref: "#/components/schemas/Course" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteCourse",
        tags: ["Courses"],
        summary: "Delete a course and its lessons, quizzes, and dependent records.",
        description:
          "Removes a course from the university along with its quizzes and course-scoped records. Requires editor permission. Build tokens may only delete courses created in that same build.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "University ID.", "uni-1"),
          pathParam("courseId", "Course ID.", "course-1"),
        ],
        "x-codeSamples": makeCodeSamples("DELETE", "/api/v1/universities/{id}/courses/{courseId}"),
        responses: {
          "200": {
            description: "Course deleted.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when removed.", example: true },
                courseId: { type: "string", description: "Deleted course ID.", example: "course-1" },
              },
            }),
          },
          ...errRefs([401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/remix": {
      post: {
        operationId: "remixCourse",
        tags: ["Courses"],
        summary: "Remix a public remixable course into your own university as a private draft.",
        description:
          "Copies the course title, items, quizzes, and translations (and files only if allowed by the author) into a target university you can edit, preserving immutable credit and noncommercial rules.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Source university ID.", "uni-source"),
          pathParam("courseId", "Source course ID.", "course-source"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["targetUniversityId"],
            properties: {
              targetUniversityId: {
                type: "string",
                description: "Destination university ID that you own or edit.",
                example: "uni-target",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/remix",
          { idempotent: true, body: { targetUniversityId: "uni-target" } },
        ),
        responses: {
          "201": {
            description: "The remixed private draft course.",
            content: jsonContent({
              type: "object",
              properties: {
                course: { $ref: "#/components/schemas/Course" },
                quizzesCount: { type: "integer", description: "Number of quizzes copied.", example: 2 },
                copiedUploadCount: { type: "integer", description: "Number of private upload files copied.", example: 0 },
                filesCopied: { type: "boolean", description: "Whether author allowed copying uploads.", example: false },
                targetUniversityId: { type: "string", description: "Destination university ID.", example: "uni-target" },
                targetUniversityName: { type: "string", description: "Destination university name.", example: "My School" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/audio": {
      get: {
        operationId: "getCourseEnhancedAudioStatus",
        tags: ["Courses"],
        summary: "Check enhanced audio (TTS) status for a course.",
        description:
          "Returns per-lesson enhanced audio readiness (ready, out-of-date, none, or unsupported-language), estimated characters to generate, and cached audio sizes. Requires an active pass.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          queryParam("language", "Optional language key or BCP-47 tag (default: course base language).", { type: "string", example: "en" }),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/audio",
          { query: "language=en" },
        ),
        responses: {
          "200": {
            description: "Enhanced audio status summary for the course.",
            content: jsonContent({
              type: "object",
              properties: {
                configured: { type: "boolean", description: "Whether a cloud TTS provider key is configured on the server.", example: true },
                course: { $ref: "#/components/schemas/CourseEnhancedAudioStatus" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "generateCourseEnhancedAudio",
        tags: ["Courses"],
        summary: "Estimate or generate enhanced audio for all lessons in a course.",
        description:
          "Pass estimateOnly: true to preview total characters to generate before confirming. When estimateOnly is false, generates and caches enhanced audio for missing or out-of-date lessons using the configured TTS provider. Requires course editor permission and an active pass.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: false,
          content: jsonContent({
            type: "object",
            properties: {
              language: { type: "string", description: "Optional language key or tag (default: base course language).", example: "en" },
              voiceId: { type: "string", description: "Optional provider voice ID override.", example: "21m00Tcm4TlvDq8ikWAM" },
              estimateOnly: { type: "boolean", description: "When true, returns character count estimate without calling the TTS provider.", example: true },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/audio",
          { body: { language: "en", estimateOnly: true }, idempotent: true },
        ),
        responses: {
          "200": {
            description: "Character estimate returned (when estimateOnly is true).",
            content: jsonContent({
              type: "object",
              properties: {
                estimateOnly: { type: "boolean", description: "Whether this call was a dry-run estimate.", example: true },
                course: { $ref: "#/components/schemas/CourseEnhancedAudioStatus" },
                generatedCount: { type: "integer", description: "Number of lessons newly generated.", example: 0 },
                cachedCount: { type: "integer", description: "Number of lessons reused from cache.", example: 2 },
              },
            }),
          },
          "201": {
            description: "Enhanced audio generated and cached.",
            content: jsonContent({
              type: "object",
              properties: {
                estimateOnly: { type: "boolean", description: "False when audio was generated.", example: false },
                course: { $ref: "#/components/schemas/CourseEnhancedAudioStatus" },
                generatedCount: { type: "integer", description: "Number of lessons newly generated.", example: 3 },
                cachedCount: { type: "integer", description: "Number of lessons reused from cache.", example: 1 },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}/audio": {
      get: {
        operationId: "getLessonEnhancedAudioStatus",
        tags: ["Courses"],
        summary: "Check enhanced audio (TTS) status for a single lesson.",
        description:
          "Returns whether enhanced audio is ready, out-of-date, missing, or unsupported for this lesson and language, including audio URL and sentence timings when ready. Requires an active pass.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("itemId", "Unique lesson item ID.", "item-123"),
          queryParam("language", "Optional language key or BCP-47 tag (default: base language).", { type: "string", example: "en" }),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}/audio",
          { query: "language=en" },
        ),
        responses: {
          "200": {
            description: "Enhanced audio status for the lesson.",
            content: jsonContent({
              type: "object",
              properties: {
                configured: { type: "boolean", description: "Whether a cloud TTS provider key is configured.", example: true },
                lesson: { $ref: "#/components/schemas/LessonEnhancedAudioStatus" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "generateLessonEnhancedAudio",
        tags: ["Courses"],
        summary: "Request or regenerate enhanced audio for a single lesson.",
        description:
          "Returns cached audio with zero provider calls when fresh, or generates and saves enhanced audio once for all pass holders. Pass regenerate: true as a course editor to refresh out-of-date audio after edits, or estimateOnly: true to preview character count. Requires an active pass.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("itemId", "Unique lesson item ID.", "item-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: false,
          content: jsonContent({
            type: "object",
            properties: {
              language: { type: "string", description: "Optional language key or tag.", example: "en" },
              voiceId: { type: "string", description: "Optional provider voice ID override.", example: "21m00Tcm4TlvDq8ikWAM" },
              estimateOnly: { type: "boolean", description: "Preview character count without calling the TTS provider.", example: false },
              regenerate: { type: "boolean", description: "Regenerate out-of-date audio after a lesson edit (course editors only).", example: false },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}/audio",
          { body: { language: "en", regenerate: false }, idempotent: true },
        ),
        responses: {
          "200": {
            description: "Cached enhanced audio returned or character estimate computed.",
            content: jsonContent({
              type: "object",
              properties: {
                cached: { type: "boolean", description: "True when served from saved cache with no new provider call.", example: true },
                lesson: { $ref: "#/components/schemas/LessonEnhancedAudioStatus" },
              },
            }),
          },
          "201": {
            description: "New enhanced audio generated, saved, and returned.",
            content: jsonContent({
              type: "object",
              properties: {
                cached: { type: "boolean", description: "False when newly synthesized.", example: false },
                lesson: { $ref: "#/components/schemas/LessonEnhancedAudioStatus" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/translations": {
      get: {
        operationId: "getCourseTranslations",
        tags: ["Courses"],
        summary: "Read all language translations attached to a course.",
        description: "Returns the base language and every saved translation map for course metadata, items, transcripts, and quizzes.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/translations",
        ),
        responses: {
          "200": {
            description: "Course translations map.",
            content: jsonContent({
              type: "object",
              properties: {
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                baseLanguage: { type: "string", description: "Original course language.", example: "en" },
                translations: { type: "object", description: "Map keyed by language tag.", example: { es: { title: "Fundamentos de Energía Solar" } } },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      put: {
        operationId: "setCourseTranslation",
        tags: ["Courses"],
        summary: "Create or replace a course translation for one language.",
        description: "Saves translated title, description, lesson notes, transcripts, quiz copy, and certificate summary for the specified language.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["language"],
            properties: {
              language: { type: "string", description: "Language code or name (e.g. es, fr, sw, bem).", example: "es" },
              title: { type: "string", description: "Translated course title.", example: "Fundamentos de Energía Solar" },
              description: { type: "string", description: "Translated course description.", example: "Aprende a diseñar e instalar un sistema solar pequeño." },
              items: {
                type: "object",
                description: "Map of itemId to translated title, notes, transcript, or teachBackPrompt.",
                example: { "item-1": { title: "Cómo funciona un panel", notes: "Notas traducidas." } },
              },
              quizzes: {
                type: "object",
                description: "Map of quizId to translated quiz title, instructions, and questions.",
                example: {},
              },
              certificateSummary: {
                type: "string",
                description: "Translated default summary text for certificates.",
                example: "Completó el diseño de un circuito solar básico.",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "PUT",
          "/api/v1/universities/{id}/courses/{courseId}/translations",
          {
            body: {
              language: "es",
              title: "Fundamentos de Energía Solar",
              description: "Aprende a diseñar un sistema solar básico.",
            },
          },
        ),
        responses: {
          "200": {
            description: "Saved translation.",
            content: jsonContent({
              type: "object",
              properties: {
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                language: { type: "string", description: "Language tag saved.", example: "es" },
                translation: { type: "object", description: "Saved translation object.", example: { title: "Fundamentos de Energía Solar" } },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteCourseTranslation",
        tags: ["Courses"],
        summary: "Delete a language translation from a course.",
        description: "Removes the saved translation for the given ?language query parameter.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          queryParam("language", "Language code to delete.", { type: "string", example: "es" }, true),
        ],
        "x-codeSamples": makeCodeSamples(
          "DELETE",
          "/api/v1/universities/{id}/courses/{courseId}/translations",
          { query: "language=es" },
        ),
        responses: {
          "200": {
            description: "Deletion confirmation.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when removed.", example: true },
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                language: { type: "string", description: "Removed language tag.", example: "es" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/items": {
      get: {
        operationId: "listCourseItems",
        tags: ["Course Items & Lessons"],
        summary: "List lessons and materials inside a course.",
        description: "Returns a paginated list of course items (reading, lecture, note, project) including media variants and transcripts.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/items",
        ),
        responses: {
          "200": {
            description: "Paginated list of course items.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Course items in syllabus order.",
                  items: { $ref: "#/components/schemas/CourseItem" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "createCourseItem",
        tags: ["Course Items & Lessons"],
        summary: "Add a reading, lecture, note, or project item to a course.",
        description:
          "Appends a new lesson or material to the course syllabus. Attach previously uploaded files via fileUrl and add accessible transcripts directly via transcript.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["type", "title"],
            properties: {
              type: {
                type: "string",
                enum: ["reading", "lecture", "note", "project"],
                description: "Kind of course material.",
                example: "reading",
              },
              title: { type: "string", description: "Lesson or material title.", example: "How a Solar Cell Works" },
              notes: { type: "string", description: "Lesson text, instructions, or notes (up to 10,000 characters).", example: "Read the diagram and trace current flow from the panel to the charge controller." },
              url: { type: "string", description: "Optional http or https reference link.", example: "https://example.org/solar-guide" },
              fileUrl: { type: "string", description: "Optional private upload path returned by POST /api/v1/uploads.", example: "/api/uploads/ab12cd34-diagram.pdf" },
              fileName: { type: "string", description: "Original display filename for fileUrl.", example: "diagram.pdf" },
              fileSize: { type: "integer", description: "File size in bytes.", example: 42810 },
              mimeType: { type: "string", description: "MIME type of the uploaded file.", example: "application/pdf" },
              transcript: { type: "string", description: "Accessible text transcript (up to 50,000 characters).", example: "Welcome to lesson one..." },
              sourceStreamId: { type: "string", description: "Optional lecture stream ID when type is lecture.", example: "str-abc123" },
              teachBackTask: {
                type: "object",
                description: "Optional teach-back task settings.",
                example: { enabled: true, prompt: "Explain this concept in your own words." },
              },
              startsAt: { type: "string", format: "date-time", description: "Optional item schedule start.", example: "2026-09-01T08:00:00Z" },
              endsAt: { type: "string", format: "date-time", description: "Optional item schedule end.", example: "2026-12-15T18:00:00Z" },
              allowPreview: { type: "boolean", description: "Show title before item schedule start.", example: false },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/items",
          {
            idempotent: true,
            body: {
              type: "reading",
              title: "How a Solar Cell Works",
              notes: "Trace current flow from panel to charge controller to battery.",
            },
          },
        ),
        responses: {
          "201": {
            description: "The created course item.",
            content: jsonContent({
              type: "object",
              properties: { item: { $ref: "#/components/schemas/CourseItem" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/items/reorder": {
      post: {
        operationId: "reorderCourseItems",
        tags: ["Course Items & Lessons"],
        summary: "Reorder lessons and materials inside a course.",
        description:
          "Reorders syllabus items using either the full ordered array of itemIds or a single itemId with direction (up or down). Existing learner progress stays tied to stable item IDs.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              itemIds: {
                type: "array",
                items: { type: "string" },
                description: "Complete ordered array of every item ID in the course.",
                example: ["item-2", "item-1"],
              },
              itemId: {
                type: "string",
                description: "Single item ID to move one position (alternative to itemIds).",
                example: "item-2",
              },
              direction: {
                type: "string",
                enum: ["up", "down"],
                description: "Direction to move itemId.",
                example: "up",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/items/reorder",
          { body: { itemId: "item-2", direction: "up" } },
        ),
        responses: {
          "200": {
            description: "Updated item order.",
            content: jsonContent({
              type: "object",
              properties: {
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                itemIds: {
                  type: "array",
                  items: { type: "string" },
                  description: "Item IDs in their new order.",
                  example: ["item-2", "item-1"],
                },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}": {
      get: {
        operationId: "getCourseItem",
        tags: ["Course Items & Lessons"],
        summary: "Read a single course item.",
        description: "Returns a single lesson or material with its transcript and media variant metadata.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("itemId", "Unique item ID.", "item-123"),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
        ),
        responses: {
          "200": {
            description: "Course item details.",
            content: jsonContent({
              type: "object",
              properties: { item: { $ref: "#/components/schemas/CourseItem" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateCourseItem",
        tags: ["Course Items & Lessons"],
        summary: "Update a course item's content, transcript, schedule, or position.",
        description:
          "Updates any field on an existing item, including adding or replacing its accessible transcript (which stays synced with any attached media upload).",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("itemId", "Unique item ID.", "item-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              type: { type: "string", enum: ["reading", "lecture", "note", "project"], description: "Item type.", example: "reading" },
              title: { type: "string", description: "Updated item title.", example: "How a Solar Cell Works (Updated)" },
              notes: { type: "string", description: "Updated notes or instructions.", example: "Measure open-circuit voltage first." },
              url: { type: "string", description: "Updated http/https link.", example: "https://example.org/solar-guide" },
              transcript: { type: "string", description: "Updated accessible transcript.", example: "Step 1: check polarity..." },
              moveDirection: { type: "string", enum: ["up", "down"], description: "Move this item one slot up or down.", example: "up" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "PATCH",
          "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
          { body: { transcript: "Welcome to lesson one. Today we trace a simple solar circuit." } },
        ),
        responses: {
          "200": {
            description: "Updated course item.",
            content: jsonContent({
              type: "object",
              properties: { item: { $ref: "#/components/schemas/CourseItem" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteCourseItem",
        tags: ["Course Items & Lessons"],
        summary: "Delete an item from a course syllabus.",
        description: "Permanently removes the item from the course.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("itemId", "Unique item ID.", "item-123"),
        ],
        "x-codeSamples": makeCodeSamples(
          "DELETE",
          "/api/v1/universities/{id}/courses/{courseId}/items/{itemId}",
        ),
        responses: {
          "200": {
            description: "Deletion confirmation.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when removed.", example: true },
                itemId: { type: "string", description: "Removed item ID.", example: "item-123" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/assignments": {
      get: {
        operationId: "listCourseAssignments",
        tags: ["Assignments"],
        summary: "List assignment hand-ins for a course.",
        description:
          "Course editors see all non-student hand-ins (and university-made student hand-ins when the token also has students:write). Learners see only their own hand-ins.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          queryParam("itemId", "Optional project item ID filter.", { type: "string", example: "item-123" }),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/assignments",
        ),
        responses: {
          "200": {
            description: "Paginated assignment hand-ins.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Assignment submissions.",
                  items: { $ref: "#/components/schemas/AssignmentSubmission" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/assignments/{submissionId}": {
      patch: {
        operationId: "reviewAssignmentSubmission",
        tags: ["Assignments"],
        summary: "Mark an assignment hand-in reviewed or returned with teacher feedback.",
        description:
          "Lets course editors leave feedback and set a hand-in's status to reviewed or returned.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("submissionId", "Assignment submission ID.", "sub-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              status: {
                type: "string",
                enum: ["reviewed", "returned", "submitted"],
                description: "New review state.",
                example: "reviewed",
              },
              teacherComment: {
                type: "string",
                description: "Written teacher feedback for the learner.",
                example: "Clear wiring diagram and accurate fuse sizing.",
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/assignments/{submissionId}", {
          body: {
            status: "reviewed",
            teacherComment: "Clear wiring diagram and accurate fuse sizing.",
          },
        }),
        responses: {
          "200": {
            description: "Updated submission.",
            content: jsonContent({
              type: "object",
              properties: { submission: { $ref: "#/components/schemas/AssignmentSubmission" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/quizzes": {
      get: {
        operationId: "listCourseQuizzes",
        tags: ["Quizzes"],
        summary: "List thinking quizzes attached to a course or its lessons.",
        description: "Returns a paginated list of quizzes for the course.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          queryParam("itemId", "Optional lesson item ID filter.", { type: "string", example: "item-123" }),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/quizzes",
        ),
        responses: {
          "200": {
            description: "Paginated quizzes.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Course quizzes.",
                  items: { $ref: "#/components/schemas/Quiz" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "createQuiz",
        tags: ["Quizzes"],
        summary: "Create a thinking quiz with open, multiple-choice, or short-answer questions.",
        description:
          "Attaches a quiz to a course (or a specific lesson item via itemId). Supports open, mcq, and short question types with worked explanations.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["title", "questions"],
            properties: {
              itemId: { type: "string", description: "Optional lesson item ID to attach the quiz to.", example: "item-123" },
              title: { type: "string", description: "Quiz title.", example: "Check Your Circuit Thinking" },
              instructions: { type: "string", description: "Optional instructions for learners.", example: "Answer in your own words." },
              showScoreToTeacher: { type: "boolean", description: "Optional teacher-only auto-marked count.", example: true },
              questions: {
                type: "array",
                description: "One or more quiz questions.",
                items: { $ref: "#/components/schemas/QuizQuestion" },
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/quizzes",
          {
            idempotent: true,
            body: {
              title: "Check Your Circuit Thinking",
              instructions: "Explain your reasoning clearly.",
              questions: [
                {
                  type: "mcq",
                  prompt: "Why do we place a charge controller between a solar panel and a battery?",
                  options: [
                    "To prevent overcharging and protect battery life",
                    "To increase sunlight intensity",
                  ],
                  correctOptionIndex: 0,
                  explanation: "A charge controller regulates voltage and current so the battery does not overcharge.",
                },
              ],
            },
          },
        ),
        responses: {
          "201": {
            description: "The created quiz.",
            content: jsonContent({
              type: "object",
              properties: { quiz: { $ref: "#/components/schemas/Quiz" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/quizzes/{quizId}": {
      get: {
        operationId: "getQuiz",
        tags: ["Quizzes"],
        summary: "Read a quiz and its questions.",
        description: "Returns a single quiz by ID.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [pathParam("quizId", "Unique quiz ID.", "quiz-123")],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/quizzes/{quizId}"),
        responses: {
          "200": {
            description: "Quiz details.",
            content: jsonContent({
              type: "object",
              properties: { quiz: { $ref: "#/components/schemas/Quiz" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateQuiz",
        tags: ["Quizzes"],
        summary: "Update a quiz's title, instructions, or questions.",
        description: "Edits an existing quiz as a course editor.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("quizId", "Unique quiz ID.", "quiz-123")],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              title: { type: "string", description: "Updated quiz title.", example: "Circuit Thinking Check" },
              instructions: { type: "string", description: "Updated instructions.", example: "Take your time." },
              showScoreToTeacher: { type: "boolean", description: "Teacher-only auto-marked count.", example: true },
              questions: {
                type: "array",
                description: "Replacement array of questions.",
                items: { $ref: "#/components/schemas/QuizQuestion" },
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/quizzes/{quizId}", {
          body: { title: "Circuit Thinking Check (Revised)" },
        }),
        responses: {
          "200": {
            description: "Updated quiz.",
            content: jsonContent({
              type: "object",
              properties: { quiz: { $ref: "#/components/schemas/Quiz" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteQuiz",
        tags: ["Quizzes"],
        summary: "Delete a quiz.",
        description: "Deletes a quiz as a course editor.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("quizId", "Unique quiz ID.", "quiz-123")],
        "x-codeSamples": makeCodeSamples("DELETE", "/api/v1/quizzes/{quizId}"),
        responses: {
          "200": {
            description: "Deletion confirmation.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when deleted.", example: true },
                quizId: { type: "string", description: "Deleted quiz ID.", example: "quiz-123" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/quizzes/{quizId}/attempts": {
      get: {
        operationId: "listQuizAttempts",
        tags: ["Quizzes"],
        summary: "List visible quiz attempts (respecting mutual progress consent).",
        description:
          "Returns learner quiz attempts that are visible to the teacher under mutual progress-sharing rules (student-account attempts require students:write).",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("quizId", "Unique quiz ID.", "quiz-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/quizzes/{quizId}/attempts"),
        responses: {
          "200": {
            description: "Paginated quiz attempts.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Visible quiz attempts.",
                  items: { $ref: "#/components/schemas/QuizAttempt" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/quizzes/{quizId}/attempts/{attemptId}": {
      patch: {
        operationId: "reviewQuizOpenResponse",
        tags: ["Quizzes"],
        summary: "Review or return an open-ended quiz question response.",
        description: "Lets a course editor add feedback and mark an open response as reviewed or returned.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("quizId", "Unique quiz ID.", "quiz-123"),
          pathParam("attemptId", "Quiz attempt ID.", "att-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["questionId", "status"],
            properties: {
              questionId: { type: "string", description: "Open question ID being reviewed.", example: "q-1" },
              status: { type: "string", enum: ["reviewed", "returned", "submitted"], description: "Review status.", example: "reviewed" },
              teacherComment: { type: "string", description: "Teacher feedback note.", example: "Great explanation of voltage drop." },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "PATCH",
          "/api/v1/quizzes/{quizId}/attempts/{attemptId}",
          { body: { questionId: "q-1", status: "reviewed", teacherComment: "Great explanation." } },
        ),
        responses: {
          "200": {
            description: "Updated quiz attempt.",
            content: jsonContent({
              type: "object",
              properties: { attempt: { $ref: "#/components/schemas/QuizAttempt" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/discussion-settings": {
      get: {
        operationId: "getCourseDiscussionSettings",
        tags: ["Discussions & Study Circles"],
        summary: "Read a course's lesson discussion settings and safeguards.",
        description:
          "Returns effective discussion visibility, link/image controls for students, blocked words, and locked lesson threads.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/discussion-settings",
        ),
        responses: {
          "200": {
            description: "Course discussion settings.",
            content: jsonContent({
              type: "object",
              properties: {
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                settings: { $ref: "#/components/schemas/DiscussionSettings" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateCourseDiscussionSettings",
        tags: ["Discussions & Study Circles"],
        summary: "Update course discussion visibility, word filter, link/image safeguards, or thread locks.",
        description:
          "Courses with university-made child student accounts can never be set to public discussion visibility. Setting visibility to public requires the publish scope.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              visibility: { type: "string", enum: ["class", "university", "public"], description: "Who can view lesson threads.", example: "class" },
              allowStudentLinks: { type: "boolean", description: "Allow student accounts to post links.", example: false },
              allowStudentImages: { type: "boolean", description: "Allow student accounts to post images.", example: false },
              blockedWords: {
                type: "array",
                items: { type: "string" },
                description: "Words that hold matching posts for teacher approval.",
                example: ["spamword"],
              },
              lockItemId: { type: "string", description: "Optional lesson item ID to lock or unlock.", example: "item-123" },
              locked: { type: "boolean", description: "True to lock lockItemId thread, false to unlock.", example: true },
              pauseLearnerEmail: { type: "string", description: "Optional learner identifier to pause or unpause.", example: "learner@example.org" },
              paused: { type: "boolean", description: "True to pause learner from posting.", example: false },
              reason: { type: "string", description: "Optional moderation note.", example: "Cool-down period." },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "PATCH",
          "/api/v1/universities/{id}/courses/{courseId}/discussion-settings",
          { body: { visibility: "class", allowStudentLinks: false, blockedWords: ["spam"] } },
        ),
        responses: {
          "200": {
            description: "Updated discussion settings.",
            content: jsonContent({
              type: "object",
              properties: {
                courseId: { type: "string", description: "Course ID.", example: "course-123" },
                settings: { $ref: "#/components/schemas/DiscussionSettings" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/circles": {
      get: {
        operationId: "listCourseStudyCircles",
        tags: ["Discussions & Study Circles"],
        summary: "List study circles and the university's circle size cap for a course.",
        description: "Returns a paginated list of study circles visible to course editors or enrolled learners.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          ...PAGINATION_PARAMS,
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/circles",
        ),
        responses: {
          "200": {
            description: "Paginated study circles.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Study circles in this course.",
                  items: { $ref: "#/components/schemas/StudyCircle" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
                maxMembers: { type: "integer", description: "University-configured maximum circle size.", example: 8 },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      post: {
        operationId: "createStudyCircle",
        tags: ["Discussions & Study Circles"],
        summary: "Create a study circle inside a course.",
        description: "Creates an open or invite-only study circle for enrolled learners or course editors.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string", description: "Circle name.", example: "Evening Lab Group" },
              description: { type: "string", description: "Short purpose note.", example: "Weekly Q&A and circuit checks." },
              joinPolicy: { type: "string", enum: ["open", "invite-only"], description: "Whether classmates can join freely or by invite.", example: "open" },
              progressSharingEnabled: { type: "boolean", description: "Whether circle allows mutual progress sharing (default false).", example: false },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "POST",
          "/api/v1/universities/{id}/courses/{courseId}/circles",
          { idempotent: true, body: { name: "Evening Lab Group", joinPolicy: "open" } },
        ),
        responses: {
          "201": {
            description: "Created study circle.",
            content: jsonContent({
              type: "object",
              properties: { circle: { $ref: "#/components/schemas/StudyCircle" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/universities/{id}/courses/{courseId}/circles/{circleId}": {
      get: {
        operationId: "getStudyCircle",
        tags: ["Discussions & Study Circles"],
        summary: "Read a single study circle's settings, members, and meetup.",
        description: "Returns the viewer-safe study circle view.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("circleId", "Unique study circle ID.", "circle-123"),
        ],
        "x-codeSamples": makeCodeSamples(
          "GET",
          "/api/v1/universities/{id}/courses/{courseId}/circles/{circleId}",
        ),
        responses: {
          "200": {
            description: "Study circle details.",
            content: jsonContent({
              type: "object",
              properties: { circle: { $ref: "#/components/schemas/StudyCircle" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateStudyCircle",
        tags: ["Discussions & Study Circles"],
        summary: "Update study circle settings, meetup schedule, progress sharing, or member oversight.",
        description: "Updates circle metadata, joinPolicy, meetup schedule, progressSharingEnabled, or teacher member moderation.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [
          pathParam("id", "Unique university ID.", "uni-123"),
          pathParam("courseId", "Unique course ID.", "course-123"),
          pathParam("circleId", "Unique study circle ID.", "circle-123"),
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              name: { type: "string", description: "Updated circle name.", example: "Evening Lab Circle" },
              description: { type: "string", description: "Updated description.", example: "Thursdays at 18:00 UTC." },
              joinPolicy: { type: "string", enum: ["open", "invite-only"], description: "Updated join policy.", example: "invite-only" },
              regenerateInviteCode: { type: "boolean", description: "Rotate the invite code.", example: false },
              progressSharingEnabled: { type: "boolean", description: "Enable or disable circle-side mutual progress sharing.", example: false },
              meetup: {
                type: "object",
                description: "Next meetup object (or null to clear).",
                example: { startsAt: "2026-10-01T18:00:00Z", mode: "online", note: "Bring your schematics" },
              },
              removeMemberEmail: { type: "string", description: "Teacher oversight: remove a member.", example: "learner@example.org" },
              allowMemberEmail: { type: "string", description: "Teacher oversight: re-allow a previously removed member.", example: "learner@example.org" },
              reason: { type: "string", description: "Optional moderation note.", example: "Off-topic behavior" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples(
          "PATCH",
          "/api/v1/universities/{id}/courses/{courseId}/circles/{circleId}",
          { body: { joinPolicy: "invite-only", progressSharingEnabled: false } },
        ),
        responses: {
          "200": {
            description: "Updated study circle.",
            content: jsonContent({
              type: "object",
              properties: { circle: { $ref: "#/components/schemas/StudyCircle" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/learning-paths": {
      get: {
        operationId: "listLearningPaths",
        tags: ["Learning Paths"],
        summary: "List your personal learning paths and visible university-suggested paths.",
        description: "Returns a paginated list of learning paths with resolved course steps and advisory prerequisites.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          ...PAGINATION_PARAMS,
          queryParam("scope", "Filter by all, personal, or suggested.", { type: "string", enum: ["all", "personal", "suggested"], example: "all" }),
          queryParam("universityId", "Filter suggested paths to one university.", { type: "string", example: "uni-123" }),
          queryParam("lang", "Optional preferred language tag for translated course titles.", { type: "string", example: "es" }),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/learning-paths", {
          query: "scope=all&limit=20",
        }),
        responses: {
          "200": {
            description: "Paginated learning paths.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Learning path entries.",
                  items: { $ref: "#/components/schemas/LearningPathResponse" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
      post: {
        operationId: "createLearningPath",
        tags: ["Learning Paths"],
        summary: "Create a private personal or university-suggested learning path.",
        description:
          "Creates a learning path stringing courses together with optional advisory prerequisites, or copies a suggested path. Always starts private.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [IDEMPOTENCY_PARAM],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              title: { type: "string", description: "Learning path title.", example: "Off-Grid Solar Technician Track" },
              description: { type: "string", description: "Short overview of the learning path.", example: "Start with wiring fundamentals, then size a full home kit." },
              discipline: { type: "string", description: "Discipline or topic label.", example: "Renewable Energy" },
              suggestedByUniversityId: { type: "string", description: "University ID if creating a university-suggested path.", example: "uni-123" },
              copyFromGoalId: { type: "string", description: "Optional source goal ID to copy into a personal path.", example: "goal-123" },
              pathCourses: {
                type: "array",
                description: "Ordered list of courses in this path.",
                items: {
                  type: "object",
                  properties: {
                    universityId: { type: "string", description: "Course university ID.", example: "uni-123" },
                    courseId: { type: "string", description: "Course ID.", example: "course-123" },
                    note: { type: "string", description: "Optional guidance note for this step.", example: "Complete the lab project before moving on." },
                  },
                },
              },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/learning-paths", {
          idempotent: true,
          body: {
            title: "Off-Grid Solar Technician Track",
            discipline: "Renewable Energy",
            description: "From basic wiring to full off-grid installation.",
          },
        }),
        responses: {
          "201": {
            description: "The created private learning path.",
            content: jsonContent({ $ref: "#/components/schemas/LearningPathResponse" }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/learning-paths/{id}": {
      get: {
        operationId: "getLearningPath",
        tags: ["Learning Paths"],
        summary: "Read a single learning path.",
        description: "Returns the learning path record and resolved visual map view.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [pathParam("id", "Learning path ID.", "goal-123")],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/learning-paths/{id}"),
        responses: {
          "200": {
            description: "Learning path details.",
            content: jsonContent({ $ref: "#/components/schemas/LearningPathResponse" }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateLearningPath",
        tags: ["Learning Paths"],
        summary: "Update a learning path's metadata, course steps, prerequisites, or visibility.",
        description:
          "Updates a personal or university-suggested learning path. Setting isPublic to true requires the publish scope and an approved creator account.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("id", "Learning path ID.", "goal-123")],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              title: { type: "string", description: "Updated title.", example: "Solar Technician Path" },
              description: { type: "string", description: "Updated description.", example: "Step-by-step track." },
              discipline: { type: "string", description: "Updated discipline.", example: "Renewable Energy" },
              isPublic: { type: "boolean", description: "Publish personal path (requires publish scope and approved creator status).", example: false },
              setPathCourses: {
                type: "array",
                description: "Replace the ordered list of course steps.",
                items: { type: "object" },
                example: [{ universityId: "uni-123", courseId: "course-123" }],
              },
              linkPathInOrder: { type: "boolean", description: "When true, links each course step to the previous step as an advisory prerequisite.", example: true },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/learning-paths/{id}", {
          body: { title: "Solar Technician Path (Updated)" },
        }),
        responses: {
          "200": {
            description: "Updated learning path.",
            content: jsonContent({ $ref: "#/components/schemas/LearningPathResponse" }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      delete: {
        operationId: "deleteLearningPath",
        tags: ["Learning Paths"],
        summary: "Delete a learning path.",
        description: "Permanently deletes a learning path you own or manage.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("id", "Learning path ID.", "goal-123")],
        "x-codeSamples": makeCodeSamples("DELETE", "/api/v1/learning-paths/{id}"),
        responses: {
          "200": {
            description: "Deletion confirmation.",
            content: jsonContent({
              type: "object",
              properties: {
                deleted: { type: "boolean", description: "True when deleted.", example: true },
                id: { type: "string", description: "Deleted learning path ID.", example: "goal-123" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/streams": {
      get: {
        operationId: "listStreams",
        tags: ["Lecture Streams"],
        summary: "List lecture streams visible to your account.",
        description: "Returns a paginated list of your private/public lecture streams and public streams from approved creators.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          ...PAGINATION_PARAMS,
          queryParam("mine", "When true, returns only streams owned by your account.", { type: "boolean", example: true }),
          queryParam("mode", "Filter by live-impromptu, scheduled, or recorded.", { type: "string", example: "scheduled" }),
          queryParam("discipline", "Filter by discipline.", { type: "string", example: "Renewable Energy" }),
          queryParam("q", "Search query matching title, topic, discipline, or author.", { type: "string", example: "solar" }),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/streams", {
          query: "mine=true&limit=20",
        }),
        responses: {
          "200": {
            description: "Paginated lecture streams.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Visible lecture streams.",
                  items: { $ref: "#/components/schemas/LectureStream" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
      post: {
        operationId: "createStream",
        tags: ["Lecture Streams"],
        summary: "Create a lecture stream (always starts private through the API).",
        description:
          "Creates a lecture stream entry. Unlike the website shortcut for approved creators, lecture streams created through the API always start private so drafts are never published by accident.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [IDEMPOTENCY_PARAM],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["title", "discipline"],
            properties: {
              title: { type: "string", description: "Lecture title.", example: "Live Q&A: Sizing Off-Grid Batteries" },
              discipline: { type: "string", description: "Discipline or subject.", example: "Renewable Energy" },
              topic: { type: "string", description: "Specific topic label.", example: "Battery Storage" },
              mode: { type: "string", enum: ["live-impromptu", "scheduled", "recorded"], description: "Lecture session mode.", example: "scheduled" },
              scheduledFor: { type: "string", description: "Human-readable schedule note when mode is scheduled.", example: "Friday 17:00 UTC" },
              durationMinutes: { type: "integer", description: "Expected duration in minutes (default 45).", example: 60 },
              description: { type: "string", description: "Session description.", example: "Bring your load calculations for live review." },
              syllabusPoints: { type: "array", items: { type: "string" }, description: "Outline bullet points.", example: ["Calculating daily watt-hours", "Depth of discharge"] },
              startsAt: { type: "string", format: "date-time", description: "Optional ISO-8601 start time.", example: "2026-10-02T17:00:00Z" },
              endsAt: { type: "string", format: "date-time", description: "Optional ISO-8601 end time.", example: "2026-10-02T18:00:00Z" },
              allowPreview: { type: "boolean", description: "Show title and schedule before start time.", example: true },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/streams", {
          idempotent: true,
          body: {
            title: "Live Q&A: Sizing Off-Grid Batteries",
            discipline: "Renewable Energy",
            mode: "scheduled",
            scheduledFor: "Friday 17:00 UTC",
          },
        }),
        responses: {
          "201": {
            description: "The newly created private lecture stream.",
            content: jsonContent({
              type: "object",
              properties: { stream: { $ref: "#/components/schemas/LectureStream" } },
            }),
          },
          ...errRefs([400, 401, 403, 409, 429]),
        },
      },
    },

    "/api/v1/streams/{id}": {
      get: {
        operationId: "getStream",
        tags: ["Lecture Streams"],
        summary: "Read a single lecture stream.",
        description: "Returns a viewer-safe lecture stream by ID.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [pathParam("id", "Lecture stream ID.", "str-123")],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/streams/{id}"),
        responses: {
          "200": {
            description: "Lecture stream details.",
            content: jsonContent({
              type: "object",
              properties: { stream: { $ref: "#/components/schemas/LectureStream" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateStream",
        tags: ["Lecture Streams"],
        summary: "Update a lecture stream or publish it.",
        description:
          "Updates a lecture stream you own. Setting visibility to public requires the publish scope and an approved creator account.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("id", "Lecture stream ID.", "str-123")],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              title: { type: "string", description: "Updated title.", example: "Live Q&A: Off-Grid Batteries" },
              description: { type: "string", description: "Updated description.", example: "Session outline and Q&A." },
              mode: { type: "string", enum: ["live-impromptu", "scheduled", "recorded"], description: "Session mode.", example: "recorded" },
              scheduledFor: { type: "string", description: "Schedule label.", example: "Friday 17:00 UTC" },
              visibility: { type: "string", enum: ["private", "public"], description: "Setting public requires the publish scope and creator approval.", example: "public" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/streams/{id}", {
          body: { description: "Updated session outline." },
        }),
        responses: {
          "200": {
            description: "Updated lecture stream.",
            content: jsonContent({
              type: "object",
              properties: { stream: { $ref: "#/components/schemas/LectureStream" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/streams/{id}/notes": {
      post: {
        operationId: "addStreamNote",
        tags: ["Lecture Streams"],
        summary: "Add a timestamped note to a lecture stream.",
        description: "Appends a shared note to a stream you can view (posting on someone else's stream requires creator approval).",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [
          pathParam("id", "Lecture stream ID.", "str-123"),
          IDEMPOTENCY_PARAM,
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["text"],
            properties: {
              text: { type: "string", description: "Note body.", example: "Rule of thumb: size the fuse at 125% of continuous current." },
              timestamp: { type: "string", description: "Optional timestamp label (defaults to LIVE).", example: "12:40" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/streams/{id}/notes", {
          idempotent: true,
          body: { text: "Size the fuse at 125% of continuous current.", timestamp: "12:40" },
        }),
        responses: {
          "201": {
            description: "Added stream note.",
            content: jsonContent({
              type: "object",
              properties: {
                note: {
                  type: "object",
                  properties: {
                    id: { type: "string", description: "Note ID.", example: "n-abc123" },
                    authorName: { type: "string", description: "Author display name.", example: "Dr. Elena Vance" },
                    timestamp: { type: "string", description: "Timestamp label.", example: "12:40" },
                    text: { type: "string", description: "Note text.", example: "Size the fuse at 125% of continuous current." },
                  },
                },
                stream: { $ref: "#/components/schemas/LectureStream" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/certificates": {
      get: {
        operationId: "listCertificates",
        tags: ["Certificates"],
        summary: "List completion certificates visible to your account.",
        description:
          "Returns a paginated list of certificates issued for courses you edit or earned by your account. University-made student certificates require students:write for teachers.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          ...PAGINATION_PARAMS,
          queryParam("universityId", "Optional university ID filter.", { type: "string", example: "uni-123" }),
          queryParam("courseId", "Optional course ID filter.", { type: "string", example: "course-123" }),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/certificates"),
        responses: {
          "200": {
            description: "Paginated certificates.",
            content: jsonContent({
              type: "object",
              properties: {
                data: {
                  type: "array",
                  description: "Visible certificates.",
                  items: { $ref: "#/components/schemas/Certificate" },
                },
                pagination: { $ref: "#/components/schemas/Pagination" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 429]),
        },
      },
      post: {
        operationId: "issueCertificate",
        tags: ["Certificates"],
        summary: "Issue a private-by-default completion certificate for a learner.",
        description:
          "Verifies mutual progress consent and course completion before issuing a certificate describing what the learner built or did. Public verification always starts off.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [IDEMPOTENCY_PARAM],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            required: ["universityId", "courseId", "learnerEmail", "summary"],
            properties: {
              universityId: { type: "string", description: "University ID.", example: "uni-123" },
              courseId: { type: "string", description: "Course ID.", example: "course-123" },
              learnerEmail: { type: "string", description: "Learner email or student identifier.", example: "learner@example.org" },
              summary: { type: "string", description: "Plain summary of what the learner built or completed (no grades).", example: "Designed and tested a 12V off-grid solar lighting circuit." },
              language: { type: "string", description: "Optional certificate language tag.", example: "en" },
              completionDate: { type: "string", description: "Optional YYYY-MM-DD completion date.", example: "2026-10-15" },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/certificates", {
          idempotent: true,
          body: {
            universityId: "uni-123",
            courseId: "course-123",
            learnerEmail: "learner@example.org",
            summary: "Designed and tested a 12V off-grid solar lighting circuit.",
          },
        }),
        responses: {
          "201": {
            description: "Issued private certificate.",
            content: jsonContent({
              type: "object",
              properties: { certificate: { $ref: "#/components/schemas/Certificate" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/certificates/{id}": {
      get: {
        operationId: "getCertificate",
        tags: ["Certificates"],
        summary: "Read a single certificate.",
        description: "Returns a certificate visible to your account.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [pathParam("id", "Certificate ID (e.g. YTY-XXXX-XXXX-XXXX-XXXX).", "YTY-ABCD-EFGH-JKLM-NPQR")],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/certificates/{id}"),
        responses: {
          "200": {
            description: "Certificate details.",
            content: jsonContent({
              type: "object",
              properties: { certificate: { $ref: "#/components/schemas/Certificate" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
      patch: {
        operationId: "updateCertificateSettings",
        tags: ["Certificates"],
        summary: "Update certificate public verification fields or withdraw a certificate.",
        description:
          "Enforces adult vs university-managed student control rules. Enabling publicVerificationEnabled requires the publish scope.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        parameters: [pathParam("id", "Certificate ID.", "YTY-ABCD-EFGH-JKLM-NPQR")],
        requestBody: {
          required: true,
          content: jsonContent({
            type: "object",
            properties: {
              publicVerificationEnabled: { type: "boolean", description: "Turn /verify public lookup on or off (turning on requires publish scope).", example: false },
              publicFields: {
                type: "object",
                description: "Choose which fields appear on /verify when public verification is on.",
                example: { learnerName: true, courseTitle: true, universityName: true, completionDate: true, summary: true },
              },
              showTeachBacks: { type: "boolean", description: "Learner opt-in to list published teach-backs.", example: false },
              withdraw: { type: "boolean", description: "Set true to withdraw the certificate.", example: false },
            },
          }),
        },
        "x-codeSamples": makeCodeSamples("PATCH", "/api/v1/certificates/{id}", {
          body: { publicVerificationEnabled: false },
        }),
        responses: {
          "200": {
            description: "Updated certificate.",
            content: jsonContent({
              type: "object",
              properties: { certificate: { $ref: "#/components/schemas/Certificate" } },
            }),
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },

    "/api/v1/uploads": {
      post: {
        operationId: "uploadFile",
        tags: ["Uploads"],
        summary: "Upload a private course file, branding image (logo/icon/banner), or audio recording.",
        description:
          "Accepts multipart/form-data with file, scope (course, logo, icon, banner, submission, teachback, portfolio, ngo), universityId, and courseId. Branding image scopes (logo, icon, banner) require an active Branding Pass for that university. Uses the exact same MIME, size, and ownership checks as the website and queues low-data media variants automatically.",
        security: [{ bearerAuth: ["content:write"] }],
        "x-requiredScopes": ["content:write"],
        "x-idempotent": true,
        parameters: [IDEMPOTENCY_PARAM],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["file"],
                properties: {
                  file: { type: "string", format: "binary", description: "File bytes to upload.", example: "lesson-notes.pdf" },
                  scope: { type: "string", enum: ["course", "logo", "icon", "banner", "submission", "teachback", "portfolio", "ngo"], description: "Access-control scope for the uploaded file.", example: "course" },
                  universityId: { type: "string", description: "University ID (required for course, logo, icon, banner, submission, teachback).", example: "uni-123" },
                  courseId: { type: "string", description: "Course ID (required for course, submission, teachback).", example: "course-123" },
                },
              },
            },
          },
        },
        "x-codeSamples": makeCodeSamples("POST", "/api/v1/uploads", {
          multipart: true,
        }),
        responses: {
          "201": {
            description: "Uploaded file metadata.",
            content: jsonContent({
              type: "object",
              properties: {
                upload: { $ref: "#/components/schemas/UploadResponse" },
              },
            }),
          },
          ...errRefs([400, 401, 403, 404, 409, 429]),
        },
      },
    },

    "/api/v1/uploads/{filename}": {
      get: {
        operationId: "downloadUpload",
        tags: ["Uploads"],
        summary: "Download an uploaded file under the platform's access-control checks.",
        description:
          "Streams the file bytes (with HTTP Range support and X-Content-Type-Options: nosniff) only when the token's user is authorized by the same upload access rules as the website.",
        security: [{ bearerAuth: ["read"] }],
        "x-requiredScopes": ["read"],
        parameters: [
          pathParam("filename", "Stored upload filename returned by POST /api/v1/uploads.", "ab12cd34-lesson-notes.pdf"),
        ],
        "x-codeSamples": makeCodeSamples("GET", "/api/v1/uploads/{filename}"),
        responses: {
          "200": {
            description: "File contents.",
            content: {
              "application/octet-stream": {
                schema: { type: "string", format: "binary", description: "Raw file bytes.", example: "<binary>" },
              },
            },
          },
          ...errRefs([400, 401, 403, 404, 429]),
        },
      },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "You Teach You Public API",
      version: "1.0.0",
      description:
        "Versioned REST API (/api/v1) for creating and managing universities, courses, lessons, quizzes, assignments, learning paths, lecture streams, discussions, study circles, certificates, uploads, and student accounts under the exact same rules as the website.",
    },
    servers: [
      { url: "https://youteachyou.com", description: "Production" },
      { url: "http://localhost:3000", description: "Local development" },
    ],
    tags: [
      { name: "Account & Audit", description: "Inspect your account status, active token metadata, and API write audit log." },
      { name: "Universities", description: "Create, configure, brand, clone, and publish universities." },
      { name: "Courses", description: "Create, edit, reorder, translate, and remix courses." },
      { name: "Course Items & Lessons", description: "Manage readings, lectures, notes, projects, and transcripts." },
      { name: "Quizzes", description: "Build thinking quizzes and review open-ended responses." },
      { name: "Assignments", description: "Read and review learner project hand-ins." },
      { name: "Learning Paths", description: "Build personal and university-suggested learning paths." },
      { name: "Lecture Streams", description: "Create private lecture drafts, update schedules, and publish." },
      { name: "Discussions & Study Circles", description: "Configure discussion safeguards and oversee study circles." },
      { name: "Certificates", description: "Issue completion certificates and configure verification." },
      { name: "Enrolments & Students", description: "Read creator-visible enrolments/progress and manage student accounts." },
      { name: "Uploads", description: "Upload and download access-checked course files and logos." },
      { name: "Meta", description: "OpenAPI specification discovery." },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "Personal API Token (yty_...)",
          description:
            "Send your personal API token in the Authorization header as `Authorization: Bearer <token>`. Never put a token in a URL.",
        },
      },
      parameters: {
        LimitParam: {
          name: "limit",
          in: "query",
          required: false,
          description: "Maximum number of items to return (1 to 100, default 20).",
          schema: { type: "integer", minimum: 1, maximum: 100, default: 20, example: 20 },
        },
        OffsetParam: {
          name: "offset",
          in: "query",
          required: false,
          description: "Number of items to skip from the start (0 or greater, default 0).",
          schema: { type: "integer", minimum: 0, default: 0, example: 0 },
        },
        IdempotencyKeyParam: {
          name: "Idempotency-Key",
          in: "header",
          required: false,
          description:
            "Optional unique key (up to 128 non-space characters) so retrying a create request safely replays the original result instead of making a duplicate.",
          schema: { type: "string", maxLength: 128, example: "create-uni-2026-001" },
        },
      },
      schemas: {
        ErrorResponse: {
          type: "object",
          required: ["error", "message"],
          properties: {
            error: {
              type: "string",
              description: "Stable machine-readable error code.",
              example: "INSUFFICIENT_SCOPE",
            },
            message: {
              type: "string",
              description: "Plain-language explanation of what went wrong and how to fix it.",
              example: 'This token does not have the "publish" scope required to publish this university.',
            },
            details: {
              type: "object",
              description: "Optional structured details such as requiredScope or retryAfterSeconds.",
              example: { requiredScope: "publish" },
            },
          },
        },
        Pagination: {
          type: "object",
          required: ["total", "limit", "offset", "hasMore", "nextOffset"],
          properties: {
            total: { type: "integer", description: "Total matching items.", example: 42 },
            limit: { type: "integer", description: "Maximum items returned in this page.", example: 20 },
            offset: { type: "integer", description: "Starting offset for this page.", example: 0 },
            hasMore: { type: "boolean", description: "True when more items follow this page.", example: true },
            nextOffset: { type: ["integer", "null"], description: "Offset to request for the next page, or null if this is the last page.", example: 20 },
          },
        },
        PassStatusSummary: {
          type: "object",
          properties: {
            active: {
              type: "boolean",
              description: "Whether this pass is currently active and usable on the server.",
              example: true,
            },
            status: {
              type: "string",
              enum: [
                "active",
                "expired",
                "no-pass",
                "not-approved",
                "guest",
                "student-account",
              ],
              description: "Detailed server-evaluated pass status reason.",
              example: "active",
            },
            plan: {
              type: ["string", "null"],
              enum: ["monthly", "annual", "ngo-free", null],
              description: "Plan attached to the pass, or null when no plan is recorded.",
              example: "annual",
            },
            expiresAt: {
              type: ["string", "null"],
              format: "date-time",
              description: "ISO-8601 expiry timestamp, or null for non-expiring passes (such as free not-for-profit or admin passes) or when unset.",
              example: "2027-01-01T00:00:00.000Z",
            },
            requiresApproval: {
              type: "boolean",
              description: "Whether using this pass also requires an approved creator account (true for publishing and certificates; false for voice and builder).",
              example: true,
            },
          },
        },
        AccountPasses: {
          type: "object",
          properties: {
            publishing: { $ref: "#/components/schemas/PassStatusSummary" },
            voice: { $ref: "#/components/schemas/PassStatusSummary" },
            certificates: { $ref: "#/components/schemas/PassStatusSummary" },
            builder: { $ref: "#/components/schemas/PassStatusSummary" },
          },
        },
        AccountStatus: {
          type: "object",
          properties: {
            email: { type: "string", description: "Account email or student identifier.", example: "teacher@example.org" },
            name: { type: "string", description: "Display name.", example: "Dr. Elena Vance" },
            isAdmin: { type: "boolean", description: "Whether the user is a site administrator.", example: false },
            creatorStatus: { type: "string", enum: ["pending", "approved", "suspended"], description: "Creator vetting status.", example: "approved" },
            publishingPaid: { type: "boolean", description: "Whether an unexpired Publishing Pass is held (legacy boolean; prefer passes.publishing).", example: true },
            canPublish: { type: "boolean", description: "True when both vetted and holding an active Publishing Pass.", example: true },
            passes: { $ref: "#/components/schemas/AccountPasses" },
          },
        },
        ApiTokenSummary: {
          type: "object",
          properties: {
            id: { type: "string", description: "Token record ID.", example: "tok_0123456789abcdef" },
            userEmail: { type: "string", description: "Owner account email.", example: "teacher@example.org" },
            name: { type: "string", description: "Human-readable token name.", example: "Course builder CLI" },
            last4: { type: "string", description: "Last 4 characters of the token for identification.", example: "9xQp" },
            scopes: { type: "array", items: { type: "string" }, description: "Granted scopes.", example: ["read", "content:write"] },
            createdAt: { type: "string", format: "date-time", description: "Creation timestamp.", example: "2026-12-29T05:30:00Z" },
            expiresAt: { type: "string", format: "date-time", description: "Expiry timestamp (max 1 year).", example: "2027-03-29T05:30:00Z" },
            lastUsedAt: { type: "string", format: "date-time", description: "Last successful use timestamp.", example: "2026-12-29T06:00:00Z" },
            status: { type: "string", enum: ["active", "expired", "revoked"], description: "Current token state.", example: "active" },
          },
        },
        ApiAuditEntry: {
          type: "object",
          properties: {
            id: { type: "string", description: "Audit record ID.", example: "aud_0123456789abcdef" },
            timestamp: { type: "string", format: "date-time", description: "Time of the API write.", example: "2026-12-29T06:00:00Z" },
            userEmail: { type: "string", description: "User who owned the token.", example: "teacher@example.org" },
            tokenId: { type: "string", description: "Token ID used.", example: "tok_0123456789abcdef" },
            tokenName: { type: "string", description: "Token name.", example: "Course builder CLI" },
            tokenLast4: { type: "string", description: "Last 4 characters of the token.", example: "9xQp" },
            method: { type: "string", description: "HTTP method.", example: "POST" },
            route: { type: "string", description: "API route pattern.", example: "/api/v1/universities/{id}/publish" },
            path: { type: "string", description: "Actual request pathname.", example: "/api/v1/universities/uni-123/publish" },
            targetType: { type: "string", description: "Resource type affected.", example: "university" },
            targetId: { type: "string", description: "Resource ID affected.", example: "uni-123" },
            status: { type: "integer", description: "HTTP response status.", example: 200 },
            summary: { type: "string", description: "Plain-language summary of the action.", example: 'Published university "Open Craft School" (1 course published, 0 skipped)' },
          },
        },
        CourseRemixSettings: {
          type: "object",
          properties: {
            terms: { type: "string", enum: ["not-remixable", "credit", "credit-noncommercial"], description: "Plain-language remix permission.", example: "credit" },
            allowFileCopy: { type: "boolean", description: "Whether uploaded course files may be copied into remixes.", example: false },
          },
        },
        CourseItem: {
          type: "object",
          properties: {
            id: { type: "string", description: "Stable item ID.", example: "item-123" },
            type: { type: "string", enum: ["reading", "lecture", "note", "project"], description: "Item type.", example: "reading" },
            title: { type: "string", description: "Item title.", example: "How a Solar Cell Works" },
            notes: { type: "string", description: "Lesson notes or project instructions.", example: "Trace current flow from panel to battery." },
            url: { type: "string", description: "Optional external link.", example: "https://example.org/solar-guide" },
            fileUrl: { type: "string", description: "Optional private upload URL.", example: "/api/uploads/ab12cd34-diagram.pdf" },
            transcript: { type: "string", description: "Optional accessible transcript.", example: "Welcome to lesson one." },
            addedAt: { type: "string", format: "date-time", description: "Timestamp added.", example: "2026-12-29T06:00:00Z" },
          },
        },
        Course: {
          type: "object",
          properties: {
            id: { type: "string", description: "Stable course ID.", example: "course-123" },
            title: { type: "string", description: "Course title.", example: "Foundations of Solar Wiring" },
            department: { type: "string", description: "Subject or department.", example: "Renewable Energy" },
            language: { type: "string", description: "Original course language tag.", example: "en" },
            description: { type: "string", description: "Short overview.", example: "Learn how to size and wire an off-grid solar kit." },
            visibilityOverride: { type: "string", enum: ["private", "inherit", "public", "university", "standalone"], description: "Course offer visibility.", example: "private" },
            remixSettings: { $ref: "#/components/schemas/CourseRemixSettings" },
            items: { type: "array", description: "Course lessons and materials.", items: { $ref: "#/components/schemas/CourseItem" } },
          },
        },
        UniversityFooterLink: {
          type: "object",
          properties: {
            kind: {
              type: "string",
              enum: ["website", "contact", "privacy"],
              description: "Optional semantic slot for the footer link.",
              example: "website",
            },
            label: {
              type: "string",
              description: "Plain link text (up to 40 characters).",
              example: "Website",
            },
            url: {
              type: "string",
              description: "HTTPS destination URL (https:// required).",
              example: "https://opencraft.example.org",
            },
          },
        },
        UniversityBrandingPassStatus: {
          type: "object",
          properties: {
            kind: {
              type: "string",
              enum: ["branding"],
              description: "University pass kind.",
              example: "branding",
            },
            universityId: {
              type: "string",
              description: "University ID this pass status applies to.",
              example: "uni-123",
            },
            active: {
              type: "boolean",
              description: "True when custom branding is currently active for this university.",
              example: true,
            },
            reason: {
              type: "string",
              enum: ["active", "no-pass", "expired", "student-account", "not-found"],
              description: "Canonical server status reason for this university's Branding Pass.",
              example: "active",
            },
            plan: {
              type: "string",
              enum: ["monthly", "annual", "ngo-free", "grace"],
              description: "Active or last recorded plan for this university's Branding Pass.",
              example: "annual",
            },
            paidAt: {
              type: "string",
              format: "date-time",
              description: "ISO-8601 timestamp when the pass was activated.",
              example: "2026-12-31T00:00:00.000Z",
            },
            expiresAt: {
              type: "string",
              format: "date-time",
              description: "ISO-8601 expiry timestamp (omitted for free not-for-profit or site admin coverage).",
              example: "2027-12-31T00:00:00.000Z",
            },
            coveredBy: {
              type: "string",
              enum: ["admin", "ngo-free", "grace", "university-pass"],
              description: "Source granting active branding coverage when active.",
              example: "university-pass",
            },
            isGracePeriod: {
              type: "boolean",
              description: "True when this university's Branding Pass is a release grace period.",
              example: false,
            },
          },
        },
        University: {
          type: "object",
          properties: {
            id: { type: "string", description: "Unique university ID.", example: "uni-123" },
            name: { type: "string", description: "University name.", example: "Open Craft School" },
            ownerName: { type: "string", description: "Owner display name.", example: "Dr. Elena Vance" },
            motto: { type: "string", description: "University motto.", example: "Learn by building together" },
            manifesto: { type: "string", description: "University introduction.", example: "Practical courses built for self-directed learners." },
            visibility: { type: "string", enum: ["private", "invite-only", "public"], description: "University visibility.", example: "private" },
            collabMode: { type: "string", enum: ["solo", "invite", "open"], description: "Collaboration mode.", example: "solo" },
            studyCircleMaxMembers: { type: "integer", description: "Study circle member cap.", example: 8 },
            reviewCompletionThresholdPercent: { type: "integer", description: "Minimum completion percent to review.", example: 50 },
            logoUrl: { type: "string", description: "Active university logo URL (omitted when Branding Pass is inactive).", example: "/api/uploads/ab12cd34-logo.png" },
            iconUrl: { type: "string", description: "Active university tab/shortcut icon URL (omitted when Branding Pass is inactive).", example: "/api/uploads/ab12cd34-icon.png" },
            bannerUrl: { type: "string", description: "Active university home banner image URL (omitted when Branding Pass is inactive).", example: "/api/uploads/ab12cd34-banner.png" },
            brandPrimary: { type: "string", description: "Primary brand hex colour (omitted when Branding Pass is inactive).", example: "#174B41" },
            brandAccent: { type: "string", description: "Accent brand hex colour (omitted when Branding Pass is inactive).", example: "#8C3517" },
            brandFont: { type: "string", enum: ["classic", "modern", "editorial", "humanist", "technical"], description: "Active bundled font pairing (omitted when Branding Pass is inactive).", example: "editorial" },
            footerText: { type: "string", description: "Active short university footer line (omitted when Branding Pass is inactive).", example: "Open Craft School · Lusaka" },
            footerLinks: {
              type: "array",
              description: "Active plain https:// footer links (omitted when Branding Pass is inactive).",
              example: [{ kind: "website", label: "Website", url: "https://opencraft.example.org" }],
              items: { $ref: "#/components/schemas/UniversityFooterLink" },
            },
            brandingPass: {
              $ref: "#/components/schemas/UniversityBrandingPassStatus",
              description: "Per-university Branding Pass status and expiry.",
              example: {
                kind: "branding",
                universityId: "uni-123",
                active: true,
                reason: "active",
                plan: "annual",
                expiresAt: "2027-12-31T00:00:00.000Z",
                coveredBy: "university-pass",
                isGracePeriod: false,
              },
            },
            courses: { type: "array", description: "Courses in this university.", items: { $ref: "#/components/schemas/Course" } },
          },
        },
        PublishResult: {
          type: "object",
          properties: {
            dryRun: { type: "boolean", description: "True when no changes were saved.", example: false },
            university: {
              type: "object",
              description: "University visibility change summary.",
              example: { id: "uni-123", name: "Open Craft School", previousVisibility: "private", visibility: "public", changed: true },
            },
            published: {
              type: "array",
              description: "Courses published (or that would be published on a dry run).",
              example: [
                {
                  courseId: "course-123",
                  title: "Foundations of Solar Wiring",
                  itemCount: 1,
                  previousVisibility: "private",
                  visibility: "public",
                },
              ],
              items: {
                type: "object",
                properties: {
                  courseId: { type: "string", description: "Course ID.", example: "course-123" },
                  title: { type: "string", description: "Course title.", example: "Foundations of Solar Wiring" },
                  itemCount: { type: "integer", description: "Number of items in the course.", example: 1 },
                  previousVisibility: { type: "string", description: "Previous course visibility.", example: "private" },
                  visibility: { type: "string", description: "New course visibility.", example: "public" },
                },
              },
            },
            skipped: {
              type: "array",
              description: "Courses skipped and the plain-language reason why.",
              example: [
                {
                  courseId: "course-empty",
                  title: "Empty Draft Course",
                  code: "NO_ITEMS",
                  reason: "This course has no lessons or materials yet.",
                },
              ],
              items: {
                type: "object",
                properties: {
                  courseId: { type: "string", description: "Course ID.", example: "course-empty" },
                  title: { type: "string", description: "Course title if found.", example: "Empty Draft Course" },
                  code: { type: "string", enum: ["NO_ITEMS", "ALREADY_PUBLIC", "COURSE_NOT_FOUND"], description: "Skip reason code.", example: "NO_ITEMS" },
                  reason: { type: "string", description: "Plain-language reason the course was skipped.", example: "This course has no lessons or materials yet." },
                },
              },
            },
          },
        },
        QuizQuestion: {
          type: "object",
          required: ["type", "prompt"],
          properties: {
            id: { type: "string", description: "Question ID (auto-assigned if omitted).", example: "q-1" },
            type: { type: "string", enum: ["open", "mcq", "short"], description: "Question format.", example: "mcq" },
            prompt: { type: "string", description: "Question prompt.", example: "Why do we place a charge controller between a solar panel and a battery?" },
            options: { type: "array", items: { type: "string" }, description: "Answer choices (for mcq).", example: ["To prevent overcharging", "To increase sunlight"] },
            correctOptionIndex: { type: "integer", description: "Zero-based index of the right choice (for mcq).", example: 0 },
            acceptedAnswers: { type: "array", items: { type: "string" }, description: "Accepted short-answer strings (for short).", example: ["charge controller"] },
            allowPhoto: { type: "boolean", description: "Allow learner photo attachment on open questions.", example: false },
            explanation: { type: "string", description: "Worked explanation shown after answering.", example: "It regulates voltage so the battery is not damaged." },
          },
        },
        Quiz: {
          type: "object",
          properties: {
            id: { type: "string", description: "Unique quiz ID.", example: "quiz-123" },
            universityId: { type: "string", description: "University ID.", example: "uni-123" },
            courseId: { type: "string", description: "Course ID.", example: "course-123" },
            itemId: { type: "string", description: "Optional attached lesson item ID.", example: "item-123" },
            title: { type: "string", description: "Quiz title.", example: "Check Your Circuit Thinking" },
            instructions: { type: "string", description: "Quiz instructions.", example: "Explain your reasoning." },
            questions: { type: "array", description: "Questions in this quiz.", items: { $ref: "#/components/schemas/QuizQuestion" } },
          },
        },
        QuizAttempt: {
          type: "object",
          properties: {
            id: { type: "string", description: "Attempt ID.", example: "att-123" },
            quizId: { type: "string", description: "Quiz ID.", example: "quiz-123" },
            learnerEmail: { type: "string", description: "Learner identifier.", example: "learner@example.org" },
            learnerName: { type: "string", description: "Learner display name.", example: "Independent Builder" },
            responses: { type: "array", description: "Submitted answers and review state.", items: { type: "object" }, example: [] },
          },
        },
        AssignmentSubmission: {
          type: "object",
          properties: {
            id: { type: "string", description: "Submission ID.", example: "sub-123" },
            universityId: { type: "string", description: "University ID.", example: "uni-123" },
            courseId: { type: "string", description: "Course ID.", example: "course-123" },
            itemId: { type: "string", description: "Project item ID.", example: "item-123" },
            learnerEmail: { type: "string", description: "Learner identifier.", example: "learner@example.org" },
            learnerName: { type: "string", description: "Learner display name.", example: "Independent Builder" },
            answerText: { type: "string", description: "Written answer.", example: "I sized a 100W panel with a 10A controller." },
            status: { type: "string", enum: ["submitted", "returned", "reviewed"], description: "Review state.", example: "submitted" },
            teacherComment: { type: "string", description: "Teacher feedback.", example: "Well done." },
            createdAt: { type: "string", format: "date-time", description: "Submission timestamp.", example: "2026-12-29T06:00:00Z" },
          },
        },
        DiscussionSettings: {
          type: "object",
          properties: {
            visibility: { type: "string", enum: ["class", "university", "public"], description: "Effective visibility.", example: "class" },
            allowStudentLinks: { type: "boolean", description: "Whether students may post links.", example: false },
            allowStudentImages: { type: "boolean", description: "Whether students may post images.", example: false },
            blockedWords: { type: "array", items: { type: "string" }, description: "Words held for teacher review.", example: [] },
          },
        },
        StudyCircle: {
          type: "object",
          properties: {
            id: { type: "string", description: "Study circle ID.", example: "circle-123" },
            name: { type: "string", description: "Circle name.", example: "Evening Lab Group" },
            description: { type: "string", description: "Circle description.", example: "Weekly circuit review." },
            joinPolicy: { type: "string", enum: ["open", "invite-only"], description: "Join policy.", example: "open" },
            progressSharingEnabled: { type: "boolean", description: "Circle-side progress sharing opt-in.", example: false },
          },
        },
        LearningPathResponse: {
          type: "object",
          properties: {
            goal: {
              type: "object",
              description: "Stored goal/learning path record.",
              example: { id: "goal-123", title: "Off-Grid Solar Technician Track", isPublic: false },
            },
            pathView: {
              type: "object",
              description: "Resolved learning path view with course steps and completion badges.",
              example: { goalId: "goal-123", title: "Off-Grid Solar Technician Track", steps: [] },
            },
          },
        },
        LectureStream: {
          type: "object",
          properties: {
            id: { type: "string", description: "Stream ID.", example: "str-123" },
            title: { type: "string", description: "Stream title.", example: "Live Q&A: Sizing Off-Grid Batteries" },
            visibility: { type: "string", enum: ["private", "public"], description: "Visibility (always starts private via API).", example: "private" },
            discipline: { type: "string", description: "Discipline.", example: "Renewable Energy" },
            mode: { type: "string", enum: ["live-impromptu", "scheduled", "recorded"], description: "Session mode.", example: "scheduled" },
            durationMinutes: { type: "integer", description: "Duration in minutes.", example: 60 },
            description: { type: "string", description: "Description.", example: "Bring your load calculations." },
          },
        },
        Certificate: {
          type: "object",
          properties: {
            id: { type: "string", description: "Unique verification ID.", example: "YTY-ABCD-EFGH-JKLM-NPQR" },
            universityId: { type: "string", description: "University ID.", example: "uni-123" },
            courseId: { type: "string", description: "Course ID.", example: "course-123" },
            learnerDisplayName: { type: "string", description: "Learner display name.", example: "Independent Builder" },
            summary: { type: "string", description: "Teacher-approved completion summary.", example: "Designed and tested a 12V solar circuit." },
            publicVerificationEnabled: { type: "boolean", description: "Whether public /verify lookup is enabled (defaults to false).", example: false },
          },
        },
        EnrolmentRecord: {
          type: "object",
          properties: {
            identifier: { type: "string", description: "Learner email or student identifier.", example: "learner@example.org" },
            displayName: { type: "string", description: "Learner display name.", example: "Independent Builder" },
            isUniversityMember: { type: "boolean", description: "Enrolled in the university as a whole.", example: true },
            enrolledCourseIds: { type: "array", items: { type: "string" }, description: "Direct course enrolment IDs.", example: ["course-123"] },
            progressShared: { type: "boolean", description: "True only when both teacher and learner consented.", example: true },
          },
        },
        StudentAccount: {
          type: "object",
          properties: {
            id: { type: "string", description: "Internal student ID.", example: "STU-2045" },
            universityId: { type: "string", description: "Owning university ID.", example: "uni-123" },
            displayName: { type: "string", description: "Student display name.", example: "Samira K." },
            email: { type: ["string", "null"], description: "Optional confirmed email address.", example: null },
            isChildAccount: { type: "boolean", description: "True when children's safeguards apply.", example: true },
            consentConfirmed: { type: "boolean", description: "Whether consent confirmation was recorded.", example: true },
          },
        },
        UploadResponse: {
          type: "object",
          properties: {
            filename: { type: "string", description: "Stored private filename.", example: "ab12cd34-lesson-notes.pdf" },
            url: { type: "string", description: "Relative upload URL used in course items and university logos.", example: "/api/uploads/ab12cd34-lesson-notes.pdf" },
            apiUrl: { type: "string", description: "Versioned API download URL.", example: "/api/v1/uploads/ab12cd34-lesson-notes.pdf" },
            fileName: { type: "string", description: "Original uploaded filename.", example: "lesson-notes.pdf" },
            fileSize: { type: "integer", description: "Size in bytes.", example: 42810 },
            mimeType: { type: "string", description: "Validated MIME type.", example: "application/pdf" },
            scope: { type: "string", description: "Upload access scope.", example: "course" },
            processingStatus: { type: "string", description: "Background low-data media processing state.", example: "none" },
          },
        },
        LessonEnhancedAudioStatus: {
          type: "object",
          properties: {
            universityId: { type: "string", description: "University ID.", example: "uni-123" },
            courseId: { type: "string", description: "Course ID.", example: "course-123" },
            itemId: { type: "string", description: "Lesson item ID.", example: "item-123" },
            itemTitle: { type: "string", description: "Lesson title.", example: "Lesson 1: Safe Wiring" },
            languageKey: { type: "string", description: "Translation key or default.", example: "default" },
            languageTag: { type: "string", description: "Normalized BCP-47 language tag.", example: "en" },
            provider: { type: "string", description: "Active TTS provider ID.", example: "elevenlabs" },
            supported: { type: "boolean", description: "Whether the active TTS provider supports this language.", example: true },
            status: { type: "string", enum: ["ready", "out-of-date", "none", "unsupported-language", "no-text"], description: "Current enhanced audio state for this lesson.", example: "ready" },
            voiceId: { type: ["string", "null"], description: "Selected provider voice ID for this language.", example: "21m00Tcm4TlvDq8ikWAM" },
            charCount: { type: "integer", description: "Character count of canonical lesson text.", example: 420 },
            audioUrl: { type: "string", description: "Access-checked private audio URL when status is ready.", example: "/api/uploads/tts-elevenlabs-abc123.mp3" },
            sizeBytes: { type: "integer", description: "Audio file size in bytes when ready.", example: 64512 },
          },
        },
        CourseEnhancedAudioStatus: {
          type: "object",
          properties: {
            universityId: { type: "string", description: "University ID.", example: "uni-123" },
            courseId: { type: "string", description: "Course ID.", example: "course-123" },
            courseTitle: { type: "string", description: "Course title.", example: "Foundations of Solar Wiring" },
            languageTag: { type: "string", description: "Normalized BCP-47 language tag.", example: "en" },
            provider: { type: "string", description: "Active TTS provider ID.", example: "elevenlabs" },
            supported: { type: "boolean", description: "Whether the provider supports this language.", example: true },
            totalItems: { type: "integer", description: "Total lesson items evaluated.", example: 4 },
            readyCount: { type: "integer", description: "Number of lessons with fresh cached enhanced audio.", example: 2 },
            outOfDateCount: { type: "integer", description: "Number of lessons whose enhanced audio is out of date after edits.", example: 1 },
            missingCount: { type: "integer", description: "Number of lessons without enhanced audio yet.", example: 1 },
            estimatedCharsToGenerate: { type: "integer", description: "Total characters that would be sent to the TTS provider to make missing/out-of-date audio.", example: 1250 },
            totalCachedBytes: { type: "integer", description: "Total size in bytes of ready enhanced audio files in this course.", example: 148200 },
          },
        },
      },
      responses: {
        Error400: {
          description: "Bad request — invalid field, malformed JSON, or API token passed in URL.",
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
        Error401: {
          description: "Unauthorized — missing, invalid, expired, or revoked API token.",
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
        Error403: {
          description: "Forbidden — missing required token scope, ownership/editor rule, vetting requirement, Publisher Pass requirement, or children's safeguard.",
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
        Error404: {
          description: "Not found — the requested resource does not exist or is private to another user.",
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
        Error409: {
          description: "Conflict — duplicate student ID, taken email, or Idempotency-Key reused with a different request body.",
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
        Error429: {
          description: "Rate limited — per-token or per-user limit exceeded. Check the Retry-After header.",
          headers: {
            "Retry-After": {
              description: "Seconds to wait before retrying.",
              schema: { type: "integer", example: 30 },
            },
          },
          content: jsonContent({ $ref: "#/components/schemas/ErrorResponse" }),
        },
      },
    },
    paths,
  };
}
