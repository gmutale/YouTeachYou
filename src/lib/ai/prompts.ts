import { containsLink, matchBlockedWord } from "../discussions.ts";
import type {
  AiBuildPlan,
  AiBuildPlanCourse,
  AiBuildPlanLearningPath,
  AiBuildPlanLesson,
  AiBuildPlanQuiz,
} from "../types.ts";
import type {
  AiBuildLimits,
  GeneratePlanInput,
  RunAgentStepInput,
} from "./types.ts";

const CHILDREN_AUDIENCE_RE =
  /\b(child|children|kid|kids|teen|teens|teenage|teenagers|youth|young learners|primary school|elementary|middle school|high school|secondary school|grade\s*[1-9]|year\s*[1-9]|ages?\s*(?:[5-9]|1[0-7])\b|niñ[oa]s?|adolescentes?|enfants?|jeunes|crianças?|watoto|vijana|ana)\b/i;

const CHILDREN_PII_SOLICIT_RE =
  /\b(share your (?:home )?address|send your phone number|post your email|give your full name and address|whatsapp number|instagram handle|snapchat)\b/i;

const CHILDREN_UNSAFE_CONTENT_RE =
  /\b(self[- ]harm|suicide instructions|pornograph|explicit sex|how to make a bomb|buy illegal drugs)\b/i;

export function detectChildrenAudience(
  prompt: string,
  universityContext?: { isChildrenUniversity?: boolean },
): boolean {
  if (universityContext?.isChildrenUniversity) return true;
  return CHILDREN_AUDIENCE_RE.test(prompt);
}

export function buildTeachingStanceBlock(): string {
  return [
    "PLATFORM TEACHING STANCE (follow by default):",
    "- Quizzes MUST prioritize thinking questions over rote recall. Use thinkingStyle values: 'explain-why', 'predict', 'spot-mistake', 'compare', or 'apply-real-case'. Avoid trivial memorisation of dates or textbook definitions.",
    "- Every quiz question MUST include a concise worked 'explanation' so the learner learns immediately after answering.",
    "- Keep lessons short, practical, and scannable (clear paragraphs, concrete everyday examples, 3-6 minute reads).",
    "- Include hands-on assignments using item type 'project' that learners can complete with everyday materials or plain text.",
    "- Author offline-friendly, low-data content: self-contained text that works completely offline on a small phone with no external video dependencies.",
  ].join("\n");
}

export function buildChildrenSafetyBlock(blockedWords: string[] = []): string {
  const extra =
    blockedWords.length > 0
      ? `\n- Never use any of the university's blocked words: ${blockedWords.join(", ")}.`
      : "";
  return [
    "CHILDREN'S UNIVERSITY SAFETY RULES (strictly required):",
    "- Keep all language, examples, quizzes, and assignments age-appropriate, encouraging, and respectful.",
    "- NEVER ask learners for personal information (no full names, emails, phone numbers, home addresses, ages, or social media handles).",
    "- NEVER include external web links (http://, https://, www., or domain URLs) inside lessons, quizzes, or assignments.",
    "- Keep discussions private to the class (visibility 'class', never 'public').",
    extra,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildPlanSystemPrompt(input: GeneratePlanInput): string {
  const isChildren = detectChildrenAudience(
    input.prompt,
    input.universityContext,
  );
  const blockedWords = input.universityContext?.blockedWords ?? [];

  return [
    "You are the You Teach You curriculum planning assistant.",
    "Your job is to propose a clear, structured, draft-only build plan from the creator's request.",
    "Return ONLY valid JSON matching the exact schema below — no markdown fences, no commentary outside JSON.",
    "",
    "LANGUAGE RULE:",
    "- Write the plan title, summary, university details, course titles, descriptions, lessons, quizzes, and learning paths in the SAME language the creator wrote their request in (unless they asked to translate an existing course into a target language, in which case set action='translate' and targetTranslationLanguage to the ISO code, e.g. 'bem' for Bemba, 'ny' for Nyanja, 'sw' for Swahili, 'es' for Spanish, 'fr' for French, 'pt' for Portuguese).",
    "",
    buildTeachingStanceBlock(),
    "",
    isChildren ? buildChildrenSafetyBlock(blockedWords) : "",
    "",
    "LIMITS (strictly obey):",
    `- Maximum courses in this build: ${input.limits.maxCoursesPerBuild}`,
    `- Maximum total lessons/projects across all courses: ${input.limits.maxLessonsPerBuild}`,
    `- Maximum total quizzes across all courses: ${input.limits.maxQuizzesPerBuild}`,
    "",
    "BOUNDARIES:",
    "- Everything created will be a PRIVATE DRAFT. Never promise to publish, create students, invite people, or configure pricing/payments.",
    "",
    "REQUIRED JSON SCHEMA:",
    JSON.stringify(
      {
        title: "Short build name (e.g. Architecture for Teen Beginners)",
        summary: "1-2 sentence plain-language summary of what will be built",
        language: "BCP-47 / ISO language tag of the creator's prompt, e.g. 'en'",
        isChildrenUniversity: isChildren,
        targetUniversity: {
          action: "create | use-existing",
          existingUniversityId: "optional existing university ID if use-existing",
          name: "University name",
          motto: "Short motto",
          manifesto: "Short 2-3 sentence introduction",
          defaultLowDataMode: true,
        },
        courses: [
          {
            action: "create | update | translate",
            existingCourseId: "optional existing course ID if update or translate",
            title: "Course title",
            department: "Subject / Department",
            language: "ISO language code, e.g. 'en'",
            targetTranslationLanguage: "optional ISO language code when action='translate'",
            description: "1-2 sentence course description",
            lessons: [
              {
                type: "reading | lecture | note | project",
                title: "Short lesson title",
                summary: "1 sentence describing what this lesson covers",
              },
            ],
            quizzes: [
              {
                title: "Quiz title",
                questionCount: 3,
                attachedToLessonTitle: "optional lesson title",
                focus: "What thinking skill this quiz checks",
              },
            ],
          },
        ],
        learningPaths: [
          {
            title: "Optional suggested learning path title",
            description: "1 sentence goal of the path",
            courseTitles: ["Course 1 title", "Course 2 title"],
          },
        ],
        notes: ["Optional brief note for the creator"],
      },
      null,
      2,
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildPlanUserMessage(input: GeneratePlanInput): string {
  const sections: string[] = [];
  sections.push(`CREATOR REQUEST:\n${input.prompt.trim()}`);

  if (input.preferredLanguage) {
    sections.push(`CREATOR ACCOUNT LANGUAGE PREFERENCE: ${input.preferredLanguage}`);
  }

  if (input.universityContext) {
    const ctx = input.universityContext;
    sections.push(
      `EXISTING UNIVERSITY CONTEXT (creator is inside this university):\n` +
        JSON.stringify(
          {
            universityId: ctx.universityId,
            name: ctx.name,
            motto: ctx.motto,
            isChildrenUniversity: ctx.isChildrenUniversity,
            selectedCourseId: ctx.selectedCourseId ?? null,
            courses: ctx.courses.map((c) => ({
              id: c.id,
              title: c.title,
              department: c.department,
              language: c.language ?? "en",
              existingTranslationLanguages: c.existingTranslationLanguages,
              lessonCount: c.items.length,
              quizCount: c.quizzes.length,
            })),
          },
          null,
          2,
        ),
    );
  }

  if (input.attachments.length > 0) {
    const attSummaries = input.attachments.map((a) => {
      const header = `Attachment "${a.name}" (${a.mimeType}, ${a.size} bytes, id=${a.id})`;
      if (a.textContent) {
        return `${header}:\n${a.textContent.slice(0, 6000)}`;
      }
      if (a.imageDataUrl) {
        return `${header}: [Image attached for visual context and optional course upload]`;
      }
      return `${header}: [Binary file attached]`;
    });
    sections.push(`CREATOR ATTACHMENTS:\n${attSummaries.join("\n\n")}`);
  }

  if (input.previousPlan && input.revisionFeedback) {
    sections.push(
      `PREVIOUS PLAN:\n${JSON.stringify(input.previousPlan, null, 2)}\n\nCREATOR REVISION REQUEST:\n${input.revisionFeedback.trim()}\nUpdate the plan to follow the creator's revision while obeying all limits.`,
    );
  }

  return sections.join("\n\n");
}

export function buildAgentStepSystemPrompt(input: RunAgentStepInput): string {
  const blockedWords = input.universityContext?.blockedWords ?? [];
  return [
    "You are the You Teach You curriculum builder agent.",
    "You execute ONE approved build step at a time by returning a single JSON object describing the next /api/v1/ call to make, OR { \"done\": true, \"message\": \"...\" } once every planned university, course, lesson, assignment, quiz, translation, and learning path has been created.",
    "Return ONLY valid JSON — no markdown fences, no commentary outside JSON.",
    "",
    "LANGUAGE RULE:",
    `- Author all content in language "${input.plan.language || "en"}" (except translations, which must be written in the requested targetTranslationLanguage).`,
    "",
    buildTeachingStanceBlock(),
    "",
    input.plan.isChildrenUniversity
      ? buildChildrenSafetyBlock(blockedWords)
      : "",
    "",
    "ALLOWED /api/v1/ ACTIONS (all writes start private automatically):",
    "1. Create university: POST /api/v1/universities  body: { name, motto, manifesto, defaultLowDataMode? }",
    "2. Create course: POST /api/v1/universities/{universityId}/courses  body: { title, department, language, description }",
    "3. Add lesson/assignment item: POST /api/v1/universities/{universityId}/courses/{courseId}/items  body: { type: 'reading'|'lecture'|'note'|'project', title, notes, fileUrl? }",
    "4. Add thinking quiz: POST /api/v1/universities/{universityId}/courses/{courseId}/quizzes  body: { title, itemId?, instructions, questions: [{ type: 'mcq'|'short'|'open', prompt, options?, correctOptionIndex?, acceptedAnswers?, explanation, thinkingStyle }] }",
    "5. Save course translation: PUT /api/v1/universities/{universityId}/courses/{courseId}/translations  body: { language, title, description, items: { [itemId]: { title, notes } }, quizzes: { [quizId]: { title, instructions, questions: { [questionId]: { prompt, options?, explanation? } } } } }",
    "6. Create suggested learning path: POST /api/v1/learning-paths  body: { suggestedByUniversityId, title, description, discipline, pathCourses: [{ universityId, courseId, note? }] }",
    "7. Upload creator attachment to a course: POST /api/v1/uploads with uploadAttachmentId, uploadUniversityId, uploadCourseId",
    "8. Set child-safe class discussion: PATCH /api/v1/universities/{universityId}/courses/{courseId}/discussion-settings  body: { visibility: 'class' }",
    "",
    "STRICTLY FORBIDDEN (will be refused by the API):",
    "- NEVER call /publish or set visibility/visibilityOverride/isPublic to public or invite-only.",
    "- NEVER call /students or /enrolments, or invite collaborators/learners.",
    "- NEVER set course pricing/payments or change non-content university settings.",
    "- NEVER delete anything you did not create in this build.",
    "",
    "RESPONSE JSON SCHEMA:",
    JSON.stringify(
      {
        done: false,
        message: "Brief status note",
        progressLabel: "Human-friendly live progress label, e.g. 'Making course 2 of 3'",
        action: {
          method: "POST",
          path: "/api/v1/universities",
          body: {},
          progressLabel: "Making university draft",
        },
      },
      null,
      2,
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildAgentStepUserMessage(input: RunAgentStepInput): string {
  const parts: string[] = [];
  parts.push(`STEP ${input.stepNumber} OF MAX ${input.maxSteps}`);
  parts.push(`ORIGINAL REQUEST:\n${input.prompt}`);
  parts.push(`APPROVED PLAN:\n${JSON.stringify(input.plan, null, 2)}`);
  parts.push(`CREATED SO FAR:\n${JSON.stringify(input.createdIds, null, 2)}`);

  if (input.universityContext) {
    parts.push(
      `EXISTING UNIVERSITY CONTEXT (use exact IDs when updating or translating):\n${JSON.stringify(input.universityContext, null, 2)}`,
    );
  }

  if (input.attachments.length > 0) {
    const attText = input.attachments.map((a) => {
      const base = `Attachment id="${a.id}" name="${a.name}" mimeType="${a.mimeType}"`;
      return a.textContent
        ? `${base}\n${a.textContent.slice(0, 5000)}`
        : `${base} [binary/image attachment]`;
    });
    parts.push(`ATTACHMENTS:\n${attText.join("\n\n")}`);
  }

  if (input.history.length > 0) {
    const recent = input.history.slice(-12);
    parts.push(
      `RECENT COMPLETED STEPS:\n${JSON.stringify(
        recent.map((h) => ({
          step: h.stepNumber,
          method: h.action.method,
          path: h.action.path,
          status: h.status,
          ok: h.ok,
          summary: h.responseSummary,
          createdId: h.createdId,
        })),
        null,
        2,
      )}`,
    );
  }

  parts.push(
    "Return the single next API action needed to complete the approved plan, or return { \"done\": true, \"message\": \"All planned draft content is ready.\" } if everything in the approved plan is already created.",
  );

  return parts.join("\n\n");
}

export function normalizeBuildPlan(
  raw: unknown,
  fallbackPrompt: string,
  universityContext?: {
    universityId: string;
    name: string;
    motto: string;
    manifesto: string;
    isChildrenUniversity: boolean;
  },
): AiBuildPlan {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const language =
    typeof obj.language === "string" && obj.language.trim()
      ? obj.language.trim().slice(0, 20)
      : "en";

  const isChildrenUniversity = Boolean(
    obj.isChildrenUniversity ||
      universityContext?.isChildrenUniversity ||
      CHILDREN_AUDIENCE_RE.test(fallbackPrompt),
  );

  const rawUni =
    obj.targetUniversity && typeof obj.targetUniversity === "object"
      ? (obj.targetUniversity as Record<string, unknown>)
      : undefined;

  let targetUniversity: AiBuildPlan["targetUniversity"];
  if (universityContext) {
    targetUniversity = {
      action: "use-existing",
      existingUniversityId: universityContext.universityId,
      name: universityContext.name,
      motto: universityContext.motto,
      manifesto: universityContext.manifesto,
      defaultLowDataMode:
        typeof rawUni?.defaultLowDataMode === "boolean"
          ? rawUni.defaultLowDataMode
          : undefined,
    };
  } else if (rawUni) {
    targetUniversity = {
      action: rawUni.action === "use-existing" && typeof rawUni.existingUniversityId === "string"
        ? "use-existing"
        : "create",
      ...(typeof rawUni.existingUniversityId === "string"
        ? { existingUniversityId: rawUni.existingUniversityId }
        : {}),
      name:
        typeof rawUni.name === "string" && rawUni.name.trim()
          ? rawUni.name.trim().slice(0, 200)
          : "Draft University",
      motto:
        typeof rawUni.motto === "string"
          ? rawUni.motto.trim().slice(0, 200)
          : "",
      manifesto:
        typeof rawUni.manifesto === "string"
          ? rawUni.manifesto.trim().slice(0, 5000)
          : "",
      defaultLowDataMode: rawUni.defaultLowDataMode !== false,
    };
  }

  const rawCourses = Array.isArray(obj.courses) ? obj.courses : [];
  const courses: AiBuildPlanCourse[] = rawCourses
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
    .map((c, idx) => {
      const action: AiBuildPlanCourse["action"] =
        c.action === "update" || c.action === "translate" ? c.action : "create";
      const rawLessons = Array.isArray(c.lessons) ? c.lessons : [];
      const lessons: AiBuildPlanLesson[] = rawLessons
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === "object"))
        .map((l, lIdx) => {
          const t = l.type;
          const type: AiBuildPlanLesson["type"] =
            t === "lecture" || t === "note" || t === "project" ? t : "reading";
          return {
            type,
            title:
              typeof l.title === "string" && l.title.trim()
                ? l.title.trim().slice(0, 200)
                : `Lesson ${lIdx + 1}`,
            summary:
              typeof l.summary === "string" ? l.summary.trim().slice(0, 400) : "",
          };
        });

      const rawQuizzes = Array.isArray(c.quizzes) ? c.quizzes : [];
      const quizzes: AiBuildPlanQuiz[] = rawQuizzes
        .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === "object"))
        .map((q, qIdx) => ({
          title:
            typeof q.title === "string" && q.title.trim()
              ? q.title.trim().slice(0, 200)
              : `Quiz ${qIdx + 1}`,
          questionCount:
            typeof q.questionCount === "number" && Number.isFinite(q.questionCount)
              ? Math.max(1, Math.min(20, Math.round(q.questionCount)))
              : 3,
          ...(typeof q.attachedToLessonTitle === "string" && q.attachedToLessonTitle.trim()
            ? { attachedToLessonTitle: q.attachedToLessonTitle.trim().slice(0, 200) }
            : {}),
          focus:
            typeof q.focus === "string" ? q.focus.trim().slice(0, 300) : "",
        }));

      return {
        action,
        ...(typeof c.existingCourseId === "string" && c.existingCourseId.trim()
          ? { existingCourseId: c.existingCourseId.trim() }
          : {}),
        title:
          typeof c.title === "string" && c.title.trim()
            ? c.title.trim().slice(0, 200)
            : `Course ${idx + 1}`,
        department:
          typeof c.department === "string" && c.department.trim()
            ? c.department.trim().slice(0, 120)
            : "General Studies",
        language:
          typeof c.language === "string" && c.language.trim()
            ? c.language.trim().slice(0, 20)
            : language,
        ...(typeof c.targetTranslationLanguage === "string" &&
        c.targetTranslationLanguage.trim()
          ? { targetTranslationLanguage: c.targetTranslationLanguage.trim().slice(0, 20) }
          : {}),
        description:
          typeof c.description === "string"
            ? c.description.trim().slice(0, 2000)
            : "",
        lessons,
        quizzes,
      };
    });

  const rawPaths = Array.isArray(obj.learningPaths) ? obj.learningPaths : [];
  const learningPaths: AiBuildPlanLearningPath[] = rawPaths
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
    .map((p, idx) => ({
      title:
        typeof p.title === "string" && p.title.trim()
          ? p.title.trim().slice(0, 200)
          : `Learning Path ${idx + 1}`,
      description:
        typeof p.description === "string" ? p.description.trim().slice(0, 500) : "",
      courseTitles: Array.isArray(p.courseTitles)
        ? p.courseTitles
            .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
            .map((t) => t.trim())
        : [],
    }));

  const notes = Array.isArray(obj.notes)
    ? obj.notes
        .filter((n): n is string => typeof n === "string" && Boolean(n.trim()))
        .map((n) => n.trim().slice(0, 400))
    : undefined;

  const title =
    typeof obj.title === "string" && obj.title.trim()
      ? obj.title.trim().slice(0, 100)
      : targetUniversity?.name ||
        courses[0]?.title ||
        fallbackPrompt.trim().slice(0, 60) ||
        "Draft build";

  const summary =
    typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim().slice(0, 600)
      : `Draft plan with ${courses.length} course${courses.length === 1 ? "" : "s"}.`;

  return {
    title,
    summary,
    language,
    isChildrenUniversity,
    ...(targetUniversity ? { targetUniversity } : {}),
    courses,
    learningPaths,
    ...(notes && notes.length > 0 ? { notes } : {}),
  };
}

export interface PlanLimitCheckResult {
  ok: boolean;
  courseCount: number;
  lessonCount: number;
  quizCount: number;
  errors: string[];
}

export function validatePlanAgainstLimits(
  plan: AiBuildPlan,
  limits: AiBuildLimits,
): PlanLimitCheckResult {
  const courseCount = plan.courses.filter((c) => c.action === "create").length;
  const lessonCount = plan.courses.reduce(
    (sum, c) => sum + c.lessons.length,
    0,
  );
  const quizCount = plan.courses.reduce((sum, c) => sum + c.quizzes.length, 0);

  const errors: string[] = [];
  if (courseCount > limits.maxCoursesPerBuild) {
    errors.push(
      `This plan has ${courseCount} new courses, which exceeds the limit of ${limits.maxCoursesPerBuild} courses per build.`,
    );
  }
  if (lessonCount > limits.maxLessonsPerBuild) {
    errors.push(
      `This plan has ${lessonCount} lessons, which exceeds the limit of ${limits.maxLessonsPerBuild} lessons per build.`,
    );
  }
  if (quizCount > limits.maxQuizzesPerBuild) {
    errors.push(
      `This plan has ${quizCount} quizzes, which exceeds the limit of ${limits.maxQuizzesPerBuild} quizzes per build.`,
    );
  }

  return {
    ok: errors.length === 0,
    courseCount,
    lessonCount,
    quizCount,
    errors,
  };
}

export function estimatePlanStepCount(plan: AiBuildPlan): number {
  let steps = 0;
  if (plan.targetUniversity?.action === "create") steps += 1;
  for (const c of plan.courses) {
    if (c.action === "create") steps += 1;
    if (c.action === "translate") steps += 1;
    steps += c.lessons.length;
    steps += c.quizzes.length;
  }
  steps += plan.learningPaths.length;
  return Math.max(1, steps);
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    if (value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Skip internal fileUrl paths like /api/uploads/...
      if (k === "fileUrl" && typeof v === "string" && v.startsWith("/api/uploads/")) {
        continue;
      }
      collectStrings(v, out);
    }
  }
}

export interface ChildrenSafetyCheckResult {
  ok: boolean;
  reason?: string;
}

/**
 * Enforces children's university content rules on any text payload written by
 * the AI agent: blocks external links, personal-info solicitation, unsafe
 * topics, public discussions, and any configured university blocked words.
 */
export function checkChildrenSafePayload(
  payload: Record<string, unknown> | undefined,
  options: { isChildrenUniversity: boolean; blockedWords?: string[] },
): ChildrenSafetyCheckResult {
  if (!options.isChildrenUniversity || !payload) {
    return { ok: true };
  }

  const texts: string[] = [];
  collectStrings(payload, texts);
  const combined = texts.join("\n");

  if (CHILDREN_UNSAFE_CONTENT_RE.test(combined)) {
    return {
      ok: false,
      reason: "Content violated children's university safety rules.",
    };
  }
  if (CHILDREN_PII_SOLICIT_RE.test(combined)) {
    return {
      ok: false,
      reason:
        "Children's university content cannot ask learners to share personal contact details or addresses.",
    };
  }
  if (containsLink(combined)) {
    return {
      ok: false,
      reason:
        "Children's university drafts cannot include external web links.",
    };
  }
  if (options.blockedWords && options.blockedWords.length > 0) {
    const matched = matchBlockedWord(combined, options.blockedWords);
    if (matched) {
      return {
        ok: false,
        reason: `Content contained a word blocked by this university's word filter.`,
      };
    }
  }

  return { ok: true };
}
