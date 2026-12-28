import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { studentIdentifier } from "@/lib/students";

export async function GET() {
  const user = await getSessionUser();
  if (user.isGuest) {
    return NextResponse.json(
      { signedIn: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  const db = readDb();
  const student = Object.values(db.students ?? {}).find(
    (s) => studentIdentifier(s) === user.email,
  );
  return NextResponse.json(
    {
      signedIn: true,
      email: user.email,
      displayName: student?.displayName || user.name,
      studentId: student?.id,
      isStudentAccount: Boolean(student),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
