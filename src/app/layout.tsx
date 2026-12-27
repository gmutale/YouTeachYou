import type { Metadata } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "You Teach You — Build your own university",
  description:
    "Choose a course, enrol in a university or create your own curriculum and teach others.",
  icons: { icon: "/book.svg" },
  manifest: "/manifest.webmanifest",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  return (
    <html lang="en">
      <body>
        <ServiceWorkerRegister />
        <AppShell user={user}>{children}</AppShell>
      </body>
    </html>
  );
}
