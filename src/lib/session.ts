import { auth } from "@/auth";
import { getUserCreditSummary } from "./credits";
import { normalizeDataMode } from "./mediaVariants";
import { getAllPassPricing, type PassPricingInfo } from "./payments";
import { readDb, writeDb } from "./store";
import { isEnhancedTtsConfigured } from "./tts/config";
import type {
  AnyPassKind,
  BuilderPlan,
  CreatorStatus,
  DataModePreference,
  NgoStatus,
  PassKind,
  PublisherPlan,
} from "./types";
import { studentIdentifier, touchStudentActivity } from "./students";
import {
  ensureAccount,
  getAllPassStatuses,
  isAdminEmail,
  isPaidPublisher,
  isStudentPinIdentifier,
  type PassStatus,
  type PassStatusReason,
} from "./vetting";

export interface SessionUser {
  email: string;
  name: string;
  isGuest: boolean;
  isAdmin: boolean;
  isStudentPinAccount: boolean;
  creatorStatus: CreatorStatus;
  passes: Record<PassKind, PassStatus>;
  passPricing: Record<AnyPassKind, PassPricingInfo>;
  publishingPaid: boolean;
  publisherPlan?: PublisherPlan;
  passReason: PassStatusReason;
  voicePassActive: boolean;
  voicePassReason: PassStatusReason;
  certificatesPassActive: boolean;
  certificatesPassReason: PassStatusReason;
  builderPaid: boolean;
  builderPlan?: BuilderPlan;
  builderPassReason: PassStatusReason;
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

export function makeGuestPassStatuses(): Record<PassKind, PassStatus> {
  return {
    publishing: {
      kind: "publishing",
      active: false,
      reason: "guest",
      requiresApproval: true,
    },
    voice: {
      kind: "voice",
      active: false,
      reason: "guest",
      requiresApproval: false,
    },
    certificates: {
      kind: "certificates",
      active: false,
      reason: "guest",
      requiresApproval: true,
    },
    builder: {
      kind: "builder",
      active: false,
      reason: "guest",
      requiresApproval: false,
    },
  };
}

export async function getSessionUser(): Promise<SessionUser> {
  const enhancedAudioAvailable = isEnhancedTtsConfigured();
  const passPricing = getAllPassPricing();
  const session = await auth();
  if (session?.user?.email) {
    const email = session.user.email.toLowerCase();
    const name = session.user.name || "Sovereign Scholar";
    const db = readDb();
    const touched = touchStudentActivity(db, email);
    const { account, created } = ensureAccount(db, email, name);
    const isStudentPinAccount = isStudentPinIdentifier(email);
    const isAdmin =
      !isStudentPinAccount &&
      (account.role === "admin" || isAdminEmail(email));
    const passes = getAllPassStatuses(db, email);
    const publishingPaid = isAdmin || isPaidPublisher(db, email);
    const builderPaid = passes.builder.active;
    const student = Object.values(db.students ?? {}).find(
      (s) => studentIdentifier(s) === email,
    );

    // If the Enhanced Voice Pass ended, switch the user back to the device voice automatically.
    let clearedExpiredEnhanced = false;
    if (!passes.voice.active) {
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
      enhancedAudioAvailable && passes.voice.active && rawReadAloudEnhanced;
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
      passes,
      passPricing,
      publishingPaid,
      publisherPlan: passes.publishing.plan ?? account.publisherPlan,
      passReason: passes.publishing.reason,
      voicePassActive: passes.voice.active,
      voicePassReason: passes.voice.reason,
      certificatesPassActive: passes.certificates.active,
      certificatesPassReason: passes.certificates.reason,
      builderPaid,
      builderPlan: passes.builder.plan ?? account.builderPlan,
      builderPassReason: passes.builder.reason,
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
      canPublish: passes.publishing.active,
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
    passes: makeGuestPassStatuses(),
    passPricing,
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
    enhancedAudioAvailable,
    canPublish: false,
    creditBalanceCents: 0,
    creditAvailableCents: 0,
  };
}
