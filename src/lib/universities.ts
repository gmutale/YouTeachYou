import type {
  ClonePolicy,
  CollabMode,
  CourseModule,
  CuratedItem,
  Offer,
  University,
  Visibility,
} from "./types";

function role(uni: University, email: string, ownerApproved = true) {
  const owner = !!email && uni.ownerEmail === email;
  const editor =
    owner ||
    (ownerApproved &&
      !!email &&
      uni.collabMode !== "solo" &&
      uni.collaborators.includes(email));
  const invited = !!email && !!uni.invitations?.includes(email);
  const listed =
    ownerApproved &&
    (uni.visibility === "public" ||
      (uni.visibility === "invite-only" && invited));
  const enrolled = ownerApproved && !!email && !!uni.learners?.includes(email);
  return { owner, editor, invited, listed, enrolled };
}

function access(
  uni: University,
  course: CourseModule,
  email: string,
  ownerApproved = true,
) {
  const { editor, listed, enrolled } = role(uni, email, ownerApproved);
  const offer = course.visibilityOverride;
  const both = offer === "public" || offer === "inherit";
  const included = both || offer === "university";
  const separate = both || offer === "standalone";
  const direct = !!email && !!course.learners?.includes(email);
  const visible = editor || (listed && (included || separate));
  const study =
    editor || (listed && ((included && enrolled) || (separate && direct)));
  const contribute = editor || (study && uni.collabMode === "open");
  return { included, separate, direct, visible, study, contribute };
}

function completedIds(uni: University, email: string) {
  // Older files only had one set of ticks, recorded on the syllabus itself.
  return (
    uni.progress?.[email] ??
    (uni.ownerEmail === email
      ? uni.courses.flatMap((c) =>
          c.items.filter((i) => i.completed).map((i) => i.id),
        )
      : [])
  );
}

export function universityView(
  uni: University,
  email: string,
  ownerApproved = true,
) {
  const viewer = role(uni, email, ownerApproved);
  if (!viewer.editor && !viewer.listed) return null;
  const done = new Set(completedIds(uni, email));
  const courses = uni.courses.flatMap((course) => {
    const rights = access(uni, course, email, ownerApproved);
    if (!rights.visible) return [];
    return [
      {
        id: course.id,
        title: course.title,
        department: course.department,
        description: course.description,
        visibilityOverride: course.visibilityOverride,
        translations: course.translations ?? {},
        ...rights,
        count: course.items.length,
        items: rights.study
          ? course.items.map((item) => ({
              ...item,
              completed: done.has(item.id),
            }))
          : [],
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
    manifesto: uni.manifesto,
    visibility: uni.visibility,
    collabMode: uni.collabMode,
    clonePolicy: uni.clonePolicy ?? "none",
    allowedCloners: viewer.owner ? (uni.allowedCloners ?? []) : undefined,
    canClone: canCloneUniversity(uni, email, ownerApproved),
    clonedFrom: uni.clonedFrom,
    minPinLength: uni.minPinLength ?? 6,
    logoUrl: uni.logoUrl,
    brandPrimary: uni.brandPrimary,
    brandAccent: uni.brandAccent,
    myProgressShared: Boolean(uni.progressSharing?.[email]?.learnerApproved),
    teacherRequestedProgress: Boolean(
      uni.progressSharing?.[email]?.teacherRequested,
    ),
    courses,
    roster,
    ...viewer,
    mine: viewer.editor || viewer.enrolled || courses.some((c) => c.direct),
  };
}

export type UniversityView = NonNullable<ReturnType<typeof universityView>>;
export type CourseView = UniversityView["courses"][number];

export function catalogue(
  universities: University[],
  email: string,
  isOwnerApproved: (ownerEmail: string) => boolean = () => true,
) {
  return universities
    .map((u) => universityView(u, email, isOwnerApproved(u.ownerEmail)))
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
): boolean {
  if (!email) return false;
  const viewer = role(uni, email, ownerApproved);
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
const offer = (v: unknown) =>
  option<Offer>(v, [
    "inherit",
    "private",
    "public",
    "university",
    "standalone",
  ]);
const without = (list: string[] = [], email: string) =>
  list.filter((e) => e !== email);
const withEmail = (list: string[] = [], email: string) => [
  ...new Set([...list, email]),
];
type Input = Record<string, unknown>;
export function input(value: unknown): Input {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CourseError("Expected an object.");
  return value as Input;
}

export function createUniversity(
  email: string,
  name: string,
  body: Input,
  creatorApproved = true,
): University {
  requireAccess(!!email);
  const vis = visibility(body.visibility ?? "private");
  const collab = collaboration(body.collabMode ?? "solo");
  if (!creatorApproved && (vis !== "private" || collab !== "solo")) {
    throw new CourseError(
      "Your account is pending administrator vetting. Keep your university private and solo until approved.",
      403,
    );
  }
  return {
    id: crypto.randomUUID(),
    name: title(body.name),
    ownerName: name,
    ownerEmail: email,
    motto: text(body.motto),
    manifesto: text(body.manifesto, 5000),
    visibility: vis,
    collabMode: collab,
    courses: [],
    collaborators: [],
    createdAt: new Date().toISOString(),
  };
}

function material(value: unknown) {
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
  };
}

// Callers persist only after a successful change. Authority always comes from the session.
export function changeUniversity(
  uni: University,
  email: string,
  body: Input,
  options: { ownerApproved?: boolean; actorApproved?: boolean } = {},
) {
  const ownerApproved = options.ownerApproved ?? true;
  const actorApproved = options.actorApproved ?? true;
  requireAccess(!!email);
  const { owner, editor, listed } = role(uni, email, ownerApproved);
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
          uni.courses.some((c) => access(uni, c, email).included),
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
      uni.courses.push({
        id: crypto.randomUUID(),
        title: title(body.courseTitle),
        department: text(body.department) || "General studies",
        description: text(body.description, 2000),
        visibilityOverride: nextOffer,
        items: [],
      });
      return;
    }
  }

  const course = uni.courses.find((c) => c.id === body.courseId);
  if (!course) throw new CourseError("Course unavailable.", 404);
  const rights = access(uni, course, email, ownerApproved);
  if (!rights.visible) throw new CourseError("Course unavailable.", 404);
  if (action === "moveCourse") {
    requireAccess(editor);
    move(uni.courses, uni.courses.indexOf(course), body.direction);
    return;
  }
  switch (action) {
    case "updateCourse":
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
      course.title = title(body.courseTitle);
      course.department = text(body.department) || "General studies";
      course.description = text(body.description, 2000);
      return;
    case "setTranslation": {
      requireAccess(editor);
      const lang = text(body.language, 40);
      if (!lang) throw new CourseError("Enter a language name or code.");
      course.translations ??= {};
      const translatedItems: Record<string, { title?: string; notes?: string }> =
        {};
      if (body.items && typeof body.items === "object") {
        for (const [itemId, val] of Object.entries(
          body.items as Record<string, unknown>,
        )) {
          if (val && typeof val === "object") {
            const v = val as Record<string, unknown>;
            const t = text(v.title, 200);
            const n = text(v.notes, 10000);
            if (t || n) translatedItems[itemId] = { title: t, notes: n };
          }
        }
      }
      course.translations[lang] = {
        title: text(body.courseTitle, 200) || undefined,
        description: text(body.description, 2000) || undefined,
        items: translatedItems,
      };
      return;
    }
    case "enrolCourse":
      requireAccess(!owner && listed && rights.separate);
      course.learners = withEmail(course.learners, email);
      return;
    case "leaveCourse":
      course.learners = without(course.learners, email);
      return;
    case "addItem": {
      requireAccess(rights.contribute);
      if (!owner && !actorApproved) {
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
      Object.assign(item, material(body.item));
      if (item.type !== "lecture") {
        delete item.sourceStreamId;
        delete item.authorName;
      }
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

function cloneCourseModule(source: CourseModule): CourseModule {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: source.title,
    department: source.department,
    description: source.description,
    visibilityOverride: "private",
    learners: [],
    items: source.items.map((item) => ({
      id: crypto.randomUUID(),
      type: item.type,
      title: item.title,
      authorName: item.authorName,
      sourceStreamId: item.sourceStreamId,
      notes: item.notes,
      url: item.url,
      completed: false,
      addedAt: now,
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
): University {
  requireAccess(!!clonerEmail);
  requireAccess(canCloneUniversity(source, clonerEmail, sourceOwnerApproved));

  const visibleCourses = source.courses.filter(
    (c) => access(source, c, clonerEmail, sourceOwnerApproved).visible,
  );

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
    courses: visibleCourses.map(cloneCourseModule),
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
): CourseModule {
  requireAccess(!!actorEmail);
  requireAccess(role(targetUni, actorEmail).editor);

  const sourceCourse = sourceUni.courses.find((c) => c.id === courseId);
  if (!sourceCourse) throw new CourseError("Course unavailable.", 404);
  requireAccess(
    access(sourceUni, sourceCourse, actorEmail, sourceOwnerApproved).visible,
  );

  const copied = cloneCourseModule(sourceCourse);
  targetUni.courses.push(copied);
  return copied;
}
