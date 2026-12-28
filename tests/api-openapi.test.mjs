import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { getOpenApiSpec } from "../src/lib/openapiSpec.ts";
import { toYaml } from "../src/lib/yaml.ts";

const ROOT = process.cwd();
const V1_DIR = path.join(ROOT, "src", "app", "api", "v1");
const OPENAPI_YAML_PATH = path.join(ROOT, "docs", "api", "openapi.yaml");

function findRouteFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findRouteFiles(full));
    } else if (entry.name === "route.ts") {
      results.push(full);
    }
  }
  return results.sort();
}

function filePathToOpenApiPath(filePath) {
  const rel = path.relative(V1_DIR, path.dirname(filePath));
  const segments = rel
    .split(path.sep)
    .filter(Boolean)
    .map((seg) =>
      seg.startsWith("[") && seg.endsWith("]") ? `{${seg.slice(1, -1)}}` : seg,
    );
  return `/api/v1/${segments.join("/")}`;
}

function extractExportedMethods(filePath) {
  const src = fs.readFileSync(filePath, "utf8");
  const matches = [...src.matchAll(/export\s+async\s+function\s+(GET|POST|PATCH|PUT|DELETE)\b/g)];
  return matches.map((m) => m[1].toLowerCase());
}

test("every /api/v1 route and HTTP method in code appears in OpenAPI 3.1 spec and docs/api/openapi.yaml", () => {
  const spec = getOpenApiSpec();
  assert.equal(spec.openapi, "3.1.0");

  const routeFiles = findRouteFiles(V1_DIR);
  assert.ok(routeFiles.length >= 30, "Expected at least 30 v1 route files");

  const codeOps = new Set();
  for (const file of routeFiles) {
    const openApiPath = filePathToOpenApiPath(file);
    const methods = extractExportedMethods(file);
    assert.ok(methods.length > 0, `No exported HTTP methods found in ${file}`);

    const pathItem = spec.paths[openApiPath];
    assert.ok(
      pathItem,
      `Missing OpenAPI path "${openApiPath}" (from ${path.relative(ROOT, file)})`,
    );

    for (const method of methods) {
      codeOps.add(`${method.toUpperCase()} ${openApiPath}`);
      const op = pathItem[method];
      assert.ok(
        op,
        `Missing OpenAPI operation "${method.toUpperCase()} ${openApiPath}"`,
      );
      assert.ok(
        typeof op.summary === "string" && op.summary.trim().length > 10,
        `Missing one-sentence summary on ${method.toUpperCase()} ${openApiPath}`,
      );
      assert.ok(
        Array.isArray(op["x-codeSamples"]) && op["x-codeSamples"].length >= 2,
        `Missing curl and JS code samples on ${method.toUpperCase()} ${openApiPath}`,
      );
      const langs = new Set(op["x-codeSamples"].map((s) => s.lang));
      assert.ok(langs.has("curl"), `Missing curl sample on ${method.toUpperCase()} ${openApiPath}`);
      assert.ok(
        langs.has("javascript"),
        `Missing JavaScript sample on ${method.toUpperCase()} ${openApiPath}`,
      );
      for (const sample of op["x-codeSamples"]) {
        assert.ok(
          sample.source.includes("YTY_BASE_URL"),
          `Sample on ${method.toUpperCase()} ${openApiPath} must use YTY_BASE_URL`,
        );
        if (openApiPath !== "/api/v1/openapi.json") {
          assert.ok(
            sample.source.includes("YTY_TOKEN"),
            `Sample on ${method.toUpperCase()} ${openApiPath} must use YTY_TOKEN`,
          );
        }
      }
      if (openApiPath !== "/api/v1/openapi.json") {
        assert.ok(op.responses["401"], `Missing 401 response on ${method.toUpperCase()} ${openApiPath}`);
        assert.ok(op.responses["403"], `Missing 403 response on ${method.toUpperCase()} ${openApiPath}`);
        assert.ok(op.responses["429"], `Missing 429 response on ${method.toUpperCase()} ${openApiPath}`);
      }
    }
  }

  // Also ensure OpenAPI does not document nonexistent endpoints
  for (const [openApiPath, methods] of Object.entries(spec.paths)) {
    for (const method of Object.keys(methods)) {
      const key = `${method.toUpperCase()} ${openApiPath}`;
      assert.ok(
        codeOps.has(key),
        `OpenAPI documents "${key}" which has no matching route handler in src/app/api/v1/`,
      );
    }
  }

  // Verify docs/api/openapi.yaml exists and matches generated YAML exactly
  assert.ok(fs.existsSync(OPENAPI_YAML_PATH), "docs/api/openapi.yaml must exist");
  const diskYaml = fs.readFileSync(OPENAPI_YAML_PATH, "utf8");
  const expectedYaml = toYaml(spec);
  assert.equal(
    diskYaml,
    expectedYaml,
    "docs/api/openapi.yaml is out of date — run: node --experimental-strip-types scripts/generate-openapi.mjs",
  );
});

test("every OpenAPI component schema property has a description and example", () => {
  const spec = getOpenApiSpec();
  for (const [schemaName, schema] of Object.entries(spec.components.schemas)) {
    if (!schema || typeof schema !== "object" || !("properties" in schema)) continue;
    for (const [propName, prop] of Object.entries(schema.properties)) {
      if (prop.$ref) continue;
      assert.ok(
        typeof prop.description === "string" && prop.description.trim().length > 0,
        `Schema ${schemaName}.${propName} is missing a description`,
      );
      if (prop.type !== "array" || !prop.items?.$ref) {
        assert.ok(
          "example" in prop,
          `Schema ${schemaName}.${propName} is missing an example value`,
        );
      }
    }
  }
});
