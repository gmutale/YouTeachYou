import { auth } from "@/auth";
import { getUserCreditSummary } from "./credits";
import { normalizeDataMode } from "./mediaVariants";
import { readDb, writeDb } from "./store";
import { isEnhancedTtsConfigured } from "./tts/config";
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
  getPublisherPassStatus,
  isAdminEmail,
  isPaidBuilder,
  isPaidPublisher,
  isStudentPinIdentifier,
  type PassStatusReason,
} from "./vetting";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  isStudentPinAccount: boolean;
  creatorStatus: CreatorStatus;
  publishingPaid: boolean;
  publisherPlan?: PublisherPlan;
  passReason: PassStatusReason;
  builderPaid: boolean;
  builderPlan?: BuilderPlan;
  ngoStatus?: NgoStatus;
  ngoRejectionReason?: string;
  donationPromptDismissedAt?: string;
  preferredLanguage?: string;
  dataMode: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  readAloudEnhanced: boolean;
  readAloudEnhancedVoices?: Record<string, string>;
  enhancedAudioAvailable: boolean;
  canPublish: boolean;
  creditBalanceCents: number;
  creditAvailableCents: number;
}

export async function getSessionUser(): Promise<SessionUser> {
  const enhancedAudioAvailable = isEnhancedTtsConfigured();
  const session = await auth();
  if (session?.user?.email) {
    const email = session.user.email.toLowerCase();
    const name = session.user.name || "Sovereign Scholar";
    const db = readDb();
    const touched = touchStudentActivity(db, email);
    const { account, created } = ensureAccount(db, email, name);
    const isAdmin = account.role === "admin" || isAdminEmail(email);
    const passStatus = getPublisherPassStatus(db, email);
    const publishingPaid = isAdmin || isPaidPublisher(db, email);
    const builderPaid = isAdmin || isPaidBuilder(db, email);
    const student = Object.values(db.students ?? {}).find(
      (s) => studentIdentifier(s) === email,
    );
    const isStudentPinAccount = isStudentPinIdentifier(email);

    // If a pass ended, switch the user back to the device voice automatically.
    let clearedExpiredEnhanced = false;
    if (!passStatus.active) {
      if (account.readAloudEnhanced) {
        account.readAloudEnhanced = false;
        clearedExpiredEnhanced = true;
      }
      if (db.preferences?.[email]?.readAloudEnhanced) {
        db.preferences[email].readAloudEnhanced = false;
        clearedExpiredEnhanced = true;
      }
    }
    if (created || touched || clearedExpiredEnhanced) {
      writeDb(db);
    }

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
    const rawReadAloudEnhanced = Boolean(
      account.readAloudEnhanced ?? db.preferences?.[email]?.readAloudEnhanced,
    );
    const readAloudEnhanced =
      enhancedAudioAvailable && passStatus.active && rawReadAloudEnhanced;
    const readAloudEnhancedVoices =
      account.readAloudEnhancedVoices ??
      db.preferences?.[email]?.readAloudEnhancedVoices;
    const creditSummary = getUserCreditSummary(db, email);
    return {
      email,
      name,
      isGuest: false,
      isAdmin,
      isStudentPinAccount,
      creatorStatus: account.status,
      publishingPaid,
      publisherPlan: account.publisherPlan,
      passReason: passStatus.reason,
      builderPaid,
      builderPlan: account.builderPlan,
      ngoStatus: account.ngoStatus ?? "none",
      ngoRejectionReason: account.ngoRejectionReason,
      donationPromptDismissedAt: account.donationPromptDismissedAt,
      preferredLanguage: prefLang,
      dataMode,
      readAloudSpeed,
      readAloudVoices,
      readAloudEnhanced,
      readAloudEnhancedVoices,
      enhancedAudioAvailable,
      canPublish: passStatus.active,
      creditBalanceCents: creditSummary.balanceCents,
      creditAvailableCents: creditSummary.availableCents,
    };
  }
  return {
    email: "",
    name: "Guest Scholar",
    isGuest: true,
    isAdmin: false,
    isStudentPinAccount: false,
    creatorStatus: "pending",
    publishingPaid: false,
    passReason: "guest",
    builderPaid: false,
    dataMode: "auto",
    readAloudEnhanced: false,
    enhancedAudioAvailable,
    canPublish: false,
    creditBalanceCents: 0,
    creditAvailableCents: 0,
  };
}
