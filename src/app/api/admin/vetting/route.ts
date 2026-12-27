import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { CreatorStatus, NgoStatus } from "@/lib/types";
import { ensureAccount } from "@/lib/vetting";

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
  } | null;

  const targetEmail = body?.email?.trim().toLowerCase();
  const status = body?.status;
  const ngoStatus = body?.ngoStatus;

  if (
    !targetEmail ||
    (!status && !ngoStatus) ||
    (status && !["pending", "approved", "suspended"].includes(status)) ||
    (ngoStatus && !["none", "pending", "approved", "rejected"].includes(ngoStatus))
  ) {
    return NextResponse.json(
      { error: "Valid email and status required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const { account } = ensureAccount(db, targetEmail);
  if (status) account.status = status;
  if (ngoStatus) {
    account.ngoStatus = ngoStatus;
    if (ngoStatus === "approved") {
      account.status = "approved";
      account.publishingPaid = true;
      account.publisherPlan = "ngo-free";
      account.ngoRejectionReason = undefined;
      account.paidAt = new Date().toISOString();
    } else if (ngoStatus === "rejected") {
      account.ngoRejectionReason =
        body?.reviewNote?.trim() || "Proof of not-for-profit status was not accepted.";
    }
  }
  account.reviewedAt = new Date().toISOString();
  account.reviewedBy = user.email;
  account.reviewNote = body?.reviewNote?.trim() || undefined;
  writeDb(db);

  return NextResponse.json({ account });
}
