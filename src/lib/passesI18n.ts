import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";
import type { PassKind, PassPlan } from "./types.ts";
import type { PassStatusReason } from "./vetting.ts";

export type PassesUiLanguage = "en" | "es" | "fr" | "pt" | "sw" | "ny" | "bem";

export interface PassesUiStrings {
  passesHeading: string;
  passesKicker: string;
  passesSubtitle: string;
  studentAccountFreeNote: string;
  passNames: Record<PassKind, string>;
  passDescriptions: Record<PassKind, string>;
  statusActive: string;
  statusExpired: string;
  statusNotActive: string;
  statusNotApproved: string;
  statusStudentAccount: string;
  planLabel: string;
  planMonthly: string;
  planAnnual: string;
  planNgoFree: string;
  planAdmin: string;
  planNone: string;
  expiryLabel: string;
  noExpiry: string;
  expiresOn: string;
  endedOn: string;
  requiresApprovalNote: string;
  buyPassButton: string;
  renewPassButton: string;
  managePassesLink: string;
  priceNotSetNote: string;
  choosePlanHeading: string;
  paymentMethodHeading: string;
  checkoutCanceled: string;
  checkoutProcessing: string;
  payButton: string;
  stripeLiveNote: string;
  sandboxNote: string;
  passActivatedNotice: string;
  sandboxActivatedNotice: string;
  ngoKicker: string;
  ngoHeading: string;
  ngoDescription: string;
  ngoPendingNote: string;
  ngoApprovedHeading: string;
  ngoApprovedNote: string;
  ngoOrgNameLabel: string;
  ngoUploadProofLabel: string;
  ngoUploadedLabel: string;
  ngoSubmitButton: string;
  ngoSubmittedNotice: string;
  ngoRejectedPrefix: string;
  donationHeading: string;
  donationDismiss: string;
  donationBody: string;
  donationButton: string;
  lockedPublishNote: string;
  lockedPublishExpiredNote: string;
  lockedPublishPendingNote: string;
  lockedVoiceNote: string;
  lockedVoiceExpiredNote: string;
  lockedCertNote: string;
  lockedCertExpiredNote: string;
  lockedCertPendingNote: string;
  lockedBuilderNote: string;
  lockedBuilderExpiredNote: string;
  buyThisPassLink: string;
  adminPassesHeading: string;
  adminGrantMonthly: string;
  adminGrantAnnual: string;
  adminGrantNgo: string;
  adminExtendMonth: string;
  adminExtendYear: string;
  adminRevoke: string;
  adminApproveNgoAllFour: string;
  adminRejectNgo: string;
  adminStudentNoPasses: string;
  signInToManagePasses: string;
  signInButton: string;
}

const EN: PassesUiStrings = {
  passesHeading: "Your passes",
  passesKicker: "Four separate passes",
  passesSubtitle:
    "Private study is always free. Buy only the passes you need — each has its own plan and expiry date.",
  studentAccountFreeNote:
    "Student ID and PIN accounts are always free for learning and never pay for passes.",
  passNames: {
    publishing: "Publishing Pass",
    voice: "Enhanced Voice Pass",
    certificates: "Certificate Pass",
    builder: "Builder Pass",
  },
  passDescriptions: {
    publishing:
      "Publish and share universities and courses, create student ID and PIN accounts, and upload course files.",
    voice:
      "Switch to ElevenLabs enhanced voice for read-aloud and make cached enhanced lesson audio.",
    certificates:
      "Confirm course completion and issue verifiable completion certificates for your university.",
    builder:
      "Generate draft universities, courses, quizzes, and translations with Prompt to Build.",
  },
  statusActive: "Active",
  statusExpired: "Expired",
  statusNotActive: "Not active",
  statusNotApproved: "Waiting for approval",
  statusStudentAccount: "Free learner account",
  planLabel: "Plan",
  planMonthly: "Monthly",
  planAnnual: "Annual",
  planNgoFree: "Free not-for-profit",
  planAdmin: "Site admin",
  planNone: "None",
  expiryLabel: "Expiry",
  noExpiry: "No expiry",
  expiresOn: "Active until {date}",
  endedOn: "Ended on {date}",
  requiresApprovalNote: "Also requires creator approval.",
  buyPassButton: "Buy pass",
  renewPassButton: "Renew pass",
  managePassesLink: "View all passes",
  priceNotSetNote: "Pricing is not set yet — check back soon.",
  choosePlanHeading: "Choose a plan",
  paymentMethodHeading: "Payment method",
  checkoutCanceled: "Checkout canceled. No charge was made.",
  checkoutProcessing: "Processing…",
  payButton: "Buy {pass} ({price})",
  stripeLiveNote: "Processed securely via Stripe Checkout.",
  sandboxNote:
    "Sandbox checkout active (add STRIPE_SECRET_KEY in .env.local for live Stripe).",
  passActivatedNotice: "{pass} activated.",
  sandboxActivatedNotice:
    "Sandbox {pass} activated (configure STRIPE_SECRET_KEY in .env.local for live charges).",
  ngoKicker: "Not-for-profit or NGO?",
  ngoHeading: "Apply for all four passes free",
  ngoDescription:
    "Registered charities, community schools, and NGOs receive all four passes free (Publishing, Enhanced Voice, Certificates, and Builder) with standard usage limits.",
  ngoPendingNote: "Your not-for-profit application is pending administrator review.",
  ngoApprovedHeading: "Your free not-for-profit passes are active",
  ngoApprovedNote:
    "All four passes (Publishing, Enhanced Voice, Certificates, and Builder) are active with no ongoing fees. Standard usage limits still apply.",
  ngoOrgNameLabel: "Organization name *",
  ngoUploadProofLabel: "Upload proof of NGO status (PDF/image)",
  ngoUploadedLabel: "Uploaded: {name}",
  ngoSubmitButton: "Submit NGO application",
  ngoSubmittedNotice:
    "Submitted your not-for-profit proof. An administrator will review it alongside your creator vetting.",
  ngoRejectedPrefix: "Previous NGO application not approved:",
  donationHeading: "Optional community support",
  donationDismiss: "Dismiss",
  donationBody:
    "Your not-for-profit passes are free with no ongoing fees. If You Teach You helps your mission, you can optionally make a one-time contribution to help cover hosting and moderation.",
  donationButton: "Make a one-time donation",
  lockedPublishNote:
    "Publishing and sharing universities requires a Publishing Pass.",
  lockedPublishExpiredNote:
    "Your Publishing Pass has ended. Renew it to publish and share universities.",
  lockedPublishPendingNote:
    "Your Publishing Pass is recorded. Publishing unlocks once an administrator approves your account.",
  lockedVoiceNote:
    "Enhanced voice (ElevenLabs) requires an Enhanced Voice Pass. Your device voice and teacher recordings stay free.",
  lockedVoiceExpiredNote:
    "Your Enhanced Voice Pass has ended, so read-aloud has switched back to your device voice.",
  lockedCertNote:
    "Issuing new certificates requires a Certificate Pass for this university. Existing certificates stay valid and verifiable.",
  lockedCertExpiredNote:
    "This university's Certificate Pass has ended. Renew it to issue new certificates; existing ones stay valid.",
  lockedCertPendingNote:
    "Issuing certificates requires an approved creator account and an active Certificate Pass.",
  lockedBuilderNote:
    "Prompt to Build requires a Builder Pass. Manual university and course creation stays free.",
  lockedBuilderExpiredNote:
    "Your Builder Pass has ended. Renew it to generate new drafts with Prompt to Build.",
  buyThisPassLink: "Buy {pass}",
  adminPassesHeading: "Passes",
  adminGrantMonthly: "Grant 1 mo",
  adminGrantAnnual: "Grant 1 yr",
  adminGrantNgo: "NGO free",
  adminExtendMonth: "+1 mo",
  adminExtendYear: "+1 yr",
  adminRevoke: "Revoke",
  adminApproveNgoAllFour: "Approve NGO (All 4 passes free)",
  adminRejectNgo: "Reject NGO",
  adminStudentNoPasses: "Student ID/PIN account (never holds passes)",
  signInToManagePasses: "Sign in to view or buy passes",
  signInButton: "Sign in",
};

const ES: PassesUiStrings = {
  ...EN,
  passesHeading: "Tus pases",
  passesKicker: "Cuatro pases independientes",
  passesSubtitle:
    "El estudio privado siempre es gratuito. Compra solo los pases que necesites: cada uno tiene su propio plan y fecha de vencimiento.",
  studentAccountFreeNote:
    "Las cuentas con ID de estudiante y PIN siempre son gratuitas para aprender y nunca pagan por pases.",
  passNames: {
    publishing: "Pase de Publicación",
    voice: "Pase de Voz Mejorada",
    certificates: "Pase de Certificados",
    builder: "Pase de Constructor",
  },
  passDescriptions: {
    publishing:
      "Publica y comparte universidades y cursos, crea cuentas de estudiante con ID y PIN y sube archivos del curso.",
    voice:
      "Activa la voz mejorada de ElevenLabs para lectura en voz alta y genera audio guardado para las lecciones.",
    certificates:
      "Confirma la finalización de cursos y emite certificados verificables para tu universidad.",
    builder:
      "Genera borradores de universidades, cursos, cuestionarios y traducciones con Prompt to Build.",
  },
  statusActive: "Activo",
  statusExpired: "Vencido",
  statusNotActive: "Inactivo",
  statusNotApproved: "Esperando aprobación",
  statusStudentAccount: "Cuenta gratuita de estudiante",
  planLabel: "Plan",
  planMonthly: "Mensual",
  planAnnual: "Anual",
  planNgoFree: "ONG gratuita",
  planAdmin: "Administrador",
  planNone: "Ninguno",
  expiryLabel: "Vencimiento",
  noExpiry: "Sin vencimiento",
  expiresOn: "Activo hasta {date}",
  endedOn: "Venció el {date}",
  requiresApprovalNote: "También requiere aprobación de creador.",
  buyPassButton: "Comprar pase",
  renewPassButton: "Renovar pase",
  managePassesLink: "Ver todos los pases",
  priceNotSetNote: "El precio aún no está definido; vuelve pronto.",
  choosePlanHeading: "Elige un plan",
  paymentMethodHeading: "Método de pago",
  checkoutCanceled: "Pago cancelado. No se realizó ningún cargo.",
  checkoutProcessing: "Procesando…",
  payButton: "Comprar {pass} ({price})",
  ngoKicker: "¿Organización sin fines de lucro u ONG?",
  ngoHeading: "Solicita los cuatro pases gratis",
  ngoDescription:
    "Las organizaciones sin fines de lucro, escuelas comunitarias y ONG aprobadas reciben los cuatro pases gratis con límites de uso estándar.",
  ngoPendingNote: "Tu solicitud de ONG está pendiente de revisión.",
  ngoApprovedHeading: "Tus pases gratuitos de ONG están activos",
  ngoApprovedNote:
    "Los cuatro pases están activos sin cuotas continuas. Se aplican los límites de uso habituales.",
  ngoSubmitButton: "Enviar solicitud de ONG",
  donationHeading: "Apoyo comunitario opcional",
  donationDismiss: "Cerrar",
  donationButton: "Hacer una donación única",
  lockedPublishNote: "Publicar y compartir universidades requiere un Pase de Publicación.",
  lockedPublishExpiredNote: "Tu Pase de Publicación venció. Renuévalo para publicar.",
  lockedPublishPendingNote: "Tu Pase de Publicación está activo; se habilitará al aprobar tu cuenta.",
  lockedVoiceNote:
    "La voz mejorada (ElevenLabs) requiere un Pase de Voz Mejorada. La voz del dispositivo sigue siendo gratis.",
  lockedVoiceExpiredNote:
    "Tu Pase de Voz Mejorada venció; la lectura volvió a la voz del dispositivo.",
  lockedCertNote:
    "Emitir nuevos certificados requiere un Pase de Certificados para esta universidad. Los emitidos siguen siendo válidos.",
  lockedCertExpiredNote:
    "El Pase de Certificados de esta universidad venció. Los certificados emitidos siguen verificándose.",
  lockedCertPendingNote:
    "Emitir certificados requiere una cuenta aprobada y un Pase de Certificados activo.",
  lockedBuilderNote:
    "Prompt to Build requiere un Pase de Constructor. Crear cursos manualmente sigue siendo gratis.",
  lockedBuilderExpiredNote:
    "Tu Pase de Constructor venció. Renuévalo para generar nuevos borradores.",
  buyThisPassLink: "Comprar {pass}",
  adminPassesHeading: "Pases",
  adminGrantMonthly: "Dar 1 mes",
  adminGrantAnnual: "Dar 1 año",
  adminGrantNgo: "ONG gratis",
  adminExtendMonth: "+1 mes",
  adminExtendYear: "+1 año",
  adminRevoke: "Revocar",
  adminApproveNgoAllFour: "Aprobar ONG (4 pases gratis)",
  adminRejectNgo: "Rechazar ONG",
  signInToManagePasses: "Inicia sesión para ver o comprar pases",
  signInButton: "Iniciar sesión",
};

const FR: PassesUiStrings = {
  ...EN,
  passesHeading: "Vos pass",
  passesKicker: "Quatre pass séparés",
  passesSubtitle:
    "L'étude privée est toujours gratuite. Achetez uniquement les pass dont vous avez besoin — chacun a son propre forfait et sa date d'expiration.",
  studentAccountFreeNote:
    "Les comptes élève (identifiant et code PIN) sont toujours gratuits et ne paient jamais de pass.",
  passNames: {
    publishing: "Pass Publication",
    voice: "Pass Voix Améliorée",
    certificates: "Pass Certificats",
    builder: "Pass Créateur IA",
  },
  passDescriptions: {
    publishing:
      "Publier et partager des universités et cours, créer des comptes élève (ID/PIN) et téléverser des fichiers de cours.",
    voice:
      "Activer la voix améliorée ElevenLabs pour la lecture audio et générer l'audio mis en cache.",
    certificates:
      "Confirmer la réussite d'un cours et délivrer des certificats vérifiables pour votre université.",
    builder:
      "Générer des brouillons d'universités, cours, quiz et traductions avec Prompt to Build.",
  },
  statusActive: "Actif",
  statusExpired: "Expiré",
  statusNotActive: "Inactif",
  statusNotApproved: "En attente d'approbation",
  statusStudentAccount: "Compte apprenant gratuit",
  planLabel: "Forfait",
  planMonthly: "Mensuel",
  planAnnual: "Annuel",
  planNgoFree: "Association gratuite",
  planAdmin: "Administrateur",
  planNone: "Aucun",
  expiryLabel: "Expiration",
  noExpiry: "Sans expiration",
  expiresOn: "Actif jusqu'au {date}",
  endedOn: "Expiré le {date}",
  requiresApprovalNote: "Nécessite aussi l'approbation du compte créateur.",
  buyPassButton: "Acheter le pass",
  renewPassButton: "Renouveler",
  managePassesLink: "Voir tous les pass",
  priceNotSetNote: "Le tarif n'est pas encore défini — revenez bientôt.",
  choosePlanHeading: "Choisir un forfait",
  paymentMethodHeading: "Moyen de paiement",
  checkoutCanceled: "Paiement annulé. Aucun montant n'a été débité.",
  checkoutProcessing: "Traitement…",
  payButton: "Acheter {pass} ({price})",
  ngoKicker: "Association ou ONG ?",
  ngoHeading: "Demander les quatre pass gratuits",
  ngoDescription:
    "Les associations, écoles communautaires et ONG agréées reçoivent gratuitement les quatre pass dans les limites d'usage standard.",
  ngoPendingNote: "Votre demande d'ONG est en attente de validation.",
  ngoApprovedHeading: "Vos pass gratuits ONG sont actifs",
  ngoApprovedNote:
    "Les quatre pass sont actifs sans frais récurrents. Les limites d'usage standard s'appliquent.",
  ngoSubmitButton: "Envoyer la demande ONG",
  donationHeading: "Soutien communautaire facultatif",
  donationDismiss: "Fermer",
  donationButton: "Faire un don ponctuel",
  lockedPublishNote: "Publier et partager une université nécessite un Pass Publication.",
  lockedPublishExpiredNote: "Votre Pass Publication a expiré. Renouvelez-le pour publier.",
  lockedPublishPendingNote: "Votre Pass Publication est enregistré; il s'activera après approbation.",
  lockedVoiceNote:
    "La voix améliorée (ElevenLabs) nécessite un Pass Voix Améliorée. La voix de l'appareil reste gratuite.",
  lockedVoiceExpiredNote:
    "Votre Pass Voix Améliorée a expiré; retour à la voix de l'appareil.",
  lockedCertNote:
    "Délivrer de nouveaux certificats nécessite un Pass Certificats pour cette université. Les certificats déjà émis restent valides.",
  lockedCertExpiredNote:
    "Le Pass Certificats de cette université a expiré. Les certificats déjà émis restent vérifiables.",
  lockedCertPendingNote:
    "Délivrer des certificats nécessite un compte approuvé et un Pass Certificats actif.",
  lockedBuilderNote:
    "Prompt to Build nécessite un Pass Créateur IA. La création manuelle reste gratuite.",
  lockedBuilderExpiredNote:
    "Votre Pass Créateur IA a expiré. Renouvelez-le pour générer de nouveaux brouillons.",
  buyThisPassLink: "Acheter {pass}",
  adminPassesHeading: "Pass",
  adminGrantMonthly: "Accorder 1 mois",
  adminGrantAnnual: "Accorder 1 an",
  adminGrantNgo: "ONG gratuit",
  adminExtendMonth: "+1 mois",
  adminExtendYear: "+1 an",
  adminRevoke: "Révoquer",
  adminApproveNgoAllFour: "Approuver ONG (4 pass gratuits)",
  adminRejectNgo: "Refuser ONG",
  signInToManagePasses: "Connectez-vous pour gérer ou acheter des pass",
  signInButton: "Se connecter",
};

const PT: PassesUiStrings = {
  ...EN,
  passesHeading: "Seus passes",
  passesKicker: "Quatro passes separados",
  passesSubtitle:
    "O estudo privado é sempre gratuito. Compre apenas os passes de que precisa — cada um tem seu próprio plano e validade.",
  studentAccountFreeNote:
    "Contas de estudante com ID e PIN são sempre gratuitas para aprender e nunca pagam por passes.",
  passNames: {
    publishing: "Passe de Publicação",
    voice: "Passe de Voz Melhorada",
    certificates: "Passe de Certificados",
    builder: "Passe de Construtor",
  },
  passDescriptions: {
    publishing:
      "Publicar e compartilhar universidades e cursos, criar contas de estudante com ID e PIN e enviar arquivos do curso.",
    voice:
      "Ativar a voz melhorada do ElevenLabs para leitura em voz alta e gerar áudio salvo das aulas.",
    certificates:
      "Confirmar conclusão de cursos e emitir certificados verificáveis para sua universidade.",
    builder:
      "Gerar rascunhos de universidades, cursos, questionários e traduções com o Prompt to Build.",
  },
  statusActive: "Ativo",
  statusExpired: "Expirado",
  statusNotActive: "Inativo",
  statusNotApproved: "Aguardando aprovação",
  statusStudentAccount: "Conta gratuita de estudante",
  planLabel: "Plano",
  planMonthly: "Mensal",
  planAnnual: "Anual",
  planNgoFree: "ONG gratuita",
  planAdmin: "Administrador",
  planNone: "Nenhum",
  expiryLabel: "Validade",
  noExpiry: "Sem validade",
  expiresOn: "Ativo até {date}",
  endedOn: "Expirou em {date}",
  requiresApprovalNote: "Também requer aprovação de criador.",
  buyPassButton: "Comprar passe",
  renewPassButton: "Renovar passe",
  managePassesLink: "Ver todos os passes",
  priceNotSetNote: "O preço ainda não foi definido — volte em breve.",
  choosePlanHeading: "Escolha um plano",
  paymentMethodHeading: "Forma de pagamento",
  checkoutCanceled: "Pagamento cancelado. Nenhuma cobrança foi feita.",
  checkoutProcessing: "Processando…",
  payButton: "Comprar {pass} ({price})",
  ngoKicker: "Organização sem fins lucrativos ou ONG?",
  ngoHeading: "Solicite os quatro passes grátis",
  ngoDescription:
    "ONGs, escolas comunitárias e instituições sem fins lucrativos aprovadas recebem todos os quatro passes gratuitamente com os limites padrão.",
  ngoPendingNote: "Sua solicitação de ONG está aguardando análise.",
  ngoApprovedHeading: "Seus passes gratuitos de ONG estão ativos",
  ngoApprovedNote:
    "Todos os quatro passes estão ativos sem taxas contínuas. Os limites de uso padrão continuam valendo.",
  ngoSubmitButton: "Enviar solicitação de ONG",
  donationHeading: "Apoio comunitário opcional",
  donationDismiss: "Dispensar",
  donationButton: "Fazer doação única",
  lockedPublishNote: "Publicar e compartilhar universidades requer um Passe de Publicação.",
  lockedPublishExpiredNote: "Seu Passe de Publicação expirou. Renove-o para publicar.",
  lockedPublishPendingNote: "Seu Passe de Publicação está registrado e será liberado após aprovação.",
  lockedVoiceNote:
    "A voz melhorada (ElevenLabs) requer um Passe de Voz Melhorada. A voz do dispositivo continua gratuita.",
  lockedVoiceExpiredNote:
    "Seu Passe de Voz Melhorada expirou; a leitura voltou para a voz do dispositivo.",
  lockedCertNote:
    "Emitir novos certificados requer um Passe de Certificados para esta universidade. Os certificados já emitidos continuam válidos.",
  lockedCertExpiredNote:
    "O Passe de Certificados desta universidade expirou. Os certificados emitidos continuam verificáveis.",
  lockedCertPendingNote:
    "Emitir certificados requer conta aprovada e Passe de Certificados ativo.",
  lockedBuilderNote:
    "O Prompt to Build requer um Passe de Construtor. Criar cursos manualmente continua gratuito.",
  lockedBuilderExpiredNote:
    "Seu Passe de Construtor expirou. Renove-o para gerar novos rascunhos.",
  buyThisPassLink: "Comprar {pass}",
  adminPassesHeading: "Passes",
  adminGrantMonthly: "Dar 1 mês",
  adminGrantAnnual: "Dar 1 ano",
  adminGrantNgo: "ONG grátis",
  adminExtendMonth: "+1 mês",
  adminExtendYear: "+1 ano",
  adminRevoke: "Revogar",
  adminApproveNgoAllFour: "Aprovar ONG (4 passes grátis)",
  adminRejectNgo: "Rejeitar ONG",
  signInToManagePasses: "Entre para ver ou comprar passes",
  signInButton: "Entrar",
};

const SW: PassesUiStrings = {
  ...EN,
  passesHeading: "Pasi zako",
  passesKicker: "Pasi nne tofauti",
  passesSubtitle:
    "Masomo ya faragha ni bure daima. Nunua pasi unazohitaji pekee — kila moja ina mpango wake na tarehe ya mwisho.",
  studentAccountFreeNote:
    "Akaunti za mwanafunzi zenye kitambulisho na PIN ni bure daima kwa kujifunza na hazilipii pasi kamwe.",
  passNames: {
    publishing: "Pasi ya Kuchapisha",
    voice: "Pasi ya Sauti Bora",
    certificates: "Pasi ya Vyeti",
    builder: "Pasi ya Mjenzi",
  },
  passDescriptions: {
    publishing:
      "Chapisha na shiriki vyuo na kozi, unda akaunti za wanafunzi za ID na PIN, na pakia faili za kozi.",
    voice:
      "Washa sauti bora ya ElevenLabs kwa kusoma kwa sauti na utengeneze sauti iliyohifadhiwa ya masomo.",
    certificates:
      "Thibitisha kukamilika kwa kozi na utoe vyeti vinavyoweza kuthibitishwa kwa chuo chako.",
    builder:
      "Tengeneza rasimu za vyuo, kozi, majaribio na tafsiri kwa Prompt to Build.",
  },
  statusActive: "Inatumika",
  statusExpired: "Imeisha muda",
  statusNotActive: "Haitumiki",
  statusNotApproved: "Inasubiri idhini",
  statusStudentAccount: "Akaunti ya mwanafunzi ya bure",
  planLabel: "Mpango",
  planMonthly: "Kila mwezi",
  planAnnual: "Kila mwaka",
  planNgoFree: "Shirika lisilo la faida (bure)",
  planAdmin: "Msimamizi",
  planNone: "Hakuna",
  expiryLabel: "Mwisho",
  noExpiry: "Haina mwisho",
  expiresOn: "Inatumika hadi {date}",
  endedOn: "Iliisha {date}",
  requiresApprovalNote: "Inahitaji pia idhini ya muundaji.",
  buyPassButton: "Nunua pasi",
  renewPassButton: "Fanya upya pasi",
  managePassesLink: "Tazama pasi zote",
  priceNotSetNote: "Bei bado haijawekwa — angalia tena hivi karibuni.",
  choosePlanHeading: "Chagua mpango",
  paymentMethodHeading: "Njia ya malipo",
  checkoutCanceled: "Malipo yameghairiwa. Hakuna malipo yaliyotozwa.",
  checkoutProcessing: "Inashughulikia…",
  payButton: "Nunua {pass} ({price})",
  ngoKicker: "Shirika lisilo la faida au NGO?",
  ngoHeading: "Omba pasi zote nne bure",
  ngoDescription:
    "Mashirika yasiyo ya faida, shule za jamii na NGO zilizoidhinishwa hupata pasi zote nne bure kwa vikomo vya kawaida.",
  ngoPendingNote: "Ombi lako la NGO linasubiri ukaguzi wa msimamizi.",
  ngoApprovedHeading: "Pasi zako za bure za NGO zinatumika",
  ngoApprovedNote:
    "Pasi zote nne zinatumika bila ada za mara kwa mara. Vikomo vya matumizi vya kawaida bado vinatumika.",
  ngoSubmitButton: "Wasilisha ombi la NGO",
  donationHeading: "Mchango wa hiari wa jamii",
  donationDismiss: "Funga",
  donationButton: "Toa mchango wa mara moja",
  lockedPublishNote: "Kuchapisha na kushiriki vyuo kunahitaji Pasi ya Kuchapisha.",
  lockedPublishExpiredNote: "Pasi yako ya Kuchapisha imeisha muda. Ifanye upya kuchapisha.",
  lockedPublishPendingNote: "Pasi yako ya Kuchapisha imesajiliwa; itafunguka baada ya idhini.",
  lockedVoiceNote:
    "Sauti bora (ElevenLabs) inahitaji Pasi ya Sauti Bora. Sauti ya kifaa na rekodi za mwalimu zinabaki bure.",
  lockedVoiceExpiredNote:
    "Pasi yako ya Sauti Bora imeisha muda; kusoma kumerudi kwenye sauti ya kifaa.",
  lockedCertNote:
    "Kutoa vyeti vipya kunahitaji Pasi ya Vyeti kwa chuo hiki. Vyeti vilivyotolewa awali vinabaki halali.",
  lockedCertExpiredNote:
    "Pasi ya Vyeti ya chuo hiki imeisha muda. Vyeti vya awali bado vinathibitishwa.",
  lockedCertPendingNote:
    "Kutoa vyeti kunahitaji akaunti iliyoidhinishwa na Pasi ya Vyeti inayotumika.",
  lockedBuilderNote:
    "Prompt to Build inahitaji Pasi ya Mjenzi. Kuunda kozi kwa mkono kunabaki bure.",
  lockedBuilderExpiredNote:
    "Pasi yako ya Mjenzi imeisha muda. Ifanye upya kutengeneza rasimu mpya.",
  buyThisPassLink: "Nunua {pass}",
  adminPassesHeading: "Pasi",
  adminGrantMonthly: "Toa mwezi 1",
  adminGrantAnnual: "Toa mwaka 1",
  adminGrantNgo: "NGO bure",
  adminExtendMonth: "+mwezi 1",
  adminExtendYear: "+mwaka 1",
  adminRevoke: "Batilisha",
  adminApproveNgoAllFour: "Idhinisha NGO (Pasi 4 bure)",
  adminRejectNgo: "Kataa NGO",
  signInToManagePasses: "Ingia ili kuona au kununua pasi",
  signInButton: "Ingia",
};

const NY: PassesUiStrings = {
  ...EN,
  passesHeading: "Ziphaso zanu",
  passesKicker: "Ziphaso zinayi zosiyana",
  passesSubtitle:
    "Kuphunzira kwachinsinsi ndi kwaulere nthawi zonse. Gulani ziphaso zomwe mukufuna zokha — chilichonse chili ndi ndondomeko yake ndi tsiku lotha.",
  studentAccountFreeNote:
    "Maakaunti a ophunzira a ID ndi PIN ndi aulere nthawi zonse ndipo samalipira ziphaso.",
  passNames: {
    publishing: "Chiphaso Chofalitsa",
    voice: "Chiphaso cha Mawu Abwino",
    certificates: "Chiphaso cha Zikalata",
    builder: "Chiphaso cha Womanga",
  },
  passDescriptions: {
    publishing:
      "Falitsani ndi kugawana mayunivesite ndi maphunziro, pangani maakaunti a ID ndi PIN, ndi kukweza mafayilo a maphunziro.",
    voice:
      "Yatsani mawu abwino a ElevenLabs powerenga mokweza ndikupanga mawu osungidwa a maphunziro.",
    certificates:
      "Tsimikizirani kumaliza maphunziro ndi kupereka zikalata zotsimikizika ku yunivesite yanu.",
    builder:
      "Pangani mapulani a mayunivesite, maphunziro, mafunso ndi kumasulira ndi Prompt to Build.",
  },
  statusActive: "Ikugwira ntchito",
  statusExpired: "Yatha nthawi",
  statusNotActive: "Sikugwira ntchito",
  statusNotApproved: "Ikudikira chivomerezo",
  statusStudentAccount: "Akaunti yaulere ya wophunzira",
  planLabel: "Ndondomeko",
  planMonthly: "Pamwezi",
  planAnnual: "Pachaka",
  planNgoFree: "Bungwe laulere (NGO)",
  planAdmin: "Woyang'anira",
  planNone: "Palibe",
  expiryLabel: "Kutha",
  noExpiry: "Sichitha",
  expiresOn: "Ikugwira mpaka {date}",
  endedOn: "Inatha pa {date}",
  requiresApprovalNote: "Imafuna chivomerezo cha woyang'anira.",
  buyPassButton: "Gulani chiphaso",
  renewPassButton: "Konzeretsani chiphaso",
  managePassesLink: "Onani ziphaso zonse",
  priceNotSetNote: "Mtengo sunakhazikitsidwe — bwerani posachedwa.",
  choosePlanHeading: "Sankhani ndondomeko",
  paymentMethodHeading: "Njira yolipirira",
  checkoutCanceled: "Malipiro ayimitsidwa. Palibe ndalama yomwe yachotsedwa.",
  checkoutProcessing: "Ikukonza…",
  payButton: "Gulani {pass} ({price})",
  ngoKicker: "Bungwe lopanda phindu kapena NGO?",
  ngoHeading: "Pemphani ziphaso zonse zinayi zaulere",
  ngoDescription:
    "Mabungwe opanda phindu ndi masukulu ammudzi ovomerezedwa amalandira ziphaso zonse zinayi zaulere.",
  ngoPendingNote: "Pempho lanu la NGO likudikira kuunikidwa.",
  ngoApprovedHeading: "Ziphaso zanu zaulere za NGO zikugwira ntchito",
  ngoApprovedNote:
    "Ziphaso zonse zinayi zikugwira ntchito popanda malipiro. Malire ogwiritsira ntchito akupitilira.",
  ngoSubmitButton: "Tumizani pempho la NGO",
  donationHeading: "Thandizo laulere lamudzi",
  donationDismiss: "Tsekani",
  donationButton: "Perekani thandizo kamodzi",
  lockedPublishNote: "Kufalitsa ndi kugawana mayunivesite kumafuna Chiphaso Chofalitsa.",
  lockedPublishExpiredNote: "Chiphaso Chofalitsa chanu chatha. Konzeretsani kuti mufalitse.",
  lockedPublishPendingNote: "Chiphaso Chofalitsa chanu chalembedwa; chidzatseguka akavomereza akaunti yanu.",
  lockedVoiceNote:
    "Mawu abwino (ElevenLabs) amafuna Chiphaso cha Mawu Abwino. Mawu a chipangizo chanu ndi aulere.",
  lockedVoiceExpiredNote:
    "Chiphaso cha Mawu Abwino chatha; kuwerenga kwabwerera ku mawu a chipangizo.",
  lockedCertNote:
    "Kupereka zikalata zatsopano kumafuna Chiphaso cha Zikalata ku yunivesite ino. Zikalata zakale zikhalabe zovomerezeka.",
  lockedCertExpiredNote:
    "Chiphaso cha Zikalata cha yunivesite ino chatha. Zikalata zakale zikhalabe zotsimikizika.",
  lockedCertPendingNote:
    "Kupereka zikalata kumafuna akaunti yovomerezedwa ndi Chiphaso cha Zikalata.",
  lockedBuilderNote:
    "Prompt to Build imafuna Chiphaso cha Womanga. Kupanga maphunziro pamanja ndi kwaulere.",
  lockedBuilderExpiredNote:
    "Chiphaso cha Womanga chatha. Konzeretsani kuti mupange zatsopano.",
  buyThisPassLink: "Gulani {pass}",
  adminPassesHeading: "Ziphaso",
  adminGrantMonthly: "Pereka mwezi 1",
  adminGrantAnnual: "Pereka chaka 1",
  adminGrantNgo: "NGO yaulere",
  adminExtendMonth: "+mwezi 1",
  adminExtendYear: "+chaka 1",
  adminRevoke: "Chotsani",
  adminApproveNgoAllFour: "Vomereza NGO (Ziphaso 4 zaulere)",
  adminRejectNgo: "Kana NGO",
  signInToManagePasses: "Lowani kuti muwone kapena kugula ziphaso",
  signInButton: "Lowani",
};

const BEM: PassesUiStrings = {
  ...EN,
  passesHeading: "Ifipaso fyenu",
  passesKicker: "Ifipaso fine ifyalekanalekana",
  passesSubtitle:
    "Ukubelenga kwa pa mutima kwabula amalipilo. Shitani fye ifipaso ifyo mulefwaya — cimo na cimo calikwata inshita yaco.",
  studentAccountFreeNote:
    "Amaakaunti ya basambi aya ID na PIN yabula amalipilo lyonse kabili tayalipila ifipaso.",
  passNames: {
    publishing: "Cipaso ca Kusabankanya",
    voice: "Cipaso ca Ishiwi Ilisuma",
    certificates: "Cipaso ca Fitifiketi",
    builder: "Cipaso ca Kukula",
  },
  passDescriptions: {
    publishing:
      "Sabankanyeni amayunifesiti na makosi, pangeni amaakaunti ya basambi aya ID na PIN, no kubika amafayilo.",
    voice:
      "Bomfyeni ishiwi ilisuma ilya ElevenLabs pa kubelenga no kupanga ishiwi ilisungilwe.",
    certificates:
      "Shininkisheni ukupwisha kosi no kupeela ifitifiketi ifyashininkishiwa pa yunifesiti yenu.",
    builder:
      "Pangeni amayunifesiti, amakosi, amepusho no kupilibula na Prompt to Build.",
  },
  statusActive: "Cilebomba",
  statusExpired: "Inshita yapwa",
  statusNotActive: "Tacilebomba",
  statusNotApproved: "Cilelolela ukusuminishiwa",
  statusStudentAccount: "Akaunti ya musambi yabula amalipilo",
  planLabel: "Inshita",
  planMonthly: "Pa mweshi",
  planAnnual: "Pa mwaka",
  planNgoFree: "NGO yabula amalipilo",
  planAdmin: "Kangalila",
  planNone: "Tapali",
  expiryLabel: "Ukupwa",
  noExpiry: "Tapali ukupwa",
  expiresOn: "Cilebomba ukufika {date}",
  endedOn: "Capwile {date}",
  requiresApprovalNote: "Cilekabila no kusuminishiwa kwa kangalila.",
  buyPassButton: "Shitani cipaso",
  renewPassButton: "Bwesheni cipaso",
  managePassesLink: "Moneni ifipaso fyonse",
  priceNotSetNote: "Umutengo taulabikwa — bweleni panono.",
  choosePlanHeading: "Saleni inshita",
  paymentMethodHeading: "Inshila ya kulipilila",
  checkoutCanceled: "Ukulipila kwaleka. Tapali indalama shalipilwe.",
  checkoutProcessing: "Cilebomba…",
  payButton: "Shitani {pass} ({price})",
  ngoKicker: "NGO nelyo kabungwe kabula ubusuma bwa ndalama?",
  ngoHeading: "Lombeni ifipaso fyonse fine ukwabula amalipilo",
  ngoDescription:
    "AmaNGO na masukulu ya bantu ayasuminishiwa yapokelela ifipaso fyonse fine ukwabula amalipilo.",
  ngoPendingNote: "Ukulomba kwenu ukwa NGO kulelolela ukubebetwa.",
  ngoApprovedHeading: "Ifipaso fyenu ifya NGO filebomba",
  ngoApprovedNote:
    "Ifipaso fyonse fine filebomba ukwabula amalipilo. Imipaka ya kubomfya icilipo.",
  ngoSubmitButton: "Tumeni ukulomba kwa NGO",
  donationHeading: "Ukwafwa kwa kuitemenwa",
  donationDismiss: "Isaleni",
  donationButton: "Peeleni ukwafwa kamo",
  lockedPublishNote: "Ukusabankanya amayunifesiti kulekabila Cipaso ca Kusabankanya.",
  lockedPublishExpiredNote: "Cipaso cenu ca Kusabankanya capwa. Cibwesheni pa kusabankanya.",
  lockedPublishPendingNote: "Cipaso cenu ca Kusabankanya calilembwa; cikaisuka nga basuminisha akaunti.",
  lockedVoiceNote:
    "Ishiwi ilisuma (ElevenLabs) lilekabila Cipaso ca Ishiwi Ilisuma. Ishiwi lya pa foni lyabula amalipilo.",
  lockedVoiceExpiredNote:
    "Cipaso cenu ca Ishiwi Ilisuma capwa; ukubelenga kwabwelela ku ishiwi lya pa foni.",
  lockedCertNote:
    "Ukupeela ifitifiketi ifipya kulekabila Cipaso ca Fitifiketi. Ifitifiketi ifyapeelwe kala ficitilila.",
  lockedCertExpiredNote:
    "Cipaso ca Fitifiketi ca yunifesiti ino capwa. Ifitifiketi ifyakale ficilashininkishiwa.",
  lockedCertPendingNote:
    "Ukupeela ifitifiketi kulekabila akaunti iyasuminishiwa na Cipaso ca Fitifiketi.",
  lockedBuilderNote:
    "Prompt to Build ilekabila Cipaso ca Kukula. Ukupanga amakosi ku minwe kwabula amalipilo.",
  lockedBuilderExpiredNote:
    "Cipaso cenu ca Kukula capwa. Cibwesheni pa kupanga ifipya.",
  buyThisPassLink: "Shitani {pass}",
  adminPassesHeading: "Ifipaso",
  adminGrantMonthly: "Peela mweshi 1",
  adminGrantAnnual: "Peela mwaka 1",
  adminGrantNgo: "NGO yabula amalipilo",
  adminExtendMonth: "+mweshi 1",
  adminExtendYear: "+mwaka 1",
  adminRevoke: "Fumya",
  adminApproveNgoAllFour: "Suminisha NGO (Ifipaso 4 ukwabula amalipilo)",
  adminRejectNgo: "Kana NGO",
  signInToManagePasses: "Ingileni pa kumona nelyo ukushita ifipaso",
  signInButton: "Ingileni",
};

const TABLES: Record<PassesUiLanguage, PassesUiStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export function resolvePassesUiLanguage(
  languageTag?: string | null,
): PassesUiLanguage {
  if (!languageTag) return "en";
  const norm = normalizeLanguageTag(languageTag).toLowerCase();
  const primary = getPrimaryLanguageSubtag(norm);
  if (primary === "es") return "es";
  if (primary === "fr") return "fr";
  if (primary === "pt") return "pt";
  if (primary === "sw") return "sw";
  if (primary === "ny" || primary === "nya") return "ny";
  if (primary === "bem") return "bem";
  return "en";
}

export function getPassesUiStrings(
  languageTag?: string | null,
): PassesUiStrings {
  return TABLES[resolvePassesUiLanguage(languageTag)];
}

export function formatPassesString(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_m, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`,
  );
}

export function formatPassStatusLabel(
  strings: PassesUiStrings,
  reason: PassStatusReason,
): string {
  switch (reason) {
    case "active":
      return strings.statusActive;
    case "expired":
      return strings.statusExpired;
    case "not-approved":
      return strings.statusNotApproved;
    case "student-account":
      return strings.statusStudentAccount;
    default:
      return strings.statusNotActive;
  }
}

export function formatPassPlanLabel(
  strings: PassesUiStrings,
  plan: PassPlan | undefined,
  isAdmin = false,
): string {
  if (plan === "ngo-free") return strings.planNgoFree;
  if (plan === "annual") return strings.planAnnual;
  if (plan === "monthly") return strings.planMonthly;
  if (isAdmin) return strings.planAdmin;
  return strings.planNone;
}

export function formatPassDate(
  iso: string | undefined,
  languageTag?: string | null,
): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat(resolvePassesUiLanguage(languageTag), {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
