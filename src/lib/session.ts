import { auth } from "@/auth";
import { getUserCreditSummary } from "./credits";
import { normalizeDataMode } from "./mediaVariants";
import { readDb, writeDb } from "./store";
import type {
  BuilderPlan,
  CreatorStatus,
  DataModePreference,
  NgoStatus,
  PublisherPlan,
} from "./types";
import { studentIdentifier, touchStudentActivity } from "./students";
import {
  ensureAccount,
  isAdminEmail,
  isPaidBuilder,
  isPaidPublisher,
} from "./vetting";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  creatorStatus: CreatorStatus;
  publishingPaid: boolean;
  publisherPlan?: PublisherPlan;
  builderPaid: boolean;
  builderPlan?: BuilderPlan;
  ngoStatus?: NgoStatus;
  ngoRejectionReason?: string;
  donationPromptDismissedAt?: string;
  preferredLanguage?: string;
  dataMode: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  canPublish: boolean;
  creditBalanceCents: number;
  creditAvailableCents: number;
}

export async function getSessionUser(): Promise<SessionUser> {
  const session = await auth();
  if (session?.user?.email) {
    const email = session.user.email.toLowerCase();
    const name = session.user.name || "Sovereign Scholar";
    const db = readDb();
    const touched = touchStudentActivity(db, email);
    const { account, created } = ensureAccount(db, email, name);
    if (created || touched) {
      writeDb(db);
    }
    const isAdmin = account.role === "admin" || isAdminEmail(email);
    const publishingPaid = isAdmin || isPaidPublisher(db, email);
    const builderPaid = isAdmin || isPaidBuilder(db, email);
    const student = Object.values(db.students ?? {}).find(
      (s) => studentIdentifier(s) === email,
    );
    const prefLang =
      student?.preferredLanguage ||
      account.preferredLanguage ||
      db.preferences?.[email]?.preferredLanguage;
    const dataMode = normalizeDataMode(
      student?.dataMode ||
        account.dataMode ||
        db.preferences?.[email]?.dataMode,
    );
    const readAloudSpeed =
      student?.readAloudSpeed ??
      account.readAloudSpeed ??
      db.preferences?.[email]?.readAloudSpeed;
    const readAloudVoices =
      student?.readAloudVoices ??
      account.readAloudVoices ??
      db.preferences?.[email]?.readAloudVoices;
    const creditSummary = getUserCreditSummary(db, email);
    return {
      email,
      name,
      isGuest: false,
      isAdmin,
      creatorStatus: account.status,
      publishingPaid,
      publisherPlan: account.publisherPlan,
      builderPaid,
      builderPlan: account.builderPlan,
      ngoStatus: account.ngoStatus ?? "none",
      ngoRejectionReason: account.ngoRejectionReason,
      donationPromptDismissedAt: account.donationPromptDismissedAt,
      preferredLanguage: prefLang,
      dataMode,
      readAloudSpeed,
      readAloudVoices,
      canPublish: account.status === "approved" && publishingPaid,
      creditBalanceCents: creditSummary.balanceCents,
      creditAvailableCents: creditSummary.availableCents,
    };
  }
  return {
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
}
