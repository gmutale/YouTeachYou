import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { readDb } from "@/lib/store";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "You Teach You — Build Your Own University",
  description:
    "An unapologetic platform to create, curate, collaborate, stream lectures, track authors or topics, and own your education.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getSessionUser();
  const db = readDb();
  const liveCount = db.streams.filter((s) => s.mode === "live-impromptu").length;

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#F7F5F0] text-[#121316]">
        <AppShell user={user} liveCount={liveCount}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
