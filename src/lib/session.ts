import { auth } from "@/auth";
import { readDb, writeDb } from "./store";
import type { CreatorStatus } from "./types";
import { ensureAccount, isAdminEmail } from "./vetting";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  creatorStatus: CreatorStatus;
}

export async function getSessionUser(): Promise<SessionUser> {
  const session = await auth();
  if (session?.user?.email) {
    const email = session.user.email.toLowerCase();
    const name = session.user.name || "Sovereign Scholar";
    const db = readDb();
    const { account, created } = ensureAccount(db, email, name);
    if (created) {
      writeDb(db);
    }
    return {
      email,
      name,
      isGuest: false,
      isAdmin: account.role === "admin" || isAdminEmail(email),
      creatorStatus: account.status,
    };
  }
  return {
    email: "",
    name: "Guest Scholar",
    isGuest: true,
    isAdmin: false,
    creatorStatus: "pending",
  };
}
