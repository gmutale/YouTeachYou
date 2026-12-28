#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { getOpenApiSpec } from "../src/lib/openapiSpec.ts";
import { toYaml } from "../src/lib/yaml.ts";

const outPath = path.join(process.cwd(), "docs", "api", "openapi.yaml");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const spec = getOpenApiSpec();
fs.writeFileSync(outPath, toYaml(spec), "utf8");
console.log(`Wrote ${outPath} (${Object.keys(spec.paths).length} paths)`);
