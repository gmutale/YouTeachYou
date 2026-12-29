import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "./readAloud.ts";

export interface SignInStrings {
  languageLabel: string;
  accountKicker: string;
  pageHeading: string;
  pageSubtitle: string;
  continueWithGoogle: string;
  signInWithEmail: string;
  signInUnavailable: string;
  emailSectionHeading: string;
  emailSectionHint: string;
  emailAddressLabel: string;
  emailAddressPlaceholder: string;
  sendCodeButton: string;
  sendingCodeLabel: string;
  emailCodeSentMessage: string;
  emailCodeSentDetail: string;
  codeInputLabel: string;
  codeInputHint: string;
  codeInputPlaceholder: string;
  verifyCodeButton: string;
  signingInLabel: string;
  resendCodeButton: string;
  changeEmailButton: string;
  invalidEmailError: string;
  enterSixDigitCodeError: string;
  invalidOrExpiredCodeError: string;
  rateLimitedError: string;
  sendCodeFailedError: string;
  studentDivider: string;
  studentIdLabel: string;
  studentIdPlaceholder: string;
  studentPinLabel: string;
  studentSignInButton: string;
  studentMissingFieldsError: string;
  studentInvalidError: string;
  demoDivider: string;
  demoCustomHeading: string;
  demoUseAccountButton: string;
}

const EN: SignInStrings = {
  languageLabel: "Language",
  accountKicker: "Your account",
  pageHeading: "Sign in to You Teach You",
  pageSubtitle: "Keep your courses, teaching and personal progress together.",
  continueWithGoogle: "Continue with Google",
  signInWithEmail: "Sign in with email",
  signInUnavailable:
    "Sign-in is currently unavailable. You can still explore the public catalogue.",
  emailSectionHeading: "Sign in with a one-time code",
  emailSectionHint:
    "Enter any email address, such as a school or work address. We will email a 6-digit code — no password needed.",
  emailAddressLabel: "Email address",
  emailAddressPlaceholder: "you@school.org",
  sendCodeButton: "Send sign-in code",
  sendingCodeLabel: "Sending code…",
  emailCodeSentMessage: "If that address can sign in, a code is on its way.",
  emailCodeSentDetail:
    "Check {email} for your 6-digit code. It works once and expires after 10 minutes.",
  codeInputLabel: "6-digit sign-in code",
  codeInputHint: "You can paste the code or use your phone's one-time-code autofill.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Sign in",
  signingInLabel: "Signing in…",
  resendCodeButton: "Send a new code",
  changeEmailButton: "Use a different email",
  invalidEmailError: "Enter a valid email address.",
  enterSixDigitCodeError: "Enter the 6-digit code from your email.",
  invalidOrExpiredCodeError:
    "That code didn't work or has expired. Check the digits or ask for a new code.",
  rateLimitedError:
    "Too many code requests right now. Please wait a while before trying again.",
  sendCodeFailedError:
    "Could not send a sign-in code right now. Please check your connection and try again.",
  studentDivider: "Student ID & PIN (Shared Device)",
  studentIdLabel: "Student ID",
  studentIdPlaceholder: "e.g. STU-1042",
  studentPinLabel: "PIN or password",
  studentSignInButton: "Sign in with Student ID & PIN",
  studentMissingFieldsError:
    "Enter both your Student ID and your PIN or password.",
  studentInvalidError:
    "Invalid Student ID or PIN, or account temporarily locked.",
  demoDivider: "Local demo accounts",
  demoCustomHeading: "Or try another local test account",
  demoUseAccountButton: "Use demo account",
};

const ES: SignInStrings = {
  languageLabel: "Idioma",
  accountKicker: "Tu cuenta",
  pageHeading: "Inicia sesión en You Teach You",
  pageSubtitle: "Mantén tus cursos, clases y progreso personal juntos.",
  continueWithGoogle: "Continuar con Google",
  signInWithEmail: "Iniciar sesión con correo",
  signInUnavailable:
    "El inicio de sesión no está disponible en este momento. Aún puedes explorar el catálogo público.",
  emailSectionHeading: "Iniciar sesión con un código de un solo uso",
  emailSectionHint:
    "Escribe cualquier correo electrónico, como el de tu escuela o trabajo. Te enviaremos un código de 6 dígitos, sin contraseña.",
  emailAddressLabel: "Correo electrónico",
  emailAddressPlaceholder: "tu@escuela.org",
  sendCodeButton: "Enviar código de acceso",
  sendingCodeLabel: "Enviando código…",
  emailCodeSentMessage:
    "Si esa dirección puede iniciar sesión, hay un código en camino.",
  emailCodeSentDetail:
    "Revisa {email} para ver tu código de 6 dígitos. Sirve una sola vez y caduca en 10 minutos.",
  codeInputLabel: "Código de acceso de 6 dígitos",
  codeInputHint:
    "Puedes pegar el código o usar el autocompletado de códigos de tu teléfono.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Iniciar sesión",
  signingInLabel: "Iniciando sesión…",
  resendCodeButton: "Enviar un código nuevo",
  changeEmailButton: "Usar otro correo",
  invalidEmailError: "Escribe un correo electrónico válido.",
  enterSixDigitCodeError: "Escribe el código de 6 dígitos de tu correo.",
  invalidOrExpiredCodeError:
    "Ese código no funcionó o caducó. Revisa los dígitos o pide un código nuevo.",
  rateLimitedError:
    "Demasiadas solicitudes de código ahora mismo. Espera un momento antes de intentarlo de nuevo.",
  sendCodeFailedError:
    "No se pudo enviar el código ahora mismo. Revisa tu conexión e inténtalo de nuevo.",
  studentDivider: "ID de estudiante y PIN (Dispositivo compartido)",
  studentIdLabel: "ID de estudiante",
  studentIdPlaceholder: "ej. STU-1042",
  studentPinLabel: "PIN o contraseña",
  studentSignInButton: "Iniciar sesión con ID y PIN",
  studentMissingFieldsError:
    "Escribe tanto tu ID de estudiante como tu PIN o contraseña.",
  studentInvalidError:
    "ID de estudiante o PIN incorrectos, o cuenta bloqueada temporalmente.",
  demoDivider: "Cuentas locales de prueba",
  demoCustomHeading: "O prueba otra cuenta local",
  demoUseAccountButton: "Usar cuenta de prueba",
};

const FR: SignInStrings = {
  languageLabel: "Langue",
  accountKicker: "Votre compte",
  pageHeading: "Se connecter à You Teach You",
  pageSubtitle:
    "Gardez vos cours, votre enseignement et vos progrès au même endroit.",
  continueWithGoogle: "Continuer avec Google",
  signInWithEmail: "Se connecter par e-mail",
  signInUnavailable:
    "La connexion est indisponible pour le moment. Vous pouvez tout de même parcourir le catalogue public.",
  emailSectionHeading: "Connexion avec un code à usage unique",
  emailSectionHint:
    "Saisissez n'importe quelle adresse e-mail, scolaire ou professionnelle. Nous enverrons un code à 6 chiffres — aucun mot de passe requis.",
  emailAddressLabel: "Adresse e-mail",
  emailAddressPlaceholder: "vous@ecole.org",
  sendCodeButton: "Envoyer le code de connexion",
  sendingCodeLabel: "Envoi du code…",
  emailCodeSentMessage:
    "Si cette adresse peut se connecter, un code est en route.",
  emailCodeSentDetail:
    "Vérifiez {email} pour votre code à 6 chiffres. Il fonctionne une seule fois pendant 10 minutes.",
  codeInputLabel: "Code de connexion à 6 chiffres",
  codeInputHint:
    "Vous pouvez coller le code ou utiliser le remplissage automatique de votre téléphone.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Se connecter",
  signingInLabel: "Connexion…",
  resendCodeButton: "Envoyer un nouveau code",
  changeEmailButton: "Utiliser une autre adresse",
  invalidEmailError: "Saisissez une adresse e-mail valide.",
  enterSixDigitCodeError: "Saisissez le code à 6 chiffres reçu par e-mail.",
  invalidOrExpiredCodeError:
    "Ce code n'est pas valide ou a expiré. Vérifiez les chiffres ou demandez un nouveau code.",
  rateLimitedError:
    "Trop de demandes de code pour le moment. Veuillez patienter avant de réessayer.",
  sendCodeFailedError:
    "Impossible d'envoyer le code pour le moment. Vérifiez votre connexion et réessayez.",
  studentDivider: "Identifiant étudiant et PIN (Appareil partagé)",
  studentIdLabel: "Identifiant étudiant",
  studentIdPlaceholder: "ex. STU-1042",
  studentPinLabel: "PIN ou mot de passe",
  studentSignInButton: "Se connecter avec identifiant et PIN",
  studentMissingFieldsError:
    "Saisissez votre identifiant étudiant ainsi que votre PIN ou mot de passe.",
  studentInvalidError:
    "Identifiant étudiant ou PIN incorrect, ou compte temporairement bloqué.",
  demoDivider: "Comptes de démonstration locaux",
  demoCustomHeading: "Ou essayer un autre compte local",
  demoUseAccountButton: "Utiliser le compte de démonstration",
};

const PT: SignInStrings = {
  languageLabel: "Idioma",
  accountKicker: "Sua conta",
  pageHeading: "Entrar no You Teach You",
  pageSubtitle: "Mantenha seus cursos, aulas e progresso pessoal reunidos.",
  continueWithGoogle: "Continuar com o Google",
  signInWithEmail: "Entrar com e-mail",
  signInUnavailable:
    "O login está indisponível no momento. Você ainda pode explorar o catálogo público.",
  emailSectionHeading: "Entrar com um código de uso único",
  emailSectionHint:
    "Digite qualquer endereço de e-mail, como o da escola ou do trabalho. Enviaremos um código de 6 dígitos — sem senha.",
  emailAddressLabel: "Endereço de e-mail",
  emailAddressPlaceholder: "voce@escola.org",
  sendCodeButton: "Enviar código de acesso",
  sendingCodeLabel: "Enviando código…",
  emailCodeSentMessage:
    "Se esse endereço puder entrar, um código está a caminho.",
  emailCodeSentDetail:
    "Verifique {email} para encontrar o código de 6 dígitos. Ele funciona uma vez e expira em 10 minutos.",
  codeInputLabel: "Código de acesso de 6 dígitos",
  codeInputHint:
    "Você pode colar o código ou usar o preenchimento automático de código do telefone.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Entrar",
  signingInLabel: "Entrando…",
  resendCodeButton: "Enviar um novo código",
  changeEmailButton: "Usar outro e-mail",
  invalidEmailError: "Digite um endereço de e-mail válido.",
  enterSixDigitCodeError: "Digite o código de 6 dígitos enviado por e-mail.",
  invalidOrExpiredCodeError:
    "Esse código não funcionou ou expirou. Confira os números ou peça um novo código.",
  rateLimitedError:
    "Muitos pedidos de código no momento. Aguarde um pouco antes de tentar novamente.",
  sendCodeFailedError:
    "Não foi possível enviar o código agora. Verifique sua conexão e tente novamente.",
  studentDivider: "ID de estudante e PIN (Dispositivo compartilhado)",
  studentIdLabel: "ID de estudante",
  studentIdPlaceholder: "ex. STU-1042",
  studentPinLabel: "PIN ou senha",
  studentSignInButton: "Entrar com ID de estudante e PIN",
  studentMissingFieldsError:
    "Digite seu ID de estudante e seu PIN ou senha.",
  studentInvalidError:
    "ID de estudante ou PIN inválidos, ou conta temporariamente bloqueada.",
  demoDivider: "Contas locais de demonstração",
  demoCustomHeading: "Ou testar outra conta local",
  demoUseAccountButton: "Usar conta de demonstração",
};

const SW: SignInStrings = {
  languageLabel: "Lugha",
  accountKicker: "Akaunti yako",
  pageHeading: "Ingia kwenye You Teach You",
  pageSubtitle: "Weka kozi zako, ufundishaji na maendeleo yako pamoja.",
  continueWithGoogle: "Endelea na Google",
  signInWithEmail: "Ingia kwa barua pepe",
  signInUnavailable:
    "Kuingia hakupatikani kwa sasa. Bado unaweza kuchunguza orodha ya umma.",
  emailSectionHeading: "Ingia kwa msimbo wa mara moja",
  emailSectionHint:
    "Andika barua pepe yoyote, kama ya shule au kazini. Tutakutumia msimbo wa tarakimu 6 — bila nenosiri.",
  emailAddressLabel: "Anwani ya barua pepe",
  emailAddressPlaceholder: "wewe@shule.org",
  sendCodeButton: "Tuma msimbo wa kuingia",
  sendingCodeLabel: "Inatuma msimbo…",
  emailCodeSentMessage:
    "Ikiwa anwani hiyo inaweza kuingia, msimbo uko njiani.",
  emailCodeSentDetail:
    "Angalia {email} kupata msimbo wako wa tarakimu 6. Unafanya kazi mara moja kwa dakika 10.",
  codeInputLabel: "Msimbo wa kuingia wa tarakimu 6",
  codeInputHint:
    "Unaweza kubandika msimbo au kutumia kujaza kiotomatiki kwenye simu yako.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Ingia",
  signingInLabel: "Inaingia…",
  resendCodeButton: "Tuma msimbo mpya",
  changeEmailButton: "Tumia barua pepe nyingine",
  invalidEmailError: "Andika anwani sahihi ya barua pepe.",
  enterSixDigitCodeError: "Andika msimbo wa tarakimu 6 kutoka barua pepe yako.",
  invalidOrExpiredCodeError:
    "Msimbo huo haukufanya kazi au muda wake umeisha. Hakikisha tarakimu au omba msimbo mpya.",
  rateLimitedError:
    "Maombi mengi mno ya msimbo kwa sasa. Tafadhali subiri kidogo kisha jaribu tena.",
  sendCodeFailedError:
    "Imeshindwa kutuma msimbo sasa hivi. Angalia mtandao wako kisha jaribu tena.",
  studentDivider: "Kitambulisho cha mwanafunzi na PIN (Kifaa cha pamoja)",
  studentIdLabel: "Kitambulisho cha mwanafunzi",
  studentIdPlaceholder: "mf. STU-1042",
  studentPinLabel: "PIN au nenosiri",
  studentSignInButton: "Ingia kwa Kitambulisho na PIN",
  studentMissingFieldsError:
    "Andika kitambulisho chako cha mwanafunzi na PIN au nenosiri.",
  studentInvalidError:
    "Kitambulisho au PIN si sahihi, au akaunti imefungwa kwa muda.",
  demoDivider: "Akaunti za majaribio za ndani",
  demoCustomHeading: "Au jaribu akaunti nyingine ya majaribio",
  demoUseAccountButton: "Tumia akaunti ya majaribio",
};

const NY: SignInStrings = {
  languageLabel: "Chilankhulo",
  accountKicker: "Akaunti yanu",
  pageHeading: "Lowani ku You Teach You",
  pageSubtitle:
    "Sungani maphunziro anu, kuphunzitsa kwanu ndi kupita patsogolo kwanu pamodzi.",
  continueWithGoogle: "Pitilizani ndi Google",
  signInWithEmail: "Lowani ndi imelo",
  signInUnavailable:
    "Kulowa sikukupezeka pakali pano. Mutha kuonabe maphunziro opezeka kwa aliyense.",
  emailSectionHeading: "Lowani ndi nambala yogwiritsa ntchito kamodzi",
  emailSectionHint:
    "Lembani imelo iliyonse, monga ya ku sukulu kapena ku ntchito. Tidzakutumizirani nambala ya manambala 6 — popanda mawu achinsinsi.",
  emailAddressLabel: "Adilesi ya imelo",
  emailAddressPlaceholder: "inu@sukulu.org",
  sendCodeButton: "Tumizani nambala yolowera",
  sendingCodeLabel: "Ikutumiza nambala…",
  emailCodeSentMessage:
    "Ngati imeloyo ingathe kulowa, nambala ili panjira.",
  emailCodeSentDetail:
    "Onani ku {email} kuti mupeze nambala yanu ya manambala 6. Imagwira ntchito kamodzi kwa mphindi 10.",
  codeInputLabel: "Nambala yolowera ya manambala 6",
  codeInputHint:
    "Mutha kuyika nambala yomwe mwakopera kapena kugwiritsa ntchito kudzaza kokha kwa foni yanu.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Lowani",
  signingInLabel: "Ikulowa…",
  resendCodeButton: "Tumizani nambala yatsopano",
  changeEmailButton: "Gwiritsani ntchito imelo ina",
  invalidEmailError: "Lembani adilesi yolondola ya imelo.",
  enterSixDigitCodeError: "Lembani nambala ya manambala 6 yochokera ku imelo yanu.",
  invalidOrExpiredCodeError:
    "Nambalayo sinagwire ntchito kapena yatha nthawi. Yang'anani manambala kapena pemphani nambala yatsopano.",
  rateLimitedError:
    "Mwapempha manambala ambiri kwambiri pakali pano. Chonde dikirani pang'ono musanayesenso.",
  sendCodeFailedError:
    "Sitinathe kutumiza nambala pakali pano. Yang'anani intaneti yanu ndipo yesaninso.",
  studentDivider: "ID ya wophunzira ndi PIN (Chipangizo chogawana)",
  studentIdLabel: "ID ya wophunzira",
  studentIdPlaceholder: "monga STU-1042",
  studentPinLabel: "PIN kapena mawu achinsinsi",
  studentSignInButton: "Lowani ndi ID ya wophunzira ndi PIN",
  studentMissingFieldsError:
    "Lembani zonse ID yanu ya wophunzira ndi PIN kapena mawu achinsinsi.",
  studentInvalidError:
    "ID ya wophunzira kapena PIN si yolondola, kapena akaunti yatsekedwa kwakanthawi.",
  demoDivider: "Maakaunti oyesera apa",
  demoCustomHeading: "Kapena yesani akaunti ina yoyesera",
  demoUseAccountButton: "Gwiritsani ntchito akaunti yoyesera",
};

const BEM: SignInStrings = {
  languageLabel: "Ululimi",
  accountKicker: "Akaunti yenu",
  pageHeading: "Ingileni muli You Teach You",
  pageSubtitle:
    "Sungileni amasambililo yenu, ukusambilisha ne fyo mulelondolola pamo.",
  continueWithGoogle: "Twalilileni na Google",
  signInWithEmail: "Ingileni na imelo",
  signInUnavailable:
    "Ukwingila takuli pa ino nshita. Kuti mwamona amasambililo ya pa lwenu.",
  emailSectionHeading: "Ingileni na nambala ya kubomfya umuku umo",
  emailSectionHint:
    "Lembeni imelo iliyonse, nangu iya ku sukulu nangu iya ku ncito. Twalamutumina nambala ya finambala 6 — tapali pasiwedi.",
  emailAddressLabel: "Adilesi ya imelo",
  emailAddressPlaceholder: "imwe@sukulu.org",
  sendCodeButton: "Tuma nambala ya kwingilila",
  sendingCodeLabel: "Iletuma nambala…",
  emailCodeSentMessage:
    "Nga iyo imelo kuti yaingila, nambala ili mu nshila.",
  emailCodeSentDetail:
    "Moneni muli {email} pa kuti musange nambala ya finambala 6. Ibomba umuku umo pa maminiti 10.",
  codeInputLabel: "Nambala ya kwingilila ya finambala 6",
  codeInputHint:
    "Kuti mwabika nambala mwacikopa nangu ukubomfya ifyo foni iisusha yeka.",
  codeInputPlaceholder: "000000",
  verifyCodeButton: "Ingileni",
  signingInLabel: "Ileingila…",
  resendCodeButton: "Tuma nambala ipya",
  changeEmailButton: "Bomfyeni imelo imbi",
  invalidEmailError: "Lembeni adilesi ya imelo iyalinga.",
  enterSixDigitCodeError: "Lembeni nambala ya finambala 6 iyafuma mu imelo yenu.",
  invalidOrExpiredCodeError:
    "Iyo nambala taibombele nangu inshita yapwa. Moneni finambala nangu lombeni nambala ipya.",
  rateLimitedError:
    "Mwalomba manambala ayengi sana pa ino nshita. Loleleni panono elyo mweshepo nakabili.",
  sendCodeFailedError:
    "Tafilifye ukutuma nambala ino nshita. Moneni intaneti yenu elyo mweshepo nakabili.",
  studentDivider: "ID ya musambi na PIN (Foni nangu kompyuta ya bonse)",
  studentIdLabel: "ID ya musambi",
  studentIdPlaceholder: "nga STU-1042",
  studentPinLabel: "PIN nangu pasiwedi",
  studentSignInButton: "Ingileni na ID ya musambi na PIN",
  studentMissingFieldsError:
    "Lembeni ID yenu ya musambi pamo na PIN nangu pasiwedi.",
  studentInvalidError:
    "ID ya musambi nangu PIN tafilungeme, nangu akaunti yaisala pa nshita inono.",
  demoDivider: "Amaakaunti ya kwesha",
  demoCustomHeading: "Nangu esheni akaunti imbi iya kwesha",
  demoUseAccountButton: "Bomfyeni akaunti ya kwesha",
};

const PACKS: Record<string, SignInStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const SUPPORTED_SIGNIN_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
  { code: "sw", label: "Kiswahili" },
  { code: "ny", label: "Chichewa" },
  { code: "bem", label: "Ichibemba" },
] as const;

export function pickPreferredSignInLanguage(
  acceptLanguage?: string | null,
  explicitLang?: string | null,
): string {
  if (explicitLang?.trim()) {
    const sub = getPrimaryLanguageSubtag(normalizeLanguageTag(explicitLang, "en"));
    if (sub in PACKS) return sub;
  }
  if (acceptLanguage) {
    for (const part of acceptLanguage.split(",")) {
      const tag = part.split(";")[0]?.trim();
      if (!tag) continue;
      const sub = getPrimaryLanguageSubtag(normalizeLanguageTag(tag, "en"));
      if (sub in PACKS) return sub;
    }
  }
  return "en";
}

export function createSignInTranslator(languageTag?: string | null) {
  const normalized = languageTag ? normalizeLanguageTag(languageTag, "en") : "en";
  const primary = getPrimaryLanguageSubtag(normalized);
  const pack = PACKS[primary] ?? EN;

  function t(
    key: keyof SignInStrings,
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

  return { language: primary in PACKS ? primary : "en", t };
}
