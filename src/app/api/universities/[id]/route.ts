import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { CollabMode, CuratedItem, Visibility } from "@/lib/types";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  const db = readDb();
  const uni = db.universities.find((u) => u.id === id);

  if (!uni) {
    return NextResponse.json({ error: "University not found" }, { status: 404 });
  }

  const canEdit =
    uni.ownerEmail === user.email ||
    uni.collaborators.includes(user.email) ||
    uni.collabMode === "open";

  if (!canEdit) {
    return NextResponse.json({ error: "Read-only university" }, { status: 403 });
  }

  const body = (await req.json()) as {
    action?:
      | "updateSettings"
      | "addCourse"
      | "addItem"
      | "toggleItem"
      | "removeItem"
      | "inviteCollaborator"
      | "removeCollaborator";
    name?: string;
    motto?: string;
    manifesto?: string;
    visibility?: Visibility;
    collabMode?: CollabMode;
    courseId?: string;
    courseTitle?: string;
    department?: string;
    visibilityOverride?: "inherit" | "private" | "public";
    item?: Partial<CuratedItem>;
    itemId?: string;
    collaboratorEmail?: string;
  };

  switch (body.action) {
    case "updateSettings": {
      if (body.name !== undefined) uni.name = body.name.trim() || uni.name;
      if (body.motto !== undefined) uni.motto = body.motto.trim();
      if (body.manifesto !== undefined) uni.manifesto = body.manifesto.trim();
      if (body.visibility) uni.visibility = body.visibility;
      if (body.collabMode) uni.collabMode = body.collabMode;
      break;
    }
    case "addCourse": {
      if (!body.courseTitle?.trim()) {
        return NextResponse.json({ error: "Course title required" }, { status: 400 });
      }
      uni.courses.push({
        id: `crs-${Math.random().toString(36).slice(2, 8)}`,
        title: body.courseTitle.trim(),
        department: body.department?.trim() || "General Studies",
        visibilityOverride: body.visibilityOverride ?? "inherit",
        items: [],
      });
      break;
    }
    case "addItem": {
      const targetCourse =
        uni.courses.find((c) => c.id === body.courseId) ?? uni.courses[0];
      if (!targetCourse) {
        return NextResponse.json({ error: "No course found" }, { status: 404 });
      }
      if (!body.item?.title?.trim()) {
        return NextResponse.json({ error: "Item title required" }, { status: 400 });
      }
      targetCourse.items.unshift({
        id: `itm-${Math.random().toString(36).slice(2, 8)}`,
        type: body.item.type ?? "lecture",
        title: body.item.title.trim(),
        authorName: body.item.authorName,
        sourceStreamId: body.item.sourceStreamId,
        notes: body.item.notes,
        completed: false,
        addedAt: new Date().toISOString(),
      });
      break;
    }
    case "toggleItem": {
      const course = uni.courses.find((c) => c.id === body.courseId);
      const item = course?.items.find((i) => i.id === body.itemId);
      if (item) item.completed = !item.completed;
      break;
    }
    case "removeItem": {
      const course = uni.courses.find((c) => c.id === body.courseId);
      if (course && body.itemId) {
        course.items = course.items.filter((i) => i.id !== body.itemId);
      }
      break;
    }
    case "inviteCollaborator": {
      const email = body.collaboratorEmail?.trim().toLowerCase();
      if (email && !uni.collaborators.includes(email)) {
        uni.collaborators.push(email);
      }
      break;
    }
    case "removeCollaborator": {
      const email = body.collaboratorEmail?.trim().toLowerCase();
      uni.collaborators = uni.collaborators.filter((c) => c !== email);
      break;
    }
    default:
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  writeDb(db);
  return NextResponse.json({ university: uni });
}
