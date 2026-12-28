import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after } from "next/server";
import { ApiHttpError, handleApiV1 } from "@/lib/apiV1";
import { enqueueMediaProcessing, getUploadDir } from "@/lib/mediaProcessing";
import {
  getMediaCategory,
  isAllowedUploadType,
  isVideoMime,
  maxUploadBytesForMime,
  normalizeMimeType,
  validateUploadRequest,
} from "@/lib/uploads";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleApiV1(
    req,
    {
      route: "/api/v1/uploads",
      requiredScope: "content:write",
      idempotent: true,
    },
    async (ctx) => {
      const form = await req.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) {
        throw new ApiHttpError(
          400,
          "VALIDATION_ERROR",
          'Attach a file in the multipart form field named "file".',
        );
      }

      const mimeType = normalizeMimeType(file.type || "");
      if (!isAllowedUploadType(mimeType)) {
        throw new ApiHttpError(
          400,
          "UNSUPPORTED_FILE_TYPE",
          "Unsupported file type. Upload a video (MP4, WebM, MOV, OGG), image (PNG, JPG, WebP, GIF), audio, PDF, or document (TXT, CSV, MD, DOC/DOCX).",
        );
      }

      const maxBytes = maxUploadBytesForMime(mimeType);
      if (file.size > maxBytes) {
        const maxMb = Math.round(maxBytes / (1024 * 1024));
        throw new ApiHttpError(
          400,
          "FILE_TOO_LARGE",
          isVideoMime(mimeType)
            ? `Video must be ${maxMb} MB or smaller.`
            : `File must be ${maxMb} MB or smaller.`,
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

      const check = validateUploadRequest(ctx.db, {
        uploaderEmail: ctx.user.email,
        uploaderIsAdmin: ctx.user.isAdmin,
        rawScope,
        universityId,
        courseId,
        itemId,
        mimeType,
      });
      if (!check.ok) {
        throw new ApiHttpError(
          check.status,
          check.status === 403
            ? "FORBIDDEN"
            : check.status === 404
              ? "NOT_FOUND"
              : "VALIDATION_ERROR",
          check.error,
        );
      }

      const uploadDir = getUploadDir();
      fs.mkdirSync(uploadDir, { recursive: true });
      const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
      const storedName = `${crypto.randomUUID().slice(0, 8)}-${safeBase || "file"}`;
      const bytes = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(path.join(uploadDir, storedName), bytes);

      const mediaCategory = getMediaCategory(mimeType);
      const shouldProcessVariants =
        check.scope === "course" && mediaCategory !== "document";

      ctx.db.uploads ??= {};
      ctx.db.uploads[storedName] = {
        filename: storedName,
        ownerEmail: ctx.user.email,
        scope: check.scope,
        universityId: check.universityId,
        courseId: check.courseId,
        mimeType,
        size: file.size,
        createdAt: new Date().toISOString(),
        variant: "original",
        processingStatus: shouldProcessVariants ? "pending" : "none",
      };
      ctx.recordBuildCreatedId(storedName);
      ctx.markDirty();
      ctx.setAudit({
        targetType: "upload",
        targetId: storedName,
        summary: `Uploaded ${check.scope} file "${file.name}"`,
      });

      if (shouldProcessVariants) {
        try {
          after(() => enqueueMediaProcessing(storedName));
        } catch {
          void enqueueMediaProcessing(storedName);
        }
      }

      return {
        status: 201,
        body: {
          upload: {
            filename: storedName,
            url: `/api/uploads/${encodeURIComponent(storedName)}`,
            apiUrl: `/api/v1/uploads/${encodeURIComponent(storedName)}`,
            fileName: file.name,
            fileSize: file.size,
            mimeType,
            scope: check.scope,
            processingStatus: shouldProcessVariants ? "pending" : "none",
          },
        },
      };
    },
  );
}
