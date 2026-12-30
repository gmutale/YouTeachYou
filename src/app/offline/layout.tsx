import { AppShell } from "@/components/AppShell";
import type { SessionUser } from "@/lib/session";

// Static anonymous shell: never read the server session so cached /offline HTML
// can never contain any user's identity on a shared device.
const OFFLINE_SHELL_USER: SessionUser = {
  email: "",
  name: "Guest Scholar",
  isGuest: true,
  isAdmin: false,
  creatorStatus: "pending",
  publishingPaid: false,
  builderPaid: false,
  dataMode: "auto",
  canPublish: false,
  creditBalanceCents: 0,
  creditAvailableCents: 0,
};

export default function OfflineLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell user={OFFLINE_SHELL_USER}>{children}</AppShell>;
}
