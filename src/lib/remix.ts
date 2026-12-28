import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getUploadDir } from "./mediaProcessing.ts";
import {
  buildRemixAttribution,
  formatRemixTermsDetail,
  formatRemixTermsLabel,
  isCourseNotForSale,
  normalizeRemixSettings,
} from "./remixShared.ts";
import {
  effectiveScheduleWindow,
  evaluateSchedule,
  isScheduleActive,
} from "./schedule.ts";
import { studentIdentifier } from "./students.ts";
import type {
  CourseModule,
  CourseRemixAncestor,
  CourseRemixChangeNotice,
  CourseSourceSnapshot,
  CourseSourceSnapshotItem,
  CourseSourceSnapshotQuiz,
  CourseTranslation,
  CourseTranslationItem,
  CuratedItem,
  Database,
  DerivedMediaVariantKind,
  Quiz,
  QuizTranslation,
  TeacherAudioRecording,
  University,
  UploadRecord,
} from "./types.ts";
import {
  CourseError,
  universityView,
  type UniversityView,
} from "./universities.ts";
import { extractUploadFilename } from "./uploads.ts";
import { canPublishUniversity } from "./vetting.ts";

export {
  buildRemixAttribution,
  formatRemixTermsDetail,
  formatRemixTermsLabel,
  isCourseNotForSale,
  normalizeRemixSettings,
};

function sha256(value: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex")
    .slice(0, 24);
}

function stableObjectKeys<T>(record: Record<string, T> | undefined): [string, T][] {
  if (!record) return [];
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
}

function itemSignature(item: CuratedItem): string {
  return sha256({
    type: item.type,
    title: item.title,
    notes: item.notes ?? "",
    url: item.url ?? "",
    fileName: item.fileName ?? "",
    fileUrl: item.fileUrl ?? "",
    transcript: item.transcript ?? "",
    teacherAudio: item.teacherAudio?.fileUrl ?? "",
    teachBackTask: item.teachBackTask?.enabled
      ? { enabled: true, prompt: item.teachBackTask.prompt ?? "" }
      : null,
  });
}

function quizSignature(quiz: Quiz): string {
  return sha256({
    title: quiz.title,
    instructions: quiz.instructions ?? "",
    itemId: quiz.itemId ?? "",
    showScoreToTeacher: Boolean(quiz.showScoreToTeacher),
    questions: quiz.questions.map((q) => ({
      id: q.id,
      type: q.type,
      prompt: q.prompt,
      options: q.options ?? [],
      correctOptionIndex: q.correctOptionIndex ?? null,
      acceptedAnswers: q.acceptedAnswers ?? [],
      allowPhoto: q.allowPhoto ?? null,
      explanation: q.explanation ?? "",
      thinkingStyle: q.thinkingStyle ?? "",
    })),
  });
}

function translationSignature(tr: CourseTranslation): string {
  return sha256({
    title: tr.title ?? "",
    description: tr.description ?? "",
    certificateSummary: tr.certificateSummary ?? "",
    items: stableObjectKeys(tr.items).map(([id, entry]) => [
      id,
      {
        title: entry.title ?? "",
        notes: entry.notes ?? "",
        transcript: entry.transcript ?? "",
        teachBackPrompt: entry.teachBackPrompt ?? "",
        teacherAudio: entry.teacherAudio?.fileUrl ?? "",
      },
    ]),
    quizzes: stableObjectKeys(tr.quizzes).map(([qId, qTr]) => [
      qId,
      {
        title: qTr.title ?? "",
        instructions: qTr.instructions ?? "",
        questions: stableObjectKeys(qTr.questions),
      },
    ]),
  });
}

export function buildCourseSnapshot(
  course: CourseModule,
  courseQuizzes: Quiz[],
  options: { activeItemIds?: Set<string>; capturedAt?: string } = {},
): CourseSourceSnapshot {
  const visibleItems = options.activeItemIds
    ? course.items.filter((i) => options.activeItemIds!.has(i.id))
    : course.items;
  const visibleItemIdSet = new Set(visibleItems.map((i) => i.id));

  const items: CourseSourceSnapshotItem[] = visibleItems.map((item) => ({
    id: item.id,
    title: item.title,
    type: item.type,
    signature: itemSignature(item),
  }));

  const quizzes: CourseSourceSnapshotQuiz[] = courseQuizzes
    .filter(
      (q) =>
        q.courseId === course.id && (!q.itemId || visibleItemIdSet.has(q.itemId)),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((q) => ({
      id: q.id,
      title: q.title,
      signature: quizSignature(q),
    }));

  const translations: Record<string, string> = {};
  for (const [lang, tr] of stableObjectKeys(course.translations)) {
    const filteredItems: Record<string, CourseTranslationItem> = {};
    if (tr.items) {
      for (const [id, entry] of Object.entries(tr.items)) {
        if (visibleItemIdSet.has(id)) {
          filteredItems[id] = entry;
        }
      }
    }
    translations[lang] = translationSignature({
      ...tr,
      items: filteredItems,
    });
  }

  const normalized = {
    title: course.title,
    department: course.department,
    description: course.description ?? "",
    language: course.language ?? "",
    items,
    quizzes,
    translations,
  };

  return {
    ...normalized,
    contentHash: sha256(normalized),
    capturedAt: options.capturedAt ?? new Date().toISOString(),
  };
}

function formatTitleList(titles: string[]): string {
  const shown = titles.slice(0, 3).map((t) => `“${t}”`);
  if (titles.length > 3) {
    shown.push(`+${titles.length - 3} more`);
  }
  return shown.join(", ");
}

export function summarizeSourceChanges(
  base: CourseSourceSnapshot,
  current: CourseSourceSnapshot,
): string[] {
  if (base.contentHash === current.contentHash) return [];
  const changes: string[] = [];

  if (base.title !== current.title) {
    changes.push(`Title changed to “${current.title}”`);
  }
  if (
    base.description !== current.description ||
    base.department !== current.department ||
    base.language !== current.language
  ) {
    changes.push("Course overview or details updated");
  }

  const baseItemsById = new Map(base.items.map((i) => [i.id, i]));
  const currentItemsById = new Map(current.items.map((i) => [i.id, i]));

  const addedItems = current.items.filter((i) => !baseItemsById.has(i.id));
  const removedItems = base.items.filter((i) => !currentItemsById.has(i.id));
  const updatedItems = current.items.filter((i) => {
    const prev = baseItemsById.get(i.id);
    return prev && prev.signature !== i.signature;
  });

  if (addedItems.length > 0) {
    changes.push(
      `${addedItems.length} ${addedItems.length === 1 ? "lesson" : "lessons"} added: ${formatTitleList(addedItems.map((i) => i.title))}`,
    );
  }
  if (updatedItems.length > 0) {
    changes.push(
      `${updatedItems.length} ${updatedItems.length === 1 ? "lesson" : "lessons"} updated: ${formatTitleList(updatedItems.map((i) => i.title))}`,
    );
  }
  if (removedItems.length > 0) {
    changes.push(
      `${removedItems.length} ${removedItems.length === 1 ? "lesson" : "lessons"} removed: ${formatTitleList(removedItems.map((i) => i.title))}`,
    );
  }

  const commonBaseOrder = base.items
    .filter((i) => currentItemsById.has(i.id))
    .map((i) => i.id);
  const commonCurrentOrder = current.items
    .filter((i) => baseItemsById.has(i.id))
    .map((i) => i.id);
  if (
    commonBaseOrder.length > 1 &&
    commonBaseOrder.some((id, idx) => commonCurrentOrder[idx] !== id)
  ) {
    changes.push("Lessons reordered");
  }

  const baseQuizzesById = new Map(base.quizzes.map((q) => [q.id, q]));
  const currentQuizzesById = new Map(current.quizzes.map((q) => [q.id, q]));
  const addedQuizzes = current.quizzes.filter((q) => !baseQuizzesById.has(q.id));
  const removedQuizzes = base.quizzes.filter(
    (q) => !currentQuizzesById.has(q.id),
  );
  const updatedQuizzes = current.quizzes.filter((q) => {
    const prev = baseQuizzesById.get(q.id);
    return prev && prev.signature !== q.signature;
  });

  if (addedQuizzes.length > 0) {
    changes.push(
      `${addedQuizzes.length} ${addedQuizzes.length === 1 ? "quiz" : "quizzes"} added: ${formatTitleList(addedQuizzes.map((q) => q.title))}`,
    );
  }
  if (updatedQuizzes.length > 0) {
    changes.push(
      `${updatedQuizzes.length} ${updatedQuizzes.length === 1 ? "quiz" : "quizzes"} updated: ${formatTitleList(updatedQuizzes.map((q) => q.title))}`,
    );
  }
  if (removedQuizzes.length > 0) {
    changes.push(
      `${removedQuizzes.length} ${removedQuizzes.length === 1 ? "quiz" : "quizzes"} removed: ${formatTitleList(removedQuizzes.map((q) => q.title))}`,
    );
  }

  const baseLangs = new Set(Object.keys(base.translations));
  const currentLangs = new Set(Object.keys(current.translations));
  const addedLangs = [...currentLangs].filter((l) => !baseLangs.has(l));
  const removedLangs = [...baseLangs].filter((l) => !currentLangs.has(l));
  const updatedLangs = [...currentLangs].filter(
    (l) => baseLangs.has(l) && base.translations[l] !== current.translations[l],
  );
  if (addedLangs.length > 0) {
    changes.push(`Translations added (${addedLangs.join(", ")})`);
  }
  if (updatedLangs.length > 0) {
    changes.push(`Translations updated (${updatedLangs.join(", ")})`);
  }
  if (removedLangs.length > 0) {
    changes.push(`Translations removed (${removedLangs.join(", ")})`);
  }

  if (changes.length === 0) {
    changes.push("Course content was updated");
  }
  return changes;
}

function isUniversityEditor(uni: University, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (uni.ownerEmail.toLowerCase() === normalized) return true;
  return (
    uni.collabMode !== "solo" &&
    uni.collaborators.some((c) => c.toLowerCase() === normalized)
  );
}

function isStudentAccount(db: Database, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return Object.values(db.students ?? {}).some(
    (s) => studentIdentifier(s).toLowerCase() === normalized,
  );
}

export interface RemixPermissionResult {
  allowed: boolean;
  status: number;
  reason?: string;
}

export function canRemixCourse(
  db: Database,
  params: {
    sourceUniversityId: string;
    sourceCourseId: string;
    actorEmail?: string;
    targetUniversityId?: string;
    now?: Date | number;
  },
): RemixPermissionResult {
  const now = params.now ?? Date.now();
  const sourceUni = db.universities.find(
    (u) => u.id === params.sourceUniversityId,
  );
  if (!sourceUni) {
    return { allowed: false, status: 404, reason: "University unavailable." };
  }
  const sourceCourse = sourceUni.courses.find(
    (c) => c.id === params.sourceCourseId,
  );
  if (!sourceCourse) {
    return { allowed: false, status: 404, reason: "Course unavailable." };
  }

  // Private or unpublished courses can NEVER be remixed, even if the setting was on.
  const sourceOwnerApproved = canPublishUniversity(db, sourceUni.ownerEmail);
  if (!sourceOwnerApproved) {
    return {
      allowed: false,
      status: 403,
      reason: "Unpublished courses cannot be remixed.",
    };
  }
  if (sourceUni.visibility !== "public") {
    return {
      allowed: false,
      status: 403,
      reason: "Private or invite-only courses cannot be remixed.",
    };
  }
  if (sourceCourse.visibilityOverride === "private") {
    return {
      allowed: false,
      status: 403,
      reason: "Private or unpublished courses cannot be remixed.",
    };
  }
  const scheduleStatus = evaluateSchedule(
    effectiveScheduleWindow(sourceUni, sourceCourse),
    now,
  );
  if (!scheduleStatus.active) {
    return {
      allowed: false,
      status: 403,
      reason: "This course is not currently open for remixing.",
    };
  }

  const settings = normalizeRemixSettings(sourceCourse.remixSettings);
  if (settings.terms === "not-remixable") {
    return {
      allowed: false,
      status: 403,
      reason: "This course is not open for remixing.",
    };
  }

  if (params.actorEmail !== undefined) {
    const email = params.actorEmail.trim().toLowerCase();
    if (!email) {
      return {
        allowed: false,
        status: 401,
        reason: "Sign in as a teacher or university admin to remix a course.",
      };
    }
    if (isStudentAccount(db, email)) {
      return {
        allowed: false,
        status: 403,
        reason: "Only teachers and university admins can remix courses.",
      };
    }

    if (params.targetUniversityId) {
      const targetUni = db.universities.find(
        (u) => u.id === params.targetUniversityId,
      );
      if (!targetUni) {
        return {
          allowed: false,
          status: 404,
          reason: "Destination university unavailable.",
        };
      }
      if (!isUniversityEditor(targetUni, email)) {
        return {
          allowed: false,
          status: 403,
          reason:
            "Choose a university where you are a teacher or university admin.",
        };
      }
    } else {
      const hasAnyEditable = db.universities.some((u) =>
        isUniversityEditor(u, email),
      );
      if (!hasAnyEditable) {
        return {
          allowed: false,
          status: 403,
          reason:
            "You need to be a teacher or admin of a university to remix a course.",
        };
      }
    }
  }

  return { allowed: true, status: 200 };
}

function safeCopyDiskFile(
  uploadDir: string,
  sourceFilename: string,
  destFilename: string,
): void {
  const srcPath = path.join(uploadDir, sourceFilename);
  if (!fs.existsSync(srcPath)) return;
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.copyFileSync(srcPath, path.join(uploadDir, destFilename));
}

function makeFreshUploadFilename(sourceFilename: string): string {
  // Strip any existing 8-char random UUID prefix if present so names stay tidy
  const stripped = sourceFilename.replace(/^[0-9a-f]{8}-/i, "");
  const safeBase = stripped.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 72);
  return `${crypto.randomUUID().slice(0, 8)}-${safeBase || "file"}`;
}

function cloneCourseUploadForRemix(
  db: Database,
  params: {
    sourceUrl: string | undefined;
    sourceUniversityId: string;
    sourceCourseId: string;
    targetUniversityId: string;
    targetCourseId: string;
    actorEmail: string;
    uploadDir: string;
    nowIso: string;
    cache: Map<string, string>;
    copiedFilenames: string[];
  },
): string | undefined {
  const origFilename = extractUploadFilename(params.sourceUrl);
  if (!origFilename) return undefined;

  const existingCopy = params.cache.get(origFilename);
  if (existingCopy) {
    return `/api/uploads/${encodeURIComponent(existingCopy)}`;
  }

  db.uploads ??= {};
  const origRecord = db.uploads[origFilename];
  if (
    !origRecord ||
    origRecord.scope !== "course" ||
    (origRecord.universityId &&
      origRecord.universityId !== params.sourceUniversityId) ||
    (origRecord.courseId && origRecord.courseId !== params.sourceCourseId)
  ) {
    return undefined;
  }

  const newFilename = makeFreshUploadFilename(origFilename);
  safeCopyDiskFile(params.uploadDir, origFilename, newFilename);

  const newRecord: UploadRecord = {
    filename: newFilename,
    ownerEmail: params.actorEmail,
    scope: "course",
    universityId: params.targetUniversityId,
    courseId: params.targetCourseId,
    mimeType: origRecord.mimeType,
    size: origRecord.size,
    createdAt: params.nowIso,
    variant: origRecord.variant ?? "original",
    processingStatus: origRecord.processingStatus ?? "none",
    ...(origRecord.processingNote
      ? { processingNote: origRecord.processingNote }
      : {}),
  };

  if (origRecord.variants) {
    const newVariants: Partial<Record<DerivedMediaVariantKind, string>> = {};
    for (const [variantKind, variantFilename] of Object.entries(
      origRecord.variants,
    ) as [DerivedMediaVariantKind, string | undefined][]) {
      if (!variantFilename) continue;
      const origVariantRecord = db.uploads[variantFilename];
      if (!origVariantRecord) continue;
      const parsed = path.parse(newFilename);
      const variantExt = path.extname(variantFilename) || "";
      const newVariantFilename = `${parsed.name.slice(0, 72)}__${variantKind}${variantExt}`;
      safeCopyDiskFile(params.uploadDir, variantFilename, newVariantFilename);
      db.uploads[newVariantFilename] = {
        filename: newVariantFilename,
        ownerEmail: params.actorEmail,
        scope: "course",
        universityId: params.targetUniversityId,
        courseId: params.targetCourseId,
        mimeType: origVariantRecord.mimeType,
        size: origVariantRecord.size,
        createdAt: params.nowIso,
        originalFilename: newFilename,
        variant: variantKind,
      };
      newVariants[variantKind] = newVariantFilename;
      params.copiedFilenames.push(newVariantFilename);
    }
    if (Object.keys(newVariants).length > 0) {
      newRecord.variants = newVariants;
    }
  }

  db.uploads[newFilename] = newRecord;
  params.cache.set(origFilename, newFilename);
  params.copiedFilenames.push(newFilename);
  return `/api/uploads/${encodeURIComponent(newFilename)}`;
}

export interface RemixCourseResult {
  course: CourseModule;
  quizzes: Quiz[];
  copiedUploadFilenames: string[];
  targetUniversityId: string;
  targetUniversityName: string;
}

export function remixCourse(
  db: Database,
  params: {
    sourceUniversityId: string;
    sourceCourseId: string;
    targetUniversityId: string;
    actorEmail: string;
    uploadDir?: string;
    now?: Date | number;
  },
): RemixCourseResult {
  const now = params.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const actorEmail = params.actorEmail.trim().toLowerCase();

  const check = canRemixCourse(db, {
    sourceUniversityId: params.sourceUniversityId,
    sourceCourseId: params.sourceCourseId,
    actorEmail,
    targetUniversityId: params.targetUniversityId,
    now,
  });
  if (!check.allowed) {
    throw new CourseError(
      check.reason || "You cannot remix this course.",
      check.status,
    );
  }

  const sourceUni = db.universities.find(
    (u) => u.id === params.sourceUniversityId,
  )!;
  const sourceCourse = sourceUni.courses.find(
    (c) => c.id === params.sourceCourseId,
  )!;
  const targetUni = db.universities.find(
    (u) => u.id === params.targetUniversityId,
  )!;

  const settings = normalizeRemixSettings(sourceCourse.remixSettings);
  const termsAtRemix = settings.terms as Exclude<
    CourseRemixAncestor["terms"],
    never
  >;
  const allowFileCopy = settings.allowFileCopy;
  const uploadDir = params.uploadDir ?? getUploadDir();

  // Only copy active (non-locked, currently scheduled) items.
  const activeItems = sourceCourse.items.filter((item) =>
    isScheduleActive(effectiveScheduleWindow(sourceUni, sourceCourse, item), now),
  );
  const activeItemIds = new Set(activeItems.map((i) => i.id));

  const newCourseId = crypto.randomUUID();
  const itemIdMap = new Map<string, string>();
  const uploadCache = new Map<string, string>();
  const copiedUploadFilenames: string[] = [];

  const copyAudioIfAllowed = (
    recording: TeacherAudioRecording | undefined,
  ): TeacherAudioRecording | undefined => {
    if (!allowFileCopy || !recording?.fileUrl) return undefined;
    const newUrl = cloneCourseUploadForRemix(db, {
      sourceUrl: recording.fileUrl,
      sourceUniversityId: sourceUni.id,
      sourceCourseId: sourceCourse.id,
      targetUniversityId: targetUni.id,
      targetCourseId: newCourseId,
      actorEmail,
      uploadDir,
      nowIso,
      cache: uploadCache,
      copiedFilenames: copiedUploadFilenames,
    });
    if (!newUrl) return undefined;
    return {
      fileUrl: newUrl,
      ...(recording.fileName ? { fileName: recording.fileName } : {}),
      ...(recording.fileSize !== undefined
        ? { fileSize: recording.fileSize }
        : {}),
      ...(recording.mimeType ? { mimeType: recording.mimeType } : {}),
    };
  };

  const copiedItems: CuratedItem[] = activeItems.map((item) => {
    const newItemId = crypto.randomUUID();
    itemIdMap.set(item.id, newItemId);

    let copiedFileUrl: string | undefined;
    if (allowFileCopy && item.fileUrl) {
      copiedFileUrl = cloneCourseUploadForRemix(db, {
        sourceUrl: item.fileUrl,
        sourceUniversityId: sourceUni.id,
        sourceCourseId: sourceCourse.id,
        targetUniversityId: targetUni.id,
        targetCourseId: newCourseId,
        actorEmail,
        uploadDir,
        nowIso,
        cache: uploadCache,
        copiedFilenames: copiedUploadFilenames,
      });
    }

    const copiedTeacherAudio = copyAudioIfAllowed(item.teacherAudio);

    return {
      id: newItemId,
      type: item.type,
      title: item.title,
      ...(item.authorName ? { authorName: item.authorName } : {}),
      ...(item.sourceStreamId ? { sourceStreamId: item.sourceStreamId } : {}),
      ...(item.notes !== undefined ? { notes: item.notes } : {}),
      ...(item.url ? { url: item.url } : {}),
      ...(copiedFileUrl
        ? {
            fileUrl: copiedFileUrl,
            ...(item.fileName ? { fileName: item.fileName } : {}),
            ...(item.fileSize !== undefined ? { fileSize: item.fileSize } : {}),
            ...(item.mimeType ? { mimeType: item.mimeType } : {}),
          }
        : {}),
      ...(item.transcript ? { transcript: item.transcript } : {}),
      ...(copiedTeacherAudio ? { teacherAudio: copiedTeacherAudio } : {}),
      ...(item.teachBackTask?.enabled
        ? { teachBackTask: { ...item.teachBackTask } }
        : {}),
      ...(item.startsAt ? { startsAt: item.startsAt } : {}),
      ...(item.endsAt ? { endsAt: item.endsAt } : {}),
      ...(item.allowPreview ? { allowPreview: true } : {}),
      completed: false,
      addedAt: nowIso,
    };
  });

  // Copy quizzes (course-level and attached to copied items) with fresh IDs; never copy quizAttempts.
  const sourceQuizzes = (db.quizzes ?? []).filter(
    (q) =>
      q.universityId === sourceUni.id &&
      q.courseId === sourceCourse.id &&
      (!q.itemId || activeItemIds.has(q.itemId)),
  );
  const quizIdMap = new Map<string, string>();
  const questionIdMap = new Map<string, string>();
  const copiedQuizzes: Quiz[] = [];

  db.quizzes ??= [];
  for (const quiz of sourceQuizzes) {
    const newQuizId = `quiz-${crypto.randomUUID().slice(0, 8)}`;
    quizIdMap.set(quiz.id, newQuizId);
    const copiedQuestions = quiz.questions.map((q) => {
      const newQuestionId = `q-${crypto.randomUUID().slice(0, 8)}`;
      questionIdMap.set(`${quiz.id}:${q.id}`, newQuestionId);
      return {
        ...q,
        id: newQuestionId,
        ...(q.options ? { options: [...q.options] } : {}),
        ...(q.acceptedAnswers
          ? { acceptedAnswers: [...q.acceptedAnswers] }
          : {}),
      };
    });
    const newQuiz: Quiz = {
      id: newQuizId,
      universityId: targetUni.id,
      courseId: newCourseId,
      ...(quiz.itemId ? { itemId: itemIdMap.get(quiz.itemId) } : {}),
      title: quiz.title,
      ...(quiz.instructions ? { instructions: quiz.instructions } : {}),
      ...(quiz.showScoreToTeacher ? { showScoreToTeacher: true } : {}),
      questions: copiedQuestions,
      createdBy: actorEmail,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.quizzes.push(newQuiz);
    copiedQuizzes.push(newQuiz);
  }

  // Copy translations, remapping item IDs and quiz/question IDs; respect allowFileCopy for teacherAudio.
  let copiedTranslations: Record<string, CourseTranslation> | undefined;
  if (sourceCourse.translations && Object.keys(sourceCourse.translations).length > 0) {
    copiedTranslations = {};
    for (const [lang, tr] of Object.entries(sourceCourse.translations)) {
      const remappedItems: Record<string, CourseTranslationItem> = {};
      if (tr.items) {
        for (const [oldItemId, entry] of Object.entries(tr.items)) {
          const newItemId = itemIdMap.get(oldItemId);
          if (!newItemId) continue;
          const copiedAudio = copyAudioIfAllowed(entry.teacherAudio);
          const nextEntry: CourseTranslationItem = {
            ...(entry.title ? { title: entry.title } : {}),
            ...(entry.notes ? { notes: entry.notes } : {}),
            ...(entry.transcript ? { transcript: entry.transcript } : {}),
            ...(entry.teachBackPrompt
              ? { teachBackPrompt: entry.teachBackPrompt }
              : {}),
            ...(copiedAudio ? { teacherAudio: copiedAudio } : {}),
          };
          if (Object.keys(nextEntry).length > 0) {
            remappedItems[newItemId] = nextEntry;
          }
        }
      }

      const remappedQuizzes: Record<string, QuizTranslation> = {};
      if (tr.quizzes) {
        for (const [oldQuizId, qTr] of Object.entries(tr.quizzes)) {
          const newQuizId = quizIdMap.get(oldQuizId);
          if (!newQuizId) continue;
          const remappedQuestions: NonNullable<QuizTranslation["questions"]> = {};
          if (qTr.questions) {
            for (const [oldQId, qqTr] of Object.entries(qTr.questions)) {
              const newQId = questionIdMap.get(`${oldQuizId}:${oldQId}`);
              if (!newQId) continue;
              remappedQuestions[newQId] = {
                ...(qqTr.prompt ? { prompt: qqTr.prompt } : {}),
                ...(qqTr.options ? { options: [...qqTr.options] } : {}),
                ...(qqTr.explanation ? { explanation: qqTr.explanation } : {}),
              };
            }
          }
          remappedQuizzes[newQuizId] = {
            ...(qTr.title ? { title: qTr.title } : {}),
            ...(qTr.instructions ? { instructions: qTr.instructions } : {}),
            ...(Object.keys(remappedQuestions).length > 0
              ? { questions: remappedQuestions }
              : {}),
          };
        }
      }

      copiedTranslations[lang] = {
        ...(tr.title ? { title: tr.title } : {}),
        ...(tr.description ? { description: tr.description } : {}),
        items: remappedItems,
        ...(Object.keys(remappedQuizzes).length > 0
          ? { quizzes: remappedQuizzes }
          : {}),
        ...(tr.certificateSummary
          ? { certificateSummary: tr.certificateSummary }
          : {}),
      };
    }
  }

  // Build immutable attribution chain (root -> ... -> immediate source).
  const parentEntry: CourseRemixAncestor = {
    courseId: sourceCourse.id,
    courseTitle: sourceCourse.title,
    authorName: sourceUni.ownerName,
    universityId: sourceUni.id,
    universityName: sourceUni.name,
    terms: termsAtRemix,
    remixedAt: nowIso,
  };
  const priorChain = sourceCourse.remixOrigin?.chain
    ? sourceCourse.remixOrigin.chain.map((entry) => ({ ...entry }))
    : [];
  const fullChain = [...priorChain, parentEntry];

  const sourceSnapshot = buildCourseSnapshot(sourceCourse, sourceQuizzes, {
    activeItemIds,
    capturedAt: nowIso,
  });

  const remixedCourse: CourseModule = {
    id: newCourseId,
    title: sourceCourse.title,
    department: sourceCourse.department,
    ...(sourceCourse.language ? { language: sourceCourse.language } : {}),
    description: sourceCourse.description,
    visibilityOverride: "private", // Editable draft owned by the remixing teacher's university
    listingType: "free",
    remixSettings: {
      terms: "not-remixable",
      allowFileCopy: false,
    },
    remixOrigin: {
      sourceCourseId: sourceCourse.id,
      sourceCourseTitle: sourceCourse.title,
      sourceAuthorName: sourceUni.ownerName,
      sourceUniversityId: sourceUni.id,
      sourceUniversityName: sourceUni.name,
      termsAtRemix,
      filesCopied: allowFileCopy,
      remixedAt: nowIso,
      chain: fullChain,
      sourceSnapshot,
    },
    ...(sourceCourse.startsAt ? { startsAt: sourceCourse.startsAt } : {}),
    ...(sourceCourse.endsAt ? { endsAt: sourceCourse.endsAt } : {}),
    ...(sourceCourse.allowPreview ? { allowPreview: true } : {}),
    ...(copiedTranslations ? { translations: copiedTranslations } : {}),
    learners: [],
    items: copiedItems,
  };

  targetUni.courses.push(remixedCourse);

  return {
    course: remixedCourse,
    quizzes: copiedQuizzes,
    copiedUploadFilenames,
    targetUniversityId: targetUni.id,
    targetUniversityName: targetUni.name,
  };
}

export function getRemixChangeNotice(
  db: Database,
  course: CourseModule,
  viewerEmail: string,
  now: Date | number = Date.now(),
): CourseRemixChangeNotice | undefined {
  const origin = course.remixOrigin;
  if (!origin) return undefined;

  const sourceUni = db.universities.find(
    (u) => u.id === origin.sourceUniversityId,
  );
  if (!sourceUni) return undefined;
  const sourceCourse = sourceUni.courses.find(
    (c) => c.id === origin.sourceCourseId,
  );
  if (!sourceCourse) return undefined;

  // Never leak private or unpublished changes from the original course.
  const sourceOwnerApproved = canPublishUniversity(db, sourceUni.ownerEmail);
  const sourceView = universityView(
    sourceUni,
    viewerEmail,
    sourceOwnerApproved,
    now,
  );
  const sourceCourseView = sourceView?.courses.find(
    (c) => c.id === sourceCourse.id,
  );
  if (!sourceView || !sourceCourseView || sourceCourseView.locked) {
    return undefined;
  }

  const isSourceEditor = sourceView.editor;
  const activeItemIds = isSourceEditor
    ? undefined
    : new Set(
        sourceCourse.items
          .filter((item) =>
            isScheduleActive(
              effectiveScheduleWindow(sourceUni, sourceCourse, item),
              now,
            ),
          )
          .map((item) => item.id),
      );

  const sourceQuizzes = (db.quizzes ?? []).filter(
    (q) => q.universityId === sourceUni.id && q.courseId === sourceCourse.id,
  );
  const currentSnapshot = buildCourseSnapshot(sourceCourse, sourceQuizzes, {
    activeItemIds,
  });

  if (currentSnapshot.contentHash === origin.sourceSnapshot.contentHash) {
    return undefined;
  }
  if (
    origin.dismissedSourceHash &&
    currentSnapshot.contentHash === origin.dismissedSourceHash
  ) {
    return undefined;
  }

  const summary = summarizeSourceChanges(origin.sourceSnapshot, currentSnapshot);
  if (summary.length === 0) return undefined;

  return {
    sourceCourseId: sourceCourse.id,
    sourceUniversityId: sourceUni.id,
    sourceCourseTitle: sourceCourse.title,
    sourceUniversityName: sourceUni.name,
    sourceHash: currentSnapshot.contentHash,
    summary,
  };
}

export function attachRemixNoticesToUniversityView(
  view: UniversityView | null,
  db: Database,
  viewerEmail: string,
  now: Date | number = Date.now(),
): UniversityView | null {
  if (!view || !view.editor) return view;
  const uni = db.universities.find((u) => u.id === view.id);
  if (!uni) return view;

  return {
    ...view,
    courses: view.courses.map((courseView) => {
      const rawCourse = uni.courses.find((c) => c.id === courseView.id);
      if (!rawCourse?.remixOrigin) return courseView;
      const notice = getRemixChangeNotice(db, rawCourse, viewerEmail, now);
      return notice
        ? { ...courseView, originalChangeNotice: notice }
        : courseView;
    }),
  };
}
