import { OfflineLibrary } from "@/components/OfflineLibrary";
import { getSessionUser } from "@/lib/session";

export default async function OfflinePage() {
  const user = await getSessionUser();
  return <OfflineLibrary ownerEmail={user.email} isGuest={user.isGuest} />;
}
