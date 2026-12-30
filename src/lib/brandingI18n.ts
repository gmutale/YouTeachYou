import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";
import type { BrandFontId, UniversityPassPlan } from "./types.ts";
import type {
  UniversityPassCoverageSource,
  UniversityPassStatusReason,
} from "./vetting.ts";

export type BrandingUiLanguage = "en" | "es" | "fr" | "pt" | "sw" | "ny" | "bem";

export interface BrandingUiStrings {
  passName: string;
  passDescription: string;
  perUniversityNote: string;
  sectionKicker: string;
  sectionHeading: string;
  statusActive: string;
  statusGrace: string;
  statusExpired: string;
  statusNotActive: string;
  planGrace: string;
  planNgoFree: string;
  planAdmin: string;
  planMonthly: string;
  planAnnual: string;
  planNone: string;
  lockedNotice: string;
  expiredSavedNotice: string;
  graceNotice: string;
  graceEndedNotice: string;
  ngoCoveredNotice: string;
  adminCoveredNotice: string;
  buyForUniversityButton: string;
  renewForUniversityButton: string;
  priceNotSetNote: string;
  logoLabel: string;
  logoUploadButton: string;
  logoReplaceButton: string;
  logoRemoveButton: string;
  logoHint: string;
  iconLabel: string;
  iconUploadButton: string;
  iconReplaceButton: string;
  iconRemoveButton: string;
  iconHint: string;
  bannerLabel: string;
  bannerUploadButton: string;
  bannerReplaceButton: string;
  bannerRemoveButton: string;
  bannerHint: string;
  uploadingLabel: string;
  primaryColorLabel: string;
  accentColorLabel: string;
  contrastPass: string;
  contrastFail: string;
  contrastHint: string;
  fontLabel: string;
  fontHint: string;
  fontLabels: Record<BrandFontId, string>;
  footerHeading: string;
  footerTextLabel: string;
  footerTextPlaceholder: string;
  footerLinksLabel: string;
  footerLinksHint: string;
  footerWebsiteLabel: string;
  footerContactLabel: string;
  footerPrivacyLabel: string;
  footerLinkLabelPlaceholder: string;
  footerLinkUrlPlaceholder: string;
  previewHeading: string;
  previewSubtitle: string;
  previewSampleButton: string;
  previewSampleCourse: string;
  previewDefaultLookNote: string;
  accountSectionKicker: string;
  accountSectionHeading: string;
  accountSectionSubtitle: string;
  accountNoUniversities: string;
  roleOwner: string;
  roleEditor: string;
  chooseUniversityLabel: string;
  chooseUniversityHint: string;
  noEditableUniversitiesNote: string;
  createUniversityLink: string;
  signedInUniversityHeading: string;
  signedInUniversitySubtitle: string;
  copyStudentSignInLink: string;
  studentSignInLinkCopied: string;
  adminPanelKicker: string;
  adminPanelHeading: string;
  adminPanelSubtitle: string;
  adminSearchPlaceholder: string;
  adminNoUniversities: string;
  adminCoveredFreeNote: string;
  adminBoughtBy: string;
  swapChooseUniversityLabel: string;
  swapUniversityRequiredNote: string;
}

const EN: BrandingUiStrings = {
  passName: "Branding Pass",
  passDescription:
    "Give one university its own logo, icon, colours, banner, bundled font, footer, and branded student sign-in page.",
  perUniversityNote:
    "Each university needs its own Branding Pass. The pass stays with the university.",
  sectionKicker: "University look & identity",
  sectionHeading: "Branding",
  statusActive: "Active",
  statusGrace: "Grace period",
  statusExpired: "Expired",
  statusNotActive: "Not active",
  planGrace: "Grace period",
  planNgoFree: "Free not-for-profit",
  planAdmin: "Site admin",
  planMonthly: "Monthly",
  planAnnual: "Annual",
  planNone: "None",
  lockedNotice:
    "Custom branding comes with a Branding Pass for this university. Until active, this university shows the default You Teach You look.",
  expiredSavedNotice:
    "Your Branding Pass has ended. Your saved branding settings are kept safely and will return automatically when renewed.",
  graceNotice:
    "Your existing branding is in a free grace period until {date}. After that, this university will show the default look until it has its own Branding Pass (saved settings are kept).",
  graceEndedNotice:
    "Your branding grace period ended on {date}. Saved settings are kept and will return once this university has a Branding Pass.",
  ngoCoveredNotice:
    "Covered free under your approved not-for-profit pass for every university you own.",
  adminCoveredNotice: "Covered free for site administrator universities.",
  buyForUniversityButton: "Buy Branding Pass for this university",
  renewForUniversityButton: "Renew Branding Pass",
  priceNotSetNote: "Pricing is not set yet — check back soon.",
  logoLabel: "University logo",
  logoUploadButton: "Upload logo (PNG, JPG, WebP, GIF)",
  logoReplaceButton: "Replace logo",
  logoRemoveButton: "Remove logo",
  logoHint:
    "Shown on your university page, courses, Discover cards, certificates, offline packages, and student sign-in.",
  iconLabel: "Small icon (browser tab & offline shortcut)",
  iconUploadButton: "Upload icon (PNG, JPG, WebP, GIF)",
  iconReplaceButton: "Replace icon",
  iconRemoveButton: "Remove icon",
  iconHint:
    "Square image used in the browser tab and offline app shortcut on this university's pages.",
  bannerLabel: "Home page banner image",
  bannerUploadButton: "Upload banner (PNG, JPG, WebP, GIF)",
  bannerReplaceButton: "Replace banner",
  bannerRemoveButton: "Remove banner",
  bannerHint:
    "Wide image shown at the top of this university's home page. Stored privately by You Teach You.",
  uploadingLabel: "Uploading…",
  primaryColorLabel: "Main brand colour",
  accentColorLabel: "Accent colour",
  contrastPass: "Readable contrast ({ratio}:1)",
  contrastFail: "Too light — choose a darker colour (min 4.5:1; now {ratio}:1)",
  contrastHint:
    "Checked on ivory paper, cards, hero banners, white surfaces, and buttons so text always stays readable.",
  fontLabel: "Font pairing (bundled offline)",
  fontHint:
    "Works in all 7 supported languages (en, es, fr, pt, sw, ny, bem) with no external font downloads.",
  fontLabels: {
    classic: "Classic Serif & Sans (Default)",
    modern: "Modern Sans",
    editorial: "Editorial Serif",
    humanist: "Friendly System Sans",
    technical: "Technical Mono Headings",
  },
  footerHeading: "University footer",
  footerTextLabel: "Short footer line (up to 160 characters)",
  footerTextPlaceholder: "e.g. Community Technical College · Lusaka",
  footerLinksLabel: "Footer links (up to 3 · https:// only)",
  footerLinksHint:
    "Plain links shown at the bottom of your university's pages. Only https:// addresses are allowed.",
  footerWebsiteLabel: "Website",
  footerContactLabel: "Contact",
  footerPrivacyLabel: "Privacy",
  footerLinkLabelPlaceholder: "Link label",
  footerLinkUrlPlaceholder: "https://example.org",
  previewHeading: "Live preview",
  previewSubtitle: "How this university looks when its Branding Pass is active",
  previewSampleButton: "Open course",
  previewSampleCourse: "Sample course · Foundations",
  previewDefaultLookNote:
    "Preview only — visitors see the default You Teach You look until a Branding Pass is active.",
  accountSectionKicker: "Per-university branding",
  accountSectionHeading: "University Branding Passes",
  accountSectionSubtitle:
    "Each university you own or edit has its own Branding Pass status and expiry.",
  accountNoUniversities: "You do not own or edit any universities yet.",
  roleOwner: "Owner",
  roleEditor: "Editor",
  chooseUniversityLabel: "Choose university",
  chooseUniversityHint:
    "This Branding Pass applies only to the university you pick here.",
  noEditableUniversitiesNote:
    "Create a university or join one as an editor before buying a Branding Pass.",
  createUniversityLink: "Create a university",
  signedInUniversityHeading: "Sign in to {university}",
  signedInUniversitySubtitle:
    "Enter your Student ID and PIN below, or sign in with your account to open {university}.",
  copyStudentSignInLink: "Copy student sign-in link",
  studentSignInLinkCopied: "Copied student sign-in link!",
  adminPanelKicker: "Per-university branding passes",
  adminPanelHeading: "University Branding Passes",
  adminPanelSubtitle:
    "Grant, extend, or revoke a Branding Pass for any single university. Approved not-for-profit and site admin universities are covered automatically.",
  adminSearchPlaceholder: "Filter by university name or owner email…",
  adminNoUniversities: "No universities match this filter.",
  adminCoveredFreeNote: "Covered free via owner ({source})",
  adminBoughtBy: "Bought by {email}",
  swapChooseUniversityLabel: "University to receive Branding Pass",
  swapUniversityRequiredNote:
    "Choose one of your universities to receive this Branding Pass.",
};

const ES: BrandingUiStrings = {
  ...EN,
  passName: "Pase de Marca",
  passDescription:
    "Da a una universidad su propio logotipo, icono, colores, banner, fuente integrada, pie de página e inicio de sesión estudiantil con marca.",
  perUniversityNote:
    "Cada universidad necesita su propio Pase de Marca. El pase pertenece a la universidad.",
  sectionKicker: "Imagen e identidad de la universidad",
  sectionHeading: "Marca",
  statusActive: "Activo",
  statusGrace: "Período de gracia",
  statusExpired: "Vencido",
  statusNotActive: "Inactivo",
  planGrace: "Período de gracia",
  planNgoFree: "Gratis sin fines de lucro",
  planAdmin: "Administrador",
  planMonthly: "Mensual",
  planAnnual: "Anual",
  planNone: "Ninguno",
  lockedNotice:
    "La marca personalizada requiere un Pase de Marca para esta universidad. Hasta activarlo, se muestra el aspecto predeterminado de You Teach You.",
  expiredSavedNotice:
    "Tu Pase de Marca ha terminado. Tus ajustes guardados se conservan y volverán al renovar.",
  graceNotice:
    "Tu marca actual tiene un período de gracia gratuito hasta {date}. Luego se mostrará el aspecto predeterminado hasta activar un Pase de Marca.",
  graceEndedNotice:
    "Tu período de gracia terminó el {date}. Tus ajustes guardados volverán al activar un Pase de Marca.",
  ngoCoveredNotice:
    "Cubierto gratis con tu pase sin fines de lucro aprobado para todas tus universidades.",
  adminCoveredNotice: "Cubierto gratis para universidades de administradores.",
  buyForUniversityButton: "Comprar Pase de Marca para esta universidad",
  renewForUniversityButton: "Renovar Pase de Marca",
  priceNotSetNote: "El precio aún no está definido — vuelve pronto.",
  logoLabel: "Logotipo de la universidad",
  logoUploadButton: "Subir logotipo (PNG, JPG, WebP, GIF)",
  logoReplaceButton: "Cambiar logotipo",
  logoRemoveButton: "Quitar logotipo",
  iconLabel: "Icono pequeño (pestaña y acceso directo sin conexión)",
  iconUploadButton: "Subir icono (PNG, JPG, WebP, GIF)",
  iconReplaceButton: "Cambiar icono",
  iconRemoveButton: "Quitar icono",
  bannerLabel: "Imagen de portada de la página principal",
  bannerUploadButton: "Subir portada (PNG, JPG, WebP, GIF)",
  bannerReplaceButton: "Cambiar portada",
  bannerRemoveButton: "Quitar portada",
  uploadingLabel: "Subiendo…",
  primaryColorLabel: "Color principal",
  accentColorLabel: "Color de acento",
  contrastPass: "Contraste legible ({ratio}:1)",
  contrastFail: "Demasiado claro — elige un color más oscuro (mín. 4.5:1; actual {ratio}:1)",
  fontLabel: "Fuente (integrada sin conexión)",
  footerHeading: "Pie de página de la universidad",
  footerTextLabel: "Texto breve del pie de página (máx. 160 caracteres)",
  footerLinksLabel: "Enlaces del pie de página (hasta 3 · solo https://)",
  footerWebsiteLabel: "Sitio web",
  footerContactLabel: "Contacto",
  footerPrivacyLabel: "Privacidad",
  previewHeading: "Vista previa en vivo",
  previewSampleButton: "Abrir curso",
  accountSectionHeading: "Pases de Marca por universidad",
  chooseUniversityLabel: "Elegir universidad",
  signedInUniversityHeading: "Iniciar sesión en {university}",
  signedInUniversitySubtitle:
    "Ingresa tu ID de estudiante y PIN abajo, o inicia sesión con tu cuenta para abrir {university}.",
  copyStudentSignInLink: "Copiar enlace de inicio de sesión estudiantil",
  studentSignInLinkCopied: "¡Enlace de inicio de sesión copiado!",
  adminPanelHeading: "Pases de Marca de universidades",
  swapChooseUniversityLabel: "Universidad que recibirá el Pase de Marca",
};

const FR: BrandingUiStrings = {
  ...EN,
  passName: "Pass Image de Marque",
  passDescription:
    "Offrez à une université son propre logo, icône, couleurs, bannière, police locale, pied de page et connexion étudiante personnalisée.",
  perUniversityNote:
    "Chaque université a besoin de son propre Pass Image de Marque. Le pass reste attaché à l'université.",
  sectionKicker: "Apparence et identité",
  sectionHeading: "Image de marque",
  statusActive: "Actif",
  statusGrace: "Période de grâce",
  statusExpired: "Expiré",
  statusNotActive: "Inactif",
  planGrace: "Période de grâce",
  planNgoFree: "Gratuit association",
  planAdmin: "Administrateur",
  planMonthly: "Mensuel",
  planAnnual: "Annuel",
  planNone: "Aucun",
  lockedNotice:
    "La personnalisation nécessite un Pass Image de Marque pour cette université. Sans pass, l'apparence par défaut de You Teach You s'affiche.",
  expiredSavedNotice:
    "Votre Pass Image de Marque a pris fin. Vos réglages sont conservés et reviendront dès le renouvellement.",
  graceNotice:
    "Votre personnalisation bénéficie d'une période de grâce gratuite jusqu'au {date}. Après cette date, l'apparence par défaut s'affichera jusqu'à l'activation d'un pass.",
  graceEndedNotice:
    "Votre période de grâce s'est terminée le {date}. Vos réglages conservés reviendront avec un Pass Image de Marque.",
  ngoCoveredNotice:
    "Couvert gratuitement grâce à votre pass associatif approuvé pour toutes vos universités.",
  adminCoveredNotice: "Couvert gratuitement pour les universités des administrateurs.",
  buyForUniversityButton: "Acheter le Pass Image de Marque pour cette université",
  renewForUniversityButton: "Renouveler le Pass Image de Marque",
  priceNotSetNote: "Les tarifs ne sont pas encore définis — revenez bientôt.",
  logoLabel: "Logo de l'université",
  iconLabel: "Petite icône (onglet et raccourci hors ligne)",
  bannerLabel: "Image bannière de la page d'accueil",
  uploadingLabel: "Téléversement…",
  primaryColorLabel: "Couleur principale",
  accentColorLabel: "Couleur d'accent",
  contrastPass: "Contraste lisible ({ratio}:1)",
  contrastFail: "Trop clair — choisissez une couleur plus sombre (min. 4,5:1 ; actuel {ratio}:1)",
  fontLabel: "Police intégrée (hors ligne)",
  footerHeading: "Pied de page de l'université",
  footerTextLabel: "Courte ligne de pied de page (160 caractères max.)",
  footerLinksLabel: "Liens de pied de page (3 max. · https:// uniquement)",
  footerWebsiteLabel: "Site web",
  footerContactLabel: "Contact",
  footerPrivacyLabel: "Confidentialité",
  previewHeading: "Aperçu en direct",
  previewSampleButton: "Ouvrir le cours",
  accountSectionHeading: "Pass Image de Marque par université",
  chooseUniversityLabel: "Choisir une université",
  signedInUniversityHeading: "Connexion à {university}",
  signedInUniversitySubtitle:
    "Saisissez votre identifiant étudiant et votre code PIN ci-dessous, ou connectez-vous pour accéder à {university}.",
  copyStudentSignInLink: "Copier le lien de connexion étudiant",
  studentSignInLinkCopied: "Lien de connexion copié !",
  adminPanelHeading: "Pass Image de Marque des universités",
  swapChooseUniversityLabel: "Université qui recevra le Pass Image de Marque",
};

const PT: BrandingUiStrings = {
  ...EN,
  passName: "Passe de Marca",
  passDescription:
    "Dê a uma universidade seu próprio logotipo, ícone, cores, banner, fonte local, rodapé e página de acesso estudantil personalizada.",
  perUniversityNote:
    "Cada universidade precisa do seu próprio Passe de Marca. O passe pertence à universidade.",
  sectionKicker: "Visual e identidade",
  sectionHeading: "Marca",
  statusActive: "Ativo",
  statusGrace: "Período de carência",
  statusExpired: "Expirado",
  statusNotActive: "Inativo",
  planGrace: "Período de carência",
  planNgoFree: "Grátis sem fins lucrativos",
  planAdmin: "Administrador",
  planMonthly: "Mensal",
  planAnnual: "Anual",
  planNone: "Nenhum",
  lockedNotice:
    "A marca personalizada requer um Passe de Marca para esta universidade. Sem o passe, o visual padrão do You Teach You é exibido.",
  expiredSavedNotice:
    "Seu Passe de Marca terminou. Suas configurações salvas permanecem guardadas e voltam ao renovar.",
  graceNotice:
    "Sua marca atual está em período de carência gratuito até {date}. Depois disso, será exibido o visual padrão até ativar um Passe de Marca.",
  graceEndedNotice:
    "O período de carência terminou em {date}. Suas configurações salvas voltarão assim que houver um Passe de Marca.",
  ngoCoveredNotice:
    "Coberto gratuitamente pelo seu passe sem fins lucrativos aprovado para todas as suas universidades.",
  adminCoveredNotice: "Coberto gratuitamente para universidades de administradores.",
  buyForUniversityButton: "Comprar Passe de Marca para esta universidade",
  renewForUniversityButton: "Renovar Passe de Marca",
  priceNotSetNote: "Os preços ainda não foram definidos — volte em breve.",
  logoLabel: "Logotipo da universidade",
  iconLabel: "Ícone pequeno (aba do navegador e atalho offline)",
  bannerLabel: "Imagem de banner da página inicial",
  uploadingLabel: "Enviando…",
  primaryColorLabel: "Cor principal",
  accentColorLabel: "Cor de destaque",
  contrastPass: "Contraste legível ({ratio}:1)",
  contrastFail: "Claro demais — escolha uma cor mais escura (mín. 4,5:1; atual {ratio}:1)",
  fontLabel: "Fonte integrada (offline)",
  footerHeading: "Rodapé da universidade",
  footerTextLabel: "Linha curta do rodapé (até 160 caracteres)",
  footerLinksLabel: "Links do rodapé (até 3 · apenas https://)",
  footerWebsiteLabel: "Site",
  footerContactLabel: "Contato",
  footerPrivacyLabel: "Privacidade",
  previewHeading: "Pré-visualização ao vivo",
  previewSampleButton: "Abrir curso",
  accountSectionHeading: "Passes de Marca por universidade",
  chooseUniversityLabel: "Escolher universidade",
  signedInUniversityHeading: "Entrar em {university}",
  signedInUniversitySubtitle:
    "Digite seu ID de estudante e PIN abaixo, ou entre com sua conta para abrir {university}.",
  copyStudentSignInLink: "Copiar link de acesso do estudante",
  studentSignInLinkCopied: "Link de acesso copiado!",
  adminPanelHeading: "Passes de Marca das universidades",
  swapChooseUniversityLabel: "Universidade que receberá o Passe de Marca",
};

const SW: BrandingUiStrings = {
  ...EN,
  passName: "Pasi ya Muonekano",
  passDescription:
    "Kipa chuo kikuu kimoja nembo yake, aikoni, rangi, bango, fonti ya ndani, kijachini na ukurasa wa kuingia wa wanafunzi.",
  perUniversityNote:
    "Kila chuo kinahitaji Pasi yake ya Muonekano. Pasi inabaki na chuo.",
  sectionKicker: "Muonekano wa chuo",
  sectionHeading: "Muonekano na chapa",
  statusActive: "Inatumika",
  statusGrace: "Muda wa neema",
  statusExpired: "Imeisha muda",
  statusNotActive: "Haitumiki",
  planGrace: "Muda wa neema",
  planNgoFree: "Bure kwa shirika lisilo la faida",
  planAdmin: "Msimamizi",
  planMonthly: "Kwa mwezi",
  planAnnual: "Kwa mwaka",
  planNone: "Hakuna",
  lockedNotice:
    "Muonekano maalum unahitaji Pasi ya Muonekano kwa chuo hiki. Bila pasi, muonekano wa kawaida wa You Teach You huonekana.",
  expiredSavedNotice:
    "Pasi yako ya Muonekano imeisha. Mipangilio yako iliyohifadhiwa inabaki salama na itarudi utakapohuisha.",
  graceNotice:
    "Muonekano wako uliopo uko katika muda wa neema bure hadi {date}. Baada ya hapo, muonekano wa kawaida utaonekana hadi upate Pasi ya Muonekano.",
  graceEndedNotice:
    "Muda wa neema uliisha {date}. Mipangilio yako itarudi utakapowasha Pasi ya Muonekano.",
  ngoCoveredNotice:
    "Imefunikwa bure na pasi yako ya shirika lisilo la faida kwa vyuo vyako vyote.",
  adminCoveredNotice: "Imefunikwa bure kwa vyuo vya wasimamizi.",
  buyForUniversityButton: "Nunua Pasi ya Muonekano kwa chuo hiki",
  renewForUniversityButton: "Huisha Pasi ya Muonekano",
  priceNotSetNote: "Bei bado haijawekwa — rudi tena hivi karibuni.",
  logoLabel: "Nembo ya chuo",
  iconLabel: "Aikoni ndogo (kichupo na njia ya mkato nje ya mtandao)",
  bannerLabel: "Picha ya bango la ukurasa wa mwanzo",
  uploadingLabel: "Inapakia…",
  primaryColorLabel: "Rangi kuu",
  accentColorLabel: "Rangi ya msisitizo",
  contrastPass: "Utofauti mzuri wa kusoma ({ratio}:1)",
  contrastFail: "Rangi nyepesi mno — chagua rangi nyeusi zaidi (angalau 4.5:1; sasa {ratio}:1)",
  fontLabel: "Fonti (imejumuishwa nje ya mtandao)",
  footerHeading: "Kijachini cha chuo",
  footerTextLabel: "Mstari mfupi wa kijachini (herufi hadi 160)",
  footerLinksLabel: "Viungo vya kijachini (hadi 3 · https:// pekee)",
  footerWebsiteLabel: "Tovuti",
  footerContactLabel: "Mawasiliano",
  footerPrivacyLabel: "Faragha",
  previewHeading: "Onyesho la moja kwa moja",
  previewSampleButton: "Fungua kozi",
  accountSectionHeading: "Pasi za Muonekano za vyuo",
  chooseUniversityLabel: "Chagua chuo",
  signedInUniversityHeading: "Ingia {university}",
  signedInUniversitySubtitle:
    "Weka Namba yako ya Mwanafunzi na PIN hapa chini, au ingia na akaunti yako kufungua {university}.",
  copyStudentSignInLink: "Nakili kiungo cha kuingia wanafunzi",
  studentSignInLinkCopied: "Kiungo kimenakiliwa!",
  adminPanelHeading: "Pasi za Muonekano za vyuo",
  swapChooseUniversityLabel: "Chuo kitakachopokea Pasi ya Muonekano",
};

const NY: BrandingUiStrings = {
  ...EN,
  passName: "Pasi ya Maonekedwe",
  passDescription:
    "Patsani yunivesite imodzi chizindikiro chake, chithunzi chaching'ono, mitundu, chithunzi chapamwamba, malembo, ndi tsamba lolowera la ophunzira.",
  perUniversityNote:
    "Yunivesite iliyonse imafunika Pasi yake ya Maonekedwe. Pasi imakhala ya yunivesiteyo.",
  sectionKicker: "Maonekedwe a yunivesite",
  sectionHeading: "Maonekedwe",
  statusActive: "Ikugwira ntchito",
  statusGrace: "Nthawi yachisomo",
  statusExpired: "Yatha",
  statusNotActive: "Sikugwira ntchito",
  planGrace: "Nthawi yachisomo",
  planNgoFree: "Yaulere ya bungwe lopanda phindu",
  planAdmin: "Woyang'anira",
  planMonthly: "Pamwezi",
  planAnnual: "Pachaka",
  planNone: "Palibe",
  lockedNotice:
    "Maonekedwe apadera amafuna Pasi ya Maonekedwe pa yunivesite ino. Popanda pasi, maonekedwe a You Teach You amawonekera.",
  expiredSavedNotice:
    "Pasi yanu ya Maonekedwe yatha. Zokonda zanu zasungidwa ndipo zibwerera mukonzanso.",
  graceNotice:
    "Maonekedwe anu ali pa nthawi yachisomo yaulere mpaka {date}. Pambuyo pake, maonekedwe a You Teach You adzawonekera mpaka mutakhala ndi Pasi ya Maonekedwe.",
  graceEndedNotice:
    "Nthawi yachisomo inatha pa {date}. Zokonda zanu zidzabwerera ndi Pasi ya Maonekedwe.",
  ngoCoveredNotice:
    "Yakuthandizidwa kwaulere ndi pasi yanu ya bungwe lopanda phindu pa yunivesite zanu zonse.",
  adminCoveredNotice: "Yaulere pa mayunivesite a oyang'anira.",
  buyForUniversityButton: "Gulani Pasi ya Maonekedwe ya yunivesite ino",
  renewForUniversityButton: "Konzanso Pasi ya Maonekedwe",
  priceNotSetNote: "Mtengo sunakhazikitsidwe — bweraninso posachedwa.",
  logoLabel: "Chizindikiro cha yunivesite",
  iconLabel: "Chithunzi chaching'ono (tabu ndi njira yachidule)",
  bannerLabel: "Chithunzi chapamwamba cha tsamba",
  uploadingLabel: "Ikukweza…",
  primaryColorLabel: "Mtundu waukulu",
  accentColorLabel: "Mtundu wowonjezera",
  contrastPass: "Mtundu wowerengeka ({ratio}:1)",
  contrastFail: "Wotuwa kwambiri — sankhani mtundu wakuda (osachepera 4.5:1; tsopano {ratio}:1)",
  fontLabel: "Mtundu wa malembo (opanda intaneti)",
  footerHeading: "Pansi pa tsamba la yunivesite",
  footerTextLabel: "Mzere waufupi (mpaka zilembo 160)",
  footerLinksLabel: "Maulalo apansi (mpaka 3 · https:// kokha)",
  footerWebsiteLabel: "Webusaiti",
  footerContactLabel: "Kulumikizana",
  footerPrivacyLabel: "Chinsinsi",
  previewHeading: "Kuwona pomwepo",
  previewSampleButton: "Tsegulani maphunziro",
  accountSectionHeading: "Mapasi a Maonekedwe a mayunivesite",
  chooseUniversityLabel: "Sankhani yunivesite",
  signedInUniversityHeading: "Lowani ku {university}",
  signedInUniversitySubtitle:
    "Lowetsani ID yanu ya wophunzira ndi PIN pansipa, kapena lowani ndi akaunti yanu kuti mutsegule {university}.",
  copyStudentSignInLink: "Kopera ulalo wolowera wa ophunzira",
  studentSignInLinkCopied: "Ulalo wakoperedwa!",
  adminPanelHeading: "Mapasi a Maonekedwe a mayunivesite",
  swapChooseUniversityLabel: "Yunivesite yoti ilandire Pasi ya Maonekedwe",
};

const BEM: BrandingUiStrings = {
  ...EN,
  passName: "Pasi ya Cimonekele",
  passDescription:
    "Peeleni yunivesite imo icishibilo cayo, akaicon, amalangi, icikope ca pamulu, ifilembo, na peji lya kwingililapo lya basambi.",
  perUniversityNote:
    "Yunivesite imo imo ifwile ukukwata Pasi yayo ya Cimonekele. Pasi ishalila pa yunivesite.",
  sectionKicker: "Cimonekele ca yunivesite",
  sectionHeading: "Cimonekele",
  statusActive: "Cilebomba",
  statusGrace: "Inshita ya luse",
  statusExpired: "Calyapwa",
  statusNotActive: "Tacilebomba",
  planGrace: "Inshita ya luse",
  planNgoFree: "Capela ca NGO",
  planAdmin: "Kacema wa webusaiti",
  planMonthly: "Pa mweshi",
  planAnnual: "Pa mwaka",
  planNone: "Tapali",
  lockedNotice:
    "Cimonekele caibela cifwaya Pasi ya Cimonekele ya iyi yunivesite. Nangu tapali pasi, cimonekele ca You Teach You e cimonwa.",
  expiredSavedNotice:
    "Pasi yenu ya Cimonekele yalyapwa. Ifyo mwasungile filasungwa bwino kabili fikabwela nga mwabwesesha pasi.",
  graceNotice:
    "Cimonekele cenu cili mu nshita ya luse capela ukufika {date}. Pa numa, cimonekele ca You Teach You cikamoneka mpaka mukwate Pasi ya Cimonekele.",
  graceEndedNotice:
    "Inshita ya luse yapwile pa {date}. Ifyo mwasungile fikabwela nga mwakwata Pasi ya Cimonekele.",
  ngoCoveredNotice:
    "Cali capela ku pasi yenu ya NGO iyapokelelwe pa mayunivesite yenu yonse.",
  adminCoveredNotice: "Capela pa mayunivesite ya bakacema.",
  buyForUniversityButton: "Shiteni Pasi ya Cimonekele ya iyi yunivesite",
  renewForUniversityButton: "Bwesesheni Pasi ya Cimonekele",
  priceNotSetNote: "Umutengo taulabikwa — bwelako nomba line.",
  logoLabel: "Icishibilo ca yunivesite",
  iconLabel: "Akaicon akanono (tabu na shortcut ya offline)",
  bannerLabel: "Icikope ca pamulu ca peji",
  uploadingLabel: "Cilekweza…",
  primaryColorLabel: "Ilangi likalamba",
  accentColorLabel: "Ilangi lya kulundapo",
  contrastPass: "Cilebelengeka bwino ({ratio}:1)",
  contrastFail: "Cabuta sana — saleni ilangi lyafiitilako (4.5:1; nomba {ratio}:1)",
  fontLabel: "Ifilembo (fyabikwa mu app)",
  footerHeading: "Panshi ya peji lya yunivesite",
  footerTextLabel: "Amashiwi ayanono (ukufika ifilembo 160)",
  footerLinksLabel: "Amalinki ya panshi (ukufika 3 · https:// fye)",
  footerWebsiteLabel: "Webusaiti",
  footerContactLabel: "Ukutuma",
  footerPrivacyLabel: "Inkaama",
  previewHeading: "Ukulolesha nomba line",
  previewSampleButton: "Isuleni isambililo",
  accountSectionHeading: "Amapasi ya Cimonekele ya mayunivesite",
  chooseUniversityLabel: "Saleni yunivesite",
  signedInUniversityHeading: "Ingileni mu {university}",
  signedInUniversitySubtitle:
    "Lembeni ID yenu ya musambi na PIN panshi, nangu ingileni na akaunti yenu pa kwisula {university}.",
  copyStudentSignInLink: "Kopeni linki ya kwingililapo abasambi",
  studentSignInLinkCopied: "Linki yakopwa!",
  adminPanelHeading: "Amapasi ya Cimonekele ya mayunivesite",
  swapChooseUniversityLabel: "Yunivesite iikapoka Pasi ya Cimonekele",
};

const DICTIONARIES: Record<BrandingUiLanguage, BrandingUiStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export function resolveBrandingUiLanguage(
  languageTag?: string,
): BrandingUiLanguage {
  const norm = normalizeLanguageTag(languageTag);
  const primary = getPrimaryLanguageSubtag(norm).toLowerCase();
  if (primary === "es") return "es";
  if (primary === "fr") return "fr";
  if (primary === "pt") return "pt";
  if (primary === "sw") return "sw";
  if (primary === "ny") return "ny";
  if (primary === "bem") return "bem";
  return "en";
}

export function getBrandingUiStrings(languageTag?: string): BrandingUiStrings {
  return DICTIONARIES[resolveBrandingUiLanguage(languageTag)];
}

export function formatBrandingString(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) =>
    vars[k] !== undefined ? String(vars[k]) : "",
  );
}

export function formatBrandingStatusLabel(
  s: BrandingUiStrings,
  reason: UniversityPassStatusReason,
  isGracePeriod = false,
): string {
  if (reason === "active") {
    return isGracePeriod ? s.statusGrace : s.statusActive;
  }
  if (reason === "expired") return s.statusExpired;
  return s.statusNotActive;
}

export function formatBrandingPlanLabel(
  s: BrandingUiStrings,
  plan?: UniversityPassPlan,
  coveredBy?: UniversityPassCoverageSource,
): string {
  if (coveredBy === "admin") return s.planAdmin;
  if (coveredBy === "ngo-free" || plan === "ngo-free") return s.planNgoFree;
  if (coveredBy === "grace" || plan === "grace") return s.planGrace;
  if (plan === "annual") return s.planAnnual;
  if (plan === "monthly") return s.planMonthly;
  return s.planNone;
}
