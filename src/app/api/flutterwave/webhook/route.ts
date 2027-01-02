import { NextResponse } from "next/server";
import { processFlutterwaveWebhook } from "@/lib/passCheckout";
import { readDb, writeDb } from "@/lib/store";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const db = readDb();

  const result = await processFlutterwaveWebhook(db, {
    rawBody,
    headers: req.headers,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error || "Invalid Flutterwave webhook." },
      { status: result.httpStatus },
    );
  }

  if (!result.duplicate) {
    writeDb(db);
  }

  return NextResponse.json({
    received: true,
    duplicate: Boolean(result.duplicate),
    ...(result.verified !== undefined ? { verified: result.verified } : {}),
    ...(result.renewed !== undefined ? { renewed: result.renewed } : {}),
    ...(result.action ? { action: result.action } : {}),
    ...(result.paymentId ? { paymentId: result.paymentId } : {}),
    ...(result.tamperReason ? { tamperReason: result.tamperReason } : {}),
    ...(result.error ? { error: result.error } : {}),
  });
}
