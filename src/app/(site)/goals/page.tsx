import { redirect } from "next/navigation";
import { GoalsHub } from "@/components/GoalsHub";
import {
  buildLearningPathView,
  getAvailableCoursesForLearner,
  getVisibleSuggestedPaths,
} from "@/lib/learningPaths";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";
import { viewGoal } from "@/lib/vetting";

export default async function GoalsPage() {
  const user = await getSessionUser();
  if (user.isGuest) redirect("/signin");
  const db = readDb();

  const myGoals = db.goals.filter(
    (g) => !g.suggestedByUniversityId && g.ownerEmail === user.email,
  );
  const myPathViews = myGoals.map((g) =>
    buildLearningPathView(db, g, user.email, {
      preferredLanguage: user.preferredLanguage,
    }),
  );
  const inspirationGoals = db.goals
    .filter(
      (g) => !g.suggestedByUniversityId && g.ownerEmail !== user.email,
    )
    .map((g) => viewGoal(db, g, user.email))
    .filter((g) => g !== null);

  const suggestedPaths = getVisibleSuggestedPaths(db, user.email, {
    preferredLanguage: user.preferredLanguage,
  });
  const availableCourses = getAvailableCoursesForLearner(
    db,
    user.email,
    user.preferredLanguage,
  );

  return (
    <GoalsHub
      initialMyGoals={myGoals}
      initialMyPathViews={myPathViews}
      inspirationGoals={inspirationGoals}
      initialSuggestedPaths={suggestedPaths}
      availableCourses={availableCourses}
      userEmail={user.email}
      preferredLanguage={user.preferredLanguage}
    />
  );
}
