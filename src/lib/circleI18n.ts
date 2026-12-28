import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export interface CircleStrings {
  studyCircles: string;
  studyCircle: string;
  circleSubtitle: string;
  startCircle: string;
  createCircle: string;
  creating: string;
  circleName: string;
  circleNamePlaceholder: string;
  circleDescription: string;
  circleDescriptionPlaceholder: string;
  whoCanJoin: string;
  openJoin: string;
  inviteOnlyJoin: string;
  openBadge: string;
  inviteOnlyBadge: string;
  allowProgressOption: string;
  joinCircle: string;
  joining: string;
  leaveCircle: string;
  leaveConfirm: string;
  openCircle: string;
  enterInviteCode: string;
  inviteCodePlaceholder: string;
  inviteCodeLabel: string;
  regenerateCode: string;
  inviteClassmate: string;
  inviteClassmatePlaceholder: string;
  sendInvite: string;
  membersHeading: string;
  memberCount: string;
  fullBadge: string;
  creatorBadge: string;
  youBadge: string;
  memberBadge: string;
  invitedBadge: string;
  removedNotice: string;
  noCirclesYet: string;
  noMembersYet: string;
  backToCourse: string;
  backToOffline: string;
  nextMeetupHeading: string;
  noMeetupYet: string;
  setMeetup: string;
  editMeetup: string;
  clearMeetup: string;
  meetupDate: string;
  meetupTime: string;
  meetupMode: string;
  inPerson: string;
  online: string;
  meetupNoteLabel: string;
  meetupNotePlaceholder: string;
  saveMeetup: string;
  yourTimeZone: string;
  updatedBy: string;
  reminderHeading: string;
  reminderStartingNow: string;
  reminderStartsIn: string;
  dismiss: string;
  progressHeading: string;
  progressOffDefault: string;
  progressBothAgreed: string;
  progressWaitingCircle: string;
  progressWaitingMember: string;
  progressNeitherAgreed: string;
  turnOnCircleProgress: string;
  turnOffCircleProgress: string;
  shareMyProgress: string;
  stopSharingMyProgress: string;
  itemsComplete: string;
  progressPrivateNote: string;
  checkInsHeading: string;
  postMessage: string;
  sendNudge: string;
  sending: string;
  messageTab: string;
  nudgeTab: string;
  messageLabel: string;
  messagePlaceholder: string;
  nudgeLabel: string;
  nudgePlaceholder: string;
  nudgeStarter1: string;
  nudgeStarter2: string;
  nudgeStarter3: string;
  nudgeBadge: string;
  teacherBadge: string;
  heldForReview: string;
  hiddenBadge: string;
  noPostsYet: string;
  reportPost: string;
  reportPrompt: string;
  reportSent: string;
  approvePost: string;
  hidePost: string;
  restorePost: string;
  removePost: string;
  removePostConfirm: string;
  removeMember: string;
  removeMemberConfirm: string;
  pauseLearner: string;
  resumeLearner: string;
  reportsHeading: string;
  pausedNotice: string;
  childSafeguardsNotice: string;
  saveOffline: string;
  savedOffline: string;
  offlineModeBanner: string;
  offlineQueueHeading: string;
  queuedOfflineBadge: string;
  syncNow: string;
  syncing: string;
  syncedNotice: string;
  queuedOfflineNotice: string;
  unlockOfflinePinNotice: string;
  languageLabel: string;
  listen: string;
  oversightHeading: string;
  oversightSummary: string;
  oversightEmpty: string;
  heldCount: string;
  reportedCount: string;
  sizeCapInfo: string;
  savedCirclesHeading: string;
  cancel: string;
}

const EN: CircleStrings = {
  studyCircles: "Study circles",
  studyCircle: "Study circle",
  circleSubtitle:
    "Team up with classmates on this course, set meetups, and keep each other going.",
  startCircle: "Start a study circle",
  createCircle: "Create study circle",
  creating: "Creating...",
  circleName: "Circle name",
  circleNamePlaceholder: "e.g. Tuesday Evening Study Group",
  circleDescription: "Short note (optional)",
  circleDescriptionPlaceholder:
    "e.g. Working through one lesson a week together",
  whoCanJoin: "Who can join",
  openJoin: "Open — any learner enrolled in this course can join",
  inviteOnlyJoin: "Invite-only — classmates join by invite or circle code",
  openBadge: "Open",
  inviteOnlyBadge: "Invite-only",
  allowProgressOption:
    "Allow members to opt into sharing their course progress with this circle",
  joinCircle: "Join circle",
  joining: "Joining...",
  leaveCircle: "Leave circle",
  leaveConfirm:
    "Leave this study circle? Your course enrolment and progress will stay intact.",
  openCircle: "Open circle",
  enterInviteCode: "Circle invite code",
  inviteCodePlaceholder: "e.g. CIRC-1A2B-3C4D",
  inviteCodeLabel: "Invite code (share with enrolled classmates)",
  regenerateCode: "New code",
  inviteClassmate: "Invite an enrolled classmate (email or student ID)",
  inviteClassmatePlaceholder: "classmate@example.org or STU-1042",
  sendInvite: "Send invite",
  membersHeading: "Members",
  memberCount: "{count} of {max} members",
  fullBadge: "Full",
  creatorBadge: "Starter",
  youBadge: "You",
  memberBadge: "Joined",
  invitedBadge: "Invited",
  removedNotice:
    "A teacher or university admin removed you from this study circle.",
  noCirclesYet:
    "No study circles on this course yet. Start one to study with classmates.",
  noMembersYet: "No members in this circle yet.",
  backToCourse: "Back to course",
  backToOffline: "Back to offline library",
  nextMeetupHeading: "Next meetup",
  noMeetupYet: "No meetup planned yet. Any member can set the next one.",
  setMeetup: "Set next meetup",
  editMeetup: "Change meetup",
  clearMeetup: "Clear meetup",
  meetupDate: "Date",
  meetupTime: "Time (in your local time zone)",
  meetupMode: "How you will meet",
  inPerson: "In person",
  online: "Online",
  meetupNoteLabel: "Place or link note (optional)",
  meetupNotePlaceholder:
    "e.g. Community library table 2, or our video call room",
  saveMeetup: "Save meetup",
  yourTimeZone: "Shown in your time zone: {tz}",
  updatedBy: "Set by {name}",
  reminderHeading: "Quiet meetup reminder",
  reminderStartingNow: "Starting now",
  reminderStartsIn: "Starts in {minutes} min",
  dismiss: "Dismiss",
  progressHeading: "Course progress sharing",
  progressOffDefault:
    "Progress stays private by default. Both the circle and each member must turn it on, and either side can turn it off at any time.",
  progressBothAgreed:
    "Both you and the circle agreed — circle members can see your progress on this course.",
  progressWaitingCircle:
    "You turned on your sharing, waiting for the circle to turn on progress sharing.",
  progressWaitingMember:
    "Circle progress sharing is on. Your progress stays private until you turn yours on.",
  progressNeitherAgreed:
    "Progress sharing is off for this circle and your progress is private.",
  turnOnCircleProgress: "Turn on circle progress sharing",
  turnOffCircleProgress: "Turn off circle progress sharing",
  shareMyProgress: "Share my course progress with this circle",
  stopSharingMyProgress: "Stop sharing my progress",
  itemsComplete: "{done} of {total} items complete",
  progressPrivateNote:
    "Never shown outside this circle.",
  checkInsHeading: "Check-ins & nudges",
  postMessage: "Post check-in",
  sendNudge: "Send gentle nudge",
  sending: "Sending...",
  messageTab: "Check-in message",
  nudgeTab: "Gentle nudge",
  messageLabel: "Short message to the circle (display name only shown)",
  messagePlaceholder: "Share what you finished, or a question for the group...",
  nudgeLabel: "Gentle nudge (rate-limited so nobody feels nagged)",
  nudgePlaceholder: "e.g. Who's finished lesson 3?",
  nudgeStarter1: "Who's finished lesson 3?",
  nudgeStarter2: "Anyone up for a 20-minute study block today?",
  nudgeStarter3: "Want to compare notes before our next meetup?",
  nudgeBadge: "Nudge",
  teacherBadge: "Teacher",
  heldForReview: "Held for teacher review",
  hiddenBadge: "Hidden",
  noPostsYet:
    "No check-ins yet. Say hello or post a gentle nudge to get started.",
  reportPost: "Report",
  reportPrompt:
    "Why are you reporting this post? (Sent to teachers and university admins)",
  reportSent: "Post reported to teachers and university admins.",
  approvePost: "Approve",
  hidePost: "Hide",
  restorePost: "Restore",
  removePost: "Remove",
  removePostConfirm: "Remove this post permanently?",
  removeMember: "Remove member",
  removeMemberConfirm: "Remove {name} from this study circle?",
  pauseLearner: "Pause learner",
  resumeLearner: "Resume learner",
  reportsHeading: "Reports ({count} — visible to teachers & admins only):",
  pausedNotice: "Your posting is currently paused in this university.",
  childSafeguardsNotice:
    "Class safeguards active: display names only, same-university circles, no private 1-to-1 messages, and teacher oversight.",
  saveOffline: "Save circle offline",
  savedOffline: "Saved encrypted for offline reading",
  offlineModeBanner:
    "Offline reading copy — new check-ins queue encrypted on this device and send when you are back online.",
  offlineQueueHeading: "Queued offline",
  queuedOfflineBadge: "Waiting to send",
  syncNow: "Sync now",
  syncing: "Syncing...",
  syncedNotice: "Synced {count} queued item(s).",
  queuedOfflineNotice:
    "Saved encrypted offline — it will post to your circle when a connection returns.",
  unlockOfflinePinNotice:
    "Unlock your separate device offline PIN in /offline to save circles or queue posts offline.",
  languageLabel: "Language",
  listen: "Listen",
  oversightHeading: "Study circles oversight",
  oversightSummary: "{count} study circle(s) across this university",
  oversightEmpty: "No learners have started a study circle in this university yet.",
  heldCount: "{count} held",
  reportedCount: "{count} reported",
  sizeCapInfo: "Up to {max} learners per circle",
  savedCirclesHeading: "Saved study circles",
  cancel: "Cancel",
};

const ES: Partial<CircleStrings> = {
  studyCircles: "Círculos de estudio",
  studyCircle: "Círculo de estudio",
  circleSubtitle:
    "Forma equipo con compañeros del curso, organiza reuniones y mantén el ritmo.",
  startCircle: "Crear un círculo de estudio",
  createCircle: "Crear círculo",
  creating: "Creando...",
  circleName: "Nombre del círculo",
  circleNamePlaceholder: "p. ej. Grupo de estudio del martes",
  circleDescription: "Nota breve (opcional)",
  whoCanJoin: "Quién puede unirse",
  openJoin: "Abierto — cualquier estudiante inscrito en este curso puede unirse",
  inviteOnlyJoin: "Solo con invitación — por invitación o código del círculo",
  openBadge: "Abierto",
  inviteOnlyBadge: "Solo invitación",
  joinCircle: "Unirse al círculo",
  joining: "Uniéndose...",
  leaveCircle: "Salir del círculo",
  leaveConfirm:
    "¿Salir de este círculo de estudio? Tu inscripción y progreso del curso se conservarán.",
  openCircle: "Abrir círculo",
  enterInviteCode: "Código de invitación del círculo",
  inviteCodeLabel: "Código de invitación (comparte con compañeros inscritos)",
  regenerateCode: "Nuevo código",
  inviteClassmate: "Invitar a un compañero inscrito (correo o ID de estudiante)",
  sendInvite: "Enviar invitación",
  membersHeading: "Miembros",
  memberCount: "{count} de {max} miembros",
  fullBadge: "Completo",
  creatorBadge: "Creador",
  youBadge: "Tú",
  memberBadge: "Miembro",
  invitedBadge: "Invitado",
  noCirclesYet:
    "Todavía no hay círculos de estudio en este curso. Crea uno para estudiar en grupo.",
  backToCourse: "Volver al curso",
  backToOffline: "Volver a la biblioteca sin conexión",
  nextMeetupHeading: "Próxima reunión",
  noMeetupYet: "Aún no hay reunión programada. Cualquier miembro puede fijarla.",
  setMeetup: "Programar reunión",
  editMeetup: "Cambiar reunión",
  clearMeetup: "Quitar reunión",
  meetupDate: "Fecha",
  meetupTime: "Hora (en tu zona horaria)",
  meetupMode: "Cómo se reunirán",
  inPerson: "En persona",
  online: "En línea",
  meetupNoteLabel: "Lugar o nota de enlace (opcional)",
  saveMeetup: "Guardar reunión",
  yourTimeZone: "Mostrado en tu zona horaria: {tz}",
  updatedBy: "Fijado por {name}",
  reminderHeading: "Recordatorio de reunión",
  reminderStartingNow: "Comienza ahora",
  reminderStartsIn: "Comienza en {minutes} min",
  dismiss: "Cerrar",
  progressHeading: "Compartir progreso del curso",
  turnOnCircleProgress: "Activar progreso en el círculo",
  turnOffCircleProgress: "Desactivar progreso en el círculo",
  shareMyProgress: "Compartir mi progreso con este círculo",
  stopSharingMyProgress: "Dejar de compartir mi progreso",
  itemsComplete: "{done} de {total} completados",
  checkInsHeading: "Mensajes y avisos",
  postMessage: "Publicar mensaje",
  sendNudge: "Enviar aviso suave",
  sending: "Enviando...",
  messageTab: "Mensaje",
  nudgeTab: "Aviso suave",
  nudgeStarter1: "¿Quién terminó la lección 3?",
  nudgeStarter2: "¿Alguien para estudiar 20 minutos hoy?",
  nudgeStarter3: "¿Comparamos notas antes de la próxima reunión?",
  nudgeBadge: "Aviso",
  teacherBadge: "Docente",
  heldForReview: "En espera de revisión docente",
  hiddenBadge: "Oculto",
  reportPost: "Reportar",
  approvePost: "Aprobar",
  hidePost: "Ocultar",
  restorePost: "Restaurar",
  removePost: "Eliminar",
  removeMember: "Quitar miembro",
  saveOffline: "Guardar sin conexión",
  savedOffline: "Guardado cifrado para lectura sin conexión",
  syncNow: "Sincronizar ahora",
  languageLabel: "Idioma",
  listen: "Escuchar",
  oversightHeading: "Supervisión de círculos de estudio",
  savedCirclesHeading: "Círculos guardados sin conexión",
  cancel: "Cancelar",
};

const FR: Partial<CircleStrings> = {
  studyCircles: "Cercles d'étude",
  studyCircle: "Cercle d'étude",
  circleSubtitle:
    "Étudiez ensemble dans ce cours, planifiez vos rencontres et encouragez-vous.",
  startCircle: "Créer un cercle d'étude",
  createCircle: "Créer le cercle",
  creating: "Création...",
  circleName: "Nom du cercle",
  circleDescription: "Courte note (facultatif)",
  whoCanJoin: "Qui peut rejoindre",
  openJoin: "Ouvert — tout apprenant inscrit à ce cours peut rejoindre",
  inviteOnlyJoin: "Sur invitation — par invitation ou code du cercle",
  openBadge: "Ouvert",
  inviteOnlyBadge: "Sur invitation",
  joinCircle: "Rejoindre le cercle",
  joining: "Inscription...",
  leaveCircle: "Quitter le cercle",
  openCircle: "Ouvrir le cercle",
  membersHeading: "Membres",
  memberCount: "{count} sur {max} membres",
  fullBadge: "Complet",
  youBadge: "Vous",
  memberBadge: "Membre",
  invitedBadge: "Invité",
  backToCourse: "Retour au cours",
  backToOffline: "Retour à la bibliothèque hors ligne",
  nextMeetupHeading: "Prochaine rencontre",
  noMeetupYet: "Aucune rencontre prévue. Tout membre peut en fixer une.",
  setMeetup: "Fixer la rencontre",
  editMeetup: "Modifier la rencontre",
  clearMeetup: "Effacer la rencontre",
  meetupDate: "Date",
  meetupTime: "Heure (dans votre fuseau horaire)",
  meetupMode: "Format de la rencontre",
  inPerson: "En personne",
  online: "En ligne",
  meetupNoteLabel: "Lieu ou note de lien (facultatif)",
  saveMeetup: "Enregistrer",
  yourTimeZone: "Affiché dans votre fuseau horaire : {tz}",
  reminderHeading: "Rappel de rencontre",
  reminderStartingNow: "Commence maintenant",
  reminderStartsIn: "Commence dans {minutes} min",
  dismiss: "Fermer",
  progressHeading: "Partage de progression",
  turnOnCircleProgress: "Activer le partage dans le cercle",
  turnOffCircleProgress: "Désactiver le partage dans le cercle",
  shareMyProgress: "Partager ma progression avec ce cercle",
  stopSharingMyProgress: "Arrêter de partager ma progression",
  itemsComplete: "{done} sur {total} terminés",
  checkInsHeading: "Messages et encouragements",
  postMessage: "Publier le message",
  sendNudge: "Envoyer un petit rappel",
  messageTab: "Message",
  nudgeTab: "Petit rappel",
  nudgeStarter1: "Qui a terminé la leçon 3 ?",
  nudgeBadge: "Rappel",
  teacherBadge: "Enseignant",
  heldForReview: "En attente de validation",
  reportPost: "Signaler",
  approvePost: "Approuver",
  hidePost: "Masquer",
  restorePost: "Rétablir",
  removePost: "Supprimer",
  removeMember: "Retirer le membre",
  saveOffline: "Enregistrer hors ligne",
  savedOffline: "Enregistré chiffré hors ligne",
  syncNow: "Synchroniser",
  languageLabel: "Langue",
  listen: "Écouter",
  oversightHeading: "Suivi des cercles d'étude",
  savedCirclesHeading: "Cercles enregistrés hors ligne",
  cancel: "Annuler",
};

const PT: Partial<CircleStrings> = {
  studyCircles: "Círculos de estudo",
  studyCircle: "Círculo de estudo",
  startCircle: "Criar círculo de estudo",
  createCircle: "Criar círculo",
  openBadge: "Aberto",
  inviteOnlyBadge: "Só por convite",
  joinCircle: "Entrar no círculo",
  leaveCircle: "Sair do círculo",
  openCircle: "Abrir círculo",
  membersHeading: "Membros",
  memberCount: "{count} de {max} membros",
  nextMeetupHeading: "Próximo encontro",
  inPerson: "Presencial",
  online: "Online",
  saveMeetup: "Salvar encontro",
  yourTimeZone: "Mostrado no seu fuso horário: {tz}",
  reminderHeading: "Lembrete de encontro",
  progressHeading: "Partilha de progresso",
  shareMyProgress: "Partilhar meu progresso com este círculo",
  stopSharingMyProgress: "Parar de partilhar progresso",
  itemsComplete: "{done} de {total} concluídos",
  checkInsHeading: "Mensagens e incentivos",
  postMessage: "Publicar mensagem",
  sendNudge: "Enviar incentivo",
  reportPost: "Denunciar",
  removePost: "Remover",
  removeMember: "Remover membro",
  saveOffline: "Guardar offline",
  syncNow: "Sincronizar agora",
  languageLabel: "Idioma",
  listen: "Ouvir",
  cancel: "Cancelar",
};

const SW: Partial<CircleStrings> = {
  studyCircles: "Vikundi vya masomo",
  studyCircle: "Kikundi cha masomo",
  startCircle: "Anzisha kikundi cha masomo",
  createCircle: "Unda kikundi",
  openBadge: "Wazi",
  inviteOnlyBadge: "Kwa mwaliko tu",
  joinCircle: "Jiunge na kikundi",
  leaveCircle: "Ondoka kwenye kikundi",
  openCircle: "Fungua kikundi",
  membersHeading: "Wanachama",
  memberCount: "Wanachama {count} kati ya {max}",
  fullBadge: "Kimejaa",
  youBadge: "Wewe",
  backToCourse: "Rudi kwenye kozi",
  nextMeetupHeading: "Mkutano ujao",
  inPerson: "Ana kwa ana",
  online: "Mtandaoni",
  saveMeetup: "Hifadhi mkutano",
  yourTimeZone: "Saa zako za eneo: {tz}",
  reminderHeading: "Kikumbusho cha mkutano",
  reminderStartingNow: "Inaanza sasa",
  reminderStartsIn: "Inaanza baada ya dakika {minutes}",
  progressHeading: "Kushiriki maendeleo ya kozi",
  shareMyProgress: "Shiriki maendeleo yangu na kikundi",
  stopSharingMyProgress: "Acha kushiriki maendeleo yangu",
  itemsComplete: "{done} kati ya {total} vimekamilika",
  checkInsHeading: "Ujumbe na vikumbusho",
  postMessage: "Tuma ujumbe",
  sendNudge: "Tuma ukumbusho mpole",
  nudgeStarter1: "Nani amemaliza somo la 3?",
  reportPost: "Ripoti",
  approvePost: "Idhinisha",
  removePost: "Ondoa",
  removeMember: "Ondoa mwanachama",
  saveOffline: "Hifadhi nje ya mtandao",
  syncNow: "Sawazisha sasa",
  languageLabel: "Lugha",
  listen: "Sikiliza",
  oversightHeading: "Usimamizi wa vikundi vya masomo",
  cancel: "Ghairi",
};

const NY: Partial<CircleStrings> = {
  studyCircles: "Magulu ophunzirira",
  studyCircle: "Gulu lophunzirira",
  startCircle: "Yambitsani gulu lophunzirira",
  createCircle: "Pangani gulu",
  openBadge: "Lotseguka",
  inviteOnlyBadge: "Kuitanidwa kokha",
  joinCircle: "Lowani mugulu",
  leaveCircle: "Chokani mugulu",
  openCircle: "Tsegulani gulu",
  membersHeading: "Mamembala",
  memberCount: "Mamembala {count} mwa {max}",
  nextMeetupHeading: "Msonkhano wotsatira",
  inPerson: "Maso ndi maso",
  online: "Pa intaneti",
  saveMeetup: "Sungani msonkhano",
  progressHeading: "Kugawana kupita patsogolo",
  checkInsHeading: "Mauthenga",
  postMessage: "Tumizani uthenga",
  sendNudge: "Tumizani chikumbutso",
  reportPost: "Nenani",
  removePost: "Chotsani",
  saveOffline: "Sungani popanda intaneti",
  languageLabel: "Chilankhulo",
  listen: "Mverani",
  cancel: "Leka",
};

const BEM: Partial<CircleStrings> = {
  studyCircles: "Amabumba ya kusambilila",
  studyCircle: "Ibumba lya kusambilila",
  startCircle: "Tendekeni ibumba lya kusambilila",
  createCircle: "Pangeniko ibumba",
  openBadge: "Liswike",
  inviteOnlyBadge: "Kwa kwitwa fye",
  joinCircle: "Ingileni mu bumba",
  leaveCircle: "Fumenimo mu bumba",
  openCircle: "Isuleni ibumba",
  membersHeading: "Aba mu bumba",
  memberCount: "{count} pali {max} aba mu bumba",
  nextMeetupHeading: "Ukukumana kukonkelepo",
  inPerson: "Ukumonana",
  online: "Pa intaneti",
  saveMeetup: "Sungeni ukukumana",
  progressHeading: "Ukwaakana ifyo muleya pa ntanshi",
  checkInsHeading: "Amashiwi",
  postMessage: "Tumeniko ishiwi",
  sendNudge: "Tumeniko icibukisho",
  reportPost: "Shimikeni",
  removePost: "Fumyenipo",
  saveOffline: "Sungeni ukwabula intaneti",
  languageLabel: "Ululimi",
  listen: "Umfweni",
  cancel: "Lekeni",
};

export const CIRCLE_TRANSLATIONS: Record<string, Partial<CircleStrings>> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const SUPPORTED_CIRCLE_UI_LANGUAGES = [
  { tag: "en", label: "English" },
  { tag: "es", label: "Español" },
  { tag: "fr", label: "Français" },
  { tag: "pt", label: "Português" },
  { tag: "sw", label: "Kiswahili" },
  { tag: "ny", label: "Chichewa" },
  { tag: "bem", label: "Bemba" },
] as const;

export function resolveCircleLanguage(languageTag?: string | null): string {
  if (!languageTag || languageTag === "default") return "en";
  const normalized = normalizeLanguageTag(languageTag, "en");
  const primary = getPrimaryLanguageSubtag(normalized);
  if (CIRCLE_TRANSLATIONS[primary]) return primary;
  return "en";
}

export function getCircleTranslations(
  languageTag?: string | null,
): CircleStrings {
  const code = resolveCircleLanguage(languageTag);
  const overrides = CIRCLE_TRANSLATIONS[code];
  if (!overrides || code === "en") return EN;
  return { ...EN, ...overrides };
}

export function formatCircleText(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`,
  );
}

export function createCircleTranslator(languageTag?: string | null) {
  const dict = getCircleTranslations(languageTag);
  const resolvedLang = resolveCircleLanguage(languageTag);
  return {
    lang: resolvedLang,
    dict,
    t(key: keyof CircleStrings, vars?: Record<string, string | number>): string {
      return formatCircleText(dict[key], vars);
    },
  };
}
