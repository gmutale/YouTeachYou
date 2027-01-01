"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Menu, X, LogOut, Coins } from "lucide-react";
import { useState } from "react";
import { formatCreditNumber, formatCreditsLabel } from "@/lib/creditsShared";
import { lockAllOfflineKeys } from "@/lib/offlineAuth";
import { formatPassesString, getPassesUiStrings } from "@/lib/passesI18n";
import type { SessionUser } from "@/lib/session";
import { DataModeControl } from "./DataModeControl";

const destinations = [
  ["/", "Home"],
  ["/university", "My university"],
  ["/streams", "Lectures"],
  ["/discover", "Discover"],
  ["/sponsor", "Sponsor"],
  ["/goals", "Goals"],
  ["/portfolio", "Portfolio"],
];

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: SessionUser;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const passStrings = getPassesUiStrings(user.preferredLanguage);
  const navItems = user.isAdmin
    ? [...destinations, ["/admin", "Vetting"]]
    : user.isGuest
      ? [...destinations, ["/pricing", "Pricing"]]
      : destinations;
  return (
    <>
      <header className="mast">
        <div className="wrap row between">
          <Link className="brand row" href="/" onClick={() => setOpen(false)}>
            <Image src="/book.svg" alt="" width={42} height={42} />
            You Teach You
          </Link>
          <nav
            id="destinations"
            className={open ? "expanded" : ""}
            aria-label="Main"
          >
            {navItems.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="row mast-actions">
            {user.isGuest ? (
              <Link
                className="btn compact"
                href="/signin"
                onClick={() => setOpen(false)}
              >
                Sign in
              </Link>
            ) : (
              <>
                <Link
                  href="/credits"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#c6d6cd] bg-[#edf5f0] px-2.5 py-1 text-xs font-semibold text-[#164a43] hover:bg-[#e1efe7]"
                  title={`${formatCreditsLabel(user.creditBalanceCents)} — view ledger, confirm payments, or swap credits`}
                  aria-label={`University credits balance: ${formatCreditsLabel(user.creditBalanceCents)}`}
                  onClick={() => setOpen(false)}
                >
                  <Coins size={14} aria-hidden="true" />
                  <span>{formatCreditNumber(user.creditBalanceCents)}</span>
                  <span className="hidden sm:inline">University credits</span>
                </Link>
                <Link
                  href="/account"
                  className="avatar"
                  title={`${user.name} — Account & API tokens`}
                  aria-label="Account and API tokens"
                  onClick={() => setOpen(false)}
                >
                  {user.name
                    .split(" ")
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </Link>
                <Link
                  href="/account"
                  className="text-link text-xs whitespace-nowrap hidden sm:inline-flex"
                  onClick={() => setOpen(false)}
                >
                  Account
                </Link>
                <button
                  type="button"
                  className="text-link text-xs whitespace-nowrap hidden sm:inline-flex"
                  onClick={() => {
                    lockAllOfflineKeys();
                    void signOut({ redirectTo: "/signin" });
                  }}
                  title="Fast sign out & switch user"
                >
                  Switch user
                </button>
                <button
                  aria-label="Sign out"
                  title="Sign out"
                  className="shrink-0"
                  onClick={() => {
                    lockAllOfflineKeys();
                    void signOut({ redirectTo: "/" });
                  }}
                >
                  <LogOut size={18} />
                </button>
              </>
            )}
            <button
              className="menu"
              aria-expanded={open}
              aria-controls="destinations"
              aria-label="Menu"
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {!user.isGuest && !user.isStudentPinAccount && !user.canPublish && (
          <div className="panel mb-6" role="status">
            <div className="kicker">
              {user.creatorStatus === "suspended"
                ? "Sharing suspended"
                : user.creatorStatus !== "approved"
                  ? "Pending administrator vetting"
                  : user.passReason === "expired"
                    ? passStrings.statusExpired
                    : passStrings.passNames.publishing}
            </div>
            <p className="mt-1">
              {user.creatorStatus !== "approved"
                ? "You can create universities, lectures, and goals for yourself, but your content is private to you only until an administrator approves your account."
                : user.passReason === "expired"
                  ? passStrings.lockedPublishExpiredNote
                  : passStrings.lockedPublishNote}{" "}
              {!user.publishingPaid &&
                user.creatorStatus !== "suspended" &&
                user.passPricing.publishing.hasAnyPrice && (
                  <Link href="/publish" className="underline font-semibold">
                    {formatPassesString(passStrings.buyThisPassLink, {
                      pass: passStrings.passNames.publishing,
                    })}
                  </Link>
                )}{" "}
              ·{" "}
              <Link href="/guidelines" className="underline">
                Platform guidelines
              </Link>
            </p>
          </div>
        )}
        {children}
      </main>
      <footer className="wrap row between flow">
        <div className="row flow">
          <span>You Teach You</span>
          <DataModeControl
            initialMode={user.dataMode}
            isGuest={user.isGuest}
            compact
          />
        </div>
        <div className="row flow">
          <Link href="/about">About</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/credits">University credits</Link>
          <Link href="/developers">Developers &amp; API</Link>
          <Link href="/offline">Offline</Link>
          <Link href="/verify">Verify certificate</Link>
          <Link href="/guidelines">Guidelines</Link>
          {!user.isStudentPinAccount && <Link href="/passes">Passes</Link>}
          {!user.isGuest && <Link href="/passes/guide">Pass guide</Link>}
          <Link href="/discover">Explore universities →</Link>
        </div>
      </footer>
    </>
  );
}
