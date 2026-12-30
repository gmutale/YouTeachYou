import { NextResponse } from "next/server";
import { normalizePassKind } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { CreatorStatus, NgoStatus, PassPlan } from "@/lib/types";
import {
  ensureAccount,
  extendPass,
  getAllPassStatuses,
  grantNgoFreePasses,
  grantPass,
  isStudentPinIdentifier,
  revokePass,
} from "@/lib/vetting";

const STATUS_ORDER: Record<CreatorStatus, number> = {
  pending: 0,
  approved: 1,
  suspended: 2,
};

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const db = readDb();
  const accounts = Object.values(db.accounts ?? {})
    .map((acc) => ({
      ...acc,
      passStatuses: getAllPassStatuses(db, acc.email),
      universityCount: db.universities.filter(
        (u) => u.ownerEmail === acc.email,
      ).length,
      streamCount: db.streams.filter((s) => s.ownerEmail === acc.email).length,
      goalCount: db.goals.filter((g) => g.ownerEmail === acc.email).length,
    }))
    .sort((a, b) => {
      const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (diff !== 0) return diff;
      return b.requestedAt.localeCompare(a.requestedAt);
    });

  return NextResponse.json({ accounts });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    email?: string;
    status?: CreatorStatus;
    ngoStatus?: NgoStatus;
    reviewNote?: string;
    passAction?: {
      kind?: string;
      action?: "grant" | "extend" | "revoke";
      plan?: PassPlan;
      expiresAt?: string;
    };
  } | null;

  const targetEmail = body?.email?.trim().toLowerCase();
  const status = body?.status;
  const ngoStatus = body?.ngoStatus;
  const passAction = body?.passAction;

  if (
    !targetEmail ||
    (!status && !ngoStatus && !passAction) ||
    (status && !["pending", "approved", "suspended"].includes(status)) ||
    (ngoStatus &&
      !["none", "pending", "approved", "rejected"].includes(ngoStatus))
  ) {
    return NextResponse.json(
      { error: "Valid email and action required." },
      { status: 400 },
    );
  }

  if ((ngoStatus || passAction) && isStudentPinIdentifier(targetEmail)) {
    return NextResponse.json(
      { error: "Student ID and PIN accounts can never hold passes." },
      { status: 400 },
    );
  }

  const db = readDb();
  const { account } = ensureAccount(db, targetEmail);
  if (status) account.status = status;

  if (ngoStatus) {
    account.ngoStatus = ngoStatus;
    if (ngoStatus === "approved") {
      grantNgoFreePasses(db, targetEmail);
    } else if (ngoStatus === "rejected") {
      account.ngoRejectionReason =
        body?.reviewNote?.trim() ||
        "Proof of not-for-profit status was not accepted.";
    }
  }

  if (passAction) {
    const kind = normalizePassKind(passAction.kind);
    if (!kind) {
      return NextResponse.json(
        { error: "Valid pass kind required (publishing, voice, certificates, builder)." },
        { status: 400 },
      );
    }
    const action = passAction.action;
    if (action !== "grant" && action !== "extend" && action !== "revoke") {
      return NextResponse.json(
        { error: "Valid pass action required (grant, extend, revoke)." },
        { status: 400 },
      );
    }
    if (action === "grant") {
      const plan: PassPlan =
        passAction.plan === "annual" || passAction.plan === "ngo-free"
          ? passAction.plan
          : "monthly";
      grantPass(db, targetEmail, {
        kind,
        plan,
        expiresAt:
          passAction.expiresAt && Number.isFinite(Date.parse(passAction.expiresAt))
            ? new Date(Date.parse(passAction.expiresAt)).toISOString()
            : undefined,
        paymentRef: `admin-grant:${user.email}`,
      });
    } else if (action === "extend") {
      const plan = passAction.plan === "annual" ? "annual" : "monthly";
      extendPass(db, targetEmail, {
        kind,
        plan,
        expiresAt:
          passAction.expiresAt && Number.isFinite(Date.parse(passAction.expiresAt))
            ? new Date(Date.parse(passAction.expiresAt)).toISOString()
            : undefined,
        paymentRef: `admin-extend:${user.email}`,
      });
    } else {
      revokePass(db, targetEmail, kind);
    }
  }

  account.reviewedAt = new Date().toISOString();
  account.reviewedBy = user.email;
  if (body?.reviewNote !== undefined) {
    account.reviewNote = body.reviewNote.trim() || undefined;
  }
  writeDb(db);

  return NextResponse.json({
    account: {
      ...account,
      passStatuses: getAllPassStatuses(db, account.email),
    },
  });
}
