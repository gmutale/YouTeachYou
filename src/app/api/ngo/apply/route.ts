import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import { validateNgoProofUrl } from "@/lib/uploads";
import { ensureAccount } from "@/lib/vetting";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (user.isStudentPinAccount) {
    return NextResponse.json(
      { error: "Student ID and PIN accounts cannot apply for passes." },
      { status: 403 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    orgName?: string;
    proofName?: string;
    proofUrl?: string;
  } | null;

  const orgName = body?.orgName?.trim();
  const proofUrl = body?.proofUrl?.trim();
  if (!orgName || !proofUrl) {
    return NextResponse.json(
      { error: "Organization name and proof of not-for-profit status are required." },
      { status: 400 },
    );
  }

  const db = readDb();
  const check = validateNgoProofUrl(db, user.email, proofUrl);
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status });
  }

  const { account } = ensureAccount(db, user.email, user.name);
  account.ngoStatus = "pending";
  account.ngoOrgName = orgName;
  account.ngoProofName = body?.proofName?.trim() || "Proof document";
  account.ngoProofUrl = proofUrl;
  writeDb(db);

  return NextResponse.json({ account }, { status: 201 });
}
