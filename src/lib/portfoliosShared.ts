import type {
  OfflinePortfolioSnapshot,
  PortfolioItemKind,
  StudentDisplayNameRule,
  TeachBackAudio,
  TeachBackPhoto,
  TeachBackTranslation,
} from "./types.ts";

/**
 * Pure client/server shared types and helpers for learner portfolios.
 * Contains no Node-only imports so it can be used safely in client components
 * and offline views as well as server handlers.
 */

export interface PublicPortfolioItem {
  id: string;
  kind: PortfolioItemKind;
  title: string;
  note?: string;
  order: number;
  createdAt: string;
  courseTitle?: string;
  universityName?: string;
  itemTitle?: string;
  projectSummary?: string;
  externalUrl?: string;
  answerText?: string;
  fileUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  teachBackTitle?: string;
  teachBackBody?: string;
  teachBackLanguage?: string;
  teachBackPhotos?: TeachBackPhoto[];
  teachBackAudio?: TeachBackAudio;
  teachBackAudioTranscript?: string;
  teachBackTranslations?: Record<string, TeachBackTranslation>;
  certificateId?: string;
  completionDate?: string;
  certificateSummary?: string;
  certificateLanguage?: string;
  certificateWithdrawn?: boolean;
  verifyPath?: string;
  universityBrandPrimary?: string;
  universityBrandAccent?: string;
}

export interface HydratedPortfolioItem extends PublicPortfolioItem {
  sourceId?: string;
  universityId?: string;
  courseId?: string;
  itemId?: string;
  isPublic: boolean;
  updatedAt: string;
  sourceUnavailable?: boolean;
}

export interface PublicPortfolioView {
  displayName: string;
  bio?: string;
  allowSearchIndexing: boolean;
  items: PublicPortfolioItem[];
}

export interface UniversitySharedPortfolioView {
  portfolioId: string;
  displayName: string;
  bio?: string;
  items: PublicPortfolioItem[];
}

export interface AvailableSubmissionSource {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  itemId: string;
  itemTitle: string;
  answerText?: string;
  attachmentName?: string;
  createdAt: string;
}

export interface AvailableTeachBackSource {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  itemId: string;
  title: string;
  body: string;
  photoCount: number;
  hasAudio: boolean;
  createdAt: string;
}

export interface AvailableCertificateSource {
  id: string;
  universityId: string;
  universityName: string;
  courseId: string;
  courseTitle: string;
  completionDate: string;
  summary: string;
  withdrawn: boolean;
}

export interface AvailablePortfolioSources {
  submissions: AvailableSubmissionSource[];
  teachBacks: AvailableTeachBackSource[];
  certificates: AvailableCertificateSource[];
}

export interface LearnerPortfolioView {
  displayName: string;
  bio: string;
  isPublic: boolean;
  effectivelyPublic: boolean;
  shareInUniversity: boolean;
  shareToken?: string;
  sharePath?: string;
  allowSearchIndexing: boolean;
  isUniversityManagedStudent: boolean;
  studentUniversityId?: string;
  studentUniversityName?: string;
  universityAllowsPublicPortfolios: boolean;
  studentDisplayNameRule: StudentDisplayNameRule;
  canChooseDisplayName: boolean;
  canEnableSearchIndexing: boolean;
  items: HydratedPortfolioItem[];
  sources: AvailablePortfolioSources;
  updatedAt: string;
}

const IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export function isPortfolioImageMime(mimeType: string | undefined): boolean {
  if (!mimeType) return false;
  return IMAGE_MIMES.has(mimeType.split(";")[0].trim().toLowerCase());
}

export function appendPortfolioTokenToUrl(
  url: string | undefined,
  token: string | undefined,
): string | undefined {
  if (!url) return undefined;
  if (!token) return url;
  if (!url.startsWith("/api/uploads/")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}portfolio=${encodeURIComponent(token)}`;
}

export function getPortfolioRobotsMetadata(
  view: Pick<PublicPortfolioView, "allowSearchIndexing"> | null | undefined,
): {
  index: boolean;
  follow: boolean;
  nocache?: boolean;
  googleBot?: { index: boolean; follow: boolean };
  headerValue: string;
} {
  if (view?.allowSearchIndexing) {
    return {
      index: true,
      follow: true,
      headerValue: "index, follow",
    };
  }
  return {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
    headerValue: "noindex, nofollow",
  };
}

export function portfolioViewToOfflineSnapshot(
  view: LearnerPortfolioView,
  language?: string,
  savedAt = new Date().toISOString(),
): OfflinePortfolioSnapshot {
  return {
    displayName: view.displayName,
    bio: view.bio || undefined,
    language: language || "en",
    isPublic: view.isPublic,
    effectivelyPublic: view.effectivelyPublic,
    shareInUniversity: view.shareInUniversity,
    sharePath: view.effectivelyPublic ? view.sharePath : undefined,
    items: view.items.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      note: item.note,
      isPublic: item.isPublic,
      order: item.order,
      createdAt: item.createdAt,
      courseTitle: item.courseTitle,
      universityName: item.universityName,
      itemTitle: item.itemTitle,
      projectSummary: item.projectSummary,
      externalUrl: item.externalUrl,
      answerText: item.answerText,
      teachBackTitle: item.teachBackTitle,
      teachBackBody: item.teachBackBody,
      teachBackTranscript: item.teachBackAudioTranscript,
      photoCount: item.teachBackPhotos?.length,
      fileName: item.fileName,
      mimeType: item.mimeType,
      fileSize: item.fileSize,
      certificateId: item.certificateId,
      completionDate: item.completionDate,
      certificateSummary: item.certificateSummary,
      certificateWithdrawn: item.certificateWithdrawn,
      verifyPath: item.verifyPath,
    })),
    savedAt,
  };
}
