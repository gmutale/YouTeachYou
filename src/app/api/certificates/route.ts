import { NextResponse } from "next/server";
import {
  CertificateError,
  getVisibleCertificates,
  issueCertificate,
  updateCertificateVerification,
} from "@/lib/certificates";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";
import type { CertificatePublicFields } from "@/lib/types";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const universityId = searchParams.get("universityId")?.trim() || undefined;
  const courseId = searchParams.get("courseId")?.trim() || undefined;

  const db = readDb();
  const certificates = getVisibleCertificates(db, {
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
    universityId,
    courseId,
  });
  return NextResponse.json({ certificates });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as {
    universityId?: string;
    courseId?: string;
    learnerEmail?: string;
    summary?: string;
    language?: string;
    completionDate?: string;
  } | null;

  try {
    const db = readDb();
    const certificate = issueCertificate(db, {
      universityId: body?.universityId ?? "",
      courseId: body?.courseId ?? "",
      learnerEmail: body?.learnerEmail ?? "",
      summary: body?.summary ?? "",
      language: body?.language,
      completionDate: body?.completionDate,
      actorEmail: user.email,
      actorName: user.name,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ certificate }, { status: 201 });
  } catch (err) {
    if (err instanceof CertificateError) {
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
    certificateId?: string;
    publicVerificationEnabled?: boolean;
    publicFields?: Partial<CertificatePublicFields>;
    showTeachBacks?: boolean;
    withdraw?: boolean;
  } | null;

  try {
    const db = readDb();
    const certificate = updateCertificateVerification(db, {
      certificateId: body?.certificateId ?? "",
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
      publicVerificationEnabled: body?.publicVerificationEnabled,
      publicFields: body?.publicFields,
      showTeachBacks: body?.showTeachBacks,
      withdraw: body?.withdraw,
    });
    writeDb(db);
    return NextResponse.json({ certificate });
  } catch (err) {
    if (err instanceof CertificateError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
