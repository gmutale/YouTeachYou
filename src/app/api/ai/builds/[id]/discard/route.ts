import { NextResponse } from "next/server";
import { BuildManagerError, discardBuild } from "@/lib/ai/buildManager";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const db = readDb();
    const result = discardBuild(db, {
      buildId: id,
      userEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof BuildManagerError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { error: "Could not discard build." },
      { status: 500 },
    );
  }
}
