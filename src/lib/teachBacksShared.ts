import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";
import type {
  TeachBackAudio,
  TeachBackPhoto,
  TeachBackReviewStatus,
  TeachBackStatus,
  TeachBackTranslation,
  TeachBackVisibility,
} from "./types.ts";

export const MAX_TEACHBACK_PHOTOS = 4;
export const MAX_TEACHBACK_AUDIO_SECONDS = 180; // 3 minutes short audio recording
export const MAX_TEACHBACK_TITLE_LEN = 200;
export const MAX_TEACHBACK_BODY_LEN = 8000;
export const MAX_TEACHBACK_TRANSCRIPT_LEN = 4000;

export interface TeachBackCommentView {
  id: string;
  teachBackId: string;
  parentCommentId?: string;
  authorDisplayName: string;
  isTeacherAnswer: boolean;
  isOwnComment: boolean;
  body: string;
  status: "visible" | "held" | "hidden" | "removed";
  heldReason?: string;
  pinned?: boolean;
  createdAt: string;
  // Moderator-only fields (NEVER sent to learners):
  authorIdentForModeration?: string;
  authorPaused?: boolean;
  reportCount?: number;
  reports?: Array<{ id: string; reason: string; createdAt: string }>;
}

export interface TeachBackView {
  id: string;
  universityId: string;
  courseId: string;
  itemId: string;
  authorDisplayName: string;
  isOwnTeachBack: boolean;
  title: string;
  body: string;
  language?: string;
  photos: TeachBackPhoto[];
  audio?: TeachBackAudio;
  audioTranscript?: string;
  translations?: Record<string, TeachBackTranslation>;
  visibility: TeachBackVisibility;
  requiresTeacherApproval: boolean;
  status: TeachBackStatus;
  heldReason?: string;
  approvedAt?: string;
  submittedForReview: boolean;
  reviewStatus?: TeachBackReviewStatus;
  teacherComment?: string;
  reviewedAt?: string;
  creditOnCertificate: boolean;
  creditOnLearningPath: boolean;
  createdAt: string;
  updatedAt: string;
  comments: TeachBackCommentView[];
  // Moderator-only fields (NEVER sent to learners):
  authorIdentForModeration?: string;
  authorPaused?: boolean;
  reportCount?: number;
  reports?: Array<{ id: string; reason: string; createdAt: string }>;
}

export interface LessonTeachBacksView {
  universityId: string;
  courseId: string;
  itemId: string;
  taskEnabled: boolean;
  taskPrompt?: string;
  isModerator: boolean;
  isEnrolled: boolean;
  isChildAccount: boolean;
  isPaused: boolean;
  threadLocked: boolean;
  canCreate: boolean;
  canComment: boolean;
  teachBacks: TeachBackView[];
}

export function resolveTeachBackContent(
  tb: {
    title: string;
    body: string;
    audioTranscript?: string;
    language?: string;
    translations?: Record<string, TeachBackTranslation>;
  },
  preferredLanguage?: string | null,
): {
  title: string;
  body: string;
  audioTranscript?: string;
  activeLanguage: string;
  isTranslated: boolean;
} {
  const origLang = tb.language || "default";
  if (
    !preferredLanguage ||
    preferredLanguage === "default" ||
    !tb.translations
  ) {
    return {
      title: tb.title,
      body: tb.body,
      audioTranscript: tb.audioTranscript,
      activeLanguage: origLang,
      isTranslated: false,
    };
  }

  const entries = Object.entries(tb.translations);
  if (entries.length === 0) {
    return {
      title: tb.title,
      body: tb.body,
      audioTranscript: tb.audioTranscript,
      activeLanguage: origLang,
      isTranslated: false,
    };
  }

  const normalizedWanted = normalizeLanguageTag(preferredLanguage, "");
  const primaryWanted = normalizedWanted
    ? getPrimaryLanguageSubtag(normalizedWanted)
    : "";

  let matchedKey: string | null = null;
  let matched: TeachBackTranslation | undefined;

  if (tb.translations[preferredLanguage]) {
    matchedKey = preferredLanguage;
    matched = tb.translations[preferredLanguage];
  } else {
    for (const [key, val] of entries) {
      const normalizedKey = normalizeLanguageTag(key, "");
      if (
        key.toLowerCase() === preferredLanguage.toLowerCase() ||
        (normalizedWanted &&
          normalizedKey &&
          normalizedKey.toLowerCase() === normalizedWanted.toLowerCase())
      ) {
        matchedKey = key;
        matched = val;
        break;
      }
    }
    if (!matched && primaryWanted) {
      for (const [key, val] of entries) {
        const normalizedKey = normalizeLanguageTag(key, "");
        const primaryKey = normalizedKey
          ? getPrimaryLanguageSubtag(normalizedKey)
          : key.toLowerCase();
        if (primaryKey === primaryWanted) {
          matchedKey = key;
          matched = val;
          break;
        }
      }
    }
  }

  if (!matched || !matchedKey) {
    return {
      title: tb.title,
      body: tb.body,
      audioTranscript: tb.audioTranscript,
      activeLanguage: origLang,
      isTranslated: false,
    };
  }

  return {
    title: matched.title?.trim() || tb.title,
    body: matched.body?.trim() || tb.body,
    audioTranscript: matched.audioTranscript?.trim() || tb.audioTranscript,
    activeLanguage: matchedKey,
    isTranslated: true,
  };
}
