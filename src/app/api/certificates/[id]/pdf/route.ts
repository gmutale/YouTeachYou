import { NextResponse } from "next/server";
import { generateCertificatePdfBytes } from "@/lib/certificatePdf";
import {
  getVisibleCertificates,
  normalizeCertificateId,
} from "@/lib/certificates";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const db = readDb();
  const normId = normalizeCertificateId(id);
  const visible = getVisibleCertificates(db, {
    viewerEmail: user.email,
    viewerIsAdmin: user.isAdmin,
  });
  const cert = visible.find((c) => c.id === normId);
  if (!cert) {
    return NextResponse.json({ error: "Certificate not found." }, { status: 404 });
  }

  const origin = new URL(req.url).origin;
  const pdfBytes = generateCertificatePdfBytes(cert, `${origin}/verify`);
  const slug =
    cert.courseTitle.replace(/[^a-z0-9]+/gi, "-").toLowerCase() ||
    "certificate";

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${slug}-${cert.id.toLowerCase()}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
