import { NextResponse } from "next/server";
import {
  DiscussionError,
  setLearnerDiscussionPaused,
} from "@/lib/discussions";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import {
  allowStudyCircleMember,
  getStudyCircleView,
  inviteToStudyCircle,
  joinStudyCircle,
  leaveStudyCircle,
  removeStudyCircleMember,
  setCircleProgressSharingEnabled,
  setMemberProgressSharing,
  setStudyCircleMeetup,
  StudyCircleError,
  updateStudyCircleSettings,
} from "@/lib/studyCircles";
import type {
  StudyCircleJoinPolicy,
  StudyCircleMeetupMode,
} from "@/lib/types";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { error: "Sign in to view study circles." },
      { status: 401 },
    );
  }

  try {
    const db = readDb();
    const circle = getStudyCircleView(db, {
      circleId: id,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ circle });
  } catch (err) {
    if (err instanceof StudyCircleError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "join"
      | "leave"
      | "invite"
      | "updateSettings"
      | "setMeetup"
      | "setCircleProgressSharing"
      | "setMemberProgressSharing"
      | "removeMember"
      | "allowMember"
      | "pauseLearner";
    inviteCode?: string;
    inviteeIdentifier?: string;
    name?: string;
    description?: string;
    joinPolicy?: StudyCircleJoinPolicy;
    regenerateInviteCode?: boolean;
    startsAt?: string | null;
    mode?: StudyCircleMeetupMode;
    note?: string;
    enabled?: boolean;
    shareProgress?: boolean;
    memberEmail?: string;
    reason?: string;
    paused?: boolean;
  } | null;

  try {
    const db = readDb();
    const action = body?.action;

    if (action === "join") {
      joinStudyCircle(db, {
        circleId: id,
        learnerEmail: user.email,
        learnerDisplayName: user.name,
        learnerIsAdmin: user.isAdmin,
        inviteCode: body?.inviteCode,
      });
      writeDb(db);
    } else if (action === "leave") {
      leaveStudyCircle(db, {
        circleId: id,
        learnerEmail: user.email,
        learnerIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "invite") {
      inviteToStudyCircle(db, {
        circleId: id,
        inviteeIdentifier: body?.inviteeIdentifier ?? "",
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "updateSettings") {
      updateStudyCircleSettings(db, {
        circleId: id,
        name: body?.name,
        description: body?.description,
        joinPolicy: body?.joinPolicy,
        regenerateInviteCode: body?.regenerateInviteCode,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "setMeetup") {
      setStudyCircleMeetup(db, {
        circleId: id,
        startsAt: body?.startsAt ?? null,
        mode: body?.mode,
        note: body?.note,
        actorEmail: user.email,
        actorDisplayName: user.name,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "setCircleProgressSharing") {
      setCircleProgressSharingEnabled(db, {
        circleId: id,
        enabled: Boolean(body?.enabled),
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "setMemberProgressSharing") {
      setMemberProgressSharing(db, {
        circleId: id,
        shareProgress: Boolean(body?.shareProgress),
        learnerEmail: user.email,
        learnerIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "removeMember") {
      removeStudyCircleMember(db, {
        circleId: id,
        memberEmail: body?.memberEmail ?? "",
        reason: body?.reason,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "allowMember") {
      allowStudyCircleMember(db, {
        circleId: id,
        memberEmail: body?.memberEmail ?? "",
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else if (action === "pauseLearner") {
      const targetCircle = (db.studyCircles ?? []).find((c) => c.id === id);
      if (!targetCircle) {
        throw new StudyCircleError("Study circle not found.", 404);
      }
      setLearnerDiscussionPaused(db, {
        universityId: targetCircle.universityId,
        learnerEmail: body?.memberEmail ?? "",
        paused: Boolean(body?.paused),
        reason: body?.reason,
        actorEmail: user.email,
        actorIsAdmin: user.isAdmin,
      });
      writeDb(db);
    } else {
      return NextResponse.json({ error: "Invalid action." }, { status: 400 });
    }

    const circle = getStudyCircleView(db, {
      circleId: id,
      viewerEmail: user.email,
      viewerIsAdmin: user.isAdmin,
    });
    return NextResponse.json({ ok: true, circle });
  } catch (err) {
    if (err instanceof StudyCircleError || err instanceof DiscussionError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
