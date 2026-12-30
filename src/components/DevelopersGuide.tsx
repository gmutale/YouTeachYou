"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Terminal, BookOpen, Bot, Code2 } from "lucide-react";
import type { OpenApiDocument, OpenApiOperation } from "@/lib/openapiSpec";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="btn compact pale text-xs"
      aria-label="Copy code snippet"
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function MethodBadge({ method }: { method: string }) {
  const upper = method.toUpperCase();
  const colors: Record<string, string> = {
    GET: "bg-[#dcebe2] text-[#164a43]",
    POST: "bg-[#f8dfd8] text-[#8c3517]",
    PATCH: "bg-[#f5ebd2] text-[#7a520b]",
    PUT: "bg-[#e3e7f5] text-[#263a75]",
    DELETE: "bg-[#f6d5d5] text-[#8a1f11]",
  };
  return (
    <span
      className={`text-xs font-bold px-2 py-0.5 rounded font-mono ${colors[upper] ?? "bg-[#eeefe6] text-[#172f31]"}`}
    >
      {upper}
    </span>
  );
}

function EndpointCard({
  path,
  method,
  op,
}: {
  path: string;
  method: string;
  op: OpenApiOperation;
}) {
  const [lang, setLang] = useState<"curl" | "javascript">("curl");
  const sample =
    op["x-codeSamples"]?.find((s) => s.lang === lang) ??
    op["x-codeSamples"]?.[0];
  const scopes = op["x-requiredScopes"] ?? [];
  const reqSchema = (
    op.requestBody as
      | {
          content?: Record<
            string,
            {
              schema?: {
                required?: string[];
                properties?: Record<
                  string,
                  {
                    type?: string | string[];
                    description?: string;
                    example?: unknown;
                    enum?: string[];
                  }
                >;
              };
            }
          >;
        }
      | undefined
  )?.content;
  const firstBodyContent = reqSchema ? Object.values(reqSchema)[0] : undefined;
  const bodyProps = firstBodyContent?.schema?.properties ?? {};
  const requiredFields = new Set(firstBodyContent?.schema?.required ?? []);

  return (
    <details className="rounded-lg border border-[#d9ded6] bg-[#fffefa] p-4">
      <summary className="!min-h-0 flex items-center justify-between gap-3 w-full">
        <span className="flex flex-wrap items-center gap-2 min-w-0">
          <MethodBadge method={method} />
          <code className="text-sm font-semibold text-[#172f31] break-all">
            {path}
          </code>
          <span className="text-sm font-normal text-[#506763]">
            — {op.summary}
          </span>
        </span>
      </summary>

      <div className="mt-4 pt-3 border-t border-[#e5e9e2] space-y-4 text-sm">
        <p className="!m-0 text-[#172f31]">{op.description}</p>

        <div className="flex flex-wrap gap-2 text-xs">
          <span className="px-2 py-1 rounded bg-[#eeefe6]">
            Scopes:{" "}
            {scopes.length === 0 ? (
              <strong>none (public)</strong>
            ) : (
              scopes.map((s) => (
                <code key={s} className="ml-1 font-semibold text-[#164a43]">
                  {s}
                </code>
              ))
            )}
          </span>
          {op["x-idempotent"] && (
            <span className="px-2 py-1 rounded bg-[#dcebe2] text-[#164a43]">
              Supports <code>Idempotency-Key</code>
            </span>
          )}
        </div>

        {op.parameters && op.parameters.length > 0 && (
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#506763] mb-1.5">
              Parameters
            </h4>
            <ul className="space-y-1 text-xs">
              {op.parameters.map((p, idx) => {
                const ref = typeof p.$ref === "string" ? p.$ref : null;
                if (ref) {
                  const name = ref.split("/").pop();
                  return (
                    <li key={idx}>
                      <code>{name}</code> — standard shared parameter (see
                      OpenAPI spec)
                    </li>
                  );
                }
                return (
                  <li key={idx}>
                    <code>{String(p.name)}</code>{" "}
                    <span className="text-[#506763]">
                      ({String(p.in)}
                      {p.required ? ", required" : ", optional"})
                    </span>
                    : {String(p.description ?? "")}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {Object.keys(bodyProps).length > 0 && (
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#506763] mb-1.5">
              Request body fields
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#d9ded6] text-[#506763]">
                    <th className="py-1 pr-3">Field</th>
                    <th className="py-1 pr-3">Type</th>
                    <th className="py-1 pr-3">Description</th>
                    <th className="py-1">Example</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(bodyProps).map(([field, schema]) => (
                    <tr key={field} className="border-b border-[#eef1eb]">
                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap">
                        {field}
                        {requiredFields.has(field) && (
                          <span className="text-[#8c3517] ml-1">*</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-[#506763] whitespace-nowrap">
                        {Array.isArray(schema.type)
                          ? schema.type.join(" | ")
                          : (schema.type ?? "object")}
                        {schema.enum ? ` (${schema.enum.join(", ")})` : ""}
                      </td>
                      <td className="py-1.5 pr-3">{schema.description}</td>
                      <td className="py-1.5 font-mono text-[#506763]">
                        {schema.example !== undefined
                          ? JSON.stringify(schema.example)
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-[#506763] mb-1.5">
            Responses &amp; errors
          </h4>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {Object.entries(op.responses).map(([code, resp]) => (
              <span
                key={code}
                className={`px-2 py-0.5 rounded font-mono ${
                  code.startsWith("2")
                    ? "bg-[#dcebe2] text-[#164a43]"
                    : "bg-[#f8dfd8] text-[#8c3517]"
                }`}
                title={
                  typeof resp.description === "string"
                    ? resp.description
                    : code
                }
              >
                {code}
              </span>
            ))}
          </div>
        </div>

        {sample && (
          <div className="space-y-2">
            <div className="row between flow">
              <div className="row gap-1">
                <button
                  type="button"
                  className={`btn compact text-xs ${lang === "curl" ? "" : "pale"}`}
                  onClick={() => setLang("curl")}
                >
                  curl
                </button>
                <button
                  type="button"
                  className={`btn compact text-xs ${lang === "javascript" ? "" : "pale"}`}
                  onClick={() => setLang("javascript")}
                >
                  JavaScript (Node 22)
                </button>
              </div>
              <CopyButton text={sample.source} />
            </div>
            <pre className="rounded-lg bg-[#172f31] text-[#faf9f4] p-3 text-xs overflow-x-auto leading-relaxed">
              <code>{sample.source}</code>
            </pre>
          </div>
        )}
      </div>
    </details>
  );
}

export function DevelopersGuide({
  spec,
  curlDraftSnippet,
  curlPublishSnippet,
  nodeWalkthroughSnippet,
}: {
  spec: OpenApiDocument;
  curlDraftSnippet: string;
  curlPublishSnippet: string;
  nodeWalkthroughSnippet: string;
}) {
  const [activeTab, setActiveTab] = useState<"guide" | "reference" | "agents">(
    "guide",
  );
  const [tagFilter, setTagFilter] = useState<string>("all");

  const allOperations: Array<{
    path: string;
    method: string;
    op: OpenApiOperation;
  }> = [];
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      allOperations.push({ path, method, op });
    }
  }

  const visibleOps =
    tagFilter === "all"
      ? allOperations
      : allOperations.filter((entry) => entry.op.tags.includes(tagFilter));

  return (
    <div className="space-y-6">
      <section className="panel space-y-3">
        <div className="kicker">Public API · v1</div>
        <h1>Build with the You Teach You API</h1>
        <p className="!mb-2">
          Create and manage universities, courses, lessons, uploads, quizzes,
          learning paths, lecture streams, discussions, study circles,
          certificates, and student accounts from a script or AI agent — under
          the exact same ownership, vetting, consent, and privacy rules as the
          website.
        </p>
        <div className="row flow">
          <Link className="btn compact" href="/account">
            Create an API token
          </Link>
          <a
            className="btn compact pale"
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
          >
            OpenAPI 3.1 JSON
          </a>
        </div>
      </section>

      <div className="row flow" role="tablist" aria-label="API documentation sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "guide"}
          className={`btn compact ${activeTab === "guide" ? "" : "pale"}`}
          onClick={() => setActiveTab("guide")}
        >
          <BookOpen size={15} />
          Plain-language guide
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "reference"}
          className={`btn compact ${activeTab === "reference" ? "" : "pale"}`}
          onClick={() => setActiveTab("reference")}
        >
          <Code2 size={15} />
          API reference ({allOperations.length} endpoints)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "agents"}
          className={`btn compact ${activeTab === "agents" ? "" : "pale"}`}
          onClick={() => setActiveTab("agents")}
        >
          <Bot size={15} />
          For AI agents
        </button>
      </div>

      {activeTab === "guide" && (
        <div className="space-y-6">
          <section className="panel space-y-3">
            <h2>1. What is a token and how do I make one?</h2>
            <p>
              In a browser, You Teach You knows who you are from your sign-in
              cookie. In a terminal or script, you use a{" "}
              <strong>personal API token</strong> instead.
            </p>
            <ul className="list-disc pl-6 space-y-1.5 text-sm text-[#172f31]">
              <li>
                Open your <Link href="/account" className="underline font-semibold">Account</Link> page,
                pick a name, tick only the scopes you need (<code>read</code>,{" "}
                <code>content:write</code>, <code>publish</code>,{" "}
                <code>students:write</code>), and choose an expiry (default 90
                days, max 1 year).
              </li>
              <li>
                Copy the token once — only a hash and its last 4 characters are
                stored. If it ever leaks, revoke it immediately on{" "}
                <Link href="/account" className="underline">Account</Link>.
              </li>
              <li>
                Send the token in the <code>Authorization: Bearer &lt;token&gt;</code>{" "}
                header. Never put a token in a URL (URL tokens are rejected with{" "}
                <code>400 TOKEN_IN_URL</code>).
              </li>
              <li>
                A token acts only as you and can never bypass vetting, Publisher
                Pass, ownership, consent, or children&apos;s-account rules. A token
                without <code>publish</code> can never make anything public. A
                token without <code>students:write</code> can never create,
                change, or read student accounts.
              </li>
            </ul>
            <pre className="rounded-lg bg-[#172f31] text-[#faf9f4] p-3 text-xs overflow-x-auto">
              <code>{`export YTY_BASE_URL=https://youteachyou.com\nexport YTY_TOKEN=yty_your_token_here`}</code>
            </pre>
          </section>

          <section className="panel space-y-3">
            <h2>2. Drafts by default &amp; publishing everything at once</h2>
            <p>
              <strong>Everything created through the API starts private</strong>{" "}
              — universities, courses, learning paths, certificates, and even
              live lecture streams. When your drafts are ready, preview
              publishing with{" "}
              <code>POST /api/v1/universities/&#123;id&#125;/publish?dryRun=true</code>{" "}
              (changes nothing) and then run the same call without{" "}
              <code>dryRun=true</code> to publish the university and every
              course that has materials in one step. Empty courses are skipped
              with a plain-language reason.
            </p>
          </section>

          <section className="panel space-y-4">
            <div className="row between flow">
              <h2>3. Your first course in 5 minutes (curl)</h2>
              <CopyButton text={curlDraftSnippet} />
            </div>
            <p className="!mt-0">
              Creates a university, course, lesson, and quiz (all private), then
              previews the draft. Runs as pasted after setting{" "}
              <code>YTY_BASE_URL</code> and <code>YTY_TOKEN</code> (with{" "}
              <code>read</code> and <code>content:write</code>).
            </p>
            <pre className="rounded-lg bg-[#172f31] text-[#faf9f4] p-3 text-xs overflow-x-auto leading-relaxed">
              <code>{curlDraftSnippet}</code>
            </pre>

            <div className="row between flow pt-2">
              <h3 className="!m-0">Dry-run and publish in one step (requires publish scope)</h3>
              <CopyButton text={curlPublishSnippet} />
            </div>
            <pre className="rounded-lg bg-[#172f31] text-[#faf9f4] p-3 text-xs overflow-x-auto leading-relaxed">
              <code>{curlPublishSnippet}</code>
            </pre>
          </section>

          <section className="panel space-y-4">
            <div className="row between flow">
              <h2>4. Same walk-through in JavaScript (Node 22, zero packages)</h2>
              <CopyButton text={nodeWalkthroughSnippet} />
            </div>
            <p className="!mt-0">
              Uses Node 22&apos;s built-in <code>fetch</code>. Save as{" "}
              <code>quickstart.mjs</code> and run <code>node quickstart.mjs</code>.
            </p>
            <pre className="rounded-lg bg-[#172f31] text-[#faf9f4] p-3 text-xs overflow-x-auto leading-relaxed">
              <code>{nodeWalkthroughSnippet}</code>
            </pre>
          </section>

          <section className="panel space-y-3">
            <h2>5. Rate limits, pagination, idempotency, and MCP</h2>
            <ul className="list-disc pl-6 space-y-1.5 text-sm text-[#172f31]">
              <li>
                <strong>Rate limits:</strong> Default 120 requests/minute per
                token (<code>YTY_API_TOKEN_RATE_LIMIT_MAX</code>,{" "}
                <code>YTY_API_TOKEN_RATE_LIMIT_WINDOW_SECONDS</code>) and 300
                requests/minute per user (<code>YTY_API_USER_RATE_LIMIT_MAX</code>,{" "}
                <code>YTY_API_USER_RATE_LIMIT_WINDOW_SECONDS</code>). Exceeded
                limits return <code>429</code> with a <code>Retry-After</code>{" "}
                header.
              </li>
              <li>
                <strong>Pagination:</strong> All list endpoints accept{" "}
                <code>?limit=20&amp;offset=0</code> (max 100) and return{" "}
                <code>&#123; data, pagination &#125;</code>.
              </li>
              <li>
                <strong>Idempotency:</strong> Pass{" "}
                <code>Idempotency-Key: &lt;unique-key&gt;</code> on any create (
                <code>POST</code>) request so retries never create duplicates.
              </li>
              <li>
                <strong>Consistent errors:</strong> Every error returns{" "}
                <code>&#123; error, message &#125;</code> with a plain-language
                message.
              </li>
              <li>
                <strong>Planned for later:</strong> An official MCP server
                wrapping <code>/api/v1</code> so AI tools can connect directly.
              </li>
            </ul>
          </section>
        </div>
      )}

      {activeTab === "reference" && (
        <div className="space-y-4">
          <div className="panel space-y-3">
            <div className="row between flow">
              <div className="flex items-center gap-2">
                <Terminal size={18} />
                <strong>Generated live from OpenAPI 3.1</strong>
              </div>
              <a
                href="/api/v1/openapi.json"
                className="text-link text-xs"
                target="_blank"
                rel="noreferrer"
              >
                Download /api/v1/openapi.json →
              </a>
            </div>
            <div className="row flow gap-1.5">
              <button
                type="button"
                className={`btn compact text-xs ${tagFilter === "all" ? "" : "pale"}`}
                onClick={() => setTagFilter("all")}
              >
                All ({allOperations.length})
              </button>
              {spec.tags.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  className={`btn compact text-xs ${tagFilter === t.name ? "" : "pale"}`}
                  onClick={() => setTagFilter(t.name)}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {visibleOps.map(({ path, method, op }) => (
              <EndpointCard
                key={`${method}:${path}`}
                path={path}
                method={method}
                op={op}
              />
            ))}
          </div>
        </div>
      )}

      {activeTab === "agents" && (
        <section className="panel space-y-4">
          <h2>For AI agents: order of calls to build a full university</h2>
          <p>
            Follow this sequence to create a complete university cleanly, safely
            as private drafts, and publish only after a dry-run check. Every{" "}
            <code>POST</code> create call accepts an <code>Idempotency-Key</code>{" "}
            header.
          </p>
          <ol className="list-decimal pl-6 space-y-2 text-sm text-[#172f31]">
            <li>
              <code>GET /api/v1/me</code> — verify <code>token.scopes</code> and{" "}
              <code>user.passes</code> (<code>publishing</code>,{" "}
              <code>voice</code>, <code>certificates</code>,{" "}
              <code>builder</code>) before starting.
            </li>
            <li>
              <code>POST /api/v1/universities</code> — create a private
              university (required: <code>name</code>).
            </li>
            <li>
              Optional branding (requires an active <strong>Branding Pass</strong>{" "}
              for this university — check <code>university.brandingPass</code>):{" "}
              <code>POST /api/v1/uploads</code> (<code>scope=logo</code>,{" "}
              <code>scope=icon</code>, or <code>scope=banner</code>), then{" "}
              <code>PATCH /api/v1/universities/&#123;id&#125;</code> with{" "}
              <code>logoUrl</code>, <code>iconUrl</code>, <code>bannerUrl</code>,
              contrast-checked <code>brandPrimary</code> /{" "}
              <code>brandAccent</code>, bundled <code>brandFont</code>,{" "}
              <code>footerText</code>, and up to three <code>https://</code>{" "}
              <code>footerLinks</code>. Without an active pass, branding writes
              return <code>403 BRANDING_PASS_REQUIRED</code>.
            </li>
            <li>
              <code>POST /api/v1/universities/&#123;id&#125;/courses</code> —
              create each course (starts private; required: <code>title</code>).
              Reorder with <code>POST .../courses/reorder</code>.
            </li>
            <li>
              Optional media: <code>POST /api/v1/uploads</code> (
              <code>scope=course</code>), then{" "}
              <code>
                POST /api/v1/universities/&#123;id&#125;/courses/&#123;courseId&#125;/items
              </code>{" "}
              for each reading, lecture, note, or project (required:{" "}
              <code>type</code>, <code>title</code>).
            </li>
            <li>
              <code>
                POST /api/v1/universities/&#123;id&#125;/courses/&#123;courseId&#125;/quizzes
              </code>{" "}
              — attach thinking quizzes (required: <code>title</code>,{" "}
              <code>questions</code>).
            </li>
            <li>
              Optional translations &amp; safeguards:{" "}
              <code>PUT .../translations</code>,{" "}
              <code>PATCH .../discussion-settings</code>, and{" "}
              <code>POST /api/v1/learning-paths</code> for university-suggested
              paths.
            </li>
            <li>
              <code>
                POST /api/v1/universities/&#123;id&#125;/publish?dryRun=true
              </code>{" "}
              — preview what will be published and confirm any empty courses
              that would be skipped.
            </li>
            <li>
              <code>POST /api/v1/universities/&#123;id&#125;/publish</code> —
              publish the university and its eligible courses in one step (after
              human confirmation).
            </li>
          </ol>
          <p className="text-xs text-[#506763] !mb-0">
            <strong>Planned for later:</strong> An official MCP server wrapping
            this API so agents can call these steps as native tools.
          </p>
        </section>
      )}
    </div>
  );
}
