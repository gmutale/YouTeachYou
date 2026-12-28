import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "../readAloud.ts";

export interface BuilderStrings {
  kicker: string;
  headingDashboard: string;
  headingUniversity: string;
  subtitleDashboard: string;
  subtitleUniversity: string;
  promptLabel: string;
  promptPlaceholderDashboard: string;
  promptPlaceholderUniversity: string;
  targetCourseLabel: string;
  targetWholeUniversity: string;
  examplesHeading: string;
  dashboardExamples: [string, string, string];
  universityExamples: [string, string, string];
  attachFilesButton: string;
  attachFilesHint: string;
  removeFileLabel: string;
  quotaLine: string;
  quotaExhausted: string;
  notConfiguredNotice: string;
  createPlanButton: string;
  planningLabel: string;
  planHeading: string;
  planRevisionLabel: string;
  draftBadge: string;
  childrenSafetyBadge: string;
  planUniversityCreate: string;
  planUniversityUseExisting: string;
  planCoursesHeading: string;
  planLessonsCount: string;
  planQuizzesCount: string;
  planPathsHeading: string;
  planCourseActionCreate: string;
  planCourseActionUpdate: string;
  planCourseActionTranslate: string;
  reviseLabel: string;
  revisePlaceholder: string;
  reviseButton: string;
  revisingLabel: string;
  approveButton: string;
  startOverButton: string;
  progressHeading: string;
  progressStepsCounter: string;
  stopButton: string;
  stoppingLabel: string;
  previewHeadingCompleted: string;
  previewHeadingStopped: string;
  previewHeadingFailed: string;
  previewDraftNotice: string;
  previewSummaryLine: string;
  previewUniversityLink: string;
  previewAsLearnerLink: string;
  editCourseOfferLink: string;
  viewAuditLogLink: string;
  publishAllButton: string;
  publishPreviewBusy: string;
  publishDryRunHeading: string;
  publishWillPublishHeading: string;
  publishSkippedHeading: string;
  publishConfirmButton: string;
  publishConfirmingLabel: string;
  publishCancelButton: string;
  publishSuccessNotice: string;
  publishPassLink: string;
  discardButton: string;
  discardConfirmHeading: string;
  discardConfirmIntro: string;
  discardConfirmSafety: string;
  discardConfirmYes: string;
  discardingLabel: string;
  discardSuccessNotice: string;
  recentBuildsSummary: string;
  newBuildButton: string;
  learnerPreviewBanner: string;
  learnerPreviewExit: string;
}

const EN: BuilderStrings = {
  kicker: "Prompt to build",
  headingDashboard: "Describe what you want to teach",
  headingUniversity: "Build inside {universityName}",
  subtitleDashboard:
    "Write what you want in plain words. The builder creates a plan first, then builds private draft universities, courses, lessons, assignments, quizzes, and learning paths through the API.",
  subtitleUniversity:
    "Add a new course, build lessons and thinking quizzes, attach notes or pictures, or translate an existing course into another language. Everything stays a private draft until you publish.",
  promptLabel: "What should we build?",
  promptPlaceholderDashboard:
    "Example: A university for teenage beginners in architecture with three short courses and a quiz each…",
  promptPlaceholderUniversity:
    "Example: Add a short course on local materials with 3 lessons and a quiz, or translate this course into Bemba…",
  targetCourseLabel: "Optional: focus on one course",
  targetWholeUniversity: "Whole university (add or update courses)",
  examplesHeading: "Try an example",
  dashboardExamples: [
    "A university for teenage beginners in architecture with three short courses and a quiz each",
    "A practical home gardening university with two short courses, hands-on projects, and a learning path",
    "An introductory small-shop bookkeeping university with short offline-friendly lessons and thinking quizzes",
  ],
  universityExamples: [
    "Add a short course on practical troubleshooting with 3 short lessons, a hands-on project, and a quiz",
    "Translate this course into Bemba",
    "Create a suggested learning path linking our courses in a clear beginner-to-advanced order",
  ],
  attachFilesButton: "Attach notes, PDFs, or pictures",
  attachFilesHint: "Up to 5 files (notes, Markdown, CSV, PDF, or images, 10 MB max each).",
  removeFileLabel: "Remove {name}",
  quotaLine:
    "{remaining} of {dailyLimit} builds left today · Up to {maxCourses} courses and {maxLessons} lessons per build",
  quotaExhausted:
    "You have used all {dailyLimit} builds for today. Your limit resets tomorrow.",
  notConfiguredNotice:
    "Prompt-to-build needs an AI provider configured by the site owner (YTY_AI_API_KEY or a self-hosted YTY_AI_BASE_URL).",
  createPlanButton: "Make a plan",
  planningLabel: "Drafting your plan…",
  planHeading: "Review your draft plan",
  planRevisionLabel: "Revision {revision}",
  draftBadge: "Private draft",
  childrenSafetyBadge: "Children's safety rules active",
  planUniversityCreate: "New private university",
  planUniversityUseExisting: "Inside existing university",
  planCoursesHeading: "Planned courses",
  planLessonsCount: "{count} lessons",
  planQuizzesCount: "{count} quizzes",
  planPathsHeading: "Planned learning paths",
  planCourseActionCreate: "New course",
  planCourseActionUpdate: "Update course",
  planCourseActionTranslate: "Translate into {lang}",
  reviseLabel: "Change this plan in plain words",
  revisePlaceholder:
    "Example: Make course 2 shorter, add a hands-on project, or switch the language to Swahili…",
  reviseButton: "Update plan",
  revisingLabel: "Updating plan…",
  approveButton: "Approve and build drafts",
  startOverButton: "Start over",
  progressHeading: "Building your drafts…",
  progressStepsCounter: "Step {completed} of {total}",
  stopButton: "Stop building",
  stoppingLabel: "Stopping…",
  previewHeadingCompleted: "Your drafts are ready to review",
  previewHeadingStopped: "Build stopped — review what was made so far",
  previewHeadingFailed: "Build stopped early",
  previewDraftNotice:
    "Everything below is a private draft. Only you can see it until you publish.",
  previewSummaryLine:
    "{courses} courses · {lessons} lessons & assignments · {quizzes} quizzes · {translations} translations · {paths} learning paths",
  previewUniversityLink: "Open draft university",
  previewAsLearnerLink: "Preview as learner",
  editCourseOfferLink: "Edit course & offer",
  viewAuditLogLink: "View in API audit log",
  publishAllButton: "Publish everything",
  publishPreviewBusy: "Checking what will be published…",
  publishDryRunHeading: "Review before publishing",
  publishWillPublishHeading: "Will be published",
  publishSkippedHeading: "Will be skipped",
  publishConfirmButton: "Confirm and publish everything",
  publishConfirmingLabel: "Publishing…",
  publishCancelButton: "Keep as draft",
  publishSuccessNotice: "Published! Your university and selected courses are now live.",
  publishPassLink: "Check Publisher Pass & vetting",
  discardButton: "Discard this build",
  discardConfirmHeading: "Discard everything created in this build?",
  discardConfirmIntro:
    "This permanently deletes the draft items listed below:",
  discardConfirmSafety:
    "Nothing else in your account or university will be touched.",
  discardConfirmYes: "Yes, discard everything listed",
  discardingLabel: "Removing drafts…",
  discardSuccessNotice: "Build discarded and all draft items removed.",
  recentBuildsSummary: "Recent builds ({count})",
  newBuildButton: "Start another build",
  learnerPreviewBanner:
    "Private draft · Learner preview — this is how a learner will see this course once published.",
  learnerPreviewExit: "Back to creator view",
};

const ES: BuilderStrings = {
  ...EN,
  kicker: "Crear con texto",
  headingDashboard: "Describe lo que quieres enseñar",
  headingUniversity: "Construir dentro de {universityName}",
  subtitleDashboard:
    "Escribe lo que necesitas con tus palabras. Primero verás un plan y luego se crearán borradores privados mediante la API.",
  subtitleUniversity:
    "Añade un curso nuevo, crea lecciones y cuestionarios de reflexión, adjunta apuntes o traduce un curso. Todo queda en borrador privado hasta que publiques.",
  promptLabel: "¿Qué quieres construir?",
  promptPlaceholderDashboard:
    "Ejemplo: Una universidad para adolescentes principiantes en arquitectura con tres cursos cortos y un cuestionario en cada uno…",
  promptPlaceholderUniversity:
    "Ejemplo: Añade un curso corto sobre materiales locales con 3 lecciones y un cuestionario…",
  targetCourseLabel: "Opcional: enfocar en un curso",
  targetWholeUniversity: "Toda la universidad",
  examplesHeading: "Prueba un ejemplo",
  dashboardExamples: [
    "Una universidad para adolescentes principiantes en arquitectura con tres cursos cortos y un cuestionario en cada uno",
    "Una universidad práctica de huerto en casa con dos cursos cortos, proyectos y una ruta de aprendizaje",
    "Un curso introductorio de contabilidad básica con lecciones breves listas para estudiar sin conexión",
  ],
  universityExamples: [
    "Añade un curso corto de resolución de problemas prácticos con 3 lecciones, un proyecto y un cuestionario",
    "Traduce este curso al bemba",
    "Crea una ruta de aprendizaje sugerida que conecte nuestros cursos en orden",
  ],
  attachFilesButton: "Adjuntar apuntes, PDF o imágenes",
  attachFilesHint: "Hasta 5 archivos (texto, Markdown, CSV, PDF o imágenes, máx. 10 MB cada uno).",
  removeFileLabel: "Quitar {name}",
  quotaLine:
    "Quedan {remaining} de {dailyLimit} creaciones hoy · Máximo {maxCourses} cursos y {maxLessons} lecciones por creación",
  quotaExhausted: "Has usado todas las {dailyLimit} creaciones de hoy. Vuelve mañana.",
  createPlanButton: "Crear plan",
  planningLabel: "Preparando tu plan…",
  planHeading: "Revisa tu plan en borrador",
  planRevisionLabel: "Revisión {revision}",
  draftBadge: "Borrador privado",
  childrenSafetyBadge: "Reglas de seguridad infantil activas",
  reviseLabel: "Cambia este plan con tus palabras",
  reviseButton: "Actualizar plan",
  revisingLabel: "Actualizando plan…",
  approveButton: "Aprobar y crear borradores",
  startOverButton: "Empezar de nuevo",
  progressHeading: "Construyendo tus borradores…",
  progressStepsCounter: "Paso {completed} de {total}",
  stopButton: "Detener",
  stoppingLabel: "Deteniendo…",
  previewHeadingCompleted: "Tus borradores están listos para revisar",
  previewHeadingStopped: "Creación detenida — revisa lo creado hasta ahora",
  previewDraftNotice:
    "Todo lo siguiente es un borrador privado. Solo tú puedes verlo hasta que lo publiques.",
  previewUniversityLink: "Abrir universidad en borrador",
  previewAsLearnerLink: "Vista previa como estudiante",
  editCourseOfferLink: "Editar curso y oferta",
  viewAuditLogLink: "Ver en el registro de auditoría API",
  publishAllButton: "Publicar todo",
  publishDryRunHeading: "Revisa antes de publicar",
  publishConfirmButton: "Confirmar y publicar todo",
  publishCancelButton: "Mantener como borrador",
  discardButton: "Descartar esta creación",
  discardConfirmHeading: "¿Descartar todo lo creado en esta construcción?",
  discardConfirmYes: "Sí, descartar todo lo listado",
  newBuildButton: "Iniciar otra creación",
  learnerPreviewBanner:
    "Borrador privado · Vista previa de estudiante — así verá este curso un estudiante al publicarlo.",
  learnerPreviewExit: "Volver a la vista de creador",
};

const FR: BuilderStrings = {
  ...EN,
  kicker: "Construire à partir d'un texte",
  headingDashboard: "Décrivez ce que vous voulez enseigner",
  headingUniversity: "Construire dans {universityName}",
  subtitleDashboard:
    "Écrivez simplement votre idée. L'assistant propose d'abord un plan puis crée des brouillons privés uniquement via l'API.",
  subtitleUniversity:
    "Ajoutez un cours, des leçons, des quiz de réflexion ou traduisez un cours existant. Tout reste brouillon privé jusqu'à publication.",
  promptLabel: "Que souhaitez-vous construire ?",
  targetCourseLabel: "Facultatif : cibler un cours",
  targetWholeUniversity: "Toute l'université",
  examplesHeading: "Essayez un exemple",
  attachFilesButton: "Joindre notes, PDF ou images",
  quotaLine:
    "{remaining} sur {dailyLimit} créations restantes aujourd'hui · Jusqu'à {maxCourses} cours et {maxLessons} leçons par création",
  createPlanButton: "Créer un plan",
  planningLabel: "Préparation du plan…",
  planHeading: "Vérifiez votre plan brouillon",
  draftBadge: "Brouillon privé",
  childrenSafetyBadge: "Règles de sécurité pour enfants actives",
  reviseLabel: "Modifier ce plan avec vos mots",
  reviseButton: "Mettre à jour le plan",
  approveButton: "Approuver et construire les brouillons",
  progressHeading: "Construction de vos brouillons…",
  progressStepsCounter: "Étape {completed} sur {total}",
  stopButton: "Arrêter",
  previewHeadingCompleted: "Vos brouillons sont prêts à être vérifiés",
  previewDraftNotice:
    "Tout ce qui suit est un brouillon privé visible uniquement par vous tant qu'il n'est pas publié.",
  previewAsLearnerLink: "Aperçu apprenant",
  editCourseOfferLink: "Modifier le cours",
  viewAuditLogLink: "Voir le journal d'audit API",
  publishAllButton: "Tout publier",
  publishDryRunHeading: "Vérifier avant de publier",
  publishConfirmButton: "Confirmer et tout publier",
  publishCancelButton: "Garder en brouillon",
  discardButton: "Supprimer cette création",
  discardConfirmHeading: "Supprimer tout ce qui a été créé dans cette session ?",
  discardConfirmYes: "Oui, tout supprimer",
  learnerPreviewBanner:
    "Brouillon privé · Aperçu apprenant — voici ce que verra un apprenant une fois publié.",
  learnerPreviewExit: "Retour à la vue créateur",
};

const PT: BuilderStrings = {
  ...EN,
  kicker: "Construir por texto",
  headingDashboard: "Descreva o que você quer ensinar",
  headingUniversity: "Construir em {universityName}",
  promptLabel: "O que devemos construir?",
  targetCourseLabel: "Opcional: focar em um curso",
  targetWholeUniversity: "Toda a universidade",
  examplesHeading: "Experimente um exemplo",
  attachFilesButton: "Anexar notas, PDFs ou imagens",
  quotaLine:
    "{remaining} de {dailyLimit} criações restantes hoje · Até {maxCourses} cursos e {maxLessons} lições por criação",
  createPlanButton: "Criar plano",
  planningLabel: "Preparando o plano…",
  planHeading: "Revise seu plano em rascunho",
  draftBadge: "Rascunho privado",
  childrenSafetyBadge: "Regras de segurança infantil ativas",
  reviseLabel: "Alterar este plano com suas palavras",
  reviseButton: "Atualizar plano",
  approveButton: "Aprovar e criar rascunhos",
  progressHeading: "Construindo seus rascunhos…",
  progressStepsCounter: "Etapa {completed} de {total}",
  stopButton: "Parar",
  previewHeadingCompleted: "Seus rascunhos estão prontos para revisão",
  previewDraftNotice:
    "Tudo abaixo é um rascunho privado. Somente você pode ver até publicar.",
  previewAsLearnerLink: "Visualizar como estudante",
  editCourseOfferLink: "Editar curso e oferta",
  viewAuditLogLink: "Ver no registro de auditoria da API",
  publishAllButton: "Publicar tudo",
  publishDryRunHeading: "Revise antes de publicar",
  publishConfirmButton: "Confirmar e publicar tudo",
  publishCancelButton: "Manter como rascunho",
  discardButton: "Descartar esta criação",
  discardConfirmHeading: "Descartar tudo o que foi criado nesta construção?",
  discardConfirmYes: "Sim, descartar tudo listado",
  learnerPreviewBanner:
    "Rascunho privado · Visualização de estudante — é assim que o estudante verá este curso.",
  learnerPreviewExit: "Voltar à visão do criador",
};

const SW: BuilderStrings = {
  ...EN,
  kicker: "Jenga kwa maelezo",
  headingDashboard: "Eleza unachotaka kufundisha",
  headingUniversity: "Jenga ndani ya {universityName}",
  promptLabel: "Tujenge nini?",
  targetCourseLabel: "Hiari: chagua kozi moja",
  targetWholeUniversity: "Chuo kizima",
  examplesHeading: "Jaribu mfano",
  attachFilesButton: "Ambatanisha maelezo, PDF, au picha",
  quotaLine:
    "Umesalia na ujenzi {remaining} kati ya {dailyLimit} leo · Hadi kozi {maxCourses} na masomo {maxLessons} kwa kila ujenzi",
  createPlanButton: "Tengeneza mpango",
  planningLabel: "Inaandaa mpango wako…",
  planHeading: "Kagua mpango wako wa rasimu",
  draftBadge: "Rasimu ya faragha",
  childrenSafetyBadge: "Kanuni za usalama wa watoto zimewashwa",
  reviseLabel: "Badilisha mpango huu kwa maneno yako",
  reviseButton: "Sasisha mpango",
  approveButton: "Idhinisha na ujenge rasimu",
  progressHeading: "Inajenga rasimu zako…",
  progressStepsCounter: "Hatua {completed} kati ya {total}",
  stopButton: "Simamisha",
  previewHeadingCompleted: "Rasimu zako ziko tayari kukaguliwa",
  previewDraftNotice:
    "Kila kilichoundwa hapa ni rasimu ya faragha. Ni wewe tu unaweza kuiona hadi utakapochapisha.",
  previewAsLearnerLink: "Hakiki kama mwanafunzi",
  editCourseOfferLink: "Hariri kozi",
  viewAuditLogLink: "Tazama kumbukumbu ya API",
  publishAllButton: "Chapisha yote",
  publishDryRunHeading: "Kagua kabla ya kuchapisha",
  publishConfirmButton: "Thibitisha na uchapishe yote",
  publishCancelButton: "Weka kama rasimu",
  discardButton: "Futa ujenzi huu",
  discardConfirmHeading: "Futa vyote vilivyoundwa katika ujenzi huu?",
  discardConfirmYes: "Ndiyo, futa vyote vilivyoorodheshwa",
  learnerPreviewBanner:
    "Rasimu ya faragha · Mwonekano wa mwanafunzi — hivi ndivyo mwanafunzi atakavyoona kozi hii.",
  learnerPreviewExit: "Rudi mwonekano wa mwalimu",
};

const NY: BuilderStrings = {
  ...EN,
  kicker: "Mangani ndi mawu",
  headingDashboard: "Fotokozani zomwe mukufuna kuphunzitsa",
  headingUniversity: "Mangani mkati mwa {universityName}",
  promptLabel: "Timange chiyani?",
  targetCourseLabel: "Zosankha: yang'anani phunziro limodzi",
  targetWholeUniversity: "Yunivesite yonse",
  examplesHeading: "Yesani chitsanzo",
  attachFilesButton: "Ikani zolemba, PDF, kapena zithunzi",
  quotaLine:
    "Zatsala {remaining} pa {dailyLimit} lero · Mpaka maphunziro {maxCourses} ndi zigawo {maxLessons} pa ntchito imodzi",
  createPlanButton: "Pangani dongosolo",
  planningLabel: "Kukonza dongosolo lanu…",
  planHeading: "Onani dongosolo lanu lachinsinsi",
  draftBadge: "Cholemba chachinsinsi",
  childrenSafetyBadge: "Malamulo oteteza ana akugwira ntchito",
  reviseLabel: "Sinthani dongosololi m'mawu anu",
  reviseButton: "Sinthani dongosolo",
  approveButton: "Vomerezani ndikumanga",
  progressHeading: "Kukonza zolemba zanu…",
  progressStepsCounter: "Gawo {completed} pa {total}",
  stopButton: "Imani",
  previewHeadingCompleted: "Zolemba zanu zachinsinsi zakonzeka",
  previewDraftNotice:
    "Zonse zili m'munsimu ndi zachinsinsi. Inu nokha mukhoza kuziona mpaka mutafalitsa.",
  previewAsLearnerLink: "Onani ngati wophunzira",
  editCourseOfferLink: "Sinthani phunziro",
  viewAuditLogLink: "Onani mbiri ya API",
  publishAllButton: "Falitsani zonse",
  publishDryRunHeading: "Onani musanafalitse",
  publishConfirmButton: "Tsimikizani ndikufalitsa zonse",
  publishCancelButton: "Sungani zachinsinsi",
  discardButton: "Chotsani ntchito iyi",
  discardConfirmHeading: "Chotsani zonse zomwe zapangidwa pa ntchitoyi?",
  discardConfirmYes: "Inde, chotsani zonse zolembedwa",
  learnerPreviewBanner:
    "Cholemba chachinsinsi · Maonekedwe a wophunzira — umu ndi momwe wophunzira adzaonera phunziroli.",
  learnerPreviewExit: "Bwererani ku maonekedwe a mphunzitsi",
};

const BEM: BuilderStrings = {
  ...EN,
  kicker: "Panga na mashiwi",
  headingDashboard: "Londololeni ifyo mulefwaya ukusambilisha",
  headingUniversity: "Panga mu {universityName}",
  promptLabel: "Finshi tupange?",
  targetCourseLabel: "Nga mulefwaya: saleni isambililo limo",
  targetWholeUniversity: "Isukulu lyonse",
  examplesHeading: "Esheni icilangililo",
  attachFilesButton: "Bikeni ifilembo, PDF, nangu ifikope",
  quotaLine:
    "Kwafyalako {remaining} pa {dailyLimit} lelo · Ukufika ku masambililo {maxCourses} na ifipandwa {maxLessons}",
  createPlanButton: "Panga umutantiko",
  planningLabel: "Tulepanga umutantiko…",
  planHeading: "Moneni umutantiko wenu",
  draftBadge: "Ica mu nkama",
  childrenSafetyBadge: "Amafunde yakucingilila abana yalebomba",
  reviseLabel: "Aluleni umutantiko na mashiwi yenu",
  reviseButton: "Alula umutantiko",
  approveButton: "Suminisheni no kupanga",
  progressHeading: "Tulepanga amasambililo…",
  progressStepsCounter: "Intampulo {completed} pa {total}",
  stopButton: "Imika",
  previewHeadingCompleted: "Ifyo mwapanga nafipewa ukuceba",
  previewDraftNotice:
    "Fyonse ifili panshi fyaba mu nkama. Imwe fye mweka e bengafimona ukufika ilyo mukasabankanya.",
  previewAsLearnerLink: "Moneni nge musambi",
  editCourseOfferLink: "Lungika isambililo",
  viewAuditLogLink: "Mona ifilembo fya API",
  publishAllButton: "Sabankanya fyonse",
  publishDryRunHeading: "Cebeni ilyo tamulasabankanya",
  publishConfirmButton: "Suminisha no kusabankanya fyonse",
  publishCancelButton: "Sunga mu nkama",
  discardButton: "Fumya ifi fyonse",
  discardConfirmHeading: "Fumya fyonse ifipangilwe pano?",
  discardConfirmYes: "Ee, fumya fyonse ifilembelwe",
  learnerPreviewBanner:
    "Ica mu nkama · Ukumona nge musambi — ifi e fyo umusambi akamona isambililo ili.",
  learnerPreviewExit: "Bwelela ku kumona kwa kafundisha",
};

const DICTIONARIES: Record<string, BuilderStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export function getBuilderStrings(languageTag?: string): BuilderStrings {
  const norm = normalizeLanguageTag(languageTag);
  const primary = getPrimaryLanguageSubtag(norm);
  return DICTIONARIES[primary] ?? EN;
}

export function interpolateBuilderString(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    key in values ? String(values[key]) : `{${key}}`,
  );
}
