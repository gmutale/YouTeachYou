import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { PaidPassPlan, UniversityPassPlan } from "@/lib/types";
import {
  extendUniversityPass,
  getUniversityPassStatus,
  grantUniversityPass,
  isApprovedNgoAccount,
  isStudentPinIdentifier,
  revokeUniversityPass,
} from "@/lib/vetting";

function summarizeUniversityForAdmin(
  db: ReturnType<typeof readDb>,
  uni: ReturnType<typeof readDb>["universities"][number],
) {
  const status = getUniversityPassStatus(db, uni.id, "branding");
  return {
    id: uni.id,
    name: uni.name,
    ownerEmail: uni.ownerEmail,
    ownerName: uni.ownerName,
    visibility: uni.visibility,
    ownerIsNgo: isApprovedNgoAccount(db, uni.ownerEmail),
    ownerIsStudent: isStudentPinIdentifier(uni.ownerEmail),
    brandingPass: uni.brandingPass,
    brandingPassStatus: status,
    createdAt: uni.createdAt,
  };
}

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
  const universities = db.universities
    .map((uni) => summarizeUniversityForAdmin(db, uni))
    .sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json({ universities });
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
    universityId?: string;
    action?: "grant" | "extend" | "revoke";
    plan?: UniversityPassPlan;
    expiresAt?: string;
  } | null;

  const universityId = body?.universityId?.trim();
  const action = body?.action;
  if (
    !universityId ||
    (action !== "grant" && action !== "extend" && action !== "revoke")
  ) {
    return NextResponse.json(
      { error: "Valid universityId and action (grant, extend, revoke) required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const uni = db.universities.find((u) => u.id === universityId);
  if (!uni) {
    return NextResponse.json({ error: "University not found." }, { status: 404 });
  }
  if (isStudentPinIdentifier(uni.ownerEmail)) {
    return NextResponse.json(
      { error: "Student ID and PIN accounts can never hold passes." },
      { status: 400 },
    );
  }

  if (action === "grant") {
    const plan: UniversityPassPlan =
      body?.plan === "annual" || body?.plan === "ngo-free"
        ? body.plan
        : "monthly";
    grantUniversityPass(db, universityId, {
      kind: "branding",
      plan,
      boughtBy: user.email,
      expiresAt:
        body?.expiresAt && Number.isFinite(Date.parse(body.expiresAt))
          ? new Date(Date.parse(body.expiresAt)).toISOString()
          : undefined,
      paymentRef: `admin-grant:${user.email}`,
    });
  } else if (action === "extend") {
    const plan: PaidPassPlan = body?.plan === "annual" ? "annual" : "monthly";
    extendUniversityPass(db, universityId, {
      kind: "branding",
      plan,
      boughtBy: user.email,
      expiresAt:
        body?.expiresAt && Number.isFinite(Date.parse(body.expiresAt))
          ? new Date(Date.parse(body.expiresAt)).toISOString()
          : undefined,
      paymentRef: `admin-extend:${user.email}`,
    });
  } else {
    revokeUniversityPass(db, universityId, "branding");
  }

  writeDb(db);
  return NextResponse.json({
    university: summarizeUniversityForAdmin(db, uni),
  });
}
