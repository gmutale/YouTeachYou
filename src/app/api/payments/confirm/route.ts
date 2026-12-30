import { NextResponse } from "next/server";
import { CheckoutFlowError, confirmPassCheckout } from "@/lib/passCheckout";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    sessionId?: string;
  } | null;

  const db = readDb();
  try {
    const result = await confirmPassCheckout(db, {
      sessionId: body?.sessionId ?? "",
      actorEmail: user.email,
      actorName: user.name,
      actorIsAdmin: user.isAdmin,
      actorIsStudentPin: user.isStudentPinAccount,
    });
    writeDb(db);
    return NextResponse.json({
      paid: true,
      pass: result.pass,
      plan: result.plan,
      ...(result.universityId ? { universityId: result.universityId } : {}),
      expiresAt: result.expiresAt,
      ...(result.brandingPass ? { brandingPass: result.brandingPass } : {}),
      account: db.accounts[result.email],
    });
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
