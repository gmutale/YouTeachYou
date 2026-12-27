"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  BookOpen,
  Compass,
  GraduationCap,
  LogIn,
  LogOut,
  Radio,
  Sliders,
  Sparkles,
} from "lucide-react";
import type { SessionUser } from "@/lib/session";

interface AppShellProps {
  children: React.ReactNode;
  user: SessionUser;
  liveCount: number;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Sparkles },
  { href: "/university", label: "My University", icon: GraduationCap },
  { href: "/streams", label: "Lectures", icon: Radio },
  { href: "/discover", label: "Track & Authors", icon: Compass },
  { href: "/goals", label: "Goals & Scaffolding", icon: Sliders },
];

export function AppShell({ children, user, liveCount }: AppShellProps) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b border-[#E2DDD5] bg-[#F7F5F0]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#121316] text-[#F7F5F0] transition-transform group-hover:scale-105">
                <BookOpen className="h-4 w-4" />
              </div>
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight text-[#121316]">
                  YOU TEACH YOU
                </span>
                <span className="block font-mono text-[10px] uppercase tracking-widest text-[#64615B]">
                  Build Your Own University
                </span>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-[#121316] text-[#F7F5F0]"
                        : "text-[#4A4742] hover:bg-[#EAE5DC] hover:text-[#121316]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                    {item.href === "/streams" && liveCount > 0 && (
                      <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#D94E28] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                        {liveCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {user.isGuest ? (
              <Link
                href="/signin"
                className="inline-flex items-center gap-2 rounded-lg border border-[#121316] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#121316] shadow-xs transition hover:bg-[#121316] hover:text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in via Google
              </Link>
            ) : (
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex flex-col items-end leading-tight">
                  <span className="text-xs font-semibold text-[#121316]">
                    {user.name}
                  </span>
                  <span className="font-mono text-[10px] text-[#64615B]">
                    {user.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: "/" })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2DDD5] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4A4742] hover:border-[#121316] hover:text-[#121316]"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Nav */}
        <nav className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-[#E2DDD5] px-3 py-2">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
                  active
                    ? "bg-[#121316] text-white"
                    : "text-[#4A4742] hover:bg-[#EAE5DC]"
                }`}
              >
                <Icon className="h-3 w-3" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-[#E2DDD5] bg-[#F2EFE9] py-5 text-xs text-[#64615B]">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-2 px-4 sm:px-6">
          <p className="font-mono">
            YOU TEACH YOU · Total freedom over your curriculum, privacy, and pace.
          </p>
          <p>Private vaults · Open collaboration · Live & impromptu lectures</p>
        </div>
      </footer>
    </div>
  );
}
