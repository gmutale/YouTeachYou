import {
  getPrimaryLanguageSubtag,
  normalizeLanguageTag,
} from "../readAloud.ts";

export type TtsUiLanguage = "en" | "es" | "fr" | "pt" | "sw" | "ny" | "bem";

export interface TtsUiStrings {
  deviceVoiceLabel: string;
  enhancedVoiceLabel: string;
  teacherRecordingLabel: string;
  audioSourceAriaLabel: string;
  enhancedVoiceToggleLabel: string;
  enhancedVoicePrivacyNote: string;
  enhancedVoicePassNote: string;
  enhancedVoicePassLink: string;
  enhancedVoicePassExpiredNote: string;
  enhancedVoiceUnsupportedLanguage: string;
  enhancedVoiceLoading: string;
  enhancedVoiceOutOfDate: string;
  enhancedVoiceLimitReached: string;
  enhancedVoiceFallbackNotice: string;
  enhancedVoiceLowDataNotice: string;
  enhancedVoiceLoadNowButton: string;
  enhancedVoiceVoiceForLangLabel: string;
  enhancedVoiceDefaultOption: string;
  enhancedVoiceSavedNotice: string;
  enhancedVoiceTurnedOnNotice: string;
  enhancedVoiceTurnedOffNotice: string;
  authorPanelTitle: string;
  authorPanelSubtitle: string;
  authorVoicePerLanguageHeading: string;
  authorMakeCourseAudioButton: string;
  authorMakeLessonAudioButton: string;
  authorRegenerateButton: string;
  authorEstimatePrompt: string;
  authorEstimateNothingToMake: string;
  authorConfirmMakeButton: string;
  authorCancelButton: string;
  authorMakingProgress: string;
  authorStatusReady: string;
  authorStatusOutOfDate: string;
  authorStatusNotMade: string;
  authorStatusUnsupported: string;
  authorGeneratedSuccess: string;
  offlineCheckboxLabel: string;
  offlineLowDataHint: string;
  offlineStandardHint: string;
  adminHeading: string;
  adminKicker: string;
  adminSubtitle: string;
  adminMonthUsedLabel: string;
  adminPlatformLimitLabel: string;
  adminPassLimitLabel: string;
  adminCallsThisMonthLabel: string;
  adminNoUsageYet: string;
}

const EN: TtsUiStrings = {
  deviceVoiceLabel: "Device voice",
  enhancedVoiceLabel: "Enhanced voice (ElevenLabs)",
  teacherRecordingLabel: "Teacher recording",
  audioSourceAriaLabel: "Audio source",
  enhancedVoiceToggleLabel: "Enhanced voice (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Turning this on sends lesson text to ElevenLabs to make the audio. Your device voice stays free and offline.",
  enhancedVoicePassNote:
    "Enhanced voice (ElevenLabs) requires an Enhanced Voice Pass. Your device voice and teacher recordings stay free.",
  enhancedVoicePassLink: "Buy Enhanced Voice Pass",
  enhancedVoicePassExpiredNote:
    "Your Enhanced Voice Pass has ended, so read-aloud has switched back to your device voice.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs does not support {language}. Your device voice or teacher audio will be used instead.",
  enhancedVoiceLoading: "Preparing enhanced audio…",
  enhancedVoiceOutOfDate:
    "Enhanced audio is out of date after a lesson edit. Playing your device voice until the author makes it again.",
  enhancedVoiceLimitReached:
    "Monthly enhanced audio limit reached. Saved audio still plays; using your device voice for new lessons.",
  enhancedVoiceFallbackNotice:
    "Enhanced voice is unavailable right now. Playing your device voice instead.",
  enhancedVoiceLowDataNotice:
    "Low-data mode is on — using your device voice to save data.",
  enhancedVoiceLoadNowButton: "Play enhanced audio anyway",
  enhancedVoiceVoiceForLangLabel: "Enhanced voice for {language}",
  enhancedVoiceDefaultOption: "Default ElevenLabs voice",
  enhancedVoiceSavedNotice: "Saved enhanced voice for {language}.",
  enhancedVoiceTurnedOnNotice:
    "Enhanced voice (ElevenLabs) turned on. Lesson text is sent to ElevenLabs when generating audio.",
  enhancedVoiceTurnedOffNotice: "Switched back to your device voice.",
  authorPanelTitle: "Enhanced audio (ElevenLabs)",
  authorPanelSubtitle:
    "Pick a voice per language and make enhanced audio ahead of time so pass holders play the saved audio immediately.",
  authorVoicePerLanguageHeading: "Voice per language",
  authorMakeCourseAudioButton: "Make enhanced audio for course",
  authorMakeLessonAudioButton: "Make enhanced audio",
  authorRegenerateButton: "Regenerate enhanced audio",
  authorEstimatePrompt:
    "Estimated characters: {chars} across {lessons} lesson(s). Confirm to generate enhanced audio with ElevenLabs?",
  authorEstimateNothingToMake:
    "All supported lessons already have up-to-date enhanced audio.",
  authorConfirmMakeButton: "Confirm and make audio",
  authorCancelButton: "Cancel",
  authorMakingProgress: "Making enhanced audio…",
  authorStatusReady: "Ready",
  authorStatusOutOfDate: "Out of date",
  authorStatusNotMade: "Not made yet",
  authorStatusUnsupported: "Not supported by ElevenLabs",
  authorGeneratedSuccess:
    "Enhanced audio ready ({generated} made, {cached} reused from cache).",
  offlineCheckboxLabel: "Include enhanced audio (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Left off in low-data mode to save data. Tick this only if you want to download the audio files; otherwise offline study uses your device voice.",
  offlineStandardHint:
    "Optional because audio files are large. Unticked downloads stay small and use your device voice offline.",
  adminHeading: "Enhanced audio usage this month",
  adminKicker: "Enhanced voice (ElevenLabs)",
  adminSubtitle:
    "Characters sent to the TTS provider this month across passes (cached replays use 0 characters).",
  adminMonthUsedLabel: "Characters used ({month})",
  adminPlatformLimitLabel: "Platform monthly limit",
  adminPassLimitLabel: "Per-pass monthly limit",
  adminCallsThisMonthLabel: "Generations this month",
  adminNoUsageYet: "No enhanced audio has been generated this month yet.",
};

const ES: TtsUiStrings = {
  deviceVoiceLabel: "Voz del dispositivo",
  enhancedVoiceLabel: "Voz mejorada (ElevenLabs)",
  teacherRecordingLabel: "Grabación del docente",
  audioSourceAriaLabel: "Fuente de audio",
  enhancedVoiceToggleLabel: "Voz mejorada (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Al activar esta opción, el texto de la lección se envía a ElevenLabs para crear el audio. La voz del dispositivo sigue siendo gratuita y sin conexión.",
  enhancedVoicePassNote:
    "La voz mejorada (ElevenLabs) requiere un Pase de Voz Mejorada. La voz del dispositivo y las grabaciones del docente siguen siendo gratuitas.",
  enhancedVoicePassLink: "Comprar Pase de Voz Mejorada",
  enhancedVoicePassExpiredNote:
    "Tu Pase de Voz Mejorada ha finalizado, por lo que la lectura volvió a la voz del dispositivo.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs no admite {language}. Se usará la voz del dispositivo o el audio del docente.",
  enhancedVoiceLoading: "Preparando audio mejorado…",
  enhancedVoiceOutOfDate:
    "El audio mejorado está desactualizado tras editar la lección. Se reproducirá la voz del dispositivo hasta que el autor lo genere de nuevo.",
  enhancedVoiceLimitReached:
    "Se alcanzó el límite mensual de audio mejorado. El audio guardado sigue funcionando; se usará la voz del dispositivo para lecciones nuevas.",
  enhancedVoiceFallbackNotice:
    "La voz mejorada no está disponible ahora. Se reproducirá la voz del dispositivo.",
  enhancedVoiceLowDataNotice:
    "El modo de pocos datos está activo: se usa la voz del dispositivo para ahorrar datos.",
  enhancedVoiceLoadNowButton: "Reproducir audio mejorado de todos modos",
  enhancedVoiceVoiceForLangLabel: "Voz mejorada para {language}",
  enhancedVoiceDefaultOption: "Voz predeterminada de ElevenLabs",
  enhancedVoiceSavedNotice: "Voz mejorada guardada para {language}.",
  enhancedVoiceTurnedOnNotice:
    "Voz mejorada (ElevenLabs) activada. El texto de la lección se envía a ElevenLabs para generar el audio.",
  enhancedVoiceTurnedOffNotice: "Se volvió a la voz del dispositivo.",
  authorPanelTitle: "Audio mejorado (ElevenLabs)",
  authorPanelSubtitle:
    "Elige una voz por idioma y genera el audio mejorado por adelantado para que quienes tienen pase lo escuchen al instante.",
  authorVoicePerLanguageHeading: "Voz por idioma",
  authorMakeCourseAudioButton: "Crear audio mejorado para el curso",
  authorMakeLessonAudioButton: "Crear audio mejorado",
  authorRegenerateButton: "Volver a crear audio mejorado",
  authorEstimatePrompt:
    "Caracteres estimados: {chars} en {lessons} lección(es). ¿Confirmas crear el audio mejorado con ElevenLabs?",
  authorEstimateNothingToMake:
    "Todas las lecciones compatibles ya tienen audio mejorado actualizado.",
  authorConfirmMakeButton: "Confirmar y crear audio",
  authorCancelButton: "Cancelar",
  authorMakingProgress: "Creando audio mejorado…",
  authorStatusReady: "Listo",
  authorStatusOutOfDate: "Desactualizado",
  authorStatusNotMade: "Aún no creado",
  authorStatusUnsupported: "No compatible con ElevenLabs",
  authorGeneratedSuccess:
    "Audio mejorado listo ({generated} creados, {cached} reutilizados).",
  offlineCheckboxLabel: "Incluir audio mejorado (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Desactivado en modo de pocos datos para ahorrar datos. Márcalo solo si deseas descargar los archivos de audio; si no, se usará la voz del dispositivo.",
  offlineStandardHint:
    "Opcional porque los archivos de audio son grandes. Sin marcar, la descarga es ligera y usa la voz del dispositivo.",
  adminHeading: "Uso de audio mejorado este mes",
  adminKicker: "Voz mejorada (ElevenLabs)",
  adminSubtitle:
    "Caracteres enviados al proveedor de voz este mes (las reproducciones en caché usan 0 caracteres).",
  adminMonthUsedLabel: "Caracteres usados ({month})",
  adminPlatformLimitLabel: "Límite mensual de la plataforma",
  adminPassLimitLabel: "Límite mensual por pase",
  adminCallsThisMonthLabel: "Generaciones este mes",
  adminNoUsageYet: "Aún no se ha generado audio mejorado este mes.",
};

const FR: TtsUiStrings = {
  deviceVoiceLabel: "Voix de l'appareil",
  enhancedVoiceLabel: "Voix améliorée (ElevenLabs)",
  teacherRecordingLabel: "Enregistrement de l'enseignant",
  audioSourceAriaLabel: "Source audio",
  enhancedVoiceToggleLabel: "Voix améliorée (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Activer cette option envoie le texte de la leçon à ElevenLabs pour créer l'audio. La voix de l'appareil reste gratuite et hors ligne.",
  enhancedVoicePassNote:
    "La voix améliorée (ElevenLabs) nécessite un Pass Voix Améliorée. La voix de l'appareil et les enregistrements restent gratuits.",
  enhancedVoicePassLink: "Acheter le Pass Voix Améliorée",
  enhancedVoicePassExpiredNote:
    "Votre Pass Voix Améliorée a expiré ; la lecture est repassée sur la voix de l'appareil.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs ne prend pas en charge {language}. La voix de l'appareil ou l'audio de l'enseignant sera utilisé.",
  enhancedVoiceLoading: "Préparation de l'audio amélioré…",
  enhancedVoiceOutOfDate:
    "L'audio amélioré n'est plus à jour après la modification de la leçon. Lecture avec la voix de l'appareil jusqu'à régénération.",
  enhancedVoiceLimitReached:
    "Limite mensuelle d'audio amélioré atteinte. Les fichiers enregistrés restent lisibles ; la voix de l'appareil est utilisée pour le reste.",
  enhancedVoiceFallbackNotice:
    "La voix améliorée est indisponible pour le moment. Lecture avec la voix de l'appareil.",
  enhancedVoiceLowDataNotice:
    "Mode économie de données actif — utilisation de la voix de l'appareil.",
  enhancedVoiceLoadNowButton: "Lire l'audio amélioré quand même",
  enhancedVoiceVoiceForLangLabel: "Voix améliorée pour {language}",
  enhancedVoiceDefaultOption: "Voix ElevenLabs par défaut",
  enhancedVoiceSavedNotice: "Voix améliorée enregistrée pour {language}.",
  enhancedVoiceTurnedOnNotice:
    "Voix améliorée (ElevenLabs) activée. Le texte de la leçon est envoyé à ElevenLabs pour générer l'audio.",
  enhancedVoiceTurnedOffNotice: "Retour à la voix de l'appareil.",
  authorPanelTitle: "Audio amélioré (ElevenLabs)",
  authorPanelSubtitle:
    "Choisissez une voix par langue et générez l'audio amélioré à l'avance pour les titulaires d'un pass.",
  authorVoicePerLanguageHeading: "Voix par langue",
  authorMakeCourseAudioButton: "Créer l'audio amélioré du cours",
  authorMakeLessonAudioButton: "Créer l'audio amélioré",
  authorRegenerateButton: "Régénérer l'audio amélioré",
  authorEstimatePrompt:
    "Caractères estimés : {chars} sur {lessons} leçon(s). Confirmer la génération avec ElevenLabs ?",
  authorEstimateNothingToMake:
    "Toutes les leçons prises en charge ont déjà un audio amélioré à jour.",
  authorConfirmMakeButton: "Confirmer et créer l'audio",
  authorCancelButton: "Annuler",
  authorMakingProgress: "Création de l'audio amélioré…",
  authorStatusReady: "Prêt",
  authorStatusOutOfDate: "Obsolète",
  authorStatusNotMade: "Pas encore créé",
  authorStatusUnsupported: "Non pris en charge par ElevenLabs",
  authorGeneratedSuccess:
    "Audio amélioré prêt ({generated} créé(s), {cached} réutilisé(s)).",
  offlineCheckboxLabel: "Inclure l'audio amélioré (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Décoché en mode économie de données. Cochez uniquement si vous souhaitez télécharger ces fichiers ; sinon la voix de l'appareil est utilisée.",
  offlineStandardHint:
    "Facultatif car les fichiers audio sont volumineux. Sans cette option, le téléchargement reste léger.",
  adminHeading: "Utilisation de l'audio amélioré ce mois-ci",
  adminKicker: "Voix améliorée (ElevenLabs)",
  adminSubtitle:
    "Caractères envoyés au fournisseur vocal ce mois-ci (les lectures en cache comptent pour 0).",
  adminMonthUsedLabel: "Caractères utilisés ({month})",
  adminPlatformLimitLabel: "Limite mensuelle de la plateforme",
  adminPassLimitLabel: "Limite mensuelle par pass",
  adminCallsThisMonthLabel: "Générations ce mois-ci",
  adminNoUsageYet: "Aucun audio amélioré généré ce mois-ci.",
};

const PT: TtsUiStrings = {
  deviceVoiceLabel: "Voz do dispositivo",
  enhancedVoiceLabel: "Voz aprimorada (ElevenLabs)",
  teacherRecordingLabel: "Gravação do professor",
  audioSourceAriaLabel: "Fonte de áudio",
  enhancedVoiceToggleLabel: "Voz aprimorada (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Ativar esta opção envia o texto da lição para a ElevenLabs gerar o áudio. A voz do dispositivo continua gratuita e offline.",
  enhancedVoicePassNote:
    "A voz aprimorada (ElevenLabs) requer um Passe de Voz Melhorada. A voz do dispositivo e as gravações do professor continuam gratuitas.",
  enhancedVoicePassLink: "Comprar Passe de Voz Melhorada",
  enhancedVoicePassExpiredNote:
    "Seu Passe de Voz Melhorada terminou, então a leitura voltou para a voz do dispositivo.",
  enhancedVoiceUnsupportedLanguage:
    "A ElevenLabs não oferece suporte para {language}. Será usada a voz do dispositivo ou o áudio do professor.",
  enhancedVoiceLoading: "Preparando áudio aprimorado…",
  enhancedVoiceOutOfDate:
    "O áudio aprimorado está desatualizado após uma edição. Usando a voz do dispositivo até o autor gerar novamente.",
  enhancedVoiceLimitReached:
    "Limite mensal de áudio aprimorado atingido. O áudio salvo continua tocando; usando a voz do dispositivo para novas lições.",
  enhancedVoiceFallbackNotice:
    "A voz aprimorada está indisponível no momento. Usando a voz do dispositivo.",
  enhancedVoiceLowDataNotice:
    "Modo de economia de dados ativo — usando a voz do dispositivo para poupar dados.",
  enhancedVoiceLoadNowButton: "Reproduzir áudio aprimorado mesmo assim",
  enhancedVoiceVoiceForLangLabel: "Voz aprimorada para {language}",
  enhancedVoiceDefaultOption: "Voz padrão da ElevenLabs",
  enhancedVoiceSavedNotice: "Voz aprimorada salva para {language}.",
  enhancedVoiceTurnedOnNotice:
    "Voz aprimorada (ElevenLabs) ativada. O texto da lição é enviado à ElevenLabs ao gerar áudio.",
  enhancedVoiceTurnedOffNotice: "Voltou para a voz do dispositivo.",
  authorPanelTitle: "Áudio aprimorado (ElevenLabs)",
  authorPanelSubtitle:
    "Escolha uma voz por idioma e gere o áudio aprimorado antecipadamente para quem tem passe.",
  authorVoicePerLanguageHeading: "Voz por idioma",
  authorMakeCourseAudioButton: "Gerar áudio aprimorado do curso",
  authorMakeLessonAudioButton: "Gerar áudio aprimorado",
  authorRegenerateButton: "Regenerar áudio aprimorado",
  authorEstimatePrompt:
    "Caracteres estimados: {chars} em {lessons} lição(ões). Confirmar geração com a ElevenLabs?",
  authorEstimateNothingToMake:
    "Todas as lições compatíveis já têm áudio aprimorado atualizado.",
  authorConfirmMakeButton: "Confirmar e gerar áudio",
  authorCancelButton: "Cancelar",
  authorMakingProgress: "Gerando áudio aprimorado…",
  authorStatusReady: "Pronto",
  authorStatusOutOfDate: "Desatualizado",
  authorStatusNotMade: "Ainda não gerado",
  authorStatusUnsupported: "Não suportado pela ElevenLabs",
  authorGeneratedSuccess:
    "Áudio aprimorado pronto ({generated} gerado(s), {cached} reutilizado(s)).",
  offlineCheckboxLabel: "Incluir áudio aprimorado (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Desmarcado no modo de poucos dados. Marque apenas se quiser baixar os arquivos de áudio; caso contrário, o estudo offline usa a voz do dispositivo.",
  offlineStandardHint:
    "Opcional porque arquivos de áudio são grandes. Sem marcar, o download fica menor e usa a voz do dispositivo.",
  adminHeading: "Uso de áudio aprimorado neste mês",
  adminKicker: "Voz aprimorada (ElevenLabs)",
  adminSubtitle:
    "Caracteres enviados ao provedor de voz neste mês (reproduções em cache usam 0 caracteres).",
  adminMonthUsedLabel: "Caracteres usados ({month})",
  adminPlatformLimitLabel: "Limite mensal da plataforma",
  adminPassLimitLabel: "Limite mensal por passe",
  adminCallsThisMonthLabel: "Gerações neste mês",
  adminNoUsageYet: "Nenhum áudio aprimorado gerado neste mês ainda.",
};

const SW: TtsUiStrings = {
  deviceVoiceLabel: "Sauti ya kifaa",
  enhancedVoiceLabel: "Sauti iliyoboreshwa (ElevenLabs)",
  teacherRecordingLabel: "Rekodi ya mwalimu",
  audioSourceAriaLabel: "Chanzo cha sauti",
  enhancedVoiceToggleLabel: "Sauti iliyoboreshwa (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Kuiwasha kutatuma maandishi ya somo kwa ElevenLabs ili kutengeneza sauti. Sauti ya kifaa inabaki bure na bila mtandao.",
  enhancedVoicePassNote:
    "Sauti iliyoboreshwa (ElevenLabs) inahitaji Pasi ya Sauti Bora. Sauti ya kifaa na rekodi za mwalimu zinabaki bure.",
  enhancedVoicePassLink: "Nunua Pasi ya Sauti Bora",
  enhancedVoicePassExpiredNote:
    "Pasi yako ya Sauti Bora imeisha, hivyo usomaji umerudi kwenye sauti ya kifaa.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs haitumii {language}. Sauti ya kifaa au rekodi ya mwalimu itatumika badala yake.",
  enhancedVoiceLoading: "Inaandaa sauti iliyoboreshwa…",
  enhancedVoiceOutOfDate:
    "Sauti iliyoboreshwa imepitwa na wakati baada ya somo kuhaririwa. Inatumia sauti ya kifaa hadi mwandishi aitengeneze tena.",
  enhancedVoiceLimitReached:
    "Kikomo cha mwezi cha sauti iliyoboreshwa kimefikiwa. Sauti zilizohifadhiwa zitaendelea kucheza; sauti ya kifaa itatumika kwa masomo mapya.",
  enhancedVoiceFallbackNotice:
    "Sauti iliyoboreshwa haipatikani sasa. Inatumia sauti ya kifaa badala yake.",
  enhancedVoiceLowDataNotice:
    "Hali ya data kidogo imewashwa — inatumia sauti ya kifaa kuokoa data.",
  enhancedVoiceLoadNowButton: "Cheza sauti iliyoboreshwa hata hivyo",
  enhancedVoiceVoiceForLangLabel: "Sauti iliyoboreshwa ya {language}",
  enhancedVoiceDefaultOption: "Sauti chaguomsingi ya ElevenLabs",
  enhancedVoiceSavedNotice: "Sauti iliyoboreshwa imehifadhiwa kwa {language}.",
  enhancedVoiceTurnedOnNotice:
    "Sauti iliyoboreshwa (ElevenLabs) imewashwa. Maandishi ya somo hutumwa kwa ElevenLabs kutengeneza sauti.",
  enhancedVoiceTurnedOffNotice: "Umerudi kwenye sauti ya kifaa.",
  authorPanelTitle: "Sauti iliyoboreshwa (ElevenLabs)",
  authorPanelSubtitle:
    "Chagua sauti kwa kila lugha na utengeneze sauti iliyoboreshwa mapema ili wenye pasi wasikilize mara moja.",
  authorVoicePerLanguageHeading: "Sauti kwa kila lugha",
  authorMakeCourseAudioButton: "Tengeneza sauti iliyoboreshwa ya kozi",
  authorMakeLessonAudioButton: "Tengeneza sauti iliyoboreshwa",
  authorRegenerateButton: "Tengeneza tena sauti iliyoboreshwa",
  authorEstimatePrompt:
    "Herufi zinazokadiriwa: {chars} katika masomo {lessons}. Thibitisha kutengeneza sauti na ElevenLabs?",
  authorEstimateNothingToMake:
    "Masomo yote yanayotumika tayari yana sauti iliyoboreshwa ya sasa.",
  authorConfirmMakeButton: "Thibitisha na tengeneza sauti",
  authorCancelButton: "Ghairi",
  authorMakingProgress: "Inatengeneza sauti iliyoboreshwa…",
  authorStatusReady: "Tayari",
  authorStatusOutOfDate: "Imepitwa na wakati",
  authorStatusNotMade: "Bado haijatengenezwa",
  authorStatusUnsupported: "Haitumiki na ElevenLabs",
  authorGeneratedSuccess:
    "Sauti iliyoboreshwa iko tayari ({generated} mpya, {cached} zilizohifadhiwa).",
  offlineCheckboxLabel: "Jumuisha sauti iliyoboreshwa (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Haijatiwa alama katika hali ya data kidogo. Tia alama tu ikiwa unataka kupakua faili hizi za sauti; vinginevyo utatumia sauti ya kifaa.",
  offlineStandardHint:
    "Hiari kwa sababu faili za sauti ni kubwa. Bila kuitia alama, upakuaji unabaki mdogo na kutumia sauti ya kifaa.",
  adminHeading: "Matumizi ya sauti iliyoboreshwa mwezi huu",
  adminKicker: "Sauti iliyoboreshwa (ElevenLabs)",
  adminSubtitle:
    "Herufi zilizotumwa kwa mtoa huduma wa sauti mwezi huu (sauti zilizohifadhiwa hutumia herufi 0).",
  adminMonthUsedLabel: "Herufi zilizotumika ({month})",
  adminPlatformLimitLabel: "Kikomo cha mwezi cha jukwaa",
  adminPassLimitLabel: "Kikomo cha mwezi kwa pasi",
  adminCallsThisMonthLabel: "Uundaji mwezi huu",
  adminNoUsageYet: "Hakuna sauti iliyoboreshwa iliyotengenezwa mwezi huu bado.",
};

const NY: TtsUiStrings = {
  deviceVoiceLabel: "Mawu a chipangizo",
  enhancedVoiceLabel: "Mawu owongoleredwa (ElevenLabs)",
  teacherRecordingLabel: "Mawu ojambulidwa ndi mphunzitsi",
  audioSourceAriaLabel: "Gwero la mawu",
  enhancedVoiceToggleLabel: "Mawu owongoleredwa (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Kuyatsa izi kumatumiza mawu a phunziro ku ElevenLabs kuti apange mawu omvera. Mawu a chipangizo amakhalabe aulere komanso opanda intaneti.",
  enhancedVoicePassNote:
    "Mawu owongoleredwa (ElevenLabs) amafuna Chiphaso cha Mawu Abwino. Mawu a chipangizo ndi mawu a mphunzitsi amakhalabe aulere.",
  enhancedVoicePassLink: "Gulani Chiphaso cha Mawu Abwino",
  enhancedVoicePassExpiredNote:
    "Chiphaso chanu cha Mawu Abwino chatha, choncho kuwerenga kwabwerera ku mawu a chipangizo.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs sikugwira ntchito ndi {language}. Mawu a chipangizo kapena a mphunzitsi adzagwiritsidwa ntchito.",
  enhancedVoiceLoading: "Kukonza mawu owongoleredwa…",
  enhancedVoiceOutOfDate:
    "Mawu owongoleredwa ndi akale phunziro litasinthidwa. Akugwiritsa ntchito mawu a chipangizo mpaka mlembi awapangenso.",
  enhancedVoiceLimitReached:
    "Malire a mwezi wa mawu owongoleredwa afika. Mawu osungidwa adzasewerabe; chipangizo chidzagwiritsidwa ntchito pa maphunziro atsopano.",
  enhancedVoiceFallbackNotice:
    "Mawu owongoleredwa sakupezeka pano. Akusewera mawu a chipangizo m'malo mwake.",
  enhancedVoiceLowDataNotice:
    "Njira yosungira deta ili pa — akugwiritsa ntchito mawu a chipangizo.",
  enhancedVoiceLoadNowButton: "Sewerani mawu owongoleredwa komabe",
  enhancedVoiceVoiceForLangLabel: "Mawu owongoleredwa a {language}",
  enhancedVoiceDefaultOption: "Mawu okhazikika a ElevenLabs",
  enhancedVoiceSavedNotice: "Mawu owongoleredwa asungidwa a {language}.",
  enhancedVoiceTurnedOnNotice:
    "Mawu owongoleredwa (ElevenLabs) ayatsidwa. Mawu a phunziro amatumizidwa ku ElevenLabs popanga mawu.",
  enhancedVoiceTurnedOffNotice: "Kwabwerera ku mawu a chipangizo.",
  authorPanelTitle: "Mawu owongoleredwa (ElevenLabs)",
  authorPanelSubtitle:
    "Sankhani mawu pa chilankhulo chilichonse ndikupanga mawu owongoleredwa pasadakhale.",
  authorVoicePerLanguageHeading: "Mawu pa chilankhulo",
  authorMakeCourseAudioButton: "Pangani mawu owongoleredwa a kosi",
  authorMakeLessonAudioButton: "Pangani mawu owongoleredwa",
  authorRegenerateButton: "Panganso mawu owongoleredwa",
  authorEstimatePrompt:
    "Zilembo zoyerekeza: {chars} m'maphunziro {lessons}. Mutsimikiza kupanga mawu ndi ElevenLabs?",
  authorEstimateNothingToMake:
    "Maphunziro onse othandizidwa ali kale ndi mawu owongoleredwa atsopanotsopano.",
  authorConfirmMakeButton: "Tsimikizani ndikupanga mawu",
  authorCancelButton: "Leka",
  authorMakingProgress: "Kukupanga mawu owongoleredwa…",
  authorStatusReady: "Okonzeka",
  authorStatusOutOfDate: "Akale",
  authorStatusNotMade: "Sanapangidwe",
  authorStatusUnsupported: "Sikuthandizidwa ndi ElevenLabs",
  authorGeneratedSuccess:
    "Mawu owongoleredwa ali okonzeka ({generated} apangidwa, {cached} ogwiritsidwanso).",
  offlineCheckboxLabel: "Phatikizani mawu owongoleredwa (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Yasiyidwa yosazindikiridwa mu njira yosungira deta. Chongani pokhapokha ngati mukufuna kutsitsa mafayilo amawuwa.",
  offlineStandardHint:
    "Ndi kusankha chifukwa mafayilo amawu ndi akulu. Ngati simunachonge, chipangizo chidzawerenga opanda intaneti.",
  adminHeading: "Kugwiritsa ntchito mawu owongoleredwa mwezi uno",
  adminKicker: "Mawu owongoleredwa (ElevenLabs)",
  adminSubtitle:
    "Zilembo zotumizidwa ku ElevenLabs mwezi uno (mawu osungidwa sagwiritsa ntchito zilembo).",
  adminMonthUsedLabel: "Zilembo zogwiritsidwa ntchito ({month})",
  adminPlatformLimitLabel: "Malire a mwezi pa nsanja yonse",
  adminPassLimitLabel: "Malire a mwezi pa pasi iliyonse",
  adminCallsThisMonthLabel: "Zopangidwa mwezi uno",
  adminNoUsageYet: "Palibe mawu owongoleredwa omwe apangidwa mwezi uno.",
};

const BEM: TtsUiStrings = {
  deviceVoiceLabel: "Ishiwi lya cipe",
  enhancedVoiceLabel: "Ishiwi ilisuma (ElevenLabs)",
  teacherRecordingLabel: "Ishiwi lyakopwa na kafundisha",
  audioSourceAriaLabel: "Kwafuma ishiwi",
  enhancedVoiceToggleLabel: "Ishiwi ilisuma (ElevenLabs)",
  enhancedVoicePrivacyNote:
    "Ukusonta ici kulatuma amashiwi yelisambililo kuli ElevenLabs pakupanga ishiwi. Ishiwi lya cipe licili cabupe kabili tabalefwaya intaneti.",
  enhancedVoicePassNote:
    "Ishiwi ilisuma (ElevenLabs) lilefwaya Cipaso ca Ishiwi Ilisuma. Ishiwi lya cipe na mashiwi ya kafundisha yacili cabupe.",
  enhancedVoicePassLink: "Shitani Cipaso ca Ishiwi Ilisuma",
  enhancedVoicePassExpiredNote:
    "Cipaso cenu ca Ishiwi Ilisuma capwa, eico ukubelenga kwabwelela ku ishiwi lya cipe.",
  enhancedVoiceUnsupportedLanguage:
    "ElevenLabs taibomba mu ci{language}. Ishiwi lya cipe nelyo lya kafundisha e likabomfiwa.",
  enhancedVoiceLoading: "Tulepekanya ishiwi ilisuma…",
  enhancedVoiceOutOfDate:
    "Ishiwi ilisuma lyalipita pa nshita panuma yakwalula isambililo. Tulebomfya ishiwi lya cipe ukufika kafundisha akapange libili.",
  enhancedVoiceLimitReached:
    "Icipimo ca mweshi ca ishiwi ilisuma cafika. Amashiwi yasungwa yalabombafye; ishiwi lya cipe likabomfiwa pa masambililo yapya.",
  enhancedVoiceFallbackNotice:
    "Ishiwi ilisuma talilemoneka nomba. Tulebomfya ishiwi lya cipe.",
  enhancedVoiceLowDataNotice:
    "Inshila yakusungilamo data ili pa — tulebomfya ishiwi lya cipe.",
  enhancedVoiceLoadNowButton: "Belengeni ne ishiwi ilisuma nalyo",
  enhancedVoiceVoiceForLangLabel: "Ishiwi ilisuma lya {language}",
  enhancedVoiceDefaultOption: "Ishiwi lyasontwa lya ElevenLabs",
  enhancedVoiceSavedNotice: "Ishiwi ilisuma lyasungwa lya {language}.",
  enhancedVoiceTurnedOnNotice:
    "Ishiwi ilisuma (ElevenLabs) lyasontwa. Amashiwi yelisambililo yalatuminwa kuli ElevenLabs pakupanga ishiwi.",
  enhancedVoiceTurnedOffNotice: "Kwabwelela ku ishiwi lya cipe.",
  authorPanelTitle: "Ishiwi ilisuma (ElevenLabs)",
  authorPanelSubtitle:
    "Saleni ishiwi pa lulimi lumo na lumo no kupanga amashiwi yasuma kale ukuti abakwete pasi bakomfwe bwangu.",
  authorVoicePerLanguageHeading: "Ishiwi pa lulimi",
  authorMakeCourseAudioButton: "Pangeni ishiwi ilisuma lya kosi",
  authorMakeLessonAudioButton: "Pangeni ishiwi ilisuma",
  authorRegenerateButton: "Pangeni libili ishiwi ilisuma",
  authorEstimatePrompt:
    "Ifishibilo fyakupendwa: {chars} mu masambililo {lessons}. Mulesuminisha ukuti ElevenLabs ipange ishiwi?",
  authorEstimateNothingToMake:
    "Amasambililo yonse ayakumanina yalikwata kale ishiwi ilisuma ilipya.",
  authorConfirmMakeButton: "Suminisheni no kupanga ishiwi",
  authorCancelButton: "Lekeni",
  authorMakingProgress: "Tulepanga ishiwi ilisuma…",
  authorStatusReady: "Calipekanishiwa",
  authorStatusOutOfDate: "Calipita pa nshita",
  authorStatusNotMade: "Tacilapangwa",
  authorStatusUnsupported: "ElevenLabs taibombako",
  authorGeneratedSuccess:
    "Ishiwi ilisuma lyapwa ({generated} fyapangwa, {cached} fyabomfiwa libili).",
  offlineCheckboxLabel: "Bikeniko ishiwi ilisuma (ElevenLabs) — {size}",
  offlineLowDataHint:
    "Tafyabikwepo mu nshila yakusungilamo data. Sonteni fye nga mulefwaya ukukopa amafailo ya mashiwi.",
  offlineStandardHint:
    "Nga mulefwaya fye pantu amafailo ya mashiwi yakulu. Nga tamusontele, cipe cikabelenga ukwabula intaneti.",
  adminHeading: "Ukubomfya ishiwi ilisuma uno mweshi",
  adminKicker: "Ishiwi ilisuma (ElevenLabs)",
  adminSubtitle:
    "Ifishibilo fyatuminwe ku ElevenLabs uno mweshi (amashiwi yasungwa tayabomfya ifishibilo).",
  adminMonthUsedLabel: "Ifishibilo fyabomfiwa ({month})",
  adminPlatformLimitLabel: "Icipimo ca mweshi conse",
  adminPassLimitLabel: "Icipimo ca mweshi pa pasi imo",
  adminCallsThisMonthLabel: "Ifyapangwa uno mweshi",
  adminNoUsageYet: "Tapali ishiwi ilisuma lyapangwa uno mweshi.",
};

const DICTIONARIES: Record<TtsUiLanguage, TtsUiStrings> = {
  en: EN,
  es: ES,
  fr: FR,
  pt: PT,
  sw: SW,
  ny: NY,
  bem: BEM,
};

export const TTS_UI_LANGUAGES: readonly TtsUiLanguage[] = [
  "en",
  "es",
  "fr",
  "pt",
  "sw",
  "ny",
  "bem",
];

export function resolveTtsUiLanguage(raw?: string | null): TtsUiLanguage {
  const primary = getPrimaryLanguageSubtag(normalizeLanguageTag(raw));
  if (primary in DICTIONARIES) {
    return primary as TtsUiLanguage;
  }
  return "en";
}

export function getTtsStrings(languageTag?: string | null): TtsUiStrings {
  return DICTIONARIES[resolveTtsUiLanguage(languageTag)];
}

export function formatTtsString(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    key in values ? String(values[key]) : `{${key}}`,
  );
}
