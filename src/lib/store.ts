import fs from "node:fs";
import path from "node:path";
import { INITIAL_DB } from "./seed.ts";
import { purgeExpiredDeletedRecords } from "./retention.ts";
import type { Database, GoalMilestone, UserPreferences } from "./types.ts";

const DATA_DIR = process.env.YTY_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "db.json");

export function getDataDir(): string {
  return process.env.YTY_DATA_DIR || DATA_DIR;
}

function cloneInitial(): Database {
  // In production, never seed demo universities, authors, lectures, or goals.
  if (process.env.NODE_ENV === "production" && process.env.YTY_SEED_DEMO !== "1") {
    return {
      universities: [],
      streams: [],
      authors: [],
      goals: [],
      preferences: {},
      accounts: {},
      students: {},
      submissions: [],
      quizzes: [],
      quizAttempts: [],
      certificates: [],
      discussionPosts: [],
      studyCircles: [],
      studyCirclePosts: [],
      teachBacks: [],
      teachBackComments: [],
      courseReviews: [],
      portfolios: {},
      uploads: {},
      emailUpgrades: {},
      emailSignInCodes: {},
      apiTokens: [],
      apiAuditLogs: [],
      apiIdempotency: {},
      aiBuilds: [],
      aiUsageLogs: [],
      ttsAudioCache: {},
      ttsUsageLogs: [],
      creditLedger: [],
      monetaryTransactions: [],
      creditFxRates: {},
      creditSwapOffers: [],
      creditSwapRequests: [],
      passPaymentRequests: [],
      passPayments: [],
      processedPaymentEvents: [],
      deletedRecords: [],
      courseWithdrawals: [],
      systemSettings: {
        platformSharePercent: 20,
        minAdminScoresForContentRequest: 1,
        paymentGateways: {
          stripeEnabled: true,
          flutterwaveEnabled: true,
        },
      },
      contentCreationRequests: [],
      stripeConnectPayments: [],
      processedStripeEventIds: [],
    };
  }
  return JSON.parse(JSON.stringify(INITIAL_DB)) as Database;
}

export function readDb(): Database {
  if (!fs.existsSync(DB_PATH)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const initial = cloneInitial();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, "utf8");
  const parsed = JSON.parse(raw) as Database;
  parsed.accounts ??= {};
  parsed.students ??= {};
  parsed.submissions ??= [];
  parsed.quizzes ??= [];
  parsed.quizAttempts ??= [];
  parsed.certificates ??= [];
  parsed.discussionPosts ??= [];
  parsed.studyCircles ??= [];
  parsed.studyCirclePosts ??= [];
  parsed.teachBacks ??= [];
  parsed.teachBackComments ??= [];
  parsed.courseReviews ??= [];
  parsed.portfolios ??= {};
  parsed.uploads ??= {};
  parsed.emailUpgrades ??= {};
  parsed.emailSignInCodes ??= {};
  parsed.apiTokens ??= [];
  parsed.apiAuditLogs ??= [];
  parsed.apiIdempotency ??= {};
  parsed.aiBuilds ??= [];
  parsed.aiUsageLogs ??= [];
  parsed.ttsAudioCache ??= {};
  parsed.ttsUsageLogs ??= [];
  parsed.creditLedger ??= [];
  parsed.monetaryTransactions ??= [];
  parsed.creditFxRates ??= {};
  parsed.creditSwapOffers ??= [];
  parsed.creditSwapRequests ??= [];
  parsed.passPaymentRequests ??= [];
  parsed.passPayments ??= [];
  parsed.processedPaymentEvents ??= [];
  parsed.deletedRecords ??= [];
  parsed.courseWithdrawals ??= [];
  parsed.systemSettings ??= {
    platformSharePercent: 20,
    minAdminScoresForContentRequest: 1,
    paymentGateways: {
      stripeEnabled: true,
      flutterwaveEnabled: true,
    },
  };
  parsed.systemSettings.minAdminScoresForContentRequest ??= 1;
  parsed.systemSettings.paymentGateways ??= {
    stripeEnabled: true,
    flutterwaveEnabled: true,
  };
  parsed.contentCreationRequests ??= [];
  parsed.stripeConnectPayments ??= [];
  parsed.processedStripeEventIds ??= [];
  if (purgeExpiredDeletedRecords(parsed) > 0) {
    writeDb(parsed);
  }
  return parsed;
}

export function writeDb(db: Database): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmpPath, DB_PATH);
}

export function getOrCreatePreferences(
  db: Database,
  email: string,
): UserPreferences {
  if (!email) return { email, trackedTopics: [], trackedAuthorIds: [] };
  if (!db.preferences[email]) {
    const hasSeedAuthor = db.authors.some((a) => a.id === "auth-elena");
    db.preferences[email] = {
      email,
      trackedTopics: hasSeedAuthor
        ? ["Distributed Systems", "Music Theory"]
        : [],
      trackedAuthorIds: hasSeedAuthor ? ["auth-elena"] : [],
      activeUniversityId: db.universities.find((u) => u.ownerEmail === email)
        ?.id,
    };
    writeDb(db);
  }
  return db.preferences[email];
}

export function generateScaffoldedMilestones(
  title: string,
  discipline: string,
  scaffoldingLevel: number,
): GoalMilestone[] {
  const id = () => `m-${Math.random().toString(36).slice(2, 9)}`;

  if (scaffoldingLevel <= 15) {
    // Total control: minimal blank-canvas anchor
    return [
      {
        id: id(),
        title: `Define your own first milestone for "${title}"`,
        completed: false,
      },
    ];
  }

  if (scaffoldingLevel <= 55) {
    // Balanced / Guided Studio
    return [
      {
        id: id(),
        title: `Map core concepts in ${discipline}`,
        guidance:
          "Optional prompt: list 3 primary sources or lectures you want to anchor this goal.",
        completed: false,
      },
      {
        id: id(),
        title: `Build or synthesize an original artifact`,
        guidance:
          "Create a working prototype, essay, or annotated lecture note.",
        completed: false,
      },
      {
        id: id(),
        title: `Self-critique & decide next direction`,
        completed: false,
      },
    ];
  }

  // 56–100%: High to 100% Scaffolding
  return [
    {
      id: id(),
      title: `Step 1 · Orientation & Prerequisite Check (${discipline})`,
      guidance:
        "Start with 1 introductory lecture stream and write a 5-sentence summary of key terms.",
      completed: false,
    },
    {
      id: id(),
      title: `Step 2 · Guided Core Practice`,
      guidance:
        "Follow a 45-minute focused study block: 20m lecture, 15m hands-on drill, 10m recall.",
      completed: false,
    },
    {
      id: id(),
      title: `Step 3 · Structured Checkpoint & Peer/Self Review`,
      guidance:
        "Test your understanding against 3 concrete questions before advancing.",
      completed: false,
    },
    {
      id: id(),
      title: `Step 4 · Capstone Synthesis for "${title}"`,
      guidance:
        "Package your notes, code, or performance into a reusable module in your University.",
      completed: false,
    },
  ];
}
