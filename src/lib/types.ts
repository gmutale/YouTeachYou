export type Visibility = "private" | "invite-only" | "public";
export type CollabMode = "solo" | "invite" | "open";
export type StreamMode = "live-impromptu" | "scheduled" | "recorded";
export type ClonePolicy = "none" | "selected" | "everyone";
export type CreatorStatus = "pending" | "approved" | "suspended";
export type PassKind = "publishing" | "voice" | "certificates" | "builder";
export type UniversityPassKind = "branding";
export type AnyPassKind = PassKind | UniversityPassKind;
export type PassPlan = "monthly" | "annual" | "ngo-free";
export type UniversityPassPlan = PassPlan | "grace";
export type PaidPassPlan = "monthly" | "annual";
export type PublisherPlan = PassPlan;
export type BuilderPlan = PassPlan;
export type PaymentMethod =
  | "card"
  | "apple-pay"
  | "google-pay"
  | "paypal"
  | "bank-transfer"
  | "mobile-money"
  | "credits"
  | "sandbox";

export type ManualPassPaymentMethod =
  | "paypal"
  | "bank-transfer"
  | "mobile-money";

export type ManualPassPaymentStatus = "pending" | "approved" | "rejected";

export interface ManualPassPaymentRequest {
  id: string;
  buyerEmail: string;
  buyerName: string;
  pass: AnyPassKind;
  plan: PaidPassPlan;
  universityId?: string;
  universityName?: string;
  method: ManualPassPaymentMethod;
  amountCents: number;
  reference: string;
  payerNote?: string;
  status: ManualPassPaymentStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  /** Stripe Connect v2 Account ID (acct_...) — stored server-side only. */
  stripeAccountId?: string;
  /** Readiness of configuration.merchant.capabilities.card_payments.status (must be "active" before charging). */
  stripeCardPaymentsStatus?: string;
  /** Count of currently due requirements on the connected account. */
  stripeRequirementsCount?: number;
  /** Summary of outstanding requirements, if any. */
  stripeRequirementsSummary?: string;
  stripeUpdatedAt?: string;
}
export type NgoStatus = "none" | "pending" | "approved" | "rejected";

export type PaymentGatewayId = "stripe" | "flutterwave";
export type PaymentCurrency = "USD" | "AUD" | "ZMW";
export type PassPaymentBillingMode = "one-time" | "subscription" | "prepaid";
export type PassPaymentStatus =
  | "pending"
  | "succeeded"
  | "failed"
  | "refunded"
  | "canceled";

export interface PassPaymentRecord {
  id: string;
  gateway: PaymentGatewayId;
  /** Logical merchant account identifier (e.g. "default" or "zm-company") for reporting & entity migration. */
  merchantAccountId: string;
  /** Primary gateway reference (Stripe session ID or Flutterwave tx_ref). */
  gatewayRef: string;
  /** Gateway transaction/charge ID returned on verification/webhook (e.g. Flutterwave numeric id, Stripe pi_...). */
  gatewayTransactionId?: string;
  /** Unique platform-generated checkout reference (always sent to Flutterwave as tx_ref). */
  txRef?: string;
  pass: AnyPassKind;
  plan: PaidPassPlan;
  accountEmail: string;
  universityId?: string;
  /** Expected/settled amount in integer minor units (e.g. USD cents, AUD cents, ZMW ngwee). */
  amountMinor: number;
  /** Expected/settled amount in major units (e.g. 7, 59, 186). */
  amount: number;
  currency: PaymentCurrency | string;
  paymentMethod: PaymentMethod;
  billingMode: PassPaymentBillingMode;
  subscriptionId?: string;
  paymentPlanId?: string;
  /** When to remind the buyer to renew a prepaid (non-recurring) pass such as mobile money. */
  renewalReminderAt?: string;
  renewalReminderSentAt?: string;
  status: PassPaymentStatus;
  /** Idempotency flag: true once this payment has granted/extended the pass. */
  passGranted: boolean;
  passGrantedAt?: string;
  passExpiresAt?: string;
  failureReason?: string;
  refundId?: string;
  refundedAt?: string;
  environment?: "test" | "live";
  metadata?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface PassMerchantRouteOverride {
  gateway?: PaymentGatewayId;
  merchantAccountId?: string;
}

export interface PaymentGatewaySettings {
  stripeEnabled: boolean;
  flutterwaveEnabled: boolean;
  /** Optional per-pass gateway routing override (e.g. switch a pass to Flutterwave or a specific merchant account). */
  passGatewayOverrides?: Partial<Record<AnyPassKind, PaymentGatewayId>>;
  /** Logical merchant account profiles per gateway and optionally per pass. */
  merchantAccounts?: {
    stripe?: string;
    flutterwave?: string;
    byPass?: Partial<Record<AnyPassKind, PassMerchantRouteOverride>>;
  };
  /** Cached Flutterwave payment plan IDs keyed by `${pass}:${plan}:${currency}:${merchantAccountId}`. */
  flutterwavePlanIds?: Record<string, string>;
}

export interface UserPassRecord {
  active: boolean;
  plan?: PassPlan;
  paidAt?: string;
  expiresAt?: string;
  paymentMethod?: PaymentMethod;
  paymentRef?: string;
  gateway?: PaymentGatewayId;
  billingMode?: PassPaymentBillingMode;
  subscriptionId?: string;
  subscriptionCanceledAt?: string;
  renewalReminderAt?: string;
  renewalReminderSentAt?: string;
}

export interface UniversityPassRecord {
  active: boolean;
  plan?: UniversityPassPlan;
  paidAt?: string;
  expiresAt?: string;
  paymentMethod?: PaymentMethod;
  paymentRef?: string;
  boughtBy?: string;
  gateway?: PaymentGatewayId;
  billingMode?: PassPaymentBillingMode;
  subscriptionId?: string;
  subscriptionCanceledAt?: string;
  renewalReminderAt?: string;
  renewalReminderSentAt?: string;
}

export type BrandFontId =
  | "classic"
  | "modern"
  | "editorial"
  | "humanist"
  | "technical";

export type UniversityFooterLinkKind = "website" | "contact" | "privacy";

export interface UniversityFooterLink {
  kind?: UniversityFooterLinkKind;
  label: string;
  url: string;
}

export type UploadScope =
  | "course"
  | "submission"
  | "ngo"
  | "logo"
  | "icon"
  | "banner"
  | "teachback"
  | "portfolio"
  | "tts"
  | "content-request";
export type StudentDisplayNameRule = "learner-choice" | "university-managed";
export type DataModePreference = "auto" | "light" | "full";
export type MediaVariantKind =
  | "original"
  | "light-video"
  | "audio-only"
  | "light-image"
  | "light-audio"
  | "transcript";
export type DerivedMediaVariantKind = Exclude<MediaVariantKind, "original">;
export type VariantProcessingStatus =
  | "none"
  | "pending"
  | "processing"
  | "ready"
  | "partial"
  | "failed";

export interface UploadRecord {
  filename: string;
  ownerEmail: string;
  scope: UploadScope;
  universityId?: string;
  courseId?: string;
  mimeType: string;
  size: number;
  createdAt: string;
  originalFilename?: string;
  variant?: MediaVariantKind;
  processingStatus?: VariantProcessingStatus;
  processingNote?: string;
  processingUpdatedAt?: string;
  variants?: Partial<Record<DerivedMediaVariantKind, string>>;
}

export interface EmailUpgradeToken {
  oldEmail: string;
  newEmail: string;
  codeHash?: string;
  code?: string;
  expiresAt: string;
  attempts: number;
}

export interface EmailSignInCode {
  email: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

export interface TeacherAudioRecording {
  fileUrl: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
}

export interface UserAccount {
  email: string;
  name: string;
  status: CreatorStatus;
  role: "admin" | "member";
  preferredLanguage?: string;
  dataMode?: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  readAloudEnhanced?: boolean;
  readAloudEnhancedVoices?: Record<string, string>;
  passes?: Partial<Record<PassKind, UserPassRecord>>;
  publishingPaid?: boolean;
  publisherPlan?: PublisherPlan;
  paidAt?: string;
  publisherPassExpiresAt?: string;
  paymentMethod?: PaymentMethod;
  paymentRef?: string;
  builderPaid?: boolean;
  builderPlan?: BuilderPlan;
  builderPaidAt?: string;
  builderPassExpiresAt?: string;
  builderPaymentMethod?: PaymentMethod;
  builderPaymentRef?: string;
  donationPromptDismissedAt?: string;
  ngoStatus?: NgoStatus;
  ngoOrgName?: string;
  ngoProofName?: string;
  ngoProofUrl?: string;
  ngoRejectionReason?: string;
  requestedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  /** Stripe Connect v2 Account ID (acct_...) — stored server-side only. */
  stripeAccountId?: string;
  /** Readiness of configuration.merchant.capabilities.card_payments.status (must be "active" before charging). */
  stripeCardPaymentsStatus?: string;
  /** Count of currently due requirements on the connected account. */
  stripeRequirementsCount?: number;
  /** Summary of outstanding requirements, if any. */
  stripeRequirementsSummary?: string;
  stripeUpdatedAt?: string;
}

export interface StudentAccount {
  id: string; // Internal username ID e.g. STU-1042
  universityId: string;
  displayName: string;
  email?: string;
  pinHash: string;
  pinLoginEnabled?: boolean;
  isChildAccount?: boolean; // University-made student accounts default to children's accounts unless explicitly set false
  preferredLanguage?: string;
  dataMode?: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  consentConfirmed: boolean;
  consentAt: string;
  createdBy: string;
  createdAt: string;
  lastActiveAt?: string;
  failedAttempts: number;
  lockedUntil?: string;
}

export interface QuizQuestionTranslation {
  prompt?: string;
  options?: string[];
  explanation?: string;
}

export interface QuizTranslation {
  title?: string;
  instructions?: string;
  questions?: Record<string, QuizQuestionTranslation>;
}

export interface CourseTranslationItem {
  title?: string;
  notes?: string;
  transcript?: string;
  teacherAudio?: TeacherAudioRecording;
  teachBackPrompt?: string;
}

export interface CourseTranslation {
  title?: string;
  description?: string;
  items?: Record<string, CourseTranslationItem>;
  quizzes?: Record<string, QuizTranslation>;
  certificateSummary?: string;
}

export type QuizQuestionType = "open" | "mcq" | "short";
export type ThinkingPromptStyle =
  | "explain-why"
  | "predict"
  | "spot-mistake"
  | "compare"
  | "apply-real-case";

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  acceptedAnswers?: string[];
  allowPhoto?: boolean;
  explanation?: string;
  thinkingStyle?: ThinkingPromptStyle;
}

export interface Quiz {
  id: string;
  universityId: string;
  courseId: string;
  itemId?: string;
  title: string;
  instructions?: string;
  showScoreToTeacher?: boolean;
  questions: QuizQuestion[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuizQuestionResponse {
  questionId: string;
  selectedOptionIndex?: number;
  shortAnswer?: string;
  openText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  outcome?: "clicked" | "revisit" | "pending-review";
  reviewStatus?: "submitted" | "returned" | "reviewed";
  teacherComment?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  universityId: string;
  courseId: string;
  itemId?: string;
  learnerEmail: string;
  learnerName: string;
  responses: QuizQuestionResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentSubmission {
  id: string;
  universityId: string;
  courseId: string;
  itemId: string;
  learnerEmail: string;
  learnerName: string;
  answerText?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  status: "submitted" | "returned" | "reviewed";
  teacherComment?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export type Offer =
  "inherit" | "public" | "private" | "university" | "standalone";

export interface TeachBackTaskConfig {
  enabled: boolean;
  prompt?: string;
}

export interface CuratedItem {
  id: string;
  type: "lecture" | "reading" | "note" | "project";
  title: string;
  authorName?: string;
  sourceStreamId?: string;
  notes?: string;
  url?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  transcript?: string;
  teacherAudio?: TeacherAudioRecording;
  teachBackTask?: TeachBackTaskConfig;
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  completed: boolean;
  addedAt: string;
}

export type DiscussionVisibility = "class" | "university" | "public";

export interface CourseDiscussionSettings {
  visibility: DiscussionVisibility;
  allowStudentLinks?: boolean;
  allowStudentImages?: boolean;
  blockedWords?: string[];
}

export interface DiscussionReport {
  id: string;
  reporterEmail: string;
  reason: string;
  createdAt: string;
}

export interface DiscussionPost {
  id: string;
  universityId: string;
  courseId: string;
  itemId: string;
  parentPostId?: string;
  authorEmail: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  body: string;
  attachmentName?: string;
  attachmentUrl?: string;
  status: "visible" | "held" | "hidden" | "removed";
  heldReason?: string;
  pinned?: boolean;
  reports: DiscussionReport[];
  moderatedBy?: string;
  moderatedAt?: string;
  createdAt: string;
}

export interface OfflineDiscussionPost {
  id: string;
  itemId: string;
  parentPostId?: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  body: string;
  pinned?: boolean;
  createdAt: string;
}

export type StudyCircleJoinPolicy = "open" | "invite-only";
export type StudyCircleMeetupMode = "in-person" | "online";
export type StudyCirclePostKind = "message" | "nudge";

export interface StudyCircleMember {
  email: string;
  displayName: string;
  joinedAt: string;
  shareProgress: boolean;
}

export interface StudyCircleMeetup {
  startsAt: string;
  mode: StudyCircleMeetupMode;
  note?: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
}

export interface StudyCircle {
  id: string;
  universityId: string;
  courseId: string;
  name: string;
  description?: string;
  joinPolicy: StudyCircleJoinPolicy;
  inviteCode?: string;
  invitedMembers?: string[];
  createdBy: string;
  createdAt: string;
  progressSharingEnabled: boolean;
  members: StudyCircleMember[];
  removedMembers?: Record<
    string,
    { removedAt: string; removedBy: string; reason?: string }
  >;
  nextMeetup?: StudyCircleMeetup;
}

export interface StudyCirclePost {
  id: string;
  circleId: string;
  universityId: string;
  courseId: string;
  kind: StudyCirclePostKind;
  authorEmail: string;
  authorDisplayName: string;
  isTeacherPost?: boolean;
  body: string;
  status: "visible" | "held" | "hidden" | "removed";
  heldReason?: string;
  reports: DiscussionReport[];
  moderatedBy?: string;
  moderatedAt?: string;
  createdAt: string;
}

export interface OfflineStudyCircleMember {
  displayName: string;
  joinedAt: string;
  progress?: {
    completedCount: number;
    totalCount: number;
  };
}

export interface OfflineStudyCirclePost {
  id: string;
  kind: StudyCirclePostKind;
  authorDisplayName: string;
  isTeacherPost?: boolean;
  body: string;
  createdAt: string;
}

export interface OfflineStudyCircle {
  circleId: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  language?: string;
  name: string;
  description?: string;
  joinPolicy: StudyCircleJoinPolicy;
  maxMembers: number;
  savedAt: string;
  members: OfflineStudyCircleMember[];
  nextMeetup?: {
    startsAt: string;
    mode: StudyCircleMeetupMode;
    note?: string;
    updatedByName: string;
    updatedAt: string;
  };
  posts: OfflineStudyCirclePost[];
}

export type CourseRemixTerms =
  | "not-remixable"
  | "credit"
  | "credit-noncommercial";

export interface CourseRemixSettings {
  terms: CourseRemixTerms;
  allowFileCopy?: boolean;
}

export type CourseListingType = "free" | "paid";

export interface CourseRemixAncestor {
  courseId: string;
  courseTitle: string;
  authorName: string;
  universityId: string;
  universityName: string;
  terms: Exclude<CourseRemixTerms, "not-remixable">;
  remixedAt: string;
}

export interface CourseSourceSnapshotItem {
  id: string;
  title: string;
  type: CuratedItem["type"];
  signature: string;
}

export interface CourseSourceSnapshotQuiz {
  id: string;
  title: string;
  signature: string;
}

export interface CourseSourceSnapshot {
  contentHash: string;
  capturedAt: string;
  title: string;
  department: string;
  description: string;
  language: string;
  items: CourseSourceSnapshotItem[];
  quizzes: CourseSourceSnapshotQuiz[];
  translations: Record<string, string>;
}

export interface CourseRemixOrigin {
  sourceCourseId: string;
  sourceCourseTitle: string;
  sourceAuthorName: string;
  sourceUniversityId: string;
  sourceUniversityName: string;
  termsAtRemix: Exclude<CourseRemixTerms, "not-remixable">;
  filesCopied: boolean;
  remixedAt: string;
  chain: CourseRemixAncestor[];
  sourceSnapshot: CourseSourceSnapshot;
  dismissedSourceHash?: string;
  dismissedAt?: string;
}

export interface CourseRemixAttribution {
  sourceCourseId: string;
  sourceCourseTitle: string;
  sourceAuthorName: string;
  sourceUniversityId: string;
  sourceUniversityName: string;
  termsAtRemix: Exclude<CourseRemixTerms, "not-remixable">;
  filesCopied: boolean;
  remixedAt: string;
  chain: CourseRemixAncestor[];
  notForSale: boolean;
}

export interface CourseRemixChangeNotice {
  sourceCourseId: string;
  sourceUniversityId: string;
  sourceCourseTitle: string;
  sourceUniversityName: string;
  sourceHash: string;
  summary: string[];
}

export interface CourseModule {
  id: string;
  title: string;
  department: string;
  language?: string;
  visibilityOverride: Offer;
  description?: string;
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  learners?: string[];
  translations?: Record<string, CourseTranslation>;
  discussionSettings?: CourseDiscussionSettings;
  lockedDiscussionItems?: Record<
    string,
    { locked: boolean; lockedBy?: string; lockedAt?: string }
  >;
  remixSettings?: CourseRemixSettings;
  remixOrigin?: CourseRemixOrigin;
  listingType?: CourseListingType;
  priceCents?: number;
  priceCurrency?: string;
  enhancedAudioVoices?: Record<string, string>;
  withdrawnAt?: string;
  withdrawnBy?: string;
  items: CuratedItem[];
}

export interface University {
  id: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  motto: string;
  manifesto: string;
  visibility: Visibility;
  collabMode: CollabMode;
  clonePolicy?: ClonePolicy;
  allowedCloners?: string[];
  clonedFrom?: { id: string; name: string; ownerName: string };
  minPinLength?: number;
  studyCircleMaxMembers?: number; // Default 8, configurable per university (2–100)
  reviewCompletionThresholdPercent?: number; // Default 50 (1–100), share of course items completed to review
  defaultStudentsAreChildren?: boolean; // Defaults to true for university-made student accounts
  allowStudentPublicPortfolios?: boolean; // Defaults to false; turning off hides every student public portfolio at once
  studentDisplayNameRule?: StudentDisplayNameRule; // Defaults to "learner-choice"
  defaultLowDataMode?: boolean;
  logoUrl?: string;
  iconUrl?: string;
  bannerUrl?: string;
  brandPrimary?: string;
  brandAccent?: string;
  brandFont?: BrandFontId;
  footerText?: string;
  footerLinks?: UniversityFooterLink[];
  brandingPass?: UniversityPassRecord;
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  inviteCode?: string;
  invitations?: string[];
  learners?: string[];
  progress?: Record<string, string[]>;
  progressSharing?: Record<
    string,
    { teacherRequested?: boolean; learnerApproved?: boolean }
  >;
  pausedDiscussionLearners?: Record<
    string,
    { pausedAt: string; pausedBy: string; reason?: string }
  >;
  collaborators: string[];
  courses: CourseModule[];
  createdAt: string;
}

export interface StreamNote {
  id: string;
  authorName: string;
  timestamp: string;
  text: string;
}

export interface LectureStream {
  id: string;
  title: string;
  ownerEmail?: string;
  visibility?: "private" | "public";
  authorId: string;
  authorName: string;
  authorHandle: string;
  topic: string;
  discipline: string;
  mode: StreamMode;
  scheduledFor?: string;
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  durationMinutes: number;
  viewersCount: number;
  description: string;
  syllabusPoints: string[];
  streamNotes: StreamNote[];
  createdAt: string;
}

export interface Author {
  id: string;
  name: string;
  handle: string;
  bio: string;
  disciplines: string[];
  lectureCount: number;
  followerCount: number;
  isLiveNow?: boolean;
}

export interface GoalMilestone {
  id: string;
  title: string;
  guidance?: string;
  startsAt?: string;
  endsAt?: string;
  completed: boolean;
}

export interface LearningPathCourseStep {
  id: string;
  universityId: string;
  courseId: string;
  prerequisiteStepIds?: string[];
  note?: string;
}

export interface GoalTranslation {
  title?: string;
  description?: string;
}

export interface Goal {
  id: string;
  ownerEmail: string;
  title: string;
  description: string;
  discipline: string;
  scaffoldingLevel: number; // 0 = Total Control, 100 = 100% Scaffolding/Help
  isPublic: boolean;
  inspiredBy?: string;
  startsAt?: string;
  endsAt?: string;
  allowPreview?: boolean;
  milestones: GoalMilestone[];
  pathCourses?: LearningPathCourseStep[];
  suggestedByUniversityId?: string;
  translations?: Record<string, GoalTranslation>;
  copiedFromGoalId?: string;
  copiedFromUniversityName?: string;
  createdAt: string;
  updatedAt?: string;
}

export type TeachBackVisibility = "class" | "university" | "public";
export type TeachBackStatus =
  | "published"
  | "pending-approval"
  | "held"
  | "hidden"
  | "removed";
export type TeachBackReviewStatus = "submitted" | "returned" | "reviewed";

export interface TeachBackPhoto {
  fileUrl: string;
  fileName?: string;
  altText?: string;
  fileSize?: number;
  mimeType?: string;
}

export interface TeachBackAudio {
  fileUrl: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  durationSeconds?: number;
}

export interface TeachBackTranslation {
  title?: string;
  body?: string;
  audioTranscript?: string;
}

export interface TeachBack {
  id: string;
  universityId: string;
  courseId: string;
  itemId: string;
  authorEmail: string;
  authorDisplayName: string;
  title: string;
  body: string;
  language?: string;
  photos: TeachBackPhoto[];
  audio?: TeachBackAudio;
  audioTranscript?: string; // Required whenever audio is attached
  translations?: Record<string, TeachBackTranslation>;
  visibility: TeachBackVisibility;
  requiresTeacherApproval: boolean;
  status: TeachBackStatus;
  heldReason?: string;
  approvedBy?: string;
  approvedAt?: string;
  moderatedBy?: string;
  moderatedAt?: string;
  reports: DiscussionReport[];
  // Optional teacher-assigned teach-back task review flow (matches hand-ins):
  submittedForReview?: boolean;
  reviewStatus?: TeachBackReviewStatus;
  teacherComment?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  // Opt-in credit (OFF by default):
  creditOnCertificate?: boolean;
  creditOnLearningPath?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeachBackComment {
  id: string;
  teachBackId: string;
  universityId: string;
  courseId: string;
  itemId: string;
  parentCommentId?: string;
  authorEmail: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  body: string;
  status: "visible" | "held" | "hidden" | "removed";
  heldReason?: string;
  pinned?: boolean;
  reports: DiscussionReport[];
  moderatedBy?: string;
  moderatedAt?: string;
  createdAt: string;
}

export interface CreditedTeachBackRef {
  id: string;
  itemId: string;
  title: string;
  publishedAt: string;
}

export interface OfflineTeachBackPhoto {
  dataUrl: string;
  fileName?: string;
  altText?: string;
  mimeType?: string;
  size?: number;
}

export interface OfflineTeachBackAudio {
  dataUrl: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  durationSeconds?: number;
}

export interface OfflineTeachBackComment {
  id: string;
  parentCommentId?: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  body: string;
  pinned?: boolean;
  createdAt: string;
}

export interface OfflineTeachBack {
  id: string;
  itemId: string;
  authorDisplayName: string;
  title: string;
  body: string;
  language?: string;
  photos: OfflineTeachBackPhoto[];
  audio?: OfflineTeachBackAudio;
  audioTranscript?: string;
  translations?: Record<string, TeachBackTranslation>;
  visibility: TeachBackVisibility;
  createdAt: string;
  comments: OfflineTeachBackComment[];
}

export interface OfflineLearningPathStep {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  courseDepartment: string;
  courseLanguage?: string;
  courseTranslations?: Record<string, GoalTranslation>;
  prerequisiteStepIds?: string[];
  note?: string;
  completedCount: number;
  totalCount: number;
  isCompleted: boolean;
  creditedTeachBacks?: CreditedTeachBackRef[];
}

export interface OfflineLearningPath {
  goalId: string;
  title: string;
  description: string;
  discipline: string;
  scaffoldingLevel: number;
  copiedFromUniversityName?: string;
  translations?: Record<string, GoalTranslation>;
  steps: OfflineLearningPathStep[];
  savedAt: string;
}

export interface UserPreferences {
  email: string;
  trackedTopics: string[];
  trackedAuthorIds: string[];
  activeUniversityId?: string;
  preferredLanguage?: string;
  dataMode?: DataModePreference;
  readAloudSpeed?: number;
  readAloudVoices?: Record<string, string>;
  readAloudEnhanced?: boolean;
  readAloudEnhancedVoices?: Record<string, string>;
}

export interface CertificatePublicFields {
  learnerName: boolean;
  courseTitle: boolean;
  universityName: boolean;
  completionDate: boolean;
  summary: boolean;
  teachBacks?: boolean;
}

export interface Certificate {
  id: string; // hard-to-guess unique ID, e.g. YTY-XXXX-XXXX-XXXX-XXXX
  universityId: string;
  universityName: string;
  universityLogoUrl?: string;
  universityBrandPrimary?: string;
  universityBrandAccent?: string;
  universityBrandFont?: BrandFontId;
  courseId: string;
  courseTitle: string;
  learnerEmail: string;
  learnerDisplayName: string;
  isUniversityManagedStudent: boolean;
  completionDate: string;
  summary: string; // short teacher-approved summary of what was built or done (no grade)
  language?: string;
  issuedBy: string;
  issuedByName: string;
  issuedAt: string;
  publicVerificationEnabled: boolean;
  publicFields: CertificatePublicFields;
  showTeachBacks?: boolean; // Learner opt-in to list published teach-backs on certificate (off by default)
  creditedTeachBacks?: CreditedTeachBackRef[];
  withdrawnAt?: string;
  withdrawnBy?: string;
}

export type PortfolioItemKind =
  | "submission"
  | "project"
  | "teachback"
  | "certificate";

export interface PortfolioItem {
  id: string;
  kind: PortfolioItemKind;
  sourceId?: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  title: string;
  note?: string;
  projectSummary?: string;
  externalUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  isPublic: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface Portfolio {
  ownerEmail: string;
  displayName?: string;
  bio?: string;
  isPublic: boolean;
  shareInUniversity: boolean;
  shareToken?: string;
  allowSearchIndexing: boolean;
  items: PortfolioItem[];
  createdAt: string;
  updatedAt: string;
}

export interface OfflinePortfolioItem {
  id: string;
  kind: PortfolioItemKind;
  title: string;
  note?: string;
  isPublic: boolean;
  order: number;
  createdAt: string;
  courseTitle?: string;
  universityName?: string;
  itemTitle?: string;
  projectSummary?: string;
  externalUrl?: string;
  answerText?: string;
  teachBackTitle?: string;
  teachBackBody?: string;
  teachBackTranscript?: string;
  photoCount?: number;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  certificateId?: string;
  completionDate?: string;
  certificateSummary?: string;
  certificateWithdrawn?: boolean;
  verifyPath?: string;
}

export interface OfflinePortfolioSnapshot {
  displayName: string;
  bio?: string;
  language?: string;
  isPublic: boolean;
  effectivelyPublic: boolean;
  shareInUniversity: boolean;
  sharePath?: string;
  items: OfflinePortfolioItem[];
  savedAt: string;
}

export type ReviewQuestionId =
  | "instructionsClear"
  | "projectsUseful"
  | "paceManageable"
  | "recommendToFriend";

export type ReviewScaleValue = "yes" | "partly" | "no";

export type ReviewAnswers = Record<ReviewQuestionId, ReviewScaleValue>;

export type ReviewFlagReason =
  | "personal-attack"
  | "guideline-breach"
  | "spam-or-off-topic"
  | "privacy-concern";

export interface CourseReviewFlag {
  id: string;
  reporterEmail: string;
  reason: ReviewFlagReason;
  detail?: string;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolution?: "dismissed" | "hidden";
}

export interface CourseReviewTeacherReply {
  body: string;
  authorEmail: string;
  authorDisplayName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourseReview {
  id: string;
  universityId: string;
  courseId: string;
  reviewerEmail: string;
  reviewerDisplayName: string;
  isStudentAccountReview: boolean;
  answers: ReviewAnswers;
  comment?: string;
  status: "visible" | "hidden";
  hiddenReason?: string;
  hiddenBy?: string;
  hiddenAt?: string;
  teacherReply?: CourseReviewTeacherReply;
  flags: CourseReviewFlag[];
  createdAt: string;
  updatedAt: string;
}

export type ApiScope =
  | "read"
  | "content:write"
  | "publish"
  | "students:write";

export interface ApiTokenRecord {
  id: string;
  userEmail: string;
  name: string;
  tokenHash: string;
  last4: string;
  scopes: ApiScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
  buildId?: string;
  buildAllowedDeleteIds?: string[];
}

export type AiBuildStatus =
  | "planned"
  | "running"
  | "completed"
  | "stopped"
  | "failed"
  | "discarded";

export type AiBuildResourceType =
  | "university"
  | "course"
  | "item"
  | "quiz"
  | "translation"
  | "learningPath"
  | "upload";

export interface AiBuildCreatedResource {
  type: AiBuildResourceType;
  id: string;
  label: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  language?: string;
  existedBefore?: boolean;
}

export interface AiBuildProgressEvent {
  timestamp: string;
  label: string;
  detail?: string;
  kind: "info" | "step" | "refused" | "error" | "done";
}

export interface AiBuildPlanLesson {
  type: "reading" | "lecture" | "note" | "project";
  title: string;
  summary: string;
}

export interface AiBuildPlanQuiz {
  title: string;
  questionCount: number;
  attachedToLessonTitle?: string;
  focus: string;
}

export interface AiBuildPlanCourse {
  action: "create" | "update" | "translate";
  existingCourseId?: string;
  title: string;
  department: string;
  language: string;
  targetTranslationLanguage?: string;
  description: string;
  lessons: AiBuildPlanLesson[];
  quizzes: AiBuildPlanQuiz[];
}

export interface AiBuildPlanLearningPath {
  title: string;
  description: string;
  courseTitles: string[];
}

export interface AiBuildPlan {
  title: string;
  summary: string;
  language: string;
  isChildrenUniversity: boolean;
  targetUniversity?: {
    action: "create" | "use-existing";
    existingUniversityId?: string;
    name: string;
    motto: string;
    manifesto: string;
    defaultLowDataMode?: boolean;
  };
  courses: AiBuildPlanCourse[];
  learningPaths: AiBuildPlanLearningPath[];
  notes?: string[];
}

export interface AiBuildAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  storedPath?: string;
  textExcerpt?: string;
}

export interface AiBuildRecord {
  id: string;
  userEmail: string;
  userName: string;
  name: string;
  prompt: string;
  language: string;
  targetUniversityId?: string;
  targetCourseId?: string;
  isChildrenUniversity: boolean;
  status: AiBuildStatus;
  plan: AiBuildPlan;
  planRevision: number;
  revisionHistory: string[];
  attachments: AiBuildAttachmentMeta[];
  tokenId?: string;
  stopRequested?: boolean;
  progress: {
    completedSteps: number;
    totalSteps: number;
    currentStepLabel: string;
    events: AiBuildProgressEvent[];
  };
  createdResources: AiBuildCreatedResource[];
  publishedAt?: string;
  discardedAt?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageLogEntry {
  id: string;
  timestamp: string;
  buildId: string;
  userEmail: string;
  provider: string;
  model: string;
  phase: "plan" | "revise" | "step";
  inputChars: number;
  outputChars: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs: number;
  status: "ok" | "error";
  errorCode?: string;
}

export interface ApiAuditEntry {
  id: string;
  timestamp: string;
  userEmail: string;
  tokenId: string;
  tokenName: string;
  tokenLast4: string;
  method: string;
  route: string;
  path: string;
  targetType?: string;
  targetId?: string;
  status: number;
  summary?: string;
}

export interface ApiIdempotencyRecord {
  key: string;
  userEmail: string;
  method: string;
  path: string;
  requestHash: string;
  status: number;
  body: unknown;
  createdAt: string;
  expiresAt: string;
}

export type CreditLedgerKind = "engagement" | "monetary" | "swap";

export type EngagementCreditKind =
  | "lesson"
  | "assignment"
  | "teachback"
  | "discussion"
  | "review"
  | "circle"
  | "enrolment"
  | "other";

export type MonetaryPaymentProvider =
  | "paypal"
  | "bank-transfer"
  | "stripe"
  | "wise"
  | "mobile-money"
  | "cash"
  | "other";

export type MonetaryTransactionStatus =
  | "pending-buyer"
  | "pending-seller"
  | "verified"
  | "disputed"
  | "cancelled";

export type CreditSwapCategory =
  | "cash"
  | "service"
  | "publishing-pass"
  | "voice-pass"
  | "certificates-pass"
  | "builder-pass"
  | "branding-pass"
  | "publisher-pass"
  | "custom";

export type CreditSwapRequestStatus =
  | "requested"
  | "settled"
  | "rejected"
  | "cancelled";

export interface CreditLedgerEntry {
  id: string;
  userEmail: string;
  kind: CreditLedgerKind;
  /** Signed integer credit-cents (100 = 1.00 University credit = AU$1.00). */
  deltaCents: number;
  universityId?: string;
  universityName?: string;
  courseId?: string;
  courseTitle?: string;
  counterpartyEmail?: string;
  counterpartyName?: string;
  engagementKind?: EngagementCreditKind;
  engagementRefId?: string;
  /** Normalized dedupe key for engagement credits: universityId|recipient|kind|refId */
  engagementKey?: string;
  engagementSummary?: string;
  monetaryTxId?: string;
  externalProvider?: MonetaryPaymentProvider;
  externalReference?: string;
  swapRequestId?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface MonetaryTransaction {
  id: string;
  universityId: string;
  universityName: string;
  courseId?: string;
  courseTitle?: string;
  sellerEmail: string;
  sellerName: string;
  buyerEmail: string;
  buyerName: string;
  provider: MonetaryPaymentProvider;
  externalReference: string;
  /** Globally unique key across active/verified transactions: provider:normalizedRef */
  normalizedReferenceKey: string;
  currency: string;
  /** Amount paid in minor units of `currency`. */
  amountCents: number;
  /** AUD per 1 unit of `currency` (always 1 for AUD). */
  fxRateToAud: number;
  /** Equivalent AUD in cents (AU$1 = 100 cents = 1 University credit). */
  audCents: number;
  /** Platform share percentage applied when recorded (default 20%). */
  platformSharePercent?: number;
  /** Platform share in AUD cents retained by the platform. */
  platformShareCents?: number;
  /** University credits minted to seller upon verification (in credit-cents; equals audCents - platformShareCents). */
  creditsCents: number;
  buyerEnrolledAtRecord?: boolean;
  receiptNote?: string;
  receiptUrl?: string;
  initiatedBy: "seller" | "buyer";
  initiatedByEmail: string;
  sellerConfirmedAt?: string;
  sellerConfirmedBy?: string;
  buyerConfirmedAt?: string;
  buyerConfirmedBy?: string;
  status: MonetaryTransactionStatus;
  disputeReason?: string;
  disputedBy?: string;
  disputedAt?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  verifiedAt?: string;
  ledgerEntryId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreditFxRate {
  currency: string;
  /** AUD value of 1 unit of this currency (e.g. USD = 1.54 means US$1 = AU$1.54 = 1.54 credits). */
  rateToAud: number;
  updatedAt: string;
  updatedBy: string;
}

export interface CreditSwapOffer {
  id: string;
  title: string;
  description: string;
  category: CreditSwapCategory;
  /** Fixed credit cost in credit-cents, or minimum credit-cents when variableAmount is true. */
  creditsRequiredCents: number;
  variableAmount?: boolean;
  payoutDescription?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreditSwapRequest {
  id: string;
  offerId?: string;
  offerTitle: string;
  category: CreditSwapCategory;
  userEmail: string;
  userName: string;
  creditsCents: number;
  audEquivalentCents: number;
  payoutDetails?: string;
  universityId?: string;
  universityName?: string;
  status: CreditSwapRequestStatus;
  settlementReference?: string;
  adminNote?: string;
  initiatedBy: "user" | "admin";
  settledBy?: string;
  settledAt?: string;
  ledgerEntryId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TtsSentenceTiming {
  index: number;
  startChar: number;
  endChar: number;
  startTimeSeconds: number;
  endTimeSeconds: number;
}

export interface TtsAudioRecord {
  id: string;
  cacheKey: string;
  provider: string;
  universityId: string;
  courseId: string;
  itemId: string;
  languageKey: string;
  languageTag: string;
  voiceId: string;
  voiceName?: string;
  textHash: string;
  charCount: number;
  uploadFilename: string;
  audioUrl: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number;
  sentenceTimings?: TtsSentenceTiming[];
  stale?: boolean;
  staleAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TtsUsageEntry {
  id: string;
  timestamp: string;
  monthKey: string;
  userEmail: string;
  provider: string;
  voiceId: string;
  languageTag: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  charCount: number;
  cached: boolean;
  status: "ok" | "error";
  errorCode?: string;
}

export type DeletedRecordType = "course" | "university";

export interface DeletedRecord {
  id: string;
  recordType: DeletedRecordType;
  recordId: string;
  universityId: string;
  universityName?: string;
  title: string;
  deletedBy: string;
  deletedAt: string;
  purgeAfter: string;
  payload: {
    course?: CourseModule;
    university?: University;
    quizzes?: Quiz[];
    quizAttempts?: QuizAttempt[];
    submissions?: AssignmentSubmission[];
    discussionPosts?: DiscussionPost[];
    studyCircles?: StudyCircle[];
    studyCirclePosts?: StudyCirclePost[];
    teachBacks?: TeachBack[];
    teachBackComments?: TeachBackComment[];
    courseReviews?: CourseReview[];
    uploadRecords?: Record<string, UploadRecord>;
    ttsAudioCache?: Record<string, TtsAudioRecord>;
  };
}

export interface CourseWithdrawalRecord {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  withdrawnBy: string;
  withdrawnAt: string;
  reason?: string;
  unenrolledLearners: string[];
}

export type ContentRequestTargetType = "course" | "lecture";

export type ContentRequestStatus =
  | "pending-payment"
  | "open"
  | "claimed"
  | "fulfilled"
  | "cancelled";

export interface ContentRequestAttachment {
  filename: string;
  url: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export type ContentRequestProposalStatus =
  | "submitted"
  | "awarded"
  | "not-selected";

export interface ContentRequestAdminReview {
  adminEmail: string;
  adminName: string;
  score: number;
  privateNote?: string;
  updatedAt: string;
}

export interface ContentRequestProposal {
  id: string;
  applicantEmail: string;
  applicantName: string;
  pitch: string;
  status: ContentRequestProposalStatus;
  adminReviews: ContentRequestAdminReview[];
  createdAt: string;
  updatedAt: string;
}

export interface ContentCreationRequest {
  id: string;
  sponsorEmail: string;
  sponsorName: string;
  targetType: ContentRequestTargetType;
  title: string;
  description: string;
  attachments: ContentRequestAttachment[];
  amountAudCents: number;
  platformShareCents: number;
  creatorPayoutCents: number;
  paymentProvider: "stripe" | "manual" | "credits";
  paymentReference?: string;
  stripeSessionId?: string;
  status: ContentRequestStatus;
  claimedByEmail?: string;
  claimedByName?: string;
  claimedAt?: string;
  awardedProposalId?: string;
  awardedByEmail?: string;
  proposals?: ContentRequestProposal[];
  fulfilledUrl?: string;
  fulfilledNote?: string;
  fulfilledAt?: string;
  payoutLedgerEntryId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StripeConnectPaymentRecord {
  id: string;
  paymentIntentId: string;
  connectedAccountId: string;
  universityId: string;
  courseId: string;
  sellerEmail: string;
  buyerEmail: string;
  amountCents: number;
  currency: string;
  applicationFeeCents: number;
  status:
    | "requires_payment_method"
    | "requires_confirmation"
    | "requires_action"
    | "processing"
    | "succeeded"
    | "failed"
    | "refunded"
    | "disputed";
  refundedCents?: number;
  disputeId?: string;
  disputeStatus?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SystemSettings {
  platformSharePercent: number;
  minAdminScoresForContentRequest?: number;
  paymentGateways?: PaymentGatewaySettings;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Database {
  universities: University[];
  streams: LectureStream[];
  authors: Author[];
  goals: Goal[];
  preferences: Record<string, UserPreferences>;
  accounts: Record<string, UserAccount>;
  students: Record<string, StudentAccount>;
  submissions: AssignmentSubmission[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  certificates: Certificate[];
  discussionPosts: DiscussionPost[];
  studyCircles: StudyCircle[];
  studyCirclePosts: StudyCirclePost[];
  teachBacks: TeachBack[];
  teachBackComments: TeachBackComment[];
  courseReviews: CourseReview[];
  portfolios: Record<string, Portfolio>;
  uploads: Record<string, UploadRecord>;
  emailUpgrades: Record<string, EmailUpgradeToken>;
  emailSignInCodes?: Record<string, EmailSignInCode>;
  apiTokens?: ApiTokenRecord[];
  apiAuditLogs?: ApiAuditEntry[];
  apiIdempotency?: Record<string, ApiIdempotencyRecord>;
  aiBuilds?: AiBuildRecord[];
  aiUsageLogs?: AiUsageLogEntry[];
  ttsAudioCache?: Record<string, TtsAudioRecord>;
  ttsUsageLogs?: TtsUsageEntry[];
  creditLedger?: CreditLedgerEntry[];
  monetaryTransactions?: MonetaryTransaction[];
  creditFxRates?: Record<string, CreditFxRate>;
  creditSwapOffers?: CreditSwapOffer[];
  creditSwapRequests?: CreditSwapRequest[];
  passPaymentRequests?: ManualPassPaymentRequest[];
  passPayments?: PassPaymentRecord[];
  processedPaymentEvents?: string[];
  deletedRecords?: DeletedRecord[];
  courseWithdrawals?: CourseWithdrawalRecord[];
  systemSettings?: SystemSettings;
  contentCreationRequests?: ContentCreationRequest[];
  stripeConnectPayments?: StripeConnectPaymentRecord[];
  processedStripeEventIds?: string[];
}
