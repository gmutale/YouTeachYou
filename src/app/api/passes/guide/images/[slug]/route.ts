import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canAccessPassGuide, getPassGuideScreenshot } from "@/lib/passGuide";
import { getSessionUser } from "@/lib/session";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const user = await getSessionUser();
  if (!canAccessPassGuide(user)) {
    return NextResponse.json(
      { error: "Sign in to view the Pass User Guide." },
      { status: 401 },
    );
  }

  const { slug } = await context.params;
  const entry = getPassGuideScreenshot(slug);
  if (!entry) {
    return NextResponse.json({ error: "Image not found." }, { status: 404 });
  }

  const filePath = path.join(
    /*turbopackIgnore: true*/ process.cwd(),
    "src",
    "assets",
    "pass-guide",
    entry.file,
  );
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Image not found." }, { status: 404 });
  }

  const bytes = fs.readFileSync(filePath);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
