import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDataDir } from "../store.ts";
import type { AiBuildAttachmentMeta } from "../types.ts";
import {
  IMAGE_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  normalizeMimeType,
} from "../uploads.ts";
import type { AiAttachmentInput } from "./types.ts";

export const MAX_BUILD_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_TEXT_CHARS = 12000;
export const MAX_IMAGE_INLINE_BYTES = 4 * 1024 * 1024;

export const ALLOWED_BUILD_ATTACHMENT_MIME_TYPES = new Set([
  ...IMAGE_UPLOAD_MIME_TYPES,
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
]);

export function inferMimeFromFilename(
  filename: string,
  declaredMime?: string,
): string {
  const norm = normalizeMimeType(declaredMime);
  if (norm && ALLOWED_BUILD_ATTACHMENT_MIME_TYPES.has(norm)) {
    return norm;
  }
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".md" || ext === ".markdown") return "text/markdown";
  if (ext === ".txt") return "text/plain";
  if (ext === ".csv") return "text/csv";
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return norm;
}

/**
 * Lightweight zero-dependency extraction of readable text strings from
 * uncompressed PDF text operators `(text) Tj` / `[...] TJ`. Falls back cleanly
 * when a PDF uses compressed streams or scanned images.
 */
export function extractTextFromPdfBuffer(bytes: Buffer): string {
  const latin1 = bytes.toString("latin1");
  const chunks: string[] = [];
  const tjMatches = latin1.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
  for (const m of tjMatches) {
    const cleaned = m[1]
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\");
    if (/[a-zA-Z0-9\u00C0-\u024F]/.test(cleaned)) {
      chunks.push(cleaned);
    }
    if (chunks.length > 500) break;
  }

  if (chunks.length === 0) {
    const tjArrayMatches = latin1.matchAll(/\[([\s\S]{1,4000}?)\]\s*TJ/g);
    for (const m of tjArrayMatches) {
      const inner = m[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
      let line = "";
      for (const s of inner) {
        line += s[1]
          .replace(/\\\(/g, "(")
          .replace(/\\\)/g, ")")
          .replace(/\\\\/g, "\\");
      }
      if (/[a-zA-Z0-9\u00C0-\u024F]/.test(line)) {
        chunks.push(line);
      }
      if (chunks.length > 500) break;
    }
  }

  return chunks
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_ATTACHMENT_TEXT_CHARS);
}

export function getBuildAttachmentDir(buildId: string): string {
  const safeId = buildId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(getDataDir(), "ai-build-attachments", safeId);
}

export interface ParsedAttachment {
  meta: AiBuildAttachmentMeta;
  input: AiAttachmentInput;
}

export function saveBuildAttachments(
  buildId: string,
  files: { name: string; mimeType: string; bytes: Buffer }[],
): ParsedAttachment[] {
  if (files.length === 0) return [];
  if (files.length > MAX_BUILD_ATTACHMENTS) {
    throw new Error(
      `Attach at most ${MAX_BUILD_ATTACHMENTS} files per build.`,
    );
  }

  const dir = getBuildAttachmentDir(buildId);
  fs.mkdirSync(dir, { recursive: true });

  const results: ParsedAttachment[] = [];
  for (const file of files) {
    const mimeType = inferMimeFromFilename(file.name, file.mimeType);
    if (!ALLOWED_BUILD_ATTACHMENT_MIME_TYPES.has(mimeType)) {
      throw new Error(
        `Unsupported attachment "${file.name}". Attach notes (.txt, .md, .csv), PDFs (.pdf), or images (.png, .jpg, .webp, .gif).`,
      );
    }
    if (file.bytes.byteLength > MAX_UPLOAD_BYTES) {
      throw new Error(
        `Attachment "${file.name}" is larger than 10 MB.`,
      );
    }

    const id = `att_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const safeName =
      file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "file";
    const storedPath = path.join(dir, `${id}-${safeName}`);
    fs.writeFileSync(storedPath, file.bytes);

    let textContent: string | undefined;
    let imageDataUrl: string | undefined;

    if (
      mimeType === "text/plain" ||
      mimeType === "text/markdown" ||
      mimeType === "text/csv"
    ) {
      textContent = file.bytes
        .toString("utf8")
        .trim()
        .slice(0, MAX_ATTACHMENT_TEXT_CHARS);
    } else if (mimeType === "application/pdf") {
      const extracted = extractTextFromPdfBuffer(file.bytes);
      if (extracted) {
        textContent = extracted;
      }
    } else if (
      IMAGE_UPLOAD_MIME_TYPES.has(mimeType) &&
      file.bytes.byteLength <= MAX_IMAGE_INLINE_BYTES
    ) {
      imageDataUrl = `data:${mimeType};base64,${file.bytes.toString("base64")}`;
    }

    results.push({
      meta: {
        id,
        name: file.name.slice(0, 120),
        mimeType,
        size: file.bytes.byteLength,
        storedPath,
        ...(textContent ? { textExcerpt: textContent.slice(0, 600) } : {}),
      },
      input: {
        id,
        name: file.name.slice(0, 120),
        mimeType,
        size: file.bytes.byteLength,
        ...(textContent ? { textContent } : {}),
        ...(imageDataUrl ? { imageDataUrl } : {}),
      },
    });
  }

  return results;
}

export function loadBuildAttachments(
  metas: AiBuildAttachmentMeta[],
): { inputs: AiAttachmentInput[]; buffers: Map<string, { name: string; mimeType: string; bytes: Buffer }> } {
  const inputs: AiAttachmentInput[] = [];
  const buffers = new Map<string, { name: string; mimeType: string; bytes: Buffer }>();

  for (const meta of metas) {
    let bytes: Buffer | null = null;
    if (meta.storedPath && fs.existsSync(meta.storedPath)) {
      bytes = fs.readFileSync(meta.storedPath);
      buffers.set(meta.id, {
        name: meta.name,
        mimeType: meta.mimeType,
        bytes,
      });
    }

    let textContent = meta.textExcerpt;
    let imageDataUrl: string | undefined;
    if (bytes) {
      if (
        meta.mimeType === "text/plain" ||
        meta.mimeType === "text/markdown" ||
        meta.mimeType === "text/csv"
      ) {
        textContent = bytes
          .toString("utf8")
          .trim()
          .slice(0, MAX_ATTACHMENT_TEXT_CHARS);
      } else if (meta.mimeType === "application/pdf") {
        const extracted = extractTextFromPdfBuffer(bytes);
        if (extracted) textContent = extracted;
      } else if (
        IMAGE_UPLOAD_MIME_TYPES.has(meta.mimeType) &&
        bytes.byteLength <= MAX_IMAGE_INLINE_BYTES
      ) {
        imageDataUrl = `data:${meta.mimeType};base64,${bytes.toString("base64")}`;
      }
    }

    inputs.push({
      id: meta.id,
      name: meta.name,
      mimeType: meta.mimeType,
      size: meta.size,
      ...(textContent ? { textContent } : {}),
      ...(imageDataUrl ? { imageDataUrl } : {}),
    });
  }

  return { inputs, buffers };
}

export function cleanupBuildAttachments(buildId: string): void {
  const dir = getBuildAttachmentDir(buildId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
