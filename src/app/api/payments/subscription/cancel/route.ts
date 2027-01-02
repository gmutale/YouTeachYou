import { NextResponse } from "next/server";
import {
  cancelPassSubscription,
  CheckoutFlowError,
} from "@/lib/passCheckout";
import { normalizeAnyPassKind } from "@/lib/payments";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    pass?: string;
    universityId?: string;
  } | null;

  const pass = normalizeAnyPassKind(body?.pass);
  if (!pass) {
    return NextResponse.json({ error: "Valid pass type is required." }, { status: 400 });
  }

  const db = readDb();
  try {
    const result = await cancelPassSubscription(db, {
      pass,
      universityId: body?.universityId,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof CheckoutFlowError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    throw err;
  }
}
