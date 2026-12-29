import { NextResponse } from "next/server";
import { requestEmailSignInCode } from "@/lib/emailSignIn";
import { readDb, writeDb } from "@/lib/store";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
  } | null;

  const email = typeof body?.email === "string" ? body.email : "";
  const db = readDb();
  const result = await requestEmailSignInCode(db, {
    email,
    headers: req.headers,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }

  writeDb(db);
  return NextResponse.json(
    {
      ok: true,
      message: result.message,
    },
    { status: 200 },
  );
}
