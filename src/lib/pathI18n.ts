import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export interface PathStrings {
  pageHeading: string;
  pageSubtitle: string;
  learningPathsHeading: string;
  learningPathBadge: string;
  suggestedPathsHeading: string;
  suggestedPathBadge: string;
  suggestedPathsEmpty: string;
  suggestedByUniversity: string;
  copiedFromUniversity: string;
  mapView: string;
  listView: string;
  viewModeLabel: string;
  mapAriaLabel: string;
  listAriaLabel: string;
  goalCenterLabel: string;
  statusDone: string;
  statusNext: string;
  statusWaiting: string;
  nextUpLabel: string;
  coursesCompleted: string;
  itemsCompleted: string;
  suggestedAfter: string;
  prerequisitesAdviceNote: string;
  stillOpenHint: string;
  openCourse: string;
  openOfflineCourse: string;
  notDownloadedOffline: string;
  courseUnavailable: string;
  editPath: string;
  doneEditing: string;
  renamePath: string;
  saveName: string;
  deletePath: string;
  deleteConfirm: string;
  addCourseLabel: string;
  chooseCoursePlaceholder: string;
  suggestedPrereqsLabel: string;
  optionalStepNote: string;
  addCourseButton: string;
  linkInOrderButton: string;
  moveUp: string;
  moveDown: string;
  removeCourse: string;
  noCoursesInPath: string;
  copyToMyPaths: string;
  copying: string;
  copiedNotice: string;
  createSuggestedPath: string;
  suggestedPathTitle: string;
  suggestedPathDescription: string;
  suggestedPathDiscipline: string;
  publishSuggestedPath: string;
  saveOfflineButton: string;
  savedOfflineNotice: string;
  savedPathsOfflineHeading: string;
  syncPathsOffline: string;
  unlockOfflineForPaths: string;
  languageLabel: string;
  teacherProgressPrivate: string;
  teacherProgressShared: string;
  otherUniversityPrivate: string;
  progressSummary: string;
  teachBacksShared: string;
  cancel: string;
}

const EN: PathStrings = {
  pageHeading: "My goals & learning paths",
  pageSubtitle:
    "Set personal goals, string courses together across any universities you can see, and follow your progress on a map or list.",
  learningPathsHeading: "Learning path",
  learningPathBadge: "Learning path",
  suggestedPathsHeading: "Suggested paths from universities",
  suggestedPathBadge: "Suggested path",
  suggestedPathsEmpty: "No suggested paths yet.",
  suggestedByUniversity: "Suggested by {university}",
  copiedFromUniversity: "Copied from {university} (your own editable copy)",
  mapView: "Map view",
  listView: "List view",
  viewModeLabel: "Choose how to view this learning path",
  mapAriaLabel:
    "Learning path map for {title}. Use Tab to move through courses or switch to List view for a linear reading order.",
  listAriaLabel: "Ordered course list for {title}",
  goalCenterLabel: "Path goal",
  statusDone: "Done",
  statusNext: "Next",
  statusWaiting: "Waiting",
  nextUpLabel: "Suggested next",
  coursesCompleted: "{done} of {total} courses done",
  itemsCompleted: "{done} of {total} items complete",
  suggestedAfter: "Suggested after: {courses}",
  prerequisitesAdviceNote:
    "Prerequisites are advice only — you can open any course at any time.",
  stillOpenHint: "Still open to start anytime",
  openCourse: "Open course",
  openOfflineCourse: "Open downloaded course",
  notDownloadedOffline:
    "Not downloaded on this device yet — connect online to open or download it.",
  courseUnavailable: "Course currently unavailable",
  editPath: "Edit path & courses",
  doneEditing: "Done editing",
  renamePath: "Rename",
  saveName: "Save name",
  deletePath: "Delete path",
  deleteConfirm: "Delete this goal and its learning path?",
  addCourseLabel: "Add a course from any university you can see",
  chooseCoursePlaceholder: "Choose a course…",
  suggestedPrereqsLabel: "Suggested prerequisites (advice only)",
  optionalStepNote: "Optional note for this step",
  addCourseButton: "Add course to path",
  linkInOrderButton: "Suggest current order as prerequisites",
  moveUp: "Move up",
  moveDown: "Move down",
  removeCourse: "Remove course",
  noCoursesInPath:
    "No courses in this path yet. Add courses from any university you can see to build your map.",
  copyToMyPaths: "Copy to my paths",
  copying: "Copying…",
  copiedNotice:
    "Copied to your personal paths. You can edit your copy freely without changing the university's original.",
  createSuggestedPath: "Publish a suggested path",
  suggestedPathTitle: "Suggested path title",
  suggestedPathDescription: "Short description",
  suggestedPathDiscipline: "Subject",
  publishSuggestedPath: "Publish suggested path",
  saveOfflineButton: "Save paths offline",
  savedOfflineNotice: "Saved {count} learning path(s) encrypted for offline use.",
  savedPathsOfflineHeading: "Saved Learning Paths",
  syncPathsOffline: "Refresh saved paths",
  unlockOfflineForPaths:
    "Unlock your separate device offline PIN on /offline to encrypt and store your paths on this device.",
  languageLabel: "Language",
  teacherProgressPrivate: "Path progress is private to the learner.",
  teacherProgressShared: "Learner's learning paths (mutual consent)",
  otherUniversityPrivate: "Progress private (another university)",
  progressSummary: "{done} of {total} done",
  teachBacksShared: "Teach-backs: {titles}",
  cancel: "Cancel",
};

const ES: Partial<PathStrings> = {
  pageHeading: "Mis metas y rutas de aprendizaje",
  pageSubtitle:
    "Define metas personales, une cursos de cualquier universidad que puedas ver y sigue tu progreso en un mapa o en una lista.",
  learningPathsHeading: "Ruta de aprendizaje",
  learningPathBadge: "Ruta de aprendizaje",
  suggestedPathsHeading: "Rutas sugeridas por universidades",
  suggestedPathBadge: "Ruta sugerida",
  suggestedPathsEmpty: "Todavía no hay rutas sugeridas.",
  suggestedByUniversity: "Sugerida por {university}",
  copiedFromUniversity: "Copiada de {university} (tu propia copia editable)",
  mapView: "Vista de mapa",
  listView: "Vista de lista",
  viewModeLabel: "Elige cómo ver esta ruta de aprendizaje",
  goalCenterLabel: "Meta de la ruta",
  statusDone: "Completado",
  statusNext: "Siguiente",
  statusWaiting: "En espera",
  nextUpLabel: "Sugerido a continuación",
  coursesCompleted: "{done} de {total} cursos completados",
  itemsCompleted: "{done} de {total} elementos completos",
  suggestedAfter: "Sugerido después de: {courses}",
  prerequisitesAdviceNote:
    "Los requisitos previos son solo una sugerencia — puedes abrir cualquier curso en cualquier momento.",
  stillOpenHint: "Abierto para comenzar cuando quieras",
  openCourse: "Abrir curso",
  openOfflineCourse: "Abrir curso descargado",
  editPath: "Editar ruta y cursos",
  doneEditing: "Terminar edición",
  renamePath: "Renombrar",
  saveName: "Guardar nombre",
  deletePath: "Eliminar ruta",
  addCourseLabel: "Añadir un curso de cualquier universidad visible",
  chooseCoursePlaceholder: "Elige un curso…",
  suggestedPrereqsLabel: "Requisitos previos sugeridos (solo consejo)",
  addCourseButton: "Añadir curso a la ruta",
  moveUp: "Subir",
  moveDown: "Bajar",
  removeCourse: "Quitar curso",
  copyToMyPaths: "Copiar a mis rutas",
  copying: "Copiando…",
  saveOfflineButton: "Guardar rutas sin conexión",
  savedPathsOfflineHeading: "Rutas de aprendizaje guardadas",
  languageLabel: "Idioma",
  cancel: "Cancelar",
};

const FR: Partial<PathStrings> = {
  pageHeading: "Mes objectifs et parcours d'apprentissage",
  pageSubtitle:
    "Fixez vos objectifs, assemblez des cours de n'importe quelle université visible et suivez votre avancée sur une carte ou une liste.",
  learningPathsHeading: "Parcours d'apprentissage",
  learningPathBadge: "Parcours",
  suggestedPathsHeading: "Parcours suggérés par les universités",
  suggestedPathBadge: "Parcours suggéré",
  suggestedByUniversity: "Suggéré par {university}",
  copiedFromUniversity: "Copié depuis {university} (votre copie modifiable)",
  mapView: "Vue carte",
  listView: "Vue liste",
  goalCenterLabel: "Objectif du parcours",
  statusDone: "Terminé",
  statusNext: "Suivant",
  statusWaiting: "En attente",
  nextUpLabel: "Suggéré ensuite",
  coursesCompleted: "{done} sur {total} cours terminés",
  itemsCompleted: "{done} sur {total} éléments terminés",
  suggestedAfter: "Suggéré après : {courses}",
  prerequisitesAdviceNote:
    "Les prérequis sont uniquement des conseils — vous pouvez ouvrir n'importe quel cours à tout moment.",
  stillOpenHint: "Toujours ouvert à tout moment",
  openCourse: "Ouvrir le cours",
  openOfflineCourse: "Ouvrir le cours téléchargé",
  editPath: "Modifier le parcours",
  doneEditing: "Terminer",
  renamePath: "Renommer",
  saveName: "Enregistrer",
  deletePath: "Supprimer le parcours",
  addCourseButton: "Ajouter le cours au parcours",
  moveUp: "Monter",
  moveDown: "Descendre",
  removeCourse: "Retirer",
  copyToMyPaths: "Copier dans mes parcours",
  saveOfflineButton: "Enregistrer hors ligne",
  savedPathsOfflineHeading: "Parcours enregistrés",
  languageLabel: "Langue",
  cancel: "Annuler",
};

const PT: Partial<PathStrings> = {
  pageHeading: "Minhas metas e trilhas de aprendizagem",
  learningPathsHeading: "Trilha de aprendizagem",
  learningPathBadge: "Trilha",
  suggestedPathsHeading: "Trilhas sugeridas por universidades",
  suggestedPathBadge: "Trilha sugerida",
  suggestedByUniversity: "Sugerida por {university}",
  mapView: "Ver mapa",
  listView: "Ver lista",
  statusDone: "Concluído",
  statusNext: "Próximo",
  statusWaiting: "Aguardando",
  coursesCompleted: "{done} de {total} cursos concluídos",
  suggestedAfter: "Sugerido após: {courses}",
  prerequisitesAdviceNote:
    "Os pré-requisitos são apenas sugestões — você pode abrir qualquer curso a qualquer momento.",
  openCourse: "Abrir curso",
  copyToMyPaths: "Copiar para minhas trilhas",
  saveOfflineButton: "Salvar trilhas offline",
  savedPathsOfflineHeading: "Trilhas salvas",
  languageLabel: "Idioma",
  cancel: "Cancelar",
};

const SW: Partial<PathStrings> = {
  pageHeading: "Malengo yangu na njia za kujifunza",
  learningPathsHeading: "Njia ya kujifunza",
  learningPathBadge: "Njia ya kujifunza",
  suggestedPathsHeading: "Njia zilizopendekezwa na vyuo",
  suggestedPathBadge: "Njia iliyopendekezwa",
  suggestedByUniversity: "Imependekezwa na {university}",
  mapView: "Mwonekano wa ramani",
  listView: "Mwonekano wa orodha",
  statusDone: "Imekamilika",
  statusNext: "Inayofuata",
  statusWaiting: "Inasubiri",
  coursesCompleted: "Kozi {done} kati ya {total} zimekamilika",
  suggestedAfter: "Inapendekezwa baada ya: {courses}",
  prerequisitesAdviceNote:
    "Masharti ya awali ni ushauri tu — unaweza kufungua kozi yoyote wakati wowote.",
  openCourse: "Fungua kozi",
  copyToMyPaths: "Nakili kwenye njia zangu",
  saveOfflineButton: "Hifadhi njia nje ya mtandao",
  savedPathsOfflineHeading: "Njia za kujifunza zilizohifadhiwa",
  languageLabel: "Lugha",
  cancel: "Ghairi",
};

const NY: Partial<PathStrings> = {
  pageHeading: "Zolinga zanga ndi njira zophunzirira",
  learningPathsHeading: "Njira yophunzirira",
  learningPathBadge: "Njira yophunzirira",
  suggestedPathsHeading: "Njira zoperekedwa ndi mayunivesite",
  mapView: "Mawonekedwe a mapu",
  listView: "Mawonekedwe a mndandanda",
  statusDone: "Zatha",
  statusNext: "Zotsatira",
  statusWaiting: "Kudikira",
  coursesCompleted: "Maphunziro {done} pa {total} atha",
  suggestedAfter: "Zopemphedwa pambuyo pa: {courses}",
  openCourse: "Tsegulani phunziro",
  copyToMyPaths: "Koperani ku njira zanga",
  saveOfflineButton: "Sungani popanda intaneti",
  savedPathsOfflineHeading: "Njira zophunzirira zosungidwa",
  languageLabel: "Chilankhulo",
  cancel: "Leka",
};

const BEM: Partial<PathStrings> = {
  pageHeading: "Ifyo ndefwaya ukusambilila ne nshila",
  learningPathsHeading: "Inshila ya kusambilila",
  learningPathBadge: "Inshila",
  suggestedPathsHeading: "Inshila shaletelwa na ma yunivesiti",
  mapView: "Mapu",
  listView: "Umutande",
  statusDone: "Capwa",
  statusNext: "Cikonkelepo",
  statusWaiting: "Ukupembelela",
  coursesCompleted: "Amasambililo {done} pali {total} yapwa",
  suggestedAfter: "Cipandwa amano panuma ya: {courses}",
  openCourse: "Isuleni isambililo",
  copyToMyPaths: "Kopololeni ku nshila shandi",
  saveOfflineButton: "Sungeni ukwabula intaneti",
  savedPathsOfflineHeading: "Inshila shasungwa",
  languageLabel: "Ululimi",
  cancel: "Lekeni",
};

export const PATH_TRANSLATIONS: Record<string, Partial<PathStrings>> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const SUPPORTED_PATH_UI_LANGUAGES = [
  { tag: "en", label: "English" },
  { tag: "es", label: "Español" },
  { tag: "fr", label: "Français" },
  { tag: "pt", label: "Português" },
  { tag: "sw", label: "Kiswahili" },
  { tag: "ny", label: "Chichewa" },
  { tag: "bem", label: "Bemba" },
] as const;

export function resolvePathLanguage(languageTag?: string | null): string {
  if (!languageTag || languageTag === "default") return "en";
  const normalized = normalizeLanguageTag(languageTag, "en");
  const primary = getPrimaryLanguageSubtag(normalized);
  if (PATH_TRANSLATIONS[primary]) return primary;
  return "en";
}

export function getPathTranslations(
  languageTag?: string | null,
): PathStrings {
  const code = resolvePathLanguage(languageTag);
  const overrides = PATH_TRANSLATIONS[code];
  if (!overrides || code === "en") return EN;
  return { ...EN, ...overrides };
}

export function formatPathText(
  template: string,
  vars?: Record<string, string | number>,
): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`,
  );
}

export function createPathTranslator(languageTag?: string | null) {
  const dict = getPathTranslations(languageTag);
  const resolvedLang = resolvePathLanguage(languageTag);
  return {
    lang: resolvedLang,
    dict,
    t(key: keyof PathStrings, vars?: Record<string, string | number>): string {
      return formatPathText(dict[key], vars);
    },
  };
}
