import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { canAccessUpload, isInlineSafeMime } from "@/lib/uploads";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

export async function GET(
  _req: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  const safe = path.basename(decodeURIComponent(filename));
  const user = await getSessionUser();
  const db = readDb();
  const record = db.uploads?.[safe];

  if (!canAccessUpload(db, record, user.email, user.isAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const fullPath = path.join(UPLOAD_DIR, safe);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  const bytes = fs.readFileSync(fullPath);
  const mimeType = record.mimeType || "application/octet-stream";
  const disposition = isInlineSafeMime(mimeType) ? "inline" : "attachment";

  return new NextResponse(bytes, {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `${disposition}; filename="${safe}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
}
