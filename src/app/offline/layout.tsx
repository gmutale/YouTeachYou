import { AppShell } from "@/components/AppShell";
import { getAllPassPricing } from "@/lib/payments";
import { makeGuestPassStatuses, type SessionUser } from "@/lib/session";

// Static anonymous shell: never read the server session so cached /offline HTML
// can never contain any user's identity on a shared device.
const OFFLINE_SHELL_USER: SessionUser = {
  email: "",
  name: "Guest Scholar",
  isGuest: true,
  isAdmin: false,
  isStudentPinAccount: false,
  creatorStatus: "pending",
  passes: makeGuestPassStatuses(),
  passPricing: getAllPassPricing({}),
  publishingPaid: false,
  passReason: "guest",
  voicePassActive: false,
  voicePassReason: "guest",
  certificatesPassActive: false,
  certificatesPassReason: "guest",
  builderPaid: false,
  builderPassReason: "guest",
  dataMode: "auto",
  readAloudEnhanced: false,
  enhancedAudioAvailable: false,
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
