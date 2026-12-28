import { NextResponse } from "next/server";
import { lookupCertificateById } from "@/lib/certificates";
import { readDb } from "@/lib/store";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim() || "";
  const db = readDb();
  const result = lookupCertificateById(db, {
    certificateId: id,
    headers: req.headers,
  });

  if (result.status === "rate-limited") {
    return NextResponse.json(result, {
      status: 429,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (result.status === "not-found") {
    return NextResponse.json(result, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return NextResponse.json(result, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
