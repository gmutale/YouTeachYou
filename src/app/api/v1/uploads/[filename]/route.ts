import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { getUploadDir } from "@/lib/mediaProcessing";
import { canAccessUpload, isInlineSafeMime } from "@/lib/uploads";

export const dynamic = "force-dynamic";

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
  const end =
    rawEnd === "" || rawEnd === undefined ? totalSize - 1 : Number(rawEnd);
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
  return handleApiV1(
    req,
    { route: "/api/v1/uploads/{filename}", requiredScope: "read" },
    (ctx) => {
      const safe = path.basename(decodeURIComponent(filename));
      const record = ctx.db.uploads?.[safe];
      if (
        !record ||
        !canAccessUpload(ctx.db, record, ctx.user.email, ctx.user.isAdmin)
      ) {
        throw new ApiHttpError(
          403,
          "FORBIDDEN",
          "You do not have access to this uploaded file.",
        );
      }

      const fullPath = path.join(getUploadDir(), safe);
      if (!fs.existsSync(fullPath)) {
        throw new ApiHttpError(404, "NOT_FOUND", "Uploaded file not found.");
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
        "Cache-Control": "private, max-age=300",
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
    },
  );
}
