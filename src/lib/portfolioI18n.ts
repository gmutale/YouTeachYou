import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export interface PortfolioStrings {
  pageHeading: string;
  pageSubtitle: string;
  languageLabel: string;
  signInPrompt: string;
  signInButton: string;
  displayNameLabel: string;
  displayNameHint: string;
  displayNameManagedNotice: string;
  bioLabel: string;
  bioPlaceholder: string;
  saveProfileButton: string;
  sharingHeading: string;
  statusPrivate: string;
  statusUniversityOnly: string;
  statusPublic: string;
  statusHiddenByUniversity: string;
  shareInUniversityLabel: string;
  shareInUniversityHint: string;
  publicLinkLabel: string;
  makePublicButton: string;
  turnOffPublicButton: string;
  copyLinkButton: string;
  copiedLinkNotice: string;
  newLinkButton: string;
  revokeLinkButton: string;
  studentPublicBlockedNotice: string;
  studentPublicAllowedNotice: string;
  searchIndexingLabel: string;
  searchIndexingOffHint: string;
  searchIndexingOnHint: string;
  studentNoSearchNotice: string;
  exportPdfAllButton: string;
  exportPdfPublicButton: string;
  saveOfflineButton: string;
  savedOfflineNotice: string;
  syncOfflineButton: string;
  unlockOfflineHint: string;
  unlockOfflinePinLabel: string;
  unlockAndSaveButton: string;
  openOfflinePageLink: string;
  addItemHeading: string;
  tabProject: string;
  tabSubmission: string;
  tabTeachBack: string;
  tabCertificate: string;
  itemTitleLabel: string;
  itemTitlePlaceholder: string;
  itemNoteLabel: string;
  itemNotePlaceholder: string;
  projectSummaryLabel: string;
  projectSummaryPlaceholder: string;
  projectLinkLabel: string;
  projectFileLabel: string;
  uploadFileButton: string;
  uploadingFile: string;
  removeFileButton: string;
  chooseSubmissionLabel: string;
  chooseTeachBackLabel: string;
  chooseCertificateLabel: string;
  noSubmissionsYet: string;
  noTeachBacksYet: string;
  noCertificatesYet: string;
  addItemButton: string;
  itemsHeading: string;
  emptyItemsNotice: string;
  publicItemCount: string;
  kindProject: string;
  kindSubmission: string;
  kindTeachBack: string;
  kindCertificate: string;
  itemShownBadge: string;
  itemPrivateBadge: string;
  showItemButton: string;
  hideItemButton: string;
  moveUpButton: string;
  moveDownButton: string;
  editItemButton: string;
  saveItemButton: string;
  cancelButton: string;
  removeItemButton: string;
  removeItemConfirm: string;
  certificateIdLabel: string;
  verifyCertificateLink: string;
  withdrawnCertificateBadge: string;
  completionDateLabel: string;
  teacherFeedbackExcludedNote: string;
  publicPageHeading: string;
  publicPageEmpty: string;
  publicPageUnavailable: string;
  publicPageUnavailableDetail: string;
  downloadPublicPdf: string;
  openAttachment: string;
  listenItem: string;
  universityPortfoliosHeading: string;
  universityPortfoliosEmpty: string;
  universityPortfoliosSubtitle: string;
  savedPortfolioOfflineHeading: string;
  savedPortfolioOfflineEmpty: string;
  viewPublicPageLink: string;
}

const EN: PortfolioStrings = {
  pageHeading: "My portfolio",
  pageSubtitle:
    "Collect projects, hand-ins, teach-backs, and certificates you are proud of. Everything starts private — you choose what to show.",
  languageLabel: "Language",
  signInPrompt: "Sign in to build and manage your learner portfolio.",
  signInButton: "Sign in",
  displayNameLabel: "Display name shown on portfolio",
  displayNameHint:
    "Only this display name is shown. Never your student ID, PIN, email, age, or school class.",
  displayNameManagedNotice:
    "Your university sets your display name for student accounts.",
  bioLabel: "Short introduction (optional)",
  bioPlaceholder:
    "What you enjoy building, studying, or teaching (keep personal details private).",
  saveProfileButton: "Save profile",
  sharingHeading: "Privacy & sharing",
  statusPrivate: "Private (only you)",
  statusUniversityOnly: "Shared inside your university",
  statusPublic: "Public link active",
  statusHiddenByUniversity: "Public link paused by your university",
  shareInUniversityLabel: "Show my portfolio inside my university",
  shareInUniversityHint:
    "Lets signed-in members and teachers of your university view the items you chose to show.",
  publicLinkLabel: "Shareable public link",
  makePublicButton: "Turn on public link",
  turnOffPublicButton: "Turn off public link",
  copyLinkButton: "Copy link",
  copiedLinkNotice: "Portfolio link copied.",
  newLinkButton: "Make a new link",
  revokeLinkButton: "Turn off & revoke link",
  studentPublicBlockedNotice:
    "Your university has not turned on public portfolios for student accounts yet. You can still build your portfolio, save a PDF, and share it inside your university.",
  studentPublicAllowedNotice:
    "Your university allows public portfolios for student accounts. If your university turns this off later, your public link will be hidden immediately.",
  searchIndexingLabel: "Allow search engines to list my public portfolio",
  searchIndexingOffHint:
    "Off by default — only people with your unguessable link can find it.",
  searchIndexingOnHint: "Search engines may index your public portfolio page.",
  studentNoSearchNotice:
    "Public portfolios for university-made student accounts are never listed in search engines.",
  exportPdfAllButton: "Save full portfolio as PDF",
  exportPdfPublicButton: "Save public items as PDF",
  saveOfflineButton: "Save for offline viewing",
  savedOfflineNotice: "Portfolio saved encrypted on this device for offline viewing.",
  syncOfflineButton: "Refresh offline copy",
  unlockOfflineHint:
    "Unlock your separate device offline PIN to save an encrypted offline copy on this device.",
  unlockOfflinePinLabel: "Device offline PIN",
  unlockAndSaveButton: "Unlock & save offline",
  openOfflinePageLink: "Open offline library",
  addItemHeading: "Add to portfolio",
  tabProject: "Project",
  tabSubmission: "Hand-in",
  tabTeachBack: "Teach-back",
  tabCertificate: "Certificate",
  itemTitleLabel: "Short title",
  itemTitlePlaceholder: "Name this piece of work",
  itemNoteLabel: "Your note (optional)",
  itemNotePlaceholder:
    "Explain what you made, what you learned, or what you would improve next.",
  projectSummaryLabel: "What you built (optional)",
  projectSummaryPlaceholder:
    "Describe your project, process, or outcome in plain words.",
  projectLinkLabel: "Project link (optional, https://...)",
  projectFileLabel: "Attach a file or photo (optional)",
  uploadFileButton: "Upload file",
  uploadingFile: "Uploading…",
  removeFileButton: "Remove file",
  chooseSubmissionLabel: "Choose one of your hand-ins",
  chooseTeachBackLabel: "Choose one of your teach-backs",
  chooseCertificateLabel: "Choose one of your certificates",
  noSubmissionsYet: "You do not have any course hand-ins yet.",
  noTeachBacksYet: "You do not have any teach-backs yet.",
  noCertificatesYet: "You do not have any certificates yet.",
  addItemButton: "Add as private item",
  itemsHeading: "Portfolio items",
  emptyItemsNotice:
    "Your portfolio is empty. Add a project, hand-in, teach-back, or certificate above.",
  publicItemCount: "{publicCount} of {totalCount} items chosen to show",
  kindProject: "Project",
  kindSubmission: "Hand-in",
  kindTeachBack: "Teach-back",
  kindCertificate: "Certificate",
  itemShownBadge: "Shown when shared",
  itemPrivateBadge: "Private",
  showItemButton: "Make public",
  hideItemButton: "Make private",
  moveUpButton: "Move up",
  moveDownButton: "Move down",
  editItemButton: "Edit",
  saveItemButton: "Save changes",
  cancelButton: "Cancel",
  removeItemButton: "Remove",
  removeItemConfirm: "Remove this item from your portfolio?",
  certificateIdLabel: "Certificate ID",
  verifyCertificateLink: "Verify certificate ID",
  withdrawnCertificateBadge: "Withdrawn",
  completionDateLabel: "Completed",
  teacherFeedbackExcludedNote:
    "Teacher feedback and grades are never shown automatically — only what you write in your own note.",
  publicPageHeading: "Learner portfolio",
  publicPageEmpty: "No public items are listed on this portfolio yet.",
  publicPageUnavailable: "Portfolio unavailable",
  publicPageUnavailableDetail:
    "This portfolio link is turned off, revoked, or no longer public.",
  downloadPublicPdf: "Save as PDF",
  openAttachment: "Open attached file",
  listenItem: "Listen",
  universityPortfoliosHeading: "Shared learner portfolios",
  universityPortfoliosEmpty:
    "No learners have shared a portfolio inside this university yet.",
  universityPortfoliosSubtitle:
    "Portfolios learners chose to share inside this university. Display names and selected items only.",
  savedPortfolioOfflineHeading: "My Saved Portfolio",
  savedPortfolioOfflineEmpty:
    "No portfolio saved offline yet. Open Portfolio while online to save an encrypted copy.",
  viewPublicPageLink: "Open public page",
};

const ES: Partial<PortfolioStrings> = {
  pageHeading: "Mi portafolio",
  pageSubtitle:
    "Reúne proyectos, entregas, lecciones teach-back y certificados de los que te sientas orgulloso. Todo empieza privado: tú eliges qué mostrar.",
  languageLabel: "Idioma",
  displayNameLabel: "Nombre visible en el portafolio",
  displayNameHint:
    "Solo se muestra este nombre visible. Nunca tu ID de estudiante, PIN, correo, edad ni clase.",
  displayNameManagedNotice:
    "Tu universidad define tu nombre visible para cuentas de estudiante.",
  bioLabel: "Breve presentación (opcional)",
  saveProfileButton: "Guardar perfil",
  sharingHeading: "Privacidad y uso compartido",
  statusPrivate: "Privado (solo tú)",
  statusUniversityOnly: "Compartido dentro de tu universidad",
  statusPublic: "Enlace público activo",
  shareInUniversityLabel: "Mostrar mi portafolio dentro de mi universidad",
  makePublicButton: "Activar enlace público",
  turnOffPublicButton: "Desactivar enlace público",
  copyLinkButton: "Copiar enlace",
  copiedLinkNotice: "Enlace del portafolio copiado.",
  newLinkButton: "Crear un enlace nuevo",
  revokeLinkButton: "Desactivar y revocar enlace",
  searchIndexingLabel: "Permitir que los buscadores listen mi portafolio público",
  studentNoSearchNotice:
    "Los portafolios públicos de cuentas de estudiante creadas por una universidad nunca aparecen en buscadores.",
  exportPdfAllButton: "Guardar portafolio completo en PDF",
  exportPdfPublicButton: "Guardar elementos públicos en PDF",
  saveOfflineButton: "Guardar para ver sin conexión",
  savedOfflineNotice: "Portafolio guardado cifrado en este dispositivo.",
  addItemHeading: "Añadir al portafolio",
  tabProject: "Proyecto",
  tabSubmission: "Entrega",
  tabTeachBack: "Teach-back",
  tabCertificate: "Certificado",
  itemTitleLabel: "Título corto",
  itemNoteLabel: "Tu nota (opcional)",
  addItemButton: "Añadir como privado",
  itemsHeading: "Elementos del portafolio",
  kindProject: "Proyecto",
  kindSubmission: "Entrega",
  kindTeachBack: "Teach-back",
  kindCertificate: "Certificado",
  itemShownBadge: "Visible al compartir",
  itemPrivateBadge: "Privado",
  showItemButton: "Hacer público",
  hideItemButton: "Hacer privado",
  moveUpButton: "Subir",
  moveDownButton: "Bajar",
  editItemButton: "Editar",
  saveItemButton: "Guardar cambios",
  cancelButton: "Cancelar",
  removeItemButton: "Quitar",
  certificateIdLabel: "ID del certificado",
  verifyCertificateLink: "Verificar ID del certificado",
  publicPageHeading: "Portafolio del estudiante",
  downloadPublicPdf: "Guardar en PDF",
  universityPortfoliosHeading: "Portafolios compartidos",
  savedPortfolioOfflineHeading: "Mi portafolio guardado",
};

const FR: Partial<PortfolioStrings> = {
  pageHeading: "Mon portfolio",
  pageSubtitle:
    "Rassemblez vos projets, travaux rendus, leçons teach-back et certificats. Tout commence en privé : vous choisissez quoi montrer.",
  languageLabel: "Langue",
  displayNameLabel: "Nom affiché sur le portfolio",
  displayNameHint:
    "Seul ce nom affiché est visible. Jamais votre identifiant étudiant, code PIN, e-mail, âge ou classe.",
  saveProfileButton: "Enregistrer le profil",
  sharingHeading: "Confidentialité et partage",
  statusPrivate: "Privé (vous uniquement)",
  statusUniversityOnly: "Partagé dans votre université",
  statusPublic: "Lien public actif",
  shareInUniversityLabel: "Afficher mon portfolio dans mon université",
  makePublicButton: "Activer le lien public",
  turnOffPublicButton: "Désactiver le lien public",
  copyLinkButton: "Copier le lien",
  copiedLinkNotice: "Lien du portfolio copié.",
  newLinkButton: "Créer un nouveau lien",
  revokeLinkButton: "Désactiver et révoquer le lien",
  searchIndexingLabel: "Autoriser les moteurs de recherche à indexer mon portfolio public",
  exportPdfAllButton: "Enregistrer tout le portfolio en PDF",
  exportPdfPublicButton: "Enregistrer les éléments publics en PDF",
  saveOfflineButton: "Enregistrer hors ligne",
  addItemHeading: "Ajouter au portfolio",
  tabProject: "Projet",
  tabSubmission: "Travail rendu",
  tabTeachBack: "Teach-back",
  tabCertificate: "Certificat",
  itemTitleLabel: "Titre court",
  itemNoteLabel: "Votre note (optionnel)",
  addItemButton: "Ajouter en privé",
  itemsHeading: "Éléments du portfolio",
  kindProject: "Projet",
  kindSubmission: "Travail rendu",
  kindTeachBack: "Teach-back",
  kindCertificate: "Certificat",
  itemShownBadge: "Affiché si partagé",
  itemPrivateBadge: "Privé",
  showItemButton: "Rendre public",
  hideItemButton: "Rendre privé",
  moveUpButton: "Monter",
  moveDownButton: "Descendre",
  editItemButton: "Modifier",
  saveItemButton: "Enregistrer",
  cancelButton: "Annuler",
  removeItemButton: "Retirer",
  certificateIdLabel: "ID du certificat",
  verifyCertificateLink: "Vérifier l'ID du certificat",
  publicPageHeading: "Portfolio de l'apprenant",
  downloadPublicPdf: "Enregistrer en PDF",
  universityPortfoliosHeading: "Portfolios partagés",
  savedPortfolioOfflineHeading: "Mon portfolio enregistré",
};

const PT: Partial<PortfolioStrings> = {
  pageHeading: "Meu portfólio",
  pageSubtitle:
    "Reúna projetos, entregas, lições teach-back e certificados. Tudo começa privado — você escolhe o que mostrar.",
  languageLabel: "Idioma",
  displayNameLabel: "Nome de exibição no portfólio",
  saveProfileButton: "Salvar perfil",
  sharingHeading: "Privacidade e compartilhamento",
  statusPrivate: "Privado (somente você)",
  statusUniversityOnly: "Compartilhado na sua universidade",
  statusPublic: "Link público ativo",
  makePublicButton: "Ativar link público",
  turnOffPublicButton: "Desativar link público",
  copyLinkButton: "Copiar link",
  newLinkButton: "Gerar novo link",
  exportPdfAllButton: "Salvar portfólio completo em PDF",
  saveOfflineButton: "Salvar para ver offline",
  tabProject: "Projeto",
  tabSubmission: "Entrega",
  tabTeachBack: "Teach-back",
  tabCertificate: "Certificado",
  kindProject: "Projeto",
  kindSubmission: "Entrega",
  kindTeachBack: "Teach-back",
  kindCertificate: "Certificado",
  itemPrivateBadge: "Privado",
  showItemButton: "Tornar público",
  hideItemButton: "Tornar privado",
  moveUpButton: "Subir",
  moveDownButton: "Descer",
  verifyCertificateLink: "Verificar ID do certificado",
  downloadPublicPdf: "Salvar em PDF",
  savedPortfolioOfflineHeading: "Meu portfólio salvo",
};

const SW: Partial<PortfolioStrings> = {
  pageHeading: "Kazi zangu (Portifolio)",
  pageSubtitle:
    "Kusanya miradi, kazi ulizowasilisha, masomo ya kufundishana na vyeti. Kila kitu huanza kikiwa cha faragha — unachagua cha kuonyesha.",
  languageLabel: "Lugha",
  displayNameLabel: "Jina linaloonekana",
  saveProfileButton: "Hifadhi wasifu",
  sharingHeading: "Faragha na kushiriki",
  statusPrivate: "Faragha (wewe pekee)",
  statusUniversityOnly: "Imeshirikiwa ndani ya chuo chako",
  statusPublic: "Kiungo cha umma kimewashwa",
  makePublicButton: "Washa kiungo cha umma",
  turnOffPublicButton: "Zima kiungo cha umma",
  copyLinkButton: "Nakili kiungo",
  newLinkButton: "Tengeneza kiungo kipya",
  exportPdfAllButton: "Hifadhi kama PDF",
  saveOfflineButton: "Hifadhi kwa matumizi nje ya mtandao",
  tabProject: "Mradi",
  tabSubmission: "Kazi iliyowasilishwa",
  tabTeachBack: "Kufundishana",
  tabCertificate: "Cheti",
  itemPrivateBadge: "Faragha",
  showItemButton: "Fanya kuwa ya umma",
  hideItemButton: "Ficha",
  moveUpButton: "Sogeza juu",
  moveDownButton: "Sogeza chini",
  verifyCertificateLink: "Hakiki namba ya cheti",
  downloadPublicPdf: "Hifadhi kama PDF",
  savedPortfolioOfflineHeading: "Kazi zangu zilizohifadhiwa",
};

const NY: Partial<PortfolioStrings> = {
  pageHeading: "Zochita zanga",
  languageLabel: "Chilankhulo",
  displayNameLabel: "Dzina loonekera",
  saveProfileButton: "Sungani",
  statusPrivate: "Chinsinsi (inu nokha)",
  statusPublic: "Ulalo wapoyera ukugwira ntchito",
  copyLinkButton: "Koperani ulalo",
  exportPdfAllButton: "Sungani ngati PDF",
  saveOfflineButton: "Sungani opanda intaneti",
  tabProject: "Ntchito",
  tabCertificate: "Satifiketi",
  itemPrivateBadge: "Chinsinsi",
  showItemButton: "Onetsani poyera",
  hideItemButton: "Bisani",
  verifyCertificateLink: "Tsimikizirani ID ya satifiketi",
};

const BEM: Partial<PortfolioStrings> = {
  pageHeading: "Ifyo napanga",
  languageLabel: "Ululimi",
  displayNameLabel: "Ishina lyakumoneka",
  saveProfileButton: "Sunga",
  statusPrivate: "Ca nkama (iwe weka)",
  statusPublic: "Umukuba wakumoneka ulebomba",
  copyLinkButton: "Kopa umukuba",
  exportPdfAllButton: "Sunga nga PDF",
  saveOfflineButton: "Sunga ukwabula intaneti",
  tabProject: "Umulimo",
  tabCertificate: "Satifiketi",
  itemPrivateBadge: "Ca nkama",
  showItemButton: "Langa ku bantu",
  hideItemButton: "Fisa",
  verifyCertificateLink: "Shininkisha ID ya satifiketi",
};

const PACKS: Record<string, Partial<PortfolioStrings>> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const SUPPORTED_PORTFOLIO_UI_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
  { code: "sw", label: "Kiswahili" },
  { code: "ny", label: "Chichewa" },
  { code: "bem", label: "Ichibemba" },
] as const;

export function createPortfolioTranslator(languageTag?: string | null) {
  const normalized = languageTag ? normalizeLanguageTag(languageTag, "en") : "en";
  const primary = getPrimaryLanguageSubtag(normalized);
  const pack = PACKS[primary] ?? EN;

  function t(
    key: keyof PortfolioStrings,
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
