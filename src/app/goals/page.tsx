import { redirect } from "next/navigation";
import { GoalsHub } from "@/components/GoalsHub";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

export default async function GoalsPage() {
  const user = await getSessionUser();
  if (user.isGuest) redirect("/signin");
  const db = readDb();

  const myGoals = db.goals.filter((g) => g.ownerEmail === user.email);
  const inspirationGoals = db.goals.filter(
    (g) => g.isPublic && g.ownerEmail !== user.email,
  );

  return (
    <GoalsHub initialMyGoals={myGoals} inspirationGoals={inspirationGoals} />
  );
}
