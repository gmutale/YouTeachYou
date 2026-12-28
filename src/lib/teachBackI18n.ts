import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export interface TeachBackStrings {
  panelTitle: string;
  optionalTaskBadge: string;
  createButton: string;
  editButton: string;
  cancel: string;
  titleLabel: string;
  titlePlaceholder: string;
  bodyLabel: string;
  bodyPlaceholder: string;
  languageLabel: string;
  photosLabel: string;
  addPhotoButton: string;
  photoAltLabel: string;
  removePhoto: string;
  audioLabel: string;
  recordAudio: string;
  stopRecording: string;
  uploadAudio: string;
  discardAudio: string;
  audioTranscriptLabel: string;
  audioTranscriptRequiredHint: string;
  visibilityLabel: string;
  visClass: string;
  visUniversity: string;
  visPublic: string;
  childApprovalNotice: string;
  submitForReviewLabel: string;
  creditCertificateLabel: string;
  creditLearningPathLabel: string;
  publishButton: string;
  submitButton: string;
  saveDraftOffline: string;
  sendWhenOnline: string;
  savedDraftsHeading: string;
  queuedOfflineHeading: string;
  statusPublished: string;
  statusPendingApproval: string;
  statusHeld: string;
  statusHidden: string;
  reviewSubmitted: string;
  reviewReturned: string;
  reviewReviewed: string;
  teacherFeedbackLabel: string;
  markReviewed: string;
  returnForChanges: string;
  resubmitButton: string;
  approveButton: string;
  hideButton: string;
  restoreButton: string;
  removeButton: string;
  reportButton: string;
  pauseLearner: string;
  unpauseLearner: string;
  commentsHeading: string;
  commentPlaceholder: string;
  postComment: string;
  teacherBadge: string;
  pinnedBadge: string;
  pinButton: string;
  unpinButton: string;
  translateButton: string;
  saveTranslation: string;
  originalLanguage: string;
  listenText: string;
  listenTranscript: string;
  emptyState: string;
  pausedNotice: string;
  lockedNotice: string;
}

const EN: TeachBackStrings = {
  panelTitle: "Teach-back lessons",
  optionalTaskBadge: "Optional teach-back task",
  createButton: "Create a teach-back",
  editButton: "Edit",
  cancel: "Cancel",
  titleLabel: "Lesson title",
  titlePlaceholder: "Explain what you learned in your own words",
  bodyLabel: "Your explanation",
  bodyPlaceholder:
    "Teach the key idea step by step so another learner could understand it.",
  languageLabel: "Language (e.g. en, es, fr, sw, ny, bem)",
  photosLabel: "Photos (up to {max})",
  addPhotoButton: "Add photo",
  photoAltLabel: "Short description for screen readers",
  removePhoto: "Remove photo",
  audioLabel: "Optional short audio recording",
  recordAudio: "Record audio",
  stopRecording: "Stop recording",
  uploadAudio: "Upload audio clip",
  discardAudio: "Remove audio",
  audioTranscriptLabel: "Audio text summary or transcript (required with audio)",
  audioTranscriptRequiredHint:
    "Required whenever audio is attached so deaf, hard-of-hearing, and low-data learners can follow.",
  visibilityLabel: "Who can see this teach-back",
  visClass: "Class only",
  visUniversity: "Whole university",
  visPublic: "Public",
  childApprovalNotice:
    "University student account: a teacher must approve your teach-back before classmates can see it, and it can never be public.",
  submitForReviewLabel: "Submit for teacher review (optional task)",
  creditCertificateLabel: "List on my course certificate (off by default)",
  creditLearningPathLabel: "List on my learning path (off by default)",
  publishButton: "Publish teach-back",
  submitButton: "Submit teach-back",
  saveDraftOffline: "Save draft offline",
  sendWhenOnline: "Send when online",
  savedDraftsHeading: "Encrypted offline drafts",
  queuedOfflineHeading: "Queued to send when online",
  statusPublished: "Published",
  statusPendingApproval: "Waiting for teacher approval",
  statusHeld: "Held for teacher review",
  statusHidden: "Hidden by teacher",
  reviewSubmitted: "Submitted for review",
  reviewReturned: "Returned for changes",
  reviewReviewed: "Reviewed",
  teacherFeedbackLabel: "Teacher note",
  markReviewed: "Mark reviewed",
  returnForChanges: "Return for changes",
  resubmitButton: "Save & resubmit",
  approveButton: "Approve",
  hideButton: "Hide",
  restoreButton: "Restore",
  removeButton: "Remove",
  reportButton: "Report",
  pauseLearner: "Pause learner",
  unpauseLearner: "Unpause learner",
  commentsHeading: "Peer feedback",
  commentPlaceholder: "Share helpful feedback or a follow-up question…",
  postComment: "Post comment",
  teacherBadge: "Teacher",
  pinnedBadge: "Pinned",
  pinButton: "Pin",
  unpinButton: "Unpin",
  translateButton: "Add translation",
  saveTranslation: "Save translation",
  originalLanguage: "Original",
  listenText: "Listen",
  listenTranscript: "Listen to transcript",
  emptyState:
    "No teach-backs yet. Turn what you learned into a short lesson for others.",
  pausedNotice: "Your posting is currently paused by a teacher.",
  lockedNotice: "Comments are locked by a teacher.",
};

const ES: Partial<TeachBackStrings> = {
  panelTitle: "Lecciones de enseñanza mutua",
  optionalTaskBadge: "Tarea opcional de teach-back",
  createButton: "Crear una lección propia",
  editButton: "Editar",
  cancel: "Cancelar",
  titleLabel: "Título de la lección",
  bodyLabel: "Tu explicación",
  photosLabel: "Fotos (hasta {max})",
  addPhotoButton: "Añadir foto",
  audioLabel: "Grabación de audio corta opcional",
  recordAudio: "Grabar audio",
  stopRecording: "Detener grabación",
  uploadAudio: "Subir audio",
  audioTranscriptLabel: "Resumen o transcripción del audio (obligatorio con audio)",
  visibilityLabel: "Quién puede ver esta lección",
  visClass: "Solo la clase",
  visUniversity: "Toda la universidad",
  visPublic: "Público",
  submitForReviewLabel: "Enviar para revisión del docente",
  creditCertificateLabel: "Mostrar en mi certificado (desactivado por defecto)",
  creditLearningPathLabel: "Mostrar en mi ruta de aprendizaje (desactivado por defecto)",
  publishButton: "Publicar",
  saveDraftOffline: "Guardar borrador sin conexión",
  statusPublished: "Publicado",
  statusPendingApproval: "Esperando aprobación del docente",
  statusHidden: "Oculto por el docente",
  reviewSubmitted: "Enviado para revisión",
  reviewReturned: "Devuelto para cambios",
  reviewReviewed: "Revisado",
  approveButton: "Aprobar",
  hideButton: "Ocultar",
  reportButton: "Reportar",
  commentsHeading: "Comentarios de pares",
  postComment: "Publicar comentario",
  teacherBadge: "Docente",
};

const FR: Partial<TeachBackStrings> = {
  panelTitle: "Leçons d'enseignement mutuel",
  optionalTaskBadge: "Tâche optionnelle teach-back",
  createButton: "Créer une leçon",
  editButton: "Modifier",
  cancel: "Annuler",
  titleLabel: "Titre de la leçon",
  bodyLabel: "Votre explication",
  photosLabel: "Photos (jusqu'à {max})",
  addPhotoButton: "Ajouter une photo",
  audioLabel: "Court enregistrement audio optionnel",
  recordAudio: "Enregistrer l'audio",
  stopRecording: "Arrêter",
  uploadAudio: "Téléverser un audio",
  audioTranscriptLabel: "Résumé ou transcription audio (obligatoire avec audio)",
  visibilityLabel: "Qui peut voir cette leçon",
  visClass: "Classe uniquement",
  visUniversity: "Toute l'université",
  visPublic: "Public",
  submitForReviewLabel: "Soumettre à l'enseignant",
  creditCertificateLabel: "Afficher sur mon certificat (désactivé par défaut)",
  creditLearningPathLabel: "Afficher sur mon parcours (désactivé par défaut)",
  publishButton: "Publier",
  saveDraftOffline: "Enregistrer le brouillon hors ligne",
  statusPublished: "Publié",
  statusPendingApproval: "En attente d'approbation",
  statusHidden: "Masqué par l'enseignant",
  approveButton: "Approuver",
  hideButton: "Masquer",
  reportButton: "Signaler",
  commentsHeading: "Retours des pairs",
  postComment: "Publier",
  teacherBadge: "Enseignant",
};

const PT: Partial<TeachBackStrings> = {
  panelTitle: "Lições de ensino mútuo",
  optionalTaskBadge: "Tarefa opcional de teach-back",
  createButton: "Criar uma lição",
  editButton: "Editar",
  cancel: "Cancelar",
  titleLabel: "Título da lição",
  bodyLabel: "Sua explicação",
  visClass: "Apenas a turma",
  visUniversity: "Toda a universidade",
  visPublic: "Público",
  publishButton: "Publicar",
  saveDraftOffline: "Salvar rascunho offline",
  statusPublished: "Publicado",
  statusPendingApproval: "Aguardando aprovação do professor",
  approveButton: "Aprovar",
  hideButton: "Ocultar",
  commentsHeading: "Comentários dos colegas",
  postComment: "Comentar",
  teacherBadge: "Professor",
};

const SW: Partial<TeachBackStrings> = {
  panelTitle: "Masomo ya kufundishana",
  optionalTaskBadge: "Kazi ya hiari ya kufundisha wenzako",
  createButton: "Unda somo lako",
  editButton: "Hariri",
  cancel: "Ghairi",
  titleLabel: "Kichwa cha somo",
  bodyLabel: "Maelezo yako",
  visClass: "Darasa pekee",
  visUniversity: "Chuo kizima",
  visPublic: "Umma",
  publishButton: "Chapisha",
  saveDraftOffline: "Hifadhi rasimu nje ya mtandao",
  statusPublished: "Imechapishwa",
  statusPendingApproval: "Inasubiri idhini ya mwalimu",
  approveButton: "Idhinisha",
  hideButton: "Ficha",
  commentsHeading: "Maoni ya wenzako",
  postComment: "Tuma maoni",
  teacherBadge: "Mwalimu",
};

const NY: Partial<TeachBackStrings> = {
  panelTitle: "Maphunziro ophunzitsana",
  optionalTaskBadge: "Ntchito yosankha yophunzitsa anzanu",
  createButton: "Lembani phunziro lanu",
  editButton: "Sinthani",
  cancel: "Lekani",
  visClass: "Kalasi yokha",
  visUniversity: "Yunivesite yonse",
  visPublic: "Anthu onse",
  publishButton: "Falitsani",
  saveDraftOffline: "Sungani opanda intaneti",
  statusPendingApproval: "Ikudikira chivomerezo cha mphunzitsi",
  approveButton: "Vomereza",
  hideButton: "Bisa",
  commentsHeading: "Ndemanga za anzanu",
  teacherBadge: "Mphunzitsi",
};

const BEM: Partial<TeachBackStrings> = {
  panelTitle: "Amasambililo yakusambilishanya",
  optionalTaskBadge: "Umulimo wakusala wakusambilisha abanobe",
  createButton: "Panga isambililo lyobe",
  editButton: "Alula",
  cancel: "Leka",
  visClass: "Ikalasi fye",
  visUniversity: "Yunivesiti yonse",
  visPublic: "Abantu bonse",
  publishButton: "Sabankanya",
  saveDraftOffline: "Sunga ukwabula intaneti",
  statusPendingApproval: "Ilelolela ukusuminisha kwa kafundisha",
  approveButton: "Suminisha",
  hideButton: "Fisa",
  commentsHeading: "Ifyebo fya banobe",
  teacherBadge: "Kafundisha",
};

const PACKS: Record<string, Partial<TeachBackStrings>> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export function createTeachBackTranslator(languageTag?: string | null) {
  const normalized = languageTag ? normalizeLanguageTag(languageTag, "en") : "en";
  const primary = getPrimaryLanguageSubtag(normalized);
  const pack = PACKS[primary] ?? EN;

  function t(
    key: keyof TeachBackStrings,
    vars?: Record<string, string | number>,
  ): string {
    let template = pack[key] ?? EN[key];
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        template = template.replaceAll(`{${k}}`, String(v));
      }
    }
    return template;
  }

  return { language: primary, t };
}
