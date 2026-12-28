import { NextResponse } from "next/server";
import {
  addPortfolioItem,
  getLearnerPortfolioView,
  movePortfolioItem,
  PortfolioError,
  removePortfolioItem,
  reorderPortfolioItems,
  updatePortfolioItem,
  updatePortfolioSettings,
} from "@/lib/portfolios";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PortfolioItemKind } from "@/lib/types";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  const portfolio = getLearnerPortfolioView(db, user.email);
  return NextResponse.json(
    { portfolio },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Expected a JSON object." }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "";
  const db = readDb();

  try {
    switch (action) {
      case "updateSettings":
        updatePortfolioSettings(db, {
          ownerEmail: user.email,
          displayName:
            typeof body.displayName === "string" ? body.displayName : undefined,
          bio: typeof body.bio === "string" ? body.bio : undefined,
          isPublic:
            typeof body.isPublic === "boolean" ? body.isPublic : undefined,
          shareInUniversity:
            typeof body.shareInUniversity === "boolean"
              ? body.shareInUniversity
              : undefined,
          allowSearchIndexing:
            typeof body.allowSearchIndexing === "boolean"
              ? body.allowSearchIndexing
              : undefined,
          revokeLink: body.revokeLink === true,
          regenerateLink: body.regenerateLink === true,
        });
        break;

      case "addItem":
        addPortfolioItem(db, {
          ownerEmail: user.email,
          kind: body.kind as PortfolioItemKind,
          sourceId: typeof body.sourceId === "string" ? body.sourceId : undefined,
          title: typeof body.title === "string" ? body.title : undefined,
          note: typeof body.note === "string" ? body.note : undefined,
          projectSummary:
            typeof body.projectSummary === "string"
              ? body.projectSummary
              : undefined,
          externalUrl:
            typeof body.externalUrl === "string" ? body.externalUrl : undefined,
          fileUrl: typeof body.fileUrl === "string" ? body.fileUrl : undefined,
          fileName: typeof body.fileName === "string" ? body.fileName : undefined,
        });
        break;

      case "updateItem":
        if (typeof body.itemId !== "string" || !body.itemId.trim()) {
          throw new PortfolioError("itemId is required.", 400);
        }
        updatePortfolioItem(db, {
          ownerEmail: user.email,
          itemId: body.itemId,
          title: typeof body.title === "string" ? body.title : undefined,
          note: typeof body.note === "string" ? body.note : undefined,
          projectSummary:
            typeof body.projectSummary === "string"
              ? body.projectSummary
              : undefined,
          externalUrl:
            body.externalUrl === null
              ? null
              : typeof body.externalUrl === "string"
                ? body.externalUrl
                : undefined,
          fileUrl:
            body.fileUrl === null
              ? null
              : typeof body.fileUrl === "string"
                ? body.fileUrl
                : undefined,
          fileName:
            body.fileName === null
              ? null
              : typeof body.fileName === "string"
                ? body.fileName
                : undefined,
          isPublic:
            typeof body.isPublic === "boolean" ? body.isPublic : undefined,
        });
        break;

      case "moveItem":
        if (
          typeof body.itemId !== "string" ||
          (body.direction !== "up" && body.direction !== "down")
        ) {
          throw new PortfolioError("itemId and direction (up/down) are required.", 400);
        }
        movePortfolioItem(db, {
          ownerEmail: user.email,
          itemId: body.itemId,
          direction: body.direction,
        });
        break;

      case "reorderItems":
        if (!Array.isArray(body.orderedIds)) {
          throw new PortfolioError("orderedIds array is required.", 400);
        }
        reorderPortfolioItems(db, {
          ownerEmail: user.email,
          orderedIds: body.orderedIds.filter(
            (id): id is string => typeof id === "string",
          ),
        });
        break;

      case "removeItem":
        if (typeof body.itemId !== "string" || !body.itemId.trim()) {
          throw new PortfolioError("itemId is required.", 400);
        }
        removePortfolioItem(db, {
          ownerEmail: user.email,
          itemId: body.itemId,
        });
        break;

      default:
        throw new PortfolioError("Unknown portfolio action.", 400);
    }

    writeDb(db);
    const portfolio = getLearnerPortfolioView(db, user.email);
    return NextResponse.json(
      { portfolio },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof PortfolioError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
