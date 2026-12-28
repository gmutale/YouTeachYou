import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { canAccessUpload, isInlineSafeMime } from "@/lib/uploads";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

function parseRangeHeader(
  rangeHeader: string | null,
  totalSize: number,
): { start: number; end: number } | "invalid" | null {
  if (!rangeHeader || !rangeHeader.startsWith("bytes=")) return null;
  const spec = rangeHeader.slice("bytes=".length).split(",")[0]?.trim();
  if (!spec) return "invalid";
  const [rawStart, rawEnd] = spec.split("-");
  if (rawStart === "" && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === "" || rawEnd === undefined ? totalSize - 1 : Number(rawEnd);
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= totalSize
  ) {
    return "invalid";
  }
  return { start, end: Math.min(end, totalSize - 1) };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  const safe = path.basename(decodeURIComponent(filename));
  const portfolioToken =
    new URL(req.url).searchParams.get("portfolio")?.trim() || undefined;
  const user = await getSessionUser();
  const db = readDb();
  const record = db.uploads?.[safe];

  if (
    !record ||
    !canAccessUpload(db, record, user.email, user.isAdmin, Date.now(), {
      portfolioToken,
    })
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const fullPath = path.join(UPLOAD_DIR, safe);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  const stat = fs.statSync(fullPath);
  const totalSize = stat.size;
  const mimeType = record.mimeType || "application/octet-stream";
  const disposition = isInlineSafeMime(mimeType) ? "inline" : "attachment";
  const commonHeaders: Record<string, string> = {
    "Content-Type": mimeType,
    "Content-Disposition": `${disposition}; filename="${safe}"`,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control":
      portfolioToken || record.scope === "portfolio"
        ? "private, no-store"
        : "private, max-age=300",
  };

  const range = parseRangeHeader(req.headers.get("range"), totalSize);
  if (range === "invalid") {
    return new NextResponse(null, {
      status: 416,
      headers: {
        ...commonHeaders,
        "Content-Range": `bytes */${totalSize}`,
      },
    });
  }

  if (range && totalSize > 0) {
    const chunkSize = range.end - range.start + 1;
    const fd = fs.openSync(fullPath, "r");
    try {
      const buf = Buffer.alloc(chunkSize);
      fs.readSync(fd, buf, 0, chunkSize, range.start);
      return new NextResponse(buf, {
        status: 206,
        headers: {
          ...commonHeaders,
          "Content-Range": `bytes ${range.start}-${range.end}/${totalSize}`,
          "Content-Length": String(chunkSize),
        },
      });
    } finally {
      fs.closeSync(fd);
    }
  }

  const bytes = fs.readFileSync(fullPath);
  return new NextResponse(bytes, {
    headers: {
      ...commonHeaders,
      "Content-Length": String(totalSize),
    },
  });
}
