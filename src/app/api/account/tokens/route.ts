import { NextResponse } from "next/server";
import {
  ApiTokenError,
  createApiToken,
  listApiTokensForUser,
  revokeApiToken,
} from "@/lib/apiTokens";
import { getSessionUser } from "@/lib/session";
import { readDb, writeDb } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const db = readDb();
  const tokens = listApiTokensForUser(db, user.email);
  return NextResponse.json({ tokens });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as {
    name?: string;
    scopes?: unknown;
    expiresInDays?: unknown;
  } | null;

  try {
    const db = readDb();
    const { rawToken, token } = createApiToken(db, {
      userEmail: user.email,
      name: body?.name ?? "",
      scopes: body?.scopes,
      expiresInDays: body?.expiresInDays,
    });
    writeDb(db);
    return NextResponse.json(
      {
        rawToken,
        token,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof ApiTokenError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}

export async function DELETE(req: Request) {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const tokenId = searchParams.get("id")?.trim() || "";
  if (!tokenId) {
    return NextResponse.json(
      { error: "Token id is required." },
      { status: 400 },
    );
  }

  try {
    const db = readDb();
    const token = revokeApiToken(db, {
      tokenId,
      actorEmail: user.email,
      actorIsAdmin: user.isAdmin,
    });
    writeDb(db);
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    if (err instanceof ApiTokenError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
