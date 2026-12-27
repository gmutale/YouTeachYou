import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

export async function GET(
  _req: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  const safe = path.basename(filename);
  const fullPath = path.join(UPLOAD_DIR, safe);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
  const bytes = fs.readFileSync(fullPath);
  return new NextResponse(bytes, {
    headers: {
      "Content-Disposition": `inline; filename="${safe}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
