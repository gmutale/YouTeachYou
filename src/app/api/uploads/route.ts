import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { UploadScope } from "@/lib/types";
import { isAllowedUploadType, MAX_UPLOAD_BYTES } from "@/lib/uploads";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Choose a file to upload." },
      { status: 400 },
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "File must be 10 MB or smaller." },
      { status: 400 },
    );
  }

  const mimeType = (file.type || "").toLowerCase();
  if (!isAllowedUploadType(mimeType)) {
    return NextResponse.json(
      {
        error:
          "Unsupported file type. Upload an image (PNG, JPG, WebP, GIF), PDF, audio, or document (TXT, CSV, MD, DOC/DOCX).",
      },
      { status: 400 },
    );
  }

  const rawScope = String(form?.get("scope") || "course");
  const scope: UploadScope =
    rawScope === "submission" || rawScope === "ngo" ? rawScope : "course";
  const universityId =
    typeof form?.get("universityId") === "string"
      ? String(form.get("universityId"))
      : undefined;
  const courseId =
    typeof form?.get("courseId") === "string"
      ? String(form.get("courseId"))
      : undefined;

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const storedName = `${crypto.randomUUID().slice(0, 8)}-${safeBase || "file"}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), bytes);

  const db = readDb();
  db.uploads ??= {};
  db.uploads[storedName] = {
    filename: storedName,
    ownerEmail: user.email,
    scope,
    universityId,
    courseId,
    mimeType,
    size: file.size,
    createdAt: new Date().toISOString(),
  };
  writeDb(db);

  return NextResponse.json(
    {
      url: `/api/uploads/${encodeURIComponent(storedName)}`,
      fileName: file.name,
      fileSize: file.size,
      mimeType,
    },
    { status: 201 },
  );
}
