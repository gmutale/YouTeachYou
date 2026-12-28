import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, NextResponse } from "next/server";
import { enqueueMediaProcessing } from "@/lib/mediaProcessing";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  getMediaCategory,
  isAllowedUploadType,
  isVideoMime,
  maxUploadBytesForMime,
  normalizeMimeType,
  validateUploadRequest,
} from "@/lib/uploads";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const form = await req.formData().catch(() => null);
  const expectedOwner =
    typeof form?.get("expectedOwnerEmail") === "string"
      ? String(form.get("expectedOwnerEmail")).trim().toLowerCase()
      : "";
  if (expectedOwner && expectedOwner !== user.email.toLowerCase()) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to upload this queued file.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Choose a file to upload." },
      { status: 400 },
    );
  }
  const mimeType = normalizeMimeType(file.type || "");
  if (!isAllowedUploadType(mimeType)) {
    return NextResponse.json(
      {
        error:
          "Unsupported file type. Upload a video (MP4, WebM, MOV, OGG), image (PNG, JPG, WebP, GIF), audio, PDF, or document (TXT, CSV, MD, DOC/DOCX).",
      },
      { status: 400 },
    );
  }

  const maxBytes = maxUploadBytesForMime(mimeType);
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return NextResponse.json(
      {
        error: isVideoMime(mimeType)
          ? `Video must be ${maxMb} MB or smaller.`
          : `File must be ${maxMb} MB or smaller.`,
      },
      { status: 400 },
    );
  }

  const rawScope =
    typeof form?.get("scope") === "string"
      ? String(form.get("scope"))
      : "course";
  const universityId =
    typeof form?.get("universityId") === "string"
      ? String(form.get("universityId"))
      : undefined;
  const courseId =
    typeof form?.get("courseId") === "string"
      ? String(form.get("courseId"))
      : undefined;
  const itemId =
    typeof form?.get("itemId") === "string"
      ? String(form.get("itemId"))
      : undefined;

  const db = readDb();
  const check = validateUploadRequest(db, {
    uploaderEmail: user.email,
    uploaderIsAdmin: user.isAdmin,
    rawScope,
    universityId,
    courseId,
    itemId,
    mimeType,
  });
  if (!check.ok) {
    return NextResponse.json(
      { error: check.error },
      { status: check.status },
    );
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const storedName = `${crypto.randomUUID().slice(0, 8)}-${safeBase || "file"}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), bytes);

  const mediaCategory = getMediaCategory(mimeType);
  const shouldProcessVariants =
    check.scope === "course" && mediaCategory !== "document";

  db.uploads ??= {};
  db.uploads[storedName] = {
    filename: storedName,
    ownerEmail: user.email,
    scope: check.scope,
    universityId: check.universityId,
    courseId: check.courseId,
    mimeType,
    size: file.size,
    createdAt: new Date().toISOString(),
    variant: "original",
    processingStatus: shouldProcessVariants ? "pending" : "none",
  };
  writeDb(db);

  if (shouldProcessVariants) {
    try {
      after(() => enqueueMediaProcessing(storedName));
    } catch {
      void enqueueMediaProcessing(storedName);
    }
  }

  return NextResponse.json(
    {
      url: `/api/uploads/${encodeURIComponent(storedName)}`,
      fileName: file.name,
      fileSize: file.size,
      mimeType,
      processingStatus: shouldProcessVariants ? "pending" : "none",
    },
    { status: 201 },
  );
}
