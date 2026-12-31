import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export type PricingUiLanguage = "en" | "es" | "fr" | "pt" | "sw" | "ny" | "bem";

export interface PricingUiStrings {
  kicker: string;
  heading: string;
  subtitle: string;
  alwaysFreeKicker: string;
  alwaysFreeHeading: string;
  alwaysFreePrice: string;
  alwaysFreePoints: string[];
  passesSectionKicker: string;
  passesSectionHeading: string;
  passesSectionSubtitle: string;
  scopePerAccount: string;
  scopePerUniversity: string;
  monthlyLabel: string;
  annualLabel: string;
  savePercentBadge: string;
  signInToGetPass: string;
  buyPassCta: string;
  managePassCta: string;
  activeBadge: string;
  comingSoonBadge: string;
  ngoSectionKicker: string;
  ngoSectionHeading: string;
  ngoSectionBody: string;
  ngoApplyCta: string;
  ngoSignInCta: string;
  faqHeading: string;
  faqs: Array<{ q: string; a: string }>;
  exploreUniversitiesCta: string;
  universityCreditsCta: string;
  viewPricingLink: string;
}

const EN: PricingUiStrings = {
  kicker: "Pricing & Passes",
  heading: "Learning and private study are always free",
  subtitle:
    "Learners and Student ID/PIN accounts never pay. Build and study privately at no cost, and add only the individual passes your university needs.",
  alwaysFreeKicker: "Always free",
  alwaysFreeHeading: "For learners, students, and private study",
  alwaysFreePrice: "$0 forever",
  alwaysFreePoints: [
    "Study any public university or course, download offline packages, and track your own goals and portfolio.",
    "Student ID and PIN accounts are always free for learning and are never asked to pay.",
    "Create private universities and manual courses, use your device voice for read-aloud, and record teacher audio at no cost.",
    "Verified not-for-profits, charities, community schools, and NGOs receive all five passes free.",
  ],
  passesSectionKicker: "Optional passes",
  passesSectionHeading: "Pay only for what you use",
  passesSectionSubtitle:
    "Each pass is independent with its own monthly or annual plan. When a pass ends, your content, learners, progress, issued certificates, and downloaded packages stay intact.",
  scopePerAccount: "Per account",
  scopePerUniversity: "Per university",
  monthlyLabel: "Monthly",
  annualLabel: "Annual",
  savePercentBadge: "Save {pct}%",
  signInToGetPass: "Sign in to get pass",
  buyPassCta: "Choose plan",
  managePassCta: "Manage pass",
  activeBadge: "Active on your account",
  comingSoonBadge: "Pricing coming soon",
  ngoSectionKicker: "Not-for-profit or NGO?",
  ngoSectionHeading: "All five passes are free for verified not-for-profits",
  ngoSectionBody:
    "Registered charities, community schools, and NGOs receive Publishing, Enhanced Voice, Certificate, Builder, and per-university Branding Passes free for every university they own, with standard usage limits.",
  ngoApplyCta: "Apply for free not-for-profit passes",
  ngoSignInCta: "Sign in to apply as a not-for-profit",
  faqHeading: "Common questions",
  faqs: [
    {
      q: "Do learners or students ever pay?",
      a: "No. Studying, enrolling, taking quizzes, handing in assignments, downloading offline course packages, and using Student ID and PIN accounts are always free.",
    },
    {
      q: "What happens if a pass expires?",
      a: "Nothing is deleted. Your courses, learners, progress, already-issued certificates, and already-downloaded offline packages stay untouched; only the pass-gated feature pauses until you renew.",
    },
    {
      q: "How does the Branding Pass differ from the other passes?",
      a: "The Branding Pass belongs to a single university rather than your personal account, so each university you want to brand has its own Branding Pass. Approved not-for-profit owners and site admins get it free for every university they own.",
    },
    {
      q: "Can I earn passes with University Credits?",
      a: "Yes. Active community contributors can swap University Credits for passes, including Branding Passes for a chosen university.",
    },
  ],
  exploreUniversitiesCta: "Explore universities",
  universityCreditsCta: "Learn about University Credits",
  viewPricingLink: "View pricing",
};

const ES: PricingUiStrings = {
  ...EN,
  kicker: "Precios y pases",
  heading: "Aprender y estudiar en privado es siempre gratis",
  subtitle:
    "Los estudiantes y las cuentas con ID y PIN nunca pagan. Crea y estudia en privado sin coste y añade solo los pases que necesite tu universidad.",
  alwaysFreeKicker: "Siempre gratis",
  alwaysFreeHeading: "Para estudiantes y estudio privado",
  alwaysFreePrice: "$0 para siempre",
  passesSectionKicker: "Pases opcionales",
  passesSectionHeading: "Paga solo por lo que usas",
  scopePerAccount: "Por cuenta",
  scopePerUniversity: "Por universidad",
  monthlyLabel: "Mensual",
  annualLabel: "Anual",
  savePercentBadge: "Ahorra {pct}%",
  signInToGetPass: "Inicia sesión para obtener el pase",
  buyPassCta: "Elegir plan",
  managePassCta: "Gestionar pase",
  activeBadge: "Activo en tu cuenta",
  comingSoonBadge: "Precio próximamente",
  ngoSectionKicker: "¿Organización sin fines de lucro u ONG?",
  ngoSectionHeading: "Los cinco pases son gratuitos para ONG verificadas",
  ngoApplyCta: "Solicitar pases gratuitos para ONG",
  ngoSignInCta: "Inicia sesión para solicitar como ONG",
  faqHeading: "Preguntas frecuentes",
  exploreUniversitiesCta: "Explorar universidades",
  universityCreditsCta: "Ver créditos universitarios",
  viewPricingLink: "Ver precios",
};

const FR: PricingUiStrings = {
  ...EN,
  kicker: "Tarifs et pass",
  heading: "Apprendre et étudier en privé est toujours gratuit",
  subtitle:
    "Les apprenants et les comptes avec identifiant et code PIN ne paient jamais. Étudiez gratuitement et n'ajoutez que les pass dont votre université a besoin.",
  alwaysFreeKicker: "Toujours gratuit",
  alwaysFreeHeading: "Pour les apprenants et l'étude privée",
  alwaysFreePrice: "0 $ pour toujours",
  passesSectionKicker: "Pass optionnels",
  passesSectionHeading: "Ne payez que ce que vous utilisez",
  scopePerAccount: "Par compte",
  scopePerUniversity: "Par université",
  monthlyLabel: "Mensuel",
  annualLabel: "Annuel",
  savePercentBadge: "Économisez {pct}%",
  signInToGetPass: "Se connecter pour obtenir le pass",
  buyPassCta: "Choisir une formule",
  managePassCta: "Gérer le pass",
  activeBadge: "Actif sur votre compte",
  comingSoonBadge: "Tarif bientôt disponible",
  ngoSectionKicker: "Association ou ONG ?",
  ngoSectionHeading: "Les cinq pass sont gratuits pour les ONG vérifiées",
  ngoApplyCta: "Demander les pass gratuits pour ONG",
  ngoSignInCta: "Se connecter pour faire la demande",
  faqHeading: "Questions fréquentes",
  exploreUniversitiesCta: "Explorer les universités",
  universityCreditsCta: "Découvrir les crédits universitaires",
  viewPricingLink: "Voir les tarifs",
};

const PT: PricingUiStrings = {
  ...EN,
  kicker: "Preços e passes",
  heading: "Aprender e estudar em privado é sempre grátis",
  subtitle:
    "Estudantes e contas com ID e PIN nunca pagam. Estude gratuitamente e adicione apenas os passes de que a sua universidade precisa.",
  alwaysFreeKicker: "Sempre grátis",
  alwaysFreeHeading: "Para estudantes e estudo privado",
  alwaysFreePrice: "$0 para sempre",
  passesSectionKicker: "Passes opcionais",
  passesSectionHeading: "Pague apenas pelo que utiliza",
  scopePerAccount: "Por conta",
  scopePerUniversity: "Por universidade",
  monthlyLabel: "Mensal",
  annualLabel: "Anual",
  savePercentBadge: "Poupe {pct}%",
  signInToGetPass: "Inicie sessão para obter o passe",
  buyPassCta: "Escolher plano",
  managePassCta: "Gerir passe",
  activeBadge: "Ativo na sua conta",
  comingSoonBadge: "Preço em breve",
  ngoSectionKicker: "Sem fins lucrativos ou ONG?",
  ngoSectionHeading: "Todos os cinco passes são gratuitos para ONGs verificadas",
  ngoApplyCta: "Pedir passes gratuitos para ONG",
  ngoSignInCta: "Inicie sessão para pedir como ONG",
  faqHeading: "Perguntas frequentes",
  exploreUniversitiesCta: "Explorar universidades",
  universityCreditsCta: "Saber mais sobre créditos universitários",
  viewPricingLink: "Ver preços",
};

const SW: PricingUiStrings = {
  ...EN,
  kicker: "Bei na pasi",
  heading: "Kujifunza na masomo ya binafsi ni bure daima",
  subtitle:
    "Wanafunzi na akaunti za Kitambulisho na PIN hawalipi kamwe. Jifunze bure na ununue pasi unazohitaji tu.",
  alwaysFreeKicker: "Bure daima",
  alwaysFreeHeading: "Kwa wanafunzi na masomo ya binafsi",
  alwaysFreePrice: "$0 daima",
  passesSectionKicker: "Pasi za hiari",
  passesSectionHeading: "Lipia tu unachotumia",
  scopePerAccount: "Kwa akaunti",
  scopePerUniversity: "Kwa chuo",
  monthlyLabel: "Kwa mwezi",
  annualLabel: "Kwa mwaka",
  savePercentBadge: "Okoa {pct}%",
  signInToGetPass: "Ingia ili kupata pasi",
  buyPassCta: "Chagua mpango",
  managePassCta: "Simamia pasi",
  activeBadge: "Inafanya kazi kwenye akaunti yako",
  comingSoonBadge: "Bei itatangazwa hivi karibuni",
  ngoSectionKicker: "Shirika lisilo la faida au NGO?",
  ngoSectionHeading: "Pasi zote tano ni bure kwa NGO zilizothibitishwa",
  ngoApplyCta: "Omba pasi za bure za NGO",
  ngoSignInCta: "Ingia kuomba kama NGO",
  faqHeading: "Maswali ya kawaida",
  exploreUniversitiesCta: "Chunguza vyuo",
  universityCreditsCta: "Jifunze kuhusu Mikopo ya Chuo",
  viewPricingLink: "Angalia bei",
};

const NY: PricingUiStrings = {
  ...EN,
  kicker: "Mitengo ndi ziphaso",
  heading: "Kuphunzira ndi kuwerenga kwanu ndi kwaulere nthawi zonse",
  subtitle:
    "Ophunzira ndi maakaunti a ID ndi PIN salipira kalikonse. Phunzirani kwaulere ndipo gulani ziphaso zokha zomwe mukufuna.",
  alwaysFreeKicker: "Kwaulere nthawi zonse",
  alwaysFreeHeading: "Kwa ophunzira ndi maphunziro anu",
  alwaysFreePrice: "$0 kwamuyaya",
  passesSectionKicker: "Ziphaso zosankha",
  passesSectionHeading: "Lipirani zokha zomwe mukugwiritsa ntchito",
  scopePerAccount: "Pa akaunti",
  scopePerUniversity: "Pa yunivesite iliyonse",
  monthlyLabel: "Pamwezi",
  annualLabel: "Pachaka",
  savePercentBadge: "Sungani {pct}%",
  signInToGetPass: "Lowani kuti mutenge chiphaso",
  buyPassCta: "Sankhani ndondomeko",
  managePassCta: "Yang'anirani chiphaso",
  activeBadge: "Chikugwira ntchito pa akaunti yanu",
  comingSoonBadge: "Mtengo ukubwera posachedwa",
  ngoSectionKicker: "Bungwe losapindula kapena NGO?",
  ngoSectionHeading: "Ziphaso zonse zisanu ndi zaulere kwa ma NGO ovomerezedwa",
  ngoApplyCta: "Pemphani ziphaso zaulere za NGO",
  ngoSignInCta: "Lowani kuti mupemphe ngati NGO",
  faqHeading: "Mafunso ofunsidwa kawirikawiri",
  exploreUniversitiesCta: "Onani mayunivesite",
  universityCreditsCta: "Dziwani za Mphoto za Yunivesite",
  viewPricingLink: "Onani mitengo",
};

const BEM: PricingUiStrings = {
  ...EN,
  kicker: "Imitengo ne fipaso",
  heading: "Ukusambilila no kuibelengela kwanu kwa mahala inshita shonse",
  subtitle:
    "Abasambi na maakaunti ya ID na PIN tabalipila nakalya. Sambilileni kwa mahala no kushita fye ifipaso ifyo mukabila.",
  alwaysFreeKicker: "Kwa mahala inshita shonse",
  alwaysFreeHeading: "Kuli abasambi no kusambilila kwanu",
  alwaysFreePrice: "$0 pe na pe",
  passesSectionKicker: "Ifipaso fya kusala",
  passesSectionHeading: "Lipileni fye ifyo mubomfya",
  scopePerAccount: "Pa akaunti",
  scopePerUniversity: "Pa yunivesiti imo na imo",
  monthlyLabel: "Pa mweshi",
  annualLabel: "Pa mwaka",
  savePercentBadge: "Sungani {pct}%",
  signInToGetPass: "Ingileni pa kupoka ichipaso",
  buyPassCta: "Saleni inshila",
  managePassCta: "Tungululeni ichipaso",
  activeBadge: "Cilebomba pa akaunti yenu",
  comingSoonBadge: "Umutengo uleisa nomba line",
  ngoSectionKicker: "Icilonganino ca NGO?",
  ngoSectionHeading: "Ifipaso fyonse fisano fya mahala ku ma NGO ayasuminishiwa",
  ngoApplyCta: "Lombeni ifipaso fya mahala fya NGO",
  ngoSignInCta: "Ingileni pa kulomba nga NGO",
  faqHeading: "Amafusho ayafushiwa sana",
  exploreUniversitiesCta: "Moneni amayunivesiti",
  universityCreditsCta: "Sambilileni pa Fipimo fya Yunivesiti",
  viewPricingLink: "Moneni imitengo",
};

const TABLES: Record<PricingUiLanguage, PricingUiStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export function resolvePricingUiLanguage(
  language?: string | null,
): PricingUiLanguage {
  const normalized = normalizeLanguageTag(language);
  const subtag = getPrimaryLanguageSubtag(normalized);
  if (subtag && subtag in TABLES) {
    return subtag as PricingUiLanguage;
  }
  return "en";
}

export function getPricingUiStrings(
  language?: string | null,
): PricingUiStrings {
  return TABLES[resolvePricingUiLanguage(language)];
}

export function formatPricingString(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    values[key] !== undefined ? String(values[key]) : `{${key}}`,
  );
}
