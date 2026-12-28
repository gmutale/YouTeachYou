import { OfflineLibrary } from "@/components/OfflineLibrary";

// Strictly static: never bake any user identity into the cached /offline HTML.
export const dynamic = "force-static";

export default function OfflinePage() {
  return <OfflineLibrary />;
}
