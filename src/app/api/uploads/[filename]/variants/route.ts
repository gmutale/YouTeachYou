import path from "node:path";
import { NextResponse } from "next/server";
import { buildMediaInfoForFile } from "@/lib/mediaProcessing";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { canAccessUpload } from "@/lib/uploads";

export async function GET(
  _req: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  const safe = path.basename(decodeURIComponent(filename));
  const user = await getSessionUser();
  const db = readDb();
  const record = db.uploads?.[safe];

  if (!record || !canAccessUpload(db, record, user.email, user.isAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const originalName = record.originalFilename || record.filename;
  const media = buildMediaInfoForFile(
    db,
    `/api/uploads/${encodeURIComponent(originalName)}`,
  );

  return NextResponse.json(
    { media },
    { headers: { "Cache-Control": "no-store" } },
  );
}
