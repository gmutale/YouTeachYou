import fs from "node:fs";
import path from "node:path";
import { removeDemoContentCore as removeDemoContent } from "./migrations-core.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dirFlagIdx = args.indexOf("--data-dir");
const dataDir =
  (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) ||
  process.env.YTY_DATA_DIR ||
  path.join(process.cwd(), "data");

const dbPath = path.join(dataDir, "db.json");

if (!fs.existsSync(dbPath)) {
  console.error(`Database file not found at ${dbPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(dbPath, "utf8");
const db = JSON.parse(raw);
const result = removeDemoContent(db);

const totalRemoved =
  result.removedUniversities +
  result.removedAuthors +
  result.removedStreams +
  result.removedGoals +
  result.removedDemoAccounts +
  result.removedDemoPreferences;

console.log(
  `Mode: ${apply ? "APPLY" : "DRY-RUN"} (pass --apply to write changes)`,
);
console.log(`Database: ${dbPath}`);
console.log("Demo records to remove:");
console.log(`  universities: ${result.removedUniversities}`);
console.log(`  authors: ${result.removedAuthors}`);
console.log(`  lectures: ${result.removedStreams}`);
console.log(`  goals: ${result.removedGoals}`);
console.log(`  demo accounts: ${result.removedDemoAccounts}`);
console.log(`  demo preferences: ${result.removedDemoPreferences}`);
console.log("Real records kept untouched:");
console.log(`  universities: ${result.kept.universities}`);
console.log(`  authors: ${result.kept.authors}`);
console.log(`  lectures: ${result.kept.streams}`);
console.log(`  goals: ${result.kept.goals}`);
console.log(`  accounts: ${result.kept.accounts}`);

if (apply && totalRemoved > 0) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${dbPath}.bak-${stamp}`;
  fs.copyFileSync(dbPath, backupPath);
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmpPath, dbPath);
  console.log(`Backup written to ${backupPath}`);
  console.log(`Updated ${dbPath}`);
} else if (!apply && totalRemoved > 0) {
  console.log("No changes written. Re-run with --apply to remove demo data.");
} else {
  console.log("Database is already clean of seeded demo content.");
}
