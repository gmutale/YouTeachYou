import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";
import type {
  ReviewFlagReason,
  ReviewQuestionId,
  ReviewScaleValue,
} from "./types.ts";

export interface ReviewStrings {
  sectionHeading: string;
  sectionSubtitle: string;
  courseFocusReminder: string;
  reviewCountSingle: string;
  reviewCountPlural: string;
  noReviewsYet: string;
  summaryHeading: string;
  summaryResponsesCount: string;
  question_instructionsClear: string;
  question_projectsUseful: string;
  question_paceManageable: string;
  question_recommendToFriend: string;
  scale_yes: string;
  scale_partly: string;
  scale_no: string;
  commentLabel: string;
  commentPlaceholder: string;
  submitReviewButton: string;
  saveChangesButton: string;
  editReviewButton: string;
  cancelButton: string;
  savingLabel: string;
  writeReviewHeading: string;
  editReviewHeading: string;
  yourReviewHeading: string;
  reviewSavedNotice: string;
  reviewUpdatedNotice: string;
  offlineNotice: string;
  signInToReview: string;
  enrolToReview: string;
  teacherCannotReview: string;
  noItemsYetToReview: string;
  thresholdNotMet: string;
  thresholdMetHint: string;
  universityOnlyBadge: string;
  universityOnlyHint: string;
  hiddenByAdminBadge: string;
  hiddenReasonLabel: string;
  hiddenNoticeForReviewer: string;
  teacherReplyHeading: string;
  replyAsTeacherButton: string;
  editTeacherReplyButton: string;
  teacherReplyPlaceholder: string;
  saveReplyButton: string;
  teacherReplySavedNotice: string;
  flagReviewButton: string;
  flaggedAlreadyLabel: string;
  flagReasonLabel: string;
  flagDetailLabel: string;
  flagDetailPlaceholder: string;
  submitFlagButton: string;
  flagSubmittedNotice: string;
  flagReason_personalAttack: string;
  flagReason_guidelineBreach: string;
  flagReason_spamOrOffTopic: string;
  flagReason_privacyConcern: string;
  queueHeading: string;
  queueSubtitle: string;
  queueEmpty: string;
  queueFilterFlagged: string;
  queueFilterHidden: string;
  queueFilterAll: string;
  hideReasonLabel: string;
  hideReasonPlaceholder: string;
  hideReviewButton: string;
  dismissFlagsButton: string;
  restoreReviewButton: string;
  reviewHiddenNotice: string;
  reviewRestoredNotice: string;
  flagsDismissedNotice: string;
  openFlagsCount: string;
  editedLabel: string;
  displayNamePrivacyNote: string;
  discoverReviewCountSingle: string;
  discoverReviewCountPlural: string;
}

const EN: ReviewStrings = {
  sectionHeading: "Course reviews",
  sectionSubtitle:
    "Reviews come from learners who have worked through at least {threshold}% of the course, and focus on the course itself rather than rating the teacher.",
  courseFocusReminder:
    "Please focus on the course materials, instructions, and activities — not personal remarks about the teacher.",
  reviewCountSingle: "{count} review",
  reviewCountPlural: "{count} reviews",
  noReviewsYet:
    "No course reviews yet. Learners who complete at least {threshold}% of this course can share feedback on how the course worked for them.",
  summaryHeading: "What learners said about this course",
  summaryResponsesCount: "{count} responses",
  question_instructionsClear: "Were the instructions clear?",
  question_projectsUseful: "Were the projects and activities useful?",
  question_paceManageable: "Was the pace manageable?",
  question_recommendToFriend: "Would you recommend this course to a friend?",
  scale_yes: "Yes",
  scale_partly: "Partly",
  scale_no: "Not really",
  commentLabel: "Optional comment about the course",
  commentPlaceholder:
    "Share what helped you learn or what could make the course clearer...",
  submitReviewButton: "Post course review",
  saveChangesButton: "Save changes",
  editReviewButton: "Edit my review",
  cancelButton: "Cancel",
  savingLabel: "Saving...",
  writeReviewHeading: "Share your review of this course",
  editReviewHeading: "Edit your course review",
  yourReviewHeading: "Your review",
  reviewSavedNotice: "Your course review has been posted.",
  reviewUpdatedNotice: "Your course review has been updated.",
  offlineNotice:
    "You are offline. Connect to the internet to post, edit, reply to, or flag course reviews.",
  signInToReview: "Sign in and work through this course to leave a review.",
  enrolToReview: "Enrol and complete at least {threshold}% of the course items to leave a review.",
  teacherCannotReview:
    "Teachers and course editors cannot review their own course, and can post one public reply under each learner review.",
  noItemsYetToReview:
    "This course does not have any items yet, so reviews are not open.",
  thresholdNotMet:
    "Complete at least {required} of {total} items ({threshold}%) to leave a review — you have completed {completed} of {total}.",
  thresholdMetHint:
    "You have completed {completed} of {total} items and can leave one review for this course.",
  universityOnlyBadge: "Inside this university only",
  universityOnlyHint:
    "Reviews from university-made student accounts stay inside this university and show only a display name.",
  hiddenByAdminBadge: "Hidden by administrator",
  hiddenReasonLabel: "Reason shown to you:",
  hiddenNoticeForReviewer:
    "An administrator hid your review so it no longer appears to others or in course summaries.",
  teacherReplyHeading: "Teacher reply",
  replyAsTeacherButton: "Post teacher reply",
  editTeacherReplyButton: "Edit reply",
  teacherReplyPlaceholder: "Write a helpful public reply about this course...",
  saveReplyButton: "Save reply",
  teacherReplySavedNotice: "Teacher reply saved.",
  flagReviewButton: "Flag review",
  flaggedAlreadyLabel: "Flagged for review",
  flagReasonLabel: "Why are you flagging this review?",
  flagDetailLabel: "Optional details for the administrator",
  flagDetailPlaceholder:
    "Explain briefly why this breaks community guidelines or is a personal attack...",
  submitFlagButton: "Send flag",
  flagSubmittedNotice: "Review flagged for administrator review.",
  flagReason_personalAttack: "Personal attack against a teacher or person",
  flagReason_guidelineBreach: "Breaks community guidelines",
  flagReason_spamOrOffTopic: "Spam or not about the course",
  flagReason_privacyConcern: "Shares private or personal information",
  queueHeading: "Flagged course reviews",
  queueSubtitle:
    "Review flagged comments and hide any that break guidelines or make personal attacks. Hidden reviews are removed from summaries and the reviewer sees your reason.",
  queueEmpty: "No flagged or hidden course reviews right now.",
  queueFilterFlagged: "Open flags ({count})",
  queueFilterHidden: "Hidden ({count})",
  queueFilterAll: "All ({count})",
  hideReasonLabel: "Reason for hiding (shown to the reviewer)",
  hideReasonPlaceholder:
    "Explain clearly which guideline was broken (for example: personal attack instead of course feedback)...",
  hideReviewButton: "Hide review",
  dismissFlagsButton: "Dismiss flags",
  restoreReviewButton: "Restore review",
  reviewHiddenNotice: "Review hidden and removed from summaries.",
  reviewRestoredNotice: "Review restored.",
  flagsDismissedNotice: "Flags dismissed.",
  openFlagsCount: "{count} open flag(s)",
  editedLabel: "Edited",
  displayNamePrivacyNote:
    "Only your display name is shown — never your email or student ID.",
  discoverReviewCountSingle: "{count} public review",
  discoverReviewCountPlural: "{count} public reviews",
};

const ES: Partial<ReviewStrings> = {
  sectionHeading: "Reseñas del curso",
  sectionSubtitle:
    "Las reseñas provienen de estudiantes que completaron al menos el {threshold}% del curso y se centran en el curso, no en calificar al docente.",
  courseFocusReminder:
    "Concéntrate en los materiales, las instrucciones y las actividades del curso, no en comentarios personales sobre el docente.",
  reviewCountSingle: "{count} reseña",
  reviewCountPlural: "{count} reseñas",
  noReviewsYet:
    "Aún no hay reseñas. Quienes completen al menos el {threshold}% del curso pueden compartir su experiencia.",
  summaryHeading: "Lo que opinaron sobre este curso",
  summaryResponsesCount: "{count} respuestas",
  question_instructionsClear: "¿Fueron claras las instrucciones?",
  question_projectsUseful: "¿Fueron útiles los proyectos y actividades?",
  question_paceManageable: "¿Fue manejable el ritmo?",
  question_recommendToFriend: "¿Recomendarías este curso a una amistad?",
  scale_yes: "Sí",
  scale_partly: "En parte",
  scale_no: "En realidad no",
  commentLabel: "Comentario opcional sobre el curso",
  commentPlaceholder:
    "Cuenta qué te ayudó a aprender o qué haría el curso más claro...",
  submitReviewButton: "Publicar reseña",
  saveChangesButton: "Guardar cambios",
  editReviewButton: "Editar mi reseña",
  cancelButton: "Cancelar",
  savingLabel: "Guardando...",
  writeReviewHeading: "Comparte tu reseña del curso",
  editReviewHeading: "Edita tu reseña del curso",
  yourReviewHeading: "Tu reseña",
  reviewSavedNotice: "Tu reseña del curso se ha publicado.",
  reviewUpdatedNotice: "Tu reseña del curso se ha actualizado.",
  offlineNotice:
    "Estás sin conexión. Conéctate a internet para publicar, editar, responder o reportar reseñas.",
  signInToReview: "Inicia sesión y avanza en el curso para dejar una reseña.",
  enrolToReview:
    "Inscríbete y completa al menos el {threshold}% de los elementos para dejar una reseña.",
  teacherCannotReview:
    "Los docentes y editores no pueden reseñar su propio curso, pero pueden publicar una respuesta pública bajo cada reseña.",
  thresholdNotMet:
    "Completa al menos {required} de {total} elementos ({threshold}%) para reseñar — llevas {completed} de {total}.",
  thresholdMetHint:
    "Completaste {completed} de {total} elementos y puedes dejar una reseña para este curso.",
  universityOnlyBadge: "Solo dentro de esta universidad",
  hiddenByAdminBadge: "Oculta por administración",
  hiddenReasonLabel: "Motivo visible para ti:",
  hiddenNoticeForReviewer:
    "Un administrador ocultó tu reseña y ya no aparece para otras personas ni en los resúmenes.",
  teacherReplyHeading: "Respuesta del docente",
  replyAsTeacherButton: "Responder como docente",
  editTeacherReplyButton: "Editar respuesta",
  saveReplyButton: "Guardar respuesta",
  flagReviewButton: "Reportar reseña",
  flaggedAlreadyLabel: "Reportada para revisión",
  flagReasonLabel: "¿Por qué reportas esta reseña?",
  submitFlagButton: "Enviar reporte",
  flagReason_personalAttack: "Ataque personal contra un docente o persona",
  flagReason_guidelineBreach: "Incumple las normas de la comunidad",
  flagReason_spamOrOffTopic: "Spam o fuera de tema",
  flagReason_privacyConcern: "Comparte información privada o personal",
  queueHeading: "Reseñas reportadas",
  queueEmpty: "No hay reseñas reportadas ni ocultas en este momento.",
  hideReasonLabel: "Motivo para ocultar (visible para quien escribió la reseña)",
  hideReviewButton: "Ocultar reseña",
  dismissFlagsButton: "Descartar reportes",
  restoreReviewButton: "Restaurar reseña",
  displayNamePrivacyNote:
    "Solo se muestra tu nombre visible, nunca tu correo ni tu ID de estudiante.",
};

const FR: Partial<ReviewStrings> = {
  sectionHeading: "Avis sur le cours",
  sectionSubtitle:
    "Les avis proviennent des apprenants ayant terminé au moins {threshold}% du cours et portent sur le cours, pas sur la note de l'enseignant.",
  courseFocusReminder:
    "Concentrez-vous sur le contenu, les consignes et les activités du cours, pas sur des remarques personnelles visant l'enseignant.",
  reviewCountSingle: "{count} avis",
  reviewCountPlural: "{count} avis",
  noReviewsYet:
    "Aucun avis pour le moment. Les apprenants ayant terminé au moins {threshold}% du cours peuvent partager leur retour.",
  summaryHeading: "Retours des apprenants sur ce cours",
  summaryResponsesCount: "{count} réponses",
  question_instructionsClear: "Les consignes étaient-elles claires ?",
  question_projectsUseful: "Les projets et activités étaient-ils utiles ?",
  question_paceManageable: "Le rythme était-il gérable ?",
  question_recommendToFriend: "Recommanderiez-vous ce cours à un ami ?",
  scale_yes: "Oui",
  scale_partly: "En partie",
  scale_no: "Pas vraiment",
  commentLabel: "Commentaire facultatif sur le cours",
  submitReviewButton: "Publier l'avis",
  saveChangesButton: "Enregistrer",
  editReviewButton: "Modifier mon avis",
  cancelButton: "Annuler",
  savingLabel: "Enregistrement...",
  offlineNotice:
    "Vous êtes hors ligne. Connectez-vous à Internet pour publier, modifier, répondre ou signaler un avis.",
  thresholdNotMet:
    "Terminez au moins {required} éléments sur {total} ({threshold}%) pour laisser un avis — vous en avez terminé {completed} sur {total}.",
  universityOnlyBadge: "Uniquement dans cette université",
  hiddenByAdminBadge: "Masqué par un administrateur",
  hiddenReasonLabel: "Motif affiché pour vous :",
  teacherReplyHeading: "Réponse de l'enseignant",
  replyAsTeacherButton: "Répondre en tant qu'enseignant",
  editTeacherReplyButton: "Modifier la réponse",
  saveReplyButton: "Enregistrer la réponse",
  flagReviewButton: "Signaler l'avis",
  flaggedAlreadyLabel: "Signalé pour vérification",
  flagReason_personalAttack: "Attaque personnelle contre un enseignant ou une personne",
  flagReason_guidelineBreach: "Non-respect des règles de la communauté",
  flagReason_spamOrOffTopic: "Spam ou hors sujet",
  flagReason_privacyConcern: "Divulgue des informations personnelles",
  queueHeading: "Avis de cours signalés",
  queueEmpty: "Aucun avis signalé ou masqué pour le moment.",
  hideReviewButton: "Masquer l'avis",
  dismissFlagsButton: "Ignorer les signalements",
  restoreReviewButton: "Rétablir l'avis",
  displayNamePrivacyNote:
    "Seul votre nom d'affichage apparaît — jamais votre e-mail ni votre identifiant étudiant.",
};

const PT: Partial<ReviewStrings> = {
  sectionHeading: "Avaliações do curso",
  sectionSubtitle:
    "As avaliações vêm de estudantes que concluíram pelo menos {threshold}% do curso e focam no curso, não em dar nota ao professor.",
  question_instructionsClear: "As instruções ficaram claras?",
  question_projectsUseful: "Os projetos e atividades foram úteis?",
  question_paceManageable: "O ritmo foi administrável?",
  question_recommendToFriend: "Você recomendaria este curso a um amigo?",
  scale_yes: "Sim",
  scale_partly: "Em parte",
  scale_no: "Na verdade não",
  commentLabel: "Comentário opcional sobre o curso",
  submitReviewButton: "Publicar avaliação",
  saveChangesButton: "Salvar alterações",
  editReviewButton: "Editar minha avaliação",
  cancelButton: "Cancelar",
  offlineNotice:
    "Você está offline. Conecte-se à internet para publicar, editar, responder ou denunciar avaliações.",
  teacherReplyHeading: "Resposta do professor",
  flagReviewButton: "Denunciar avaliação",
  queueHeading: "Avaliações denunciadas",
  hideReviewButton: "Ocultar avaliação",
  dismissFlagsButton: "Dispensar denúncias",
  restoreReviewButton: "Restaurar avaliação",
  universityOnlyBadge: "Apenas nesta universidade",
};

const SW: Partial<ReviewStrings> = {
  sectionHeading: "Maoni ya kozi",
  sectionSubtitle:
    "Maoni yanatoka kwa wanafunzi waliomaliza angalau {threshold}% ya kozi na yanalenga kozi yenyewe, si kumpa mwalimu alama.",
  question_instructionsClear: "Je, maelekezo yalikuwa wazi?",
  question_projectsUseful: "Je, miradi na mazoezi yalikuwa na manufaa?",
  question_paceManageable: "Je, mwendo wa kozi ulikuwa unafaa?",
  question_recommendToFriend: "Je, ungemshauri rafiki achukue kozi hii?",
  scale_yes: "Ndiyo",
  scale_partly: "Kwa kiasi fulani",
  scale_no: "Si sana",
  commentLabel: "Maoni ya hiari kuhusu kozi",
  submitReviewButton: "Tuma maoni ya kozi",
  saveChangesButton: "Hifadhi mabadiliko",
  editReviewButton: "Hariri maoni yangu",
  cancelButton: "Ghairi",
  offlineNotice:
    "Uko nje ya mtandao. Unganisha na intaneti ili kutuma, kuhariri, kujibu au kuripoti maoni.",
  teacherReplyHeading: "Jibu la mwalimu",
  flagReviewButton: "Ripoti maoni",
  queueHeading: "Maoni yaliyoripotiwa",
  hideReviewButton: "Ficha maoni",
  dismissFlagsButton: "Ondoa ripoti",
  restoreReviewButton: "Rejesha maoni",
  universityOnlyBadge: "Ndani ya chuo hiki pekee",
};

const NY: Partial<ReviewStrings> = {
  sectionHeading: "Ndemanga za maphunziro",
  question_instructionsClear: "Kodi malangizo anali omveka bwino?",
  question_projectsUseful: "Kodi ntchito ndi zochita zinali zothandiza?",
  question_paceManageable: "Kodi liwiro la maphunziro linali loyenera?",
  question_recommendToFriend: "Kodi mungauze bwenzi lanu kuti lichite maphunzirowa?",
  scale_yes: "Inde",
  scale_partly: "Pang'ono",
  scale_no: "Ayi kwenikweni",
  commentLabel: "Ndemanga yanu ya maphunziro (ngati mukufuna)",
  submitReviewButton: "Tumizani ndemanga",
  saveChangesButton: "Sungani",
  editReviewButton: "Sinthani ndemanga yanga",
  cancelButton: "Bwezerani",
  offlineNotice:
    "Mulibe intaneti. Lumikizani intaneti kuti mutumize, musinthe, muyankhe kapena munene za ndemanga.",
  teacherReplyHeading: "Yankho la mphunzitsi",
  flagReviewButton: "Nenani za ndemangayi",
  hideReviewButton: "Bisani ndemanga",
  universityOnlyBadge: "Mkati mwa yunivesite ino yokha",
};

const BEM: Partial<ReviewStrings> = {
  sectionHeading: "Ifyo abasambi balandapo pa masambililo",
  question_instructionsClear: "Bushe ifyo balondolwele fyali ifyaumfwika?",
  question_projectsUseful: "Bushe imilimo ne fyakuicita fyalibombele?",
  question_paceManageable: "Bushe inshita ya masambililo yali iyalinga?",
  question_recommendToFriend: "Bushe wingeba umunobe ukusambililako?",
  scale_yes: "Ee",
  scale_partly: "Panono",
  scale_no: "Awe sana",
  commentLabel: "Ukulinganya kumbi pa masambililo (nga ulefwaya)",
  submitReviewButton: "Tuma ifyo ulandilepo",
  saveChangesButton: "Sunga",
  editReviewButton: "Alula ifyo nalandilepo",
  cancelButton: "Leka",
  offlineNotice:
    "Tamuli pa intaneti. Kumanisheni intaneti pa kuti mutume, mwalule, mwasuke nangu mulondolole ifyo balandilepo.",
  teacherReplyHeading: "Ukusuka kwa kwa kafundisha",
  flagReviewButton: "Landa pa fibi",
  hideReviewButton: "Fisa",
  universityOnlyBadge: "Mu yunivesite ino yeka",
};

const PACKS: Record<string, Partial<ReviewStrings>> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const SUPPORTED_REVIEW_UI_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
  { code: "sw", label: "Kiswahili" },
  { code: "ny", label: "Chichewa" },
  { code: "bem", label: "Ichibemba" },
] as const;

export function reviewQuestionKey(id: ReviewQuestionId): keyof ReviewStrings {
  return `question_${id}`;
}

export function reviewScaleKey(value: ReviewScaleValue): keyof ReviewStrings {
  return `scale_${value}`;
}

export function reviewFlagReasonKey(
  reason: ReviewFlagReason,
): keyof ReviewStrings {
  switch (reason) {
    case "personal-attack":
      return "flagReason_personalAttack";
    case "guideline-breach":
      return "flagReason_guidelineBreach";
    case "spam-or-off-topic":
      return "flagReason_spamOrOffTopic";
    case "privacy-concern":
      return "flagReason_privacyConcern";
  }
}

export function createReviewTranslator(languageTag?: string | null) {
  const normalized = languageTag ? normalizeLanguageTag(languageTag, "en") : "en";
  const primary = getPrimaryLanguageSubtag(normalized);
  const pack = PACKS[primary] ?? EN;

  function t(
    key: keyof ReviewStrings,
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
