import fs from "node:fs";
import path from "node:path";
import { migrateLegacyUploadsCore as migrateLegacyUploads } from "./migrations-core.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dirFlagIdx = args.indexOf("--data-dir");
const dataDir =
  (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) ||
  process.env.YTY_DATA_DIR ||
  path.join(process.cwd(), "data");

const dbPath = path.join(dataDir, "db.json");
const uploadDir = path.join(dataDir, "uploads");

if (!fs.existsSync(dbPath)) {
  console.error(`Database file not found at ${dbPath}`);
  process.exit(1);
}

const raw = fs.readFileSync(dbPath, "utf8");
const db = JSON.parse(raw);
const result = migrateLegacyUploads(db, uploadDir);

console.log(
  `Mode: ${apply ? "APPLY" : "DRY-RUN"} (pass --apply to write changes)`,
);
console.log(`Database: ${dbPath}`);
console.log(`Missing upload records found: ${result.added}`);
console.log(`  course: ${result.byScope.course}`);
console.log(`  logo: ${result.byScope.logo}`);
console.log(`  submission: ${result.byScope.submission}`);
console.log(`  ngo: ${result.byScope.ngo}`);

if (result.filenames.length > 0) {
  console.log("Files:", result.filenames.join(", "));
}

if (apply && result.added > 0) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${dbPath}.bak-${stamp}`;
  fs.copyFileSync(dbPath, backupPath);
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmpPath, dbPath);
  console.log(`Backup written to ${backupPath}`);
  console.log(`Updated ${dbPath}`);
} else if (!apply && result.added > 0) {
  console.log("No changes written. Re-run with --apply to migrate.");
}
