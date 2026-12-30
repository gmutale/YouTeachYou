import type { MediaItemVariantsInfo } from "./mediaVariants.ts";
import {
  buildRemixAttribution,
  isCourseNotForSale,
  normalizeRemixSettings,
  VALID_COURSE_REMIX_TERMS,
} from "./remixShared.ts";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  isScheduleActive,
  parseAllowPreview,
  parseScheduleWindow,
  resolveUpdatedSchedule,
  ScheduleError,
  type ScheduleWindow,
} from "./schedule.ts";
import type {
  ClonePolicy,
  CollabMode,
  CourseListingType,
  CourseModule,
  CourseRemixChangeNotice,
  CourseRemixSettings,
  CourseRemixTerms,
  CourseTranslation,
  CourseTranslationItem,
  CuratedItem,
  Offer,
  StudentDisplayNameRule,
  TeachBackTaskConfig,
  TeacherAudioRecording,
  University,
  Visibility,
} from "./types";

function normalizeAddress(email: string): string {
  return email ? email.trim().toLowerCase() : "";
}

function role(
  uni: University,
  email: string,
  ownerApproved = true,
  now: Date | number = Date.now(),
) {
  const norm = normalizeAddress(email);
  const owner = !!norm && uni.ownerEmail.toLowerCase() === norm;
  const editor =
    owner ||
    (ownerApproved &&
      !!norm &&
      uni.collabMode !== "solo" &&
      uni.collaborators.some((c) => c.toLowerCase() === norm));
  const invited =
    !!norm &&
    Boolean(uni.invitations?.some((i) => i.toLowerCase() === norm));
  const audienceAllowed =
    ownerApproved &&
    (uni.visibility === "public" ||
      (uni.visibility === "invite-only" && invited));
  const uniStatus = evaluateSchedule(uni, now);
  const listed = audienceAllowed && uniStatus.active;
  const previewOnly =
    !editor &&
    audienceAllowed &&
    uniStatus.state === "upcoming" &&
    Boolean(uni.allowPreview);
  const enrolled =
    ownerApproved &&
    uniStatus.active &&
    !!norm &&
    Boolean(uni.learners?.some((l) => l.toLowerCase() === norm));
  return {
    owner,
    editor,
    invited,
    listed,
    previewOnly,
    enrolled,
    scheduleState: uniStatus.state,
  };
}

function access(
  uni: University,
  course: CourseModule,
  email: string,
  ownerApproved = true,
  now: Date | number = Date.now(),
) {
  const norm = normalizeAddress(email);
  const { editor, listed, previewOnly, enrolled } = role(
    uni,
    norm,
    ownerApproved,
    now,
  );
  const offer = course.visibilityOverride;
  const both = offer === "public" || offer === "inherit";
  const included = both || offer === "university";
  const separate = both || offer === "standalone";
  const direct =
    !!norm && Boolean(course.learners?.some((l) => l.toLowerCase() === norm));
  const courseStatus = evaluateSchedule(
    effectiveScheduleWindow(uni, course),
    now,
  );
  const courseActive = courseStatus.active;
  const courseOwnStatus = evaluateSchedule(course, now);
  const coursePreviewAllowed =
    Boolean(course.allowPreview) ||
    (previewOnly && courseOwnStatus.active);
  const locked =
    !editor &&
    (listed || previewOnly) &&
    (included || separate) &&
    courseStatus.state === "upcoming" &&
    coursePreviewAllowed;
  const visible =
    editor || (listed && courseActive && (included || separate)) || locked;
  const study =
    editor ||
    (listed &&
      courseActive &&
      ((included && enrolled) || (separate && direct)));
  const contribute = editor || (study && uni.collabMode === "open");
  return {
    included,
    separate,
    direct,
    visible,
    study,
    contribute,
    locked,
    scheduleState: courseStatus.state,
  };
}

export function learnerCompletedItemIds(uni: University, email: string) {
  const norm = normalizeAddress(email);
  // Older files only had one set of ticks, recorded on the syllabus itself.
  return (
    uni.progress?.[norm] ??
    uni.progress?.[email] ??
    (uni.ownerEmail.toLowerCase() === norm
      ? uni.courses.flatMap((c) =>
          c.items.filter((i) => i.completed).map((i) => i.id),
        )
      : [])
  );
}

function completedIds(uni: University, email: string) {
  return learnerCompletedItemIds(uni, email);
}

function sanitizeTranslationsForItems(
  translations: Record<string, CourseTranslation> | undefined,
  activeItemIds: Set<string>,
  previewItemIds: Set<string>,
): Record<string, CourseTranslation> {
  if (!translations) return {};
  const result: Record<string, CourseTranslation> = {};
  for (const [lang, tr] of Object.entries(translations)) {
    const items: Record<string, CourseTranslationItem> = {};
    if (tr.items) {
      for (const [id, entry] of Object.entries(tr.items)) {
        if (activeItemIds.has(id)) {
          items[id] = entry;
        } else if (previewItemIds.has(id) && entry.title) {
          items[id] = { title: entry.title };
        }
      }
    }
    result[lang] = {
      title: tr.title,
      description: tr.description,
      items,
      ...(tr.quizzes ? { quizzes: tr.quizzes } : {}),
      ...(tr.certificateSummary
        ? { certificateSummary: tr.certificateSummary }
        : {}),
    };
  }
  return result;
}

export function universityView(
  uni: University,
  email: string,
  ownerApproved = true,
  now: Date | number = Date.now(),
) {
  const viewer = role(uni, email, ownerApproved, now);
  if (!viewer.editor && !viewer.listed && !viewer.previewOnly) return null;
  const done = new Set(completedIds(uni, email));
  const courses = uni.courses.flatMap((course) => {
    const rights = access(uni, course, email, ownerApproved, now);
    if (!rights.visible) return [];

    type ViewItem = CuratedItem & {
      locked: boolean;
      media?: MediaItemVariantsInfo;
    };
    let visibleItems: ViewItem[];
    if (viewer.editor) {
      visibleItems = course.items.map((item) => ({
        ...item,
        completed: done.has(item.id),
        locked: false,
      }));
    } else if (!rights.study) {
      visibleItems = [];
    } else {
      visibleItems = [];
      for (const item of course.items) {
        const status = evaluateSchedule(
          effectiveScheduleWindow(uni, course, item),
          now,
        );
        if (status.active) {
          visibleItems.push({
            ...item,
            completed: done.has(item.id),
            locked: false,
          });
        } else if (status.state === "upcoming" && item.allowPreview) {
          visibleItems.push({
            id: item.id,
            type: item.type,
            title: item.title,
            authorName: item.authorName,
            startsAt: item.startsAt,
            endsAt: item.endsAt,
            allowPreview: true,
            completed: false,
            addedAt: item.addedAt,
            locked: true,
          });
        }
      }
    }

    const activeCount = viewer.editor
      ? course.items.length
      : rights.locked
        ? 0
        : course.items.filter((item) =>
            isScheduleActive(effectiveScheduleWindow(uni, course, item), now),
          ).length;

    const previewCount = viewer.editor
      ? 0
      : visibleItems.filter((item) => item.locked).length;

    const activeItemIds = new Set(
      visibleItems.filter((i) => !i.locked).map((i) => i.id),
    );
    const previewItemIds = new Set(
      visibleItems.filter((i) => i.locked).map((i) => i.id),
    );

    const remixSettings = normalizeRemixSettings(course.remixSettings);
    const remixAttribution = buildRemixAttribution(course.remixOrigin);
    const notForSale = isCourseNotForSale(course);
    const listingType: CourseListingType =
      course.listingType === "paid" && !notForSale ? "paid" : "free";
    const isRemixable = Boolean(
      ownerApproved &&
        uni.visibility === "public" &&
        course.visibilityOverride !== "private" &&
        !rights.locked &&
        rights.scheduleState === "active" &&
        remixSettings.terms !== "not-remixable",
    );

    return [
      {
        id: course.id,
        title: course.title,
        department: course.department,
        language: course.language,
        description: rights.locked ? "" : course.description,
        visibilityOverride: course.visibilityOverride,
        startsAt: course.startsAt,
        endsAt: course.endsAt,
        allowPreview: Boolean(course.allowPreview),
        remixSettings,
        remixAttribution,
        notForSale,
        isRemixable,
        listingType,
        priceCents: listingType === "paid" ? course.priceCents : undefined,
        priceCurrency:
          listingType === "paid"
            ? (course.priceCurrency ?? "USD")
            : undefined,
        enhancedAudioVoices: course.enhancedAudioVoices ?? {},
        originalChangeNotice: undefined as CourseRemixChangeNotice | undefined,
        translations: viewer.editor
          ? (course.translations ?? {})
          : rights.locked
            ? {}
            : sanitizeTranslationsForItems(
                course.translations,
                activeItemIds,
                previewItemIds,
              ),
        ...rights,
        count: activeCount,
        previewCount,
        items: rights.study ? visibleItems : [],
      },
    ];
  });
  const roster = viewer.owner
    ? {
        collaborators: uni.collaborators,
        invitations: uni.invitations ?? [],
        learners: [
          ...new Set([
            ...(uni.learners ?? []),
            ...uni.courses.flatMap((c) => c.learners ?? []),
          ]),
        ].map((address) => ({
          email: address,
          member: !!uni.learners?.includes(address),
          courses: uni.courses
            .filter((c) => c.learners?.includes(address))
            .map((c) => c.title),
        })),
      }
    : undefined;
  return {
    id: uni.id,
    name: uni.name,
    ownerName: uni.ownerName,
    motto: uni.motto,
    manifesto: viewer.previewOnly ? "" : uni.manifesto,
    visibility: uni.visibility,
    collabMode: uni.collabMode,
    clonePolicy: uni.clonePolicy ?? "none",
    allowedCloners: viewer.owner ? (uni.allowedCloners ?? []) : undefined,
    canClone: canCloneUniversity(uni, email, ownerApproved, now),
    clonedFrom: uni.clonedFrom,
    minPinLength: uni.minPinLength ?? 6,
    studyCircleMaxMembers: uni.studyCircleMaxMembers ?? 8,
    reviewCompletionThresholdPercent: uni.reviewCompletionThresholdPercent ?? 50,
    allowStudentPublicPortfolios: Boolean(uni.allowStudentPublicPortfolios),
    studentDisplayNameRule: uni.studentDisplayNameRule ?? "learner-choice",
    defaultLowDataMode: Boolean(uni.defaultLowDataMode),
    logoUrl: uni.logoUrl,
    brandPrimary: uni.brandPrimary,
    brandAccent: uni.brandAccent,
    startsAt: uni.startsAt,
    endsAt: uni.endsAt,
    allowPreview: Boolean(uni.allowPreview),
    locked: viewer.previewOnly,
    myProgressShared: Boolean(
      (uni.progressSharing?.[normalizeAddress(email)] ??
        uni.progressSharing?.[email])?.learnerApproved,
    ),
    teacherRequestedProgress: Boolean(
      (uni.progressSharing?.[normalizeAddress(email)] ??
        uni.progressSharing?.[email])?.teacherRequested,
    ),
    courses,
    roster,
    ...viewer,
    mine: viewer.editor || viewer.enrolled || courses.some((c) => c.direct && !c.locked),
  };
}

export type UniversityView = NonNullable<ReturnType<typeof universityView>>;
export type CourseView = UniversityView["courses"][number];

export function catalogue(
  universities: University[],
  email: string,
  isOwnerApproved: (ownerEmail: string) => boolean = () => true,
  now: Date | number = Date.now(),
) {
  return universities
    .map((u) => universityView(u, email, isOwnerApproved(u.ownerEmail), now))
    .filter((u) => u !== null);
}

export class CourseError extends Error {
  constructor(message: string, publicStatus = 400) {
    super(message);
    this.status = publicStatus;
  }
  status: number;
}

function requireAccess(condition: boolean) {
  if (!condition)
    throw new CourseError("You don’t have access to this action.", 403);
}
function text(value: unknown, max = 200) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.trim().length > max)
    throw new CourseError(`Use text up to ${max} characters.`);
  return value.trim();
}
function title(value: unknown) {
  const result = text(value);
  if (!result) throw new CourseError("Please enter a name or title.");
  return result;
}
function option<T extends string>(value: unknown, options: readonly T[]): T {
  const match = options.find((v) => v === value);
  if (!match) throw new CourseError("Invalid option.");
  return match;
}
const visibility = (v: unknown) =>
  option<Visibility>(v, ["private", "invite-only", "public"]);
const collaboration = (v: unknown) =>
  option<CollabMode>(v, ["solo", "invite", "open"]);
const clonePolicyOption = (v: unknown) =>
  option<ClonePolicy>(v, ["none", "selected", "everyone"]);
const studentDisplayNameRuleOption = (v: unknown) =>
  option<StudentDisplayNameRule>(v, ["learner-choice", "university-managed"]);
const remixTermsOption = (v: unknown) =>
  option<CourseRemixTerms>(v, VALID_COURSE_REMIX_TERMS);
const listingTypeOption = (v: unknown) =>
  option<CourseListingType>(v, ["free", "paid"]);

function parseBoolFlag(v: unknown): boolean {
  return v === true || v === "true" || v === "on" || v === "1";
}

function parseCourseRemixSettingsInput(
  body: Input,
  current?: CourseRemixSettings,
  notForSale = false,
): CourseRemixSettings | undefined {
  const hasStructured = body.remixSettings !== undefined;
  const hasFlat =
    body.remixTerms !== undefined || body.remixAllowFileCopy !== undefined;
  if (!hasStructured && !hasFlat) return undefined;

  let rawTerms: unknown;
  let rawAllowFiles: unknown;
  if (hasStructured) {
    const obj = input(body.remixSettings);
    rawTerms = obj.terms;
    rawAllowFiles = obj.allowFileCopy;
  } else {
    rawTerms = body.remixTerms;
    rawAllowFiles = body.remixAllowFileCopy;
  }

  const prev = normalizeRemixSettings(current);
  const terms =
    rawTerms !== undefined ? remixTermsOption(rawTerms) : prev.terms;
  if (notForSale && terms === "credit") {
    throw new CourseError(
      'Remixes of a "not for sale" course must keep the "not for sale" term when remixing is enabled.',
      400,
    );
  }
  const allowFileCopy =
    terms === "not-remixable"
      ? false
      : rawAllowFiles !== undefined
        ? parseBoolFlag(rawAllowFiles)
        : prev.allowFileCopy;
  return { terms, allowFileCopy };
}

function parseCoursePricingInput(
  body: Input,
  current: {
    listingType?: CourseListingType;
    priceCents?: number;
    priceCurrency?: string;
  },
  notForSale = false,
):
  | {
      listingType: CourseListingType;
      priceCents?: number;
      priceCurrency?: string;
    }
  | undefined {
  const hasAny =
    body.listingType !== undefined ||
    body.priceCents !== undefined ||
    body.priceDollars !== undefined ||
    body.priceCurrency !== undefined;
  if (!hasAny) return undefined;

  const listingType =
    body.listingType !== undefined
      ? listingTypeOption(body.listingType)
      : (current.listingType ?? "free");

  if (listingType === "free") {
    return {
      listingType: "free",
      priceCents: undefined,
      priceCurrency: undefined,
    };
  }

  if (notForSale) {
    throw new CourseError(
      'This remix comes from a "not for sale" course and cannot be listed as a paid course.',
      403,
    );
  }

  let priceCents = current.priceCents;
  if (body.priceCents !== undefined && body.priceCents !== "") {
    const parsed = Number(body.priceCents);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 10_000_000) {
      throw new CourseError(
        "Enter a valid course price above zero (up to 100,000).",
      );
    }
    priceCents = parsed;
  } else if (body.priceDollars !== undefined && body.priceDollars !== "") {
    const parsed = Number(body.priceDollars);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000) {
      throw new CourseError(
        "Enter a valid course price above zero (up to 100,000).",
      );
    }
    priceCents = Math.round(parsed * 100);
  }

  let priceCurrency = current.priceCurrency ?? "USD";
  if (body.priceCurrency !== undefined && body.priceCurrency !== "") {
    const rawCur = text(body.priceCurrency, 10).toUpperCase();
    if (!/^[A-Z]{3}$/.test(rawCur)) {
      throw new CourseError("Use a 3-letter currency code such as USD.");
    }
    priceCurrency = rawCur;
  }

  return {
    listingType: "paid",
    ...(priceCents !== undefined ? { priceCents } : {}),
    priceCurrency,
  };
}

function hexColor(value: unknown): string | undefined {
  const s = text(value, 20);
  if (!s) return undefined;
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) {
    throw new CourseError("Use a 6-digit hex colour like #174B41.");
  }
  if (!hasReadableContrast(s)) {
    throw new CourseError(
      "Choose a darker brand colour so text stays readable on ivory paper.",
    );
  }
  return s;
}

export function hasReadableContrast(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  // Ivory #FAF9F4 has relative luminance ~0.953; require >= 4.5:1 contrast
  const ratio = (0.953 + 0.05) / (L + 0.05);
  return ratio >= 4.5;
}
function emailList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .map((v) => String(v).trim().toLowerCase())
          .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
      ),
    ];
  }
  if (typeof value !== "string") return [];
  return [
    ...new Set(
      value
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
    ),
  ];
}

export function canCloneUniversity(
  uni: University,
  email: string,
  ownerApproved = true,
  now: Date | number = Date.now(),
): boolean {
  if (!email) return false;
  const viewer = role(uni, email, ownerApproved, now);
  if (!viewer.owner && !viewer.editor && !viewer.listed) return false;
  const policy = uni.clonePolicy ?? "none";
  if (policy === "everyone") return true;
  if (policy === "selected") {
    return (
      viewer.owner || Boolean(uni.allowedCloners?.includes(email.toLowerCase()))
    );
  }
  return false;
}

function parseScheduleOrCourseError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ScheduleError) {
      throw new CourseError(err.message, err.status);
    }
    throw err;
  }
}
const offer = (v: unknown) =>
  option<Offer>(v, [
    "inherit",
    "private",
    "public",
    "university",
    "standalone",
  ]);
const without = (list: string[] = [], email: string) => {
  const norm = normalizeAddress(email);
  return list.filter((e) => e.toLowerCase() !== norm);
};
const withEmail = (list: string[] = [], email: string) => {
  const norm = normalizeAddress(email);
  if (list.some((e) => e.toLowerCase() === norm)) return list;
  return [...list, norm];
};
type Input = Record<string, unknown>;
export function input(value: unknown): Input {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CourseError("Expected an object.");
  return value as Input;
}

export function createUniversity(
  rawEmail: string,
  name: string,
  body: Input,
  creatorApproved = true,
): University {
  const email = normalizeAddress(rawEmail);
  requireAccess(!!email);
  const vis = visibility(body.visibility ?? "private");
  const collab = collaboration(body.collabMode ?? "solo");
  if (!creatorApproved && (vis !== "private" || collab !== "solo")) {
    throw new CourseError(
      "Your account is pending administrator vetting. Keep your university private and solo until approved.",
      403,
    );
  }
  const schedule = parseScheduleOrCourseError(() =>
    parseScheduleWindow(body.startsAt, body.endsAt),
  );
  const allowPreview = parseAllowPreview(body.allowPreview);
  return {
    id: crypto.randomUUID(),
    name: title(body.name),
    ownerName: name,
    ownerEmail: email,
    motto: text(body.motto),
    manifesto: text(body.manifesto, 5000),
    visibility: vis,
    collabMode: collab,
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    ...(allowPreview ? { allowPreview: true } : {}),
    courses: [],
    collaborators: [],
    createdAt: new Date().toISOString(),
  };
}

function parseTeacherAudio(
  value: unknown,
): TeacherAudioRecording | undefined | null {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new CourseError("Invalid teacher audio attachment.");
  }
  const obj = value as Record<string, unknown>;
  const fileUrl = text(obj.fileUrl, 500);
  if (!fileUrl) return null;
  if (
    !fileUrl.startsWith("/api/uploads/") ||
    fileUrl.includes("..") ||
    fileUrl.includes("?") ||
    fileUrl.includes("#")
  ) {
    throw new CourseError(
      "Upload teacher audio directly instead of using an outside link.",
    );
  }
  return {
    fileUrl,
    fileName: text(obj.fileName, 200) || undefined,
    fileSize:
      typeof obj.fileSize === "number"
        ? obj.fileSize
        : Number(obj.fileSize) || undefined,
    mimeType: text(obj.mimeType, 120) || undefined,
  };
}

function parseTeachBackTask(
  value: unknown,
  rawEnabled?: unknown,
  rawPrompt?: unknown,
): TeachBackTaskConfig | undefined | null {
  if (value !== undefined) {
    if (value === null || value === false || value === "") return null;
    if (typeof value === "object" && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>;
      const enabled =
        obj.enabled === true ||
        obj.enabled === "true" ||
        obj.enabled === "on" ||
        obj.enabled === "1";
      if (!enabled) return null;
      const prompt = text(obj.prompt, 1000) || undefined;
      return { enabled: true, ...(prompt ? { prompt } : {}) };
    }
  }
  if (rawEnabled !== undefined) {
    const enabled =
      rawEnabled === true ||
      rawEnabled === "true" ||
      rawEnabled === "on" ||
      rawEnabled === "1";
    if (!enabled) return null;
    const prompt = text(rawPrompt, 1000) || undefined;
    return { enabled: true, ...(prompt ? { prompt } : {}) };
  }
  return undefined;
}

function material(value: unknown, current?: ScheduleWindow) {
  const item = input(value);
  const type = option<CuratedItem["type"]>(item.type, [
    "reading",
    "lecture",
    "note",
    "project",
  ]);
  const url = text(item.url, 2048);
  if (
    url &&
    (!URL.canParse(url) || !["http:", "https:"].includes(new URL(url).protocol))
  ) {
    throw new CourseError("Use an http or https link.");
  }
  const schedule = parseScheduleOrCourseError(() =>
    current
      ? resolveUpdatedSchedule(current, item)
      : parseScheduleWindow(item.startsAt, item.endsAt),
  );
  const parsedPreview = parseAllowPreview(item.allowPreview);
  const allowPreview =
    parsedPreview !== undefined ? parsedPreview : current?.allowPreview;
  const parsedTeacherAudio = parseTeacherAudio(item.teacherAudio);
  const parsedTeachBackTask = parseTeachBackTask(
    item.teachBackTask,
    item.teachBackTaskEnabled,
    item.teachBackTaskPrompt,
  );
  return {
    type,
    title: title(item.title),
    notes: text(item.notes, 10000),
    url,
    fileUrl: text(item.fileUrl, 500) || undefined,
    fileName: text(item.fileName, 200) || undefined,
    fileSize:
      typeof item.fileSize === "number"
        ? item.fileSize
        : Number(item.fileSize) || undefined,
    mimeType: text(item.mimeType, 120) || undefined,
    ...(item.transcript !== undefined
      ? { transcript: text(item.transcript, 50000) || undefined }
      : {}),
    ...(parsedTeacherAudio !== undefined
      ? { teacherAudio: parsedTeacherAudio ?? undefined }
      : {}),
    ...(parsedTeachBackTask !== undefined
      ? { teachBackTask: parsedTeachBackTask ?? undefined }
      : {}),
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    allowPreview: allowPreview ? true : undefined,
  };
}

// Callers persist only after a successful change. Authority always comes from the session.
export function changeUniversity(
  uni: University,
  rawEmail: string,
  body: Input,
  options: {
    ownerApproved?: boolean;
    actorApproved?: boolean;
    now?: Date | number;
  } = {},
) {
  const email = normalizeAddress(rawEmail);
  const ownerApproved = options.ownerApproved ?? true;
  const actorApproved = options.actorApproved ?? true;
  const now = options.now ?? Date.now();
  requireAccess(!!email);
  const { owner, editor, listed } = role(uni, email, ownerApproved, now);
  requireAccess(editor || listed);
  const action = body.action;
  switch (action) {
    case "updateSettings":
      requireAccess(owner);
      if (body.name !== undefined) uni.name = title(body.name);
      if (body.motto !== undefined) uni.motto = text(body.motto);
      if (body.manifesto !== undefined)
        uni.manifesto = text(body.manifesto, 5000);
      if (body.visibility !== undefined) {
        const nextVis = visibility(body.visibility);
        if (!ownerApproved && nextVis !== "private") {
          throw new CourseError(
            "Your account must be vetted and approved by an administrator before publishing or sharing a university.",
            403,
          );
        }
        uni.visibility = nextVis;
      }
      if (body.collabMode !== undefined) {
        const nextCollab = collaboration(body.collabMode);
        if (!ownerApproved && nextCollab !== "solo") {
          throw new CourseError(
            "Your account must be vetted and approved by an administrator before enabling collaboration.",
            403,
          );
        }
        uni.collabMode = nextCollab;
      }
      if (body.clonePolicy !== undefined) {
        const nextClone = clonePolicyOption(body.clonePolicy);
        if (!ownerApproved && nextClone !== "none") {
          throw new CourseError(
            "Your account must be vetted and approved before permitting others to clone your university.",
            403,
          );
        }
        uni.clonePolicy = nextClone;
      }
      if (body.allowedCloners !== undefined) {
        uni.allowedCloners = emailList(body.allowedCloners);
      }
      if (body.minPinLength !== undefined) {
        const n = Number(body.minPinLength);
        if (!Number.isInteger(n) || n < 4 || n > 32) {
          throw new CourseError("Minimum PIN length must be between 4 and 32.");
        }
        uni.minPinLength = n;
      }
      if (
        body.studyCircleMaxMembers !== undefined &&
        body.studyCircleMaxMembers !== ""
      ) {
        const n = Number(body.studyCircleMaxMembers);
        if (!Number.isInteger(n) || n < 2 || n > 100) {
          throw new CourseError(
            "Study circle size cap must be a whole number between 2 and 100.",
          );
        }
        uni.studyCircleMaxMembers = n;
      }
      if (
        body.reviewCompletionThresholdPercent !== undefined &&
        body.reviewCompletionThresholdPercent !== ""
      ) {
        const n = Number(body.reviewCompletionThresholdPercent);
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          throw new CourseError(
            "Course review completion threshold must be a whole percentage between 1 and 100.",
          );
        }
        uni.reviewCompletionThresholdPercent = n;
      }
      if (body.defaultLowDataMode !== undefined) {
        const v = body.defaultLowDataMode;
        const enabled =
          v === true || v === "true" || v === "light" || v === "on" || v === "1";
        uni.defaultLowDataMode = enabled ? true : undefined;
      }
      if (body.allowStudentPublicPortfolios !== undefined) {
        const v = body.allowStudentPublicPortfolios;
        const enabled =
          v === true || v === "true" || v === "on" || v === "1";
        uni.allowStudentPublicPortfolios = enabled ? true : undefined;
      }
      if (body.studentDisplayNameRule !== undefined) {
        uni.studentDisplayNameRule = studentDisplayNameRuleOption(
          body.studentDisplayNameRule,
        );
      }
      if (body.logoUrl !== undefined) {
        const logo = text(body.logoUrl, 500);
        if (
          logo &&
          (!logo.startsWith("/api/uploads/") ||
            logo.includes("..") ||
            logo.includes("?") ||
            logo.includes("#"))
        ) {
          throw new CourseError(
            "Upload a logo image instead of using an outside link.",
          );
        }
        uni.logoUrl = logo || undefined;
      }
      if (body.brandPrimary !== undefined) {
        uni.brandPrimary = hexColor(body.brandPrimary);
      }
      if (body.brandAccent !== undefined) {
        uni.brandAccent = hexColor(body.brandAccent);
      }
      if (body.startsAt !== undefined || body.endsAt !== undefined) {
        const schedule = parseScheduleOrCourseError(() =>
          resolveUpdatedSchedule(uni, body),
        );
        uni.startsAt = schedule.startsAt;
        uni.endsAt = schedule.endsAt;
      }
      if (body.allowPreview !== undefined) {
        uni.allowPreview = parseAllowPreview(body.allowPreview) ? true : undefined;
      }
      return;
    case "inviteCollaborator":
    case "removeCollaborator":
    case "inviteLearner":
    case "removeLearner": {
      requireAccess(owner);
      if (
        !ownerApproved &&
        (action === "inviteCollaborator" || action === "inviteLearner")
      ) {
        throw new CourseError(
          "Your account must be vetted and approved by an administrator before inviting others.",
          403,
        );
      }
      const address = text(
        body.email ?? body.collaboratorEmail,
        254,
      ).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || address === email)
        throw new CourseError("Enter another person’s email address.");
      if (action === "inviteCollaborator")
        uni.collaborators = withEmail(uni.collaborators, address);
      if (action === "removeCollaborator")
        uni.collaborators = without(uni.collaborators, address);
      if (action === "inviteLearner")
        uni.invitations = withEmail(uni.invitations, address);
      if (action === "removeLearner") {
        uni.invitations = without(uni.invitations, address);
        uni.learners = without(uni.learners, address);
        for (const c of uni.courses) c.learners = without(c.learners, address);
      }
      return;
    }
    case "enrolUniversity":
      requireAccess(
        !owner &&
          listed &&
          uni.courses.some((c) => {
            const r = access(uni, c, email, ownerApproved, now);
            return r.included && !r.locked;
          }),
      );
      uni.learners = withEmail(uni.learners, email);
      return;
    case "leaveUniversity":
      uni.learners = without(uni.learners, email);
      return;
    case "addCourse": {
      requireAccess(editor);
      const nextOffer = owner
        ? offer(body.visibilityOverride ?? "private")
        : "private";
      if (
        !ownerApproved &&
        nextOffer !== "private" &&
        nextOffer !== "inherit"
      ) {
        throw new CourseError(
          "Your account must be vetted and approved by an administrator before publishing a course for others.",
          403,
        );
      }
      const schedule = parseScheduleOrCourseError(() =>
        parseScheduleWindow(body.startsAt, body.endsAt),
      );
      const allowPreview = parseAllowPreview(body.allowPreview);
      const parsedRemix = owner
        ? parseCourseRemixSettingsInput(body, undefined, false)
        : undefined;
      const parsedPricing = owner
        ? parseCoursePricingInput(body, {}, false)
        : undefined;
      uni.courses.push({
        id: crypto.randomUUID(),
        title: title(body.courseTitle),
        department: text(body.department) || "General studies",
        ...(text(body.language, 40) ? { language: text(body.language, 40) } : {}),
        description: text(body.description, 2000),
        visibilityOverride: nextOffer,
        remixSettings: parsedRemix ?? {
          terms: "not-remixable",
          allowFileCopy: false,
        },
        ...(parsedPricing ? parsedPricing : { listingType: "free" }),
        startsAt: schedule.startsAt,
        endsAt: schedule.endsAt,
        ...(allowPreview ? { allowPreview: true } : {}),
        items: [],
      });
      return;
    }
    case "reorderCourses": {
      requireAccess(editor);
      const ids = body.courseIds;
      if (!Array.isArray(ids) || ids.length !== uni.courses.length) {
        throw new CourseError(
          "Provide every course ID in this university to reorder courses.",
        );
      }
      const byId = new Map(uni.courses.map((c) => [c.id, c]));
      const nextOrder: CourseModule[] = [];
      const seen = new Set<string>();
      for (const rawId of ids) {
        const cid = typeof rawId === "string" ? rawId : "";
        const found = byId.get(cid);
        if (!found || seen.has(cid)) {
          throw new CourseError(
            "Course reorder list must include each course ID exactly once.",
          );
        }
        seen.add(cid);
        nextOrder.push(found);
      }
      uni.courses = nextOrder;
      return;
    }
  }

  const course = uni.courses.find((c) => c.id === body.courseId);
  if (!course) throw new CourseError("Course unavailable.", 404);
  const rights = access(uni, course, email, ownerApproved, now);
  if (!rights.visible) throw new CourseError("Course unavailable.", 404);
  if (action === "moveCourse") {
    requireAccess(editor);
    move(uni.courses, uni.courses.indexOf(course), body.direction);
    return;
  }
  if (action === "reorderItems") {
    requireAccess(editor);
    const ids = body.itemIds;
    if (!Array.isArray(ids) || ids.length !== course.items.length) {
      throw new CourseError(
        "Provide every item ID in this course to reorder items.",
      );
    }
    const byId = new Map(course.items.map((i) => [i.id, i]));
    const nextOrder: CuratedItem[] = [];
    const seen = new Set<string>();
    for (const rawId of ids) {
      const iid = typeof rawId === "string" ? rawId : "";
      const found = byId.get(iid);
      if (!found || seen.has(iid)) {
        throw new CourseError(
          "Item reorder list must include each item ID exactly once.",
        );
      }
      seen.add(iid);
      nextOrder.push(found);
    }
    course.items = nextOrder;
    return;
  }
  switch (action) {
    case "updateCourse": {
      requireAccess(editor);
      if (body.visibilityOverride !== undefined) {
        requireAccess(owner);
        const nextOffer = offer(body.visibilityOverride);
        if (
          !ownerApproved &&
          nextOffer !== "private" &&
          nextOffer !== "inherit"
        ) {
          throw new CourseError(
            "Your account must be vetted and approved by an administrator before publishing a course for others.",
            403,
          );
        }
        course.visibilityOverride = nextOffer;
      }
      const notForSale = isCourseNotForSale(course);
      if (
        body.remixSettings !== undefined ||
        body.remixTerms !== undefined ||
        body.remixAllowFileCopy !== undefined
      ) {
        requireAccess(owner);
        const parsedRemix = parseCourseRemixSettingsInput(
          body,
          course.remixSettings,
          notForSale,
        );
        if (parsedRemix) {
          course.remixSettings = parsedRemix;
        }
      }
      if (
        body.listingType !== undefined ||
        body.priceCents !== undefined ||
        body.priceDollars !== undefined ||
        body.priceCurrency !== undefined
      ) {
        requireAccess(owner);
        const parsedPricing = parseCoursePricingInput(
          body,
          {
            listingType: course.listingType,
            priceCents: course.priceCents,
            priceCurrency: course.priceCurrency,
          },
          notForSale,
        );
        if (parsedPricing) {
          course.listingType = parsedPricing.listingType;
          course.priceCents = parsedPricing.priceCents;
          course.priceCurrency = parsedPricing.priceCurrency;
        }
      }
      if (body.courseTitle !== undefined) {
        course.title = title(body.courseTitle);
      }
      if (body.department !== undefined) {
        course.department = text(body.department) || "General studies";
      }
      if (body.language !== undefined) {
        course.language = text(body.language, 40) || undefined;
      }
      if (body.description !== undefined) {
        course.description = text(body.description, 2000);
      }
      if (body.startsAt !== undefined || body.endsAt !== undefined) {
        const schedule = parseScheduleOrCourseError(() =>
          resolveUpdatedSchedule(course, body),
        );
        course.startsAt = schedule.startsAt;
        course.endsAt = schedule.endsAt;
      }
      if (body.allowPreview !== undefined) {
        course.allowPreview = parseAllowPreview(body.allowPreview)
          ? true
          : undefined;
      }
      if (
        body.enhancedAudioVoices !== undefined &&
        body.enhancedAudioVoices &&
        typeof body.enhancedAudioVoices === "object" &&
        !Array.isArray(body.enhancedAudioVoices)
      ) {
        const nextVoices: Record<string, string> = {};
        for (const [langKey, val] of Object.entries(
          body.enhancedAudioVoices as Record<string, unknown>,
        )) {
          const cleanLang = text(langKey, 40).toLowerCase();
          const cleanVoice = text(val, 200);
          if (cleanLang && cleanVoice) {
            nextVoices[cleanLang] = cleanVoice;
          }
        }
        course.enhancedAudioVoices =
          Object.keys(nextVoices).length > 0 ? nextVoices : undefined;
      }
      // Note: course.remixOrigin is immutable and intentionally never modified here.
      return;
    }
    case "setEnhancedAudioVoice": {
      requireAccess(editor);
      const langKey = text(body.language, 40).toLowerCase();
      if (!langKey) {
        throw new CourseError("Choose a language for the enhanced voice.");
      }
      const voiceId = text(body.voiceId, 200);
      course.enhancedAudioVoices ??= {};
      if (voiceId) {
        course.enhancedAudioVoices[langKey] = voiceId;
      } else {
        delete course.enhancedAudioVoices[langKey];
        if (Object.keys(course.enhancedAudioVoices).length === 0) {
          course.enhancedAudioVoices = undefined;
        }
      }
      return;
    }
    case "dismissRemixNotice": {
      requireAccess(editor);
      if (!course.remixOrigin) {
        throw new CourseError("This course is not a remix.", 400);
      }
      const sourceHash = text(body.sourceHash, 128);
      if (!sourceHash) {
        throw new CourseError("Missing source version to dismiss.", 400);
      }
      course.remixOrigin.dismissedSourceHash = sourceHash;
      course.remixOrigin.dismissedAt = new Date(now).toISOString();
      return;
    }
    case "removeTranslation": {
      requireAccess(editor);
      const lang = text(body.language, 40);
      if (!lang) throw new CourseError("Choose a translation to remove.");
      if (course.translations && lang in course.translations) {
        delete course.translations[lang];
      }
      return;
    }
    case "setTranslation": {
      requireAccess(editor);
      const lang = text(body.language, 40);
      if (!lang) throw new CourseError("Enter a language name or code.");
      course.translations ??= {};
      const translatedItems: Record<string, CourseTranslationItem> = {};
      if (body.items && typeof body.items === "object") {
        for (const [itemId, val] of Object.entries(
          body.items as Record<string, unknown>,
        )) {
          if (val && typeof val === "object") {
            const v = val as Record<string, unknown>;
            const t = text(v.title, 200);
            const n = text(v.notes, 10000);
            const trText = text(v.transcript, 50000);
            const trAudio = parseTeacherAudio(v.teacherAudio);
            const tbPrompt = text(v.teachBackPrompt, 1000);
            if (t || n || trText || trAudio || tbPrompt) {
              translatedItems[itemId] = {
                ...(t ? { title: t } : {}),
                ...(n ? { notes: n } : {}),
                ...(trText ? { transcript: trText } : {}),
                ...(trAudio ? { teacherAudio: trAudio } : {}),
                ...(tbPrompt ? { teachBackPrompt: tbPrompt } : {}),
              };
            }
          }
        }
      }
      const translatedQuizzes: NonNullable<CourseTranslation["quizzes"]> = {};
      if (body.quizzes && typeof body.quizzes === "object") {
        for (const [quizId, qVal] of Object.entries(
          body.quizzes as Record<string, unknown>,
        )) {
          if (!qVal || typeof qVal !== "object") continue;
          const qObj = qVal as Record<string, unknown>;
          const qTitle = text(qObj.title, 200) || undefined;
          const qInstructions = text(qObj.instructions, 2000) || undefined;
          const qQuestions: Record<
            string,
            { prompt?: string; options?: string[]; explanation?: string }
          > = {};
          if (qObj.questions && typeof qObj.questions === "object") {
            for (const [questionId, qqVal] of Object.entries(
              qObj.questions as Record<string, unknown>,
            )) {
              if (!qqVal || typeof qqVal !== "object") continue;
              const qqObj = qqVal as Record<string, unknown>;
              const qPrompt = text(qqObj.prompt, 2000) || undefined;
              const qExpl = text(qqObj.explanation, 4000) || undefined;
              const qOpts = Array.isArray(qqObj.options)
                ? qqObj.options
                    .map((o) => text(o, 400))
                    .filter((o) => o.length > 0)
                : undefined;
              if (qPrompt || qExpl || (qOpts && qOpts.length > 0)) {
                qQuestions[questionId] = {
                  ...(qPrompt ? { prompt: qPrompt } : {}),
                  ...(qOpts && qOpts.length > 0 ? { options: qOpts } : {}),
                  ...(qExpl ? { explanation: qExpl } : {}),
                };
              }
            }
          }
          if (qTitle || qInstructions || Object.keys(qQuestions).length > 0) {
            translatedQuizzes[quizId] = {
              ...(qTitle ? { title: qTitle } : {}),
              ...(qInstructions ? { instructions: qInstructions } : {}),
              ...(Object.keys(qQuestions).length > 0
                ? { questions: qQuestions }
                : {}),
            };
          }
        }
      }
      const existingLang = course.translations[lang];
      course.translations[lang] = {
        title: text(body.courseTitle, 200) || undefined,
        description: text(body.description, 2000) || undefined,
        items: translatedItems,
        quizzes:
          body.quizzes !== undefined
            ? translatedQuizzes
            : existingLang?.quizzes,
        certificateSummary:
          body.certificateSummary !== undefined
            ? text(body.certificateSummary, 1000) || undefined
            : existingLang?.certificateSummary,
      };
      return;
    }
    case "enrolCourse":
      requireAccess(!owner && listed && rights.separate && !rights.locked);
      course.learners = withEmail(course.learners, email);
      return;
    case "leaveCourse":
      course.learners = without(course.learners, email);
      return;
    case "addItem": {
      requireAccess(rights.contribute);
      if (!editor && !actorApproved) {
        throw new CourseError(
          "Your account must be vetted and approved by an administrator before contributing to others' courses.",
          403,
        );
      }
      const data = input(body.item);
      const item = material(data);
      course.items.push({
        ...item,
        id: crypto.randomUUID(),
        addedAt: new Date().toISOString(),
        completed: false,
        sourceStreamId:
          item.type === "lecture" ? text(data.sourceStreamId) : undefined,
        authorName: text(data.authorName),
      });
      return;
    }
  }
  requireAccess(rights.study);
  const index = course.items.findIndex((i) => i.id === body.itemId);
  const item = course.items[index];
  if (!item) throw new CourseError("Material unavailable.", 404);
  if (action === "toggleItem") {
    if (!editor) {
      const itemStatus = evaluateSchedule(
        effectiveScheduleWindow(uni, course, item),
        now,
      );
      if (!itemStatus.active) {
        throw new CourseError(
          itemStatus.reason ||
            "This material is outside its scheduled availability window.",
          403,
        );
      }
    }
    const done = completedIds(uni, email);
    uni.progress ??= {};
    uni.progress[email] = done.includes(item.id)
      ? without(done, item.id)
      : [...done, item.id];
    return;
  }
  requireAccess(editor);
  switch (action) {
    case "updateItem":
      Object.assign(item, material(body.item, item));
      if (item.type !== "lecture") {
        delete item.sourceStreamId;
        delete item.authorName;
      }
      return;
    case "setItemTranscript":
      item.transcript = text(body.transcript, 50000) || undefined;
      return;
    case "removeItem":
      course.items.splice(index, 1);
      return;
    case "moveItem":
      move(course.items, index, body.direction);
      return;
    default:
      throw new CourseError("Unknown action.");
  }
}

function move<T>(list: T[], index: number, direction: unknown) {
  const next = index + (option(direction, ["up", "down"]) === "up" ? -1 : 1);
  if (!list[next]) throw new CourseError("Already at the end of the list.");
  const [entry] = list.splice(index, 1);
  list.splice(next, 0, entry);
}

function cloneCourseModule(
  source: CourseModule,
  options: {
    sourceUni?: University;
    includeScheduled?: boolean;
    now?: Date | number;
  } = {},
): CourseModule {
  const nowIso = new Date().toISOString();
  const refNow = options.now ?? Date.now();
  const itemsToCopy = options.includeScheduled
    ? source.items
    : source.items.filter((item) =>
        isScheduleActive(
          effectiveScheduleWindow(options.sourceUni, source, item),
          refNow,
        ),
      );
  return {
    id: crypto.randomUUID(),
    title: source.title,
    department: source.department,
    ...(source.language ? { language: source.language } : {}),
    description: source.description,
    visibilityOverride: "private",
    startsAt: source.startsAt,
    endsAt: source.endsAt,
    ...(source.allowPreview ? { allowPreview: true } : {}),
    learners: [],
    items: itemsToCopy.map((item) => ({
      id: crypto.randomUUID(),
      type: item.type,
      title: item.title,
      authorName: item.authorName,
      sourceStreamId: item.sourceStreamId,
      notes: item.notes,
      transcript: item.transcript,
      ...(item.teachBackTask?.enabled
        ? { teachBackTask: { ...item.teachBackTask } }
        : {}),
      url: item.url,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      ...(item.allowPreview ? { allowPreview: true } : {}),
      completed: false,
      addedAt: nowIso,
    })),
  };
}

/**
 * Clones a source university's curriculum into a new private, solo university.
 * Deliberately excludes learners, invitations, collaborators, and progress.
 */
export function cloneUniversity(
  source: University,
  clonerEmail: string,
  clonerName: string,
  body: Input,
  sourceOwnerApproved = true,
  now: Date | number = Date.now(),
): University {
  requireAccess(!!clonerEmail);
  requireAccess(
    canCloneUniversity(source, clonerEmail, sourceOwnerApproved, now),
  );

  const isSourceEditor = role(
    source,
    clonerEmail,
    sourceOwnerApproved,
    now,
  ).editor;
  const visibleCourses = source.courses.filter((c) => {
    const r = access(source, c, clonerEmail, sourceOwnerApproved, now);
    return r.visible && (isSourceEditor || !r.locked);
  });

  return {
    id: crypto.randomUUID(),
    name: title(body.name ?? `Copy of ${source.name}`),
    ownerName: clonerName,
    ownerEmail: clonerEmail,
    motto: body.motto !== undefined ? text(body.motto) : source.motto,
    manifesto:
      body.manifesto !== undefined
        ? text(body.manifesto, 5000)
        : source.manifesto,
    visibility: "private",
    collabMode: "solo",
    clonePolicy: "none",
    allowedCloners: [],
    collaborators: [],
    learners: [],
    invitations: [],
    progress: {},
    clonedFrom: {
      id: source.id,
      name: source.name,
      ownerName: source.ownerName,
    },
    courses: visibleCourses.map((c) =>
      cloneCourseModule(c, {
        sourceUni: source,
        includeScheduled: isSourceEditor,
        now,
      }),
    ),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Copies a single visible course from a source university into a target
 * university that the actor can edit. Excludes learners and progress.
 */
export function copyCourseToUniversity(
  sourceUni: University,
  courseId: string,
  targetUni: University,
  actorEmail: string,
  sourceOwnerApproved = true,
  now: Date | number = Date.now(),
): CourseModule {
  requireAccess(!!actorEmail);
  requireAccess(role(targetUni, actorEmail, true, now).editor);

  const sourceCourse = sourceUni.courses.find((c) => c.id === courseId);
  if (!sourceCourse) throw new CourseError("Course unavailable.", 404);
  const isSourceEditor = role(
    sourceUni,
    actorEmail,
    sourceOwnerApproved,
    now,
  ).editor;
  const sourceAccess = access(
    sourceUni,
    sourceCourse,
    actorEmail,
    sourceOwnerApproved,
    now,
  );
  requireAccess(sourceAccess.visible && (isSourceEditor || !sourceAccess.locked));
  const copied = cloneCourseModule(sourceCourse, {
    sourceUni,
    includeScheduled: isSourceEditor,
    now,
  });
  targetUni.courses.push(copied);
  return copied;
}

/**
 * Removes a course and its dependent course-scoped records (quizzes, attempts,
 * submissions, discussions, study circles, teach-backs, reviews, path step links,
 * and upload records) from a university. Requires editor permission (or admin).
 */
export function deleteCourseFromUniversity(
  db: import("./types.ts").Database,
  params: {
    universityId: string;
    courseId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
  },
): { courseId: string; title: string } {
  const email = params.actorEmail.trim().toLowerCase();
  requireAccess(!!email);
  const uni = db.universities.find((u) => u.id === params.universityId);
  if (!uni) throw new CourseError("University not found.", 404);
  const isOwner = uni.ownerEmail.toLowerCase() === email;
  const isEditor = isOwner || role(uni, email, true).editor;
  if (!isEditor && !params.actorIsAdmin) {
    throw new CourseError("Only editors can delete courses in this university.", 403);
  }
  const idx = uni.courses.findIndex((c) => c.id === params.courseId);
  if (idx === -1) throw new CourseError("Course not found.", 404);
  const [removed] = uni.courses.splice(idx, 1);
  const cid = removed.id;
  const uid = uni.id;

  db.quizzes = (db.quizzes ?? []).filter(
    (q) => !(q.universityId === uid && q.courseId === cid),
  );
  db.quizAttempts = (db.quizAttempts ?? []).filter(
    (a) => !(a.universityId === uid && a.courseId === cid),
  );
  db.submissions = (db.submissions ?? []).filter(
    (s) => !(s.universityId === uid && s.courseId === cid),
  );
  db.discussionPosts = (db.discussionPosts ?? []).filter(
    (p) => !(p.universityId === uid && p.courseId === cid),
  );
  db.studyCircles = (db.studyCircles ?? []).filter(
    (sc) => !(sc.universityId === uid && sc.courseId === cid),
  );
  db.studyCirclePosts = (db.studyCirclePosts ?? []).filter(
    (p) => !(p.universityId === uid && p.courseId === cid),
  );
  db.teachBacks = (db.teachBacks ?? []).filter(
    (tb) => !(tb.universityId === uid && tb.courseId === cid),
  );
  db.teachBackComments = (db.teachBackComments ?? []).filter(
    (c) => !(c.universityId === uid && c.courseId === cid),
  );
  db.courseReviews = (db.courseReviews ?? []).filter(
    (r) => !(r.universityId === uid && r.courseId === cid),
  );
  for (const goal of db.goals ?? []) {
    if (goal.pathCourses && goal.pathCourses.length > 0) {
      goal.pathCourses = goal.pathCourses.filter(
        (step) => !(step.universityId === uid && step.courseId === cid),
      );
    }
  }
  if (db.uploads) {
    for (const [key, rec] of Object.entries(db.uploads)) {
      if (rec.universityId === uid && rec.courseId === cid) {
        delete db.uploads[key];
      }
    }
  }
  if (db.ttsAudioCache) {
    for (const [key, rec] of Object.entries(db.ttsAudioCache)) {
      if (rec.universityId === uid && rec.courseId === cid) {
        delete db.ttsAudioCache[key];
      }
    }
  }
  return { courseId: cid, title: removed.title };
}

/**
 * Deletes an entire university and its courses, quizzes, suggested paths,
 * and university-scoped records. Owner (or site admin) only.
 */
export function deleteUniversityById(
  db: import("./types.ts").Database,
  params: {
    universityId: string;
    actorEmail: string;
    actorIsAdmin?: boolean;
  },
): { universityId: string; name: string } {
  const email = params.actorEmail.trim().toLowerCase();
  requireAccess(!!email);
  const idx = db.universities.findIndex((u) => u.id === params.universityId);
  if (idx === -1) throw new CourseError("University not found.", 404);
  const uni = db.universities[idx];
  if (uni.ownerEmail.toLowerCase() !== email && !params.actorIsAdmin) {
    throw new CourseError("Only the university owner can delete this university.", 403);
  }
  const uid = uni.id;
  for (const course of [...uni.courses]) {
    deleteCourseFromUniversity(db, {
      universityId: uid,
      courseId: course.id,
      actorEmail: email,
      actorIsAdmin: params.actorIsAdmin,
    });
  }
  db.universities.splice(idx, 1);
  db.goals = (db.goals ?? []).filter(
    (g) => g.suggestedByUniversityId !== uid,
  );
  if (db.uploads) {
    for (const [key, rec] of Object.entries(db.uploads)) {
      if (rec.universityId === uid) {
        delete db.uploads[key];
      }
    }
  }
  if (db.ttsAudioCache) {
    for (const [key, rec] of Object.entries(db.ttsAudioCache)) {
      if (rec.universityId === uid) {
        delete db.ttsAudioCache[key];
      }
    }
  }
  for (const pref of Object.values(db.preferences ?? {})) {
    if (pref.activeUniversityId === uid) {
      pref.activeUniversityId = db.universities.find(
        (u) => u.ownerEmail.toLowerCase() === pref.email.toLowerCase(),
      )?.id;
    }
  }
  return { universityId: uid, name: uni.name };
}
