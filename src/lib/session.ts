import { auth } from "@/auth";
import { readDb, writeDb } from "./store";
import type { CreatorStatus } from "./types";
import { ensureAccount, isAdminEmail, isPaidPublisher } from "./vetting";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  creatorStatus: CreatorStatus;
  publishingPaid: boolean;
  canPublish: boolean;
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
    const isAdmin = account.role === "admin" || isAdminEmail(email);
    const publishingPaid = isAdmin || isPaidPublisher(db, email);
    return {
      email,
      name,
      isGuest: false,
      isAdmin,
      creatorStatus: account.status,
      publishingPaid,
      canPublish: account.status === "approved" && publishingPaid,
    };
  }
  return {
    email: "",
    name: "Guest Scholar",
    isGuest: true,
    isAdmin: false,
    creatorStatus: "pending",
    publishingPaid: false,
    canPublish: false,
  };
}
