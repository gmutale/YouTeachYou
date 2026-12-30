import fs from "node:fs";
import path from "node:path";
import { migrateBrandingGracePeriodCore } from "./migrations-core.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dirFlagIdx = args.indexOf("--data-dir");
const dataDir =
  (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) ||
  process.env.YTY_DATA_DIR ||
  path.join(process.cwd(), "data");

const daysFlagIdx = args.indexOf("--grace-days");
const graceDaysArg =
  daysFlagIdx !== -1 && args[daysFlagIdx + 1]
    ? Number.parseInt(args[daysFlagIdx + 1], 10)
    : undefined;

const dbPath = path.join(dataDir, "db.json");

if (!fs.existsSync(dbPath)) {
  console.error(`Database file not found at ${dbPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(dbPath, "utf8");
const db = JSON.parse(raw);
const result = migrateBrandingGracePeriodCore(db, {
  ...(Number.isFinite(graceDaysArg) && graceDaysArg >= 1
    ? { graceDays: graceDaysArg }
    : {}),
});

console.log(
  `Mode: ${apply ? "APPLY" : "DRY-RUN"} (pass --apply to write changes)`,
);
console.log(`Database: ${dbPath}`);
console.log(`Grace period length: ${result.graceDays} days (until ${result.graceExpiresAt})`);
console.log(`Universities to receive grace period: ${result.migratedUniversities}`);
console.log(`  Already covered free (admin / NGO): ${result.byCategory.alreadyCoveredFree}`);
console.log(`  Already have a Branding Pass record: ${result.byCategory.alreadyHasPass}`);
console.log(`  Unbranded universities (skipped): ${result.byCategory.unbranded}`);

if (result.universityIds.length > 0) {
  console.log("University IDs:", result.universityIds.join(", "));
}

if (apply && result.changed) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${dbPath}.bak-${stamp}`;
  fs.copyFileSync(dbPath, backupPath);
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmpPath, dbPath);
  console.log(`Backup written to ${backupPath}`);
  console.log(`Updated ${dbPath}`);
} else if (!apply && result.changed) {
  console.log("No changes written. Re-run with --apply to migrate.");
} else {
  console.log("Database is already up to date. No changes needed.");
}
