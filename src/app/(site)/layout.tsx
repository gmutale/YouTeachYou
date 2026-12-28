import { AppShell } from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  return <AppShell user={user}>{children}</AppShell>;
}
