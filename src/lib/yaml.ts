/**
 * Minimal, deterministic YAML 1.2 serializer for OpenAPI 3.1 documents.
 * Uses double-quoted strings whenever a value could be ambiguous in YAML
 * (booleans, numbers, colons, special leading characters, or multiline text).
 */

const YAML_SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const YAML_RESERVED = new Set([
  "true",
  "false",
  "null",
  "yes",
  "no",
  "on",
  "off",
  "~",
  "y",
  "n",
]);

function formatKey(key: string): string {
  if (YAML_SAFE_KEY.test(key) && !YAML_RESERVED.has(key.toLowerCase())) {
    return key;
  }
  return JSON.stringify(key);
}

function isPlainStringSafe(val: string): boolean {
  if (!val) return false;
  if (val.trim() !== val) return false;
  if (YAML_RESERVED.has(val.toLowerCase())) return false;
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(val)) return false;
  if (/[\r\n\t:#\[\]{},&*!?|<>=%@`"'\\]/.test(val)) return false;
  if (/^[-?]/.test(val)) return false;
  return true;
}

function serializeValue(value: unknown, indent: number): string {
  const pad = " ".repeat(indent);

  if (value === null || value === undefined) {
    return "null";
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") {
    if (value.includes("\n")) {
      const lines = value.split("\n");
      const blockPad = " ".repeat(indent + 2);
      return `|\n${lines.map((line) => (line ? `${blockPad}${line}` : "")).join("\n")}`;
    }
    return isPlainStringSafe(value) ? value : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((item) => {
        if (
          item !== null &&
          typeof item === "object" &&
          !Array.isArray(item) &&
          Object.keys(item as Record<string, unknown>).length > 0
        ) {
          const entries = Object.entries(item as Record<string, unknown>).filter(
            ([, v]) => v !== undefined,
          );
          const [firstKey, firstVal] = entries[0];
          const firstLine = `${pad}- ${formatKey(firstKey)}:${formatFieldValue(firstVal, indent + 4)}`;
          const rest = entries
            .slice(1)
            .map(
              ([k, v]) =>
                `${" ".repeat(indent + 2)}${formatKey(k)}:${formatFieldValue(v, indent + 4)}`,
            );
          return [firstLine, ...rest].join("\n");
        }
        const rendered = serializeValue(item, indent + 2);
        if (rendered.includes("\n") && !rendered.startsWith("|")) {
          return `${pad}-\n${rendered}`;
        }
        return `${pad}- ${rendered}`;
      })
      .join("\n");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    );
    if (entries.length === 0) return "{}";
    return entries
      .map(
        ([k, v]) =>
          `${pad}${formatKey(k)}:${formatFieldValue(v, indent + 2)}`,
      )
      .join("\n");
  }
  return JSON.stringify(String(value));
}

function formatFieldValue(value: unknown, nextIndent: number): string {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return ` ${serializeValue(value, nextIndent)}`;
  }
  if (typeof value === "string") {
    if (value.includes("\n")) {
      const lines = value.split("\n");
      const blockPad = " ".repeat(nextIndent);
      return ` |\n${lines.map((line) => (line ? `${blockPad}${line}` : "")).join("\n")}`;
    }
    return ` ${serializeValue(value, nextIndent)}`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return " []";
    return `\n${serializeValue(value, nextIndent)}`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    );
    if (entries.length === 0) return " {}";
    return `\n${serializeValue(value, nextIndent)}`;
  }
  return ` ${JSON.stringify(String(value))}`;
}

export function toYaml(doc: Record<string, unknown>): string {
  return `${serializeValue(doc, 0)}\n`;
}
