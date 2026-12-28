import { NextResponse } from "next/server";
import { DiscussionError, setLearnerDiscussionPaused } from "@/lib/discussions";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  createTeachBack,
  getLessonTeachBacks,
  moderateTeachBack,
  reportTeachBack,
  reviewTeachBack,
  type TeachBackAudioInput,
  TeachBackError,
  type TeachBackPhotoInput,
  updateTeachBack,
  updateTeachBackTranslation,
} from "@/lib/teachBacks";
import type {
  TeachBackReviewStatus,
  TeachBackTranslation,
  TeachBackVisibility,
} from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || "";
  const courseId = searchParams.get("courseId")?.trim() || "";
  const itemId = searchParams.get("itemId")?.trim() || "";

  if (!universityId || !courseId || !itemId) {
    return NextResponse.json(
      { error: "universityId, courseId, and itemId are required." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    const view = getLessonTeachBacks(db, {
      universityId,
      courseId,
      itemId,
      viewerEmail: user.isGuest ? "" : user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ teachBacksView: view });
  } catch (err) {
    if (err instanceof TeachBackError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to create a teach-back." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    itemId?: string;
    title?: string;
    body?: string;
    language?: string;
    photos?: TeachBackPhotoInput[];
    audio?: TeachBackAudioInput | null;
    audioTranscript?: string;
    translations?: Record<string, TeachBackTranslation>;
    visibility?: TeachBackVisibility;
    submitForReview?: boolean;
    creditOnCertificate?: boolean;
    creditOnLearningPath?: boolean;
    expectedOwnerEmail?: string;
  } | null;

  if (
    body?.expectedOwnerEmail &&
    body.expectedOwnerEmail.trim().toLowerCase() !== user.email.toLowerCase()
  ) {
    return NextResponse.json(
      {
        error: "Sign in as the matching account to sync this teach-back.",
        code: "ACCOUNT_MISMATCH",
      },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const tb = createTeachBack(db, {
      universityId: body?.universityId ?? "",
      courseId: body?.courseId ?? "",
      itemId: body?.itemId ?? "",
      title: body?.title ?? "",
      body: body?.body ?? "",
      language: body?.language,
      photos: Array.isArray(body?.photos) ? body.photos : undefined,
      audio: body?.audio,
      audioTranscript: body?.audioTranscript,
      translations: body?.translations,
      visibility: body?.visibility,
      submitForReview: body?.submitForReview,
      creditOnCertificate: body?.creditOnCertificate,
      creditOnLearningPath: body?.creditOnLearningPath,
      authorEmail: user.email,
      authorDisplayName: user.name,
      authorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json(
      {
        teachBack: {
          id: tb.id,
          itemId: tb.itemId,
          authorDisplayName: tb.authorDisplayName,
          title: tb.title,
          body: tb.body,
          language: tb.language,
          photos: tb.photos,
          audio: tb.audio,
          audioTranscript: tb.audioTranscript,
          translations: tb.translations,
          visibility: tb.visibility,
          requiresTeacherApproval: tb.requiresTeacherApproval,
          status: tb.status,
          heldReason: tb.heldReason,
          submittedForReview: Boolean(tb.submittedForReview),
          reviewStatus: tb.reviewStatus,
          creditOnCertificate: Boolean(tb.creditOnCertificate),
          creditOnLearningPath: Boolean(tb.creditOnLearningPath),
          createdAt: tb.createdAt,
          updatedAt: tb.updatedAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof TeachBackError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "edit"
      | "updateCredit"
      | "updateTranslation"
      | "review"
      | "report"
      | "approve"
      | "hide"
      | "restore"
      | "remove"
      | "pauseLearner";
    teachBackId?: string;
    universityId?: string;
    title?: string;
    body?: string;
    language?: string;
    photos?: TeachBackPhotoInput[];
    audio?: TeachBackAudioInput | null;
    audioTranscript?: string;
    visibility?: TeachBackVisibility;
    submitForReview?: boolean;
    resubmit?: boolean;
    creditOnCertificate?: boolean;
    creditOnLearningPath?: boolean;
    reviewStatus?: TeachBackReviewStatus;
    teacherComment?: string;
    reason?: string;
    learnerEmail?: string;
    paused?: boolean;
  } | null;

  try {
    const db = readDb();
    const action = body?.action;

    if (action === "edit" || action === "updateCredit") {
      const tb = updateTeachBack(db, {
        teachBackId: body?.teachBackId ?? "",
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
        title: action === "edit" ? body?.title : undefined,
        body: action === "edit" ? body?.body : undefined,
        language: action === "edit" ? body?.language : undefined,
        photos: action === "edit" ? body?.photos : undefined,
        audio: action === "edit" ? body?.audio : undefined,
        audioTranscript: action === "edit" ? body?.audioTranscript : undefined,
        visibility: action === "edit" ? body?.visibility : undefined,
        submitForReview: action === "edit" ? body?.submitForReview : undefined,
        resubmit: action === "edit" ? body?.resubmit : undefined,
        creditOnCertificate: body?.creditOnCertificate,
        creditOnLearningPath: body?.creditOnLearningPath,
      });
      writeDb(db);
      return NextResponse.json({
        ok: true,
        status: tb.status,
        reviewStatus: tb.reviewStatus,
        creditOnCertificate: Boolean(tb.creditOnCertificate),
        creditOnLearningPath: Boolean(tb.creditOnLearningPath),
      });
    }

    if (action === "updateTranslation") {
      const tb = updateTeachBackTranslation(db, {
        teachBackId: body?.teachBackId ?? "",
        language: body?.language ?? "",
        title: body?.title,
        body: body?.body,
        audioTranscript: body?.audioTranscript,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({
        ok: true,
        translations: tb.translations ?? {},
      });
    }

    if (action === "review") {
      const tb = reviewTeachBack(db, {
        teachBackId: body?.teachBackId ?? "",
        status: body?.reviewStatus ?? "reviewed",
        teacherComment: body?.teacherComment,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({
        ok: true,
        reviewStatus: tb.reviewStatus,
        teacherComment: tb.teacherComment,
      });
    }

    if (action === "report") {
      const res = reportTeachBack(db, {
        teachBackId: body?.teachBackId ?? "",
        reason: body?.reason ?? "",
        reporterEmail: user.email,
        reporterIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json(res);
    }

    if (
      action === "approve" ||
      action === "hide" ||
      action === "restore" ||
      action === "remove"
    ) {
      const tb = moderateTeachBack(db, {
        teachBackId: body?.teachBackId ?? "",
        action,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, status: tb.status });
    }

    if (action === "pauseLearner") {
      const res = setLearnerDiscussionPaused(db, {
        universityId: body?.universityId ?? "",
        learnerEmail: body?.learnerEmail ?? "",
        paused: Boolean(body?.paused),
        reason: body?.reason,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof TeachBackError || err instanceof DiscussionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
