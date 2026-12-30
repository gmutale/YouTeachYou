import fs from "node:fs";
import path from "node:path";
import { migratePassesCore } from "./migrations-core.mjs";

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
const result = migratePassesCore(db);

console.log(
  `Mode: ${apply ? "APPLY" : "DRY-RUN"} (pass --apply to write changes)`,
);
console.log(`Database: ${dbPath}`);
console.log(`Accounts to migrate: ${result.migratedAccounts}`);
console.log(`  Site admins (all 4 passes): ${result.byCategory.admins}`);
console.log(`  Not-for-profit holders (all 4 passes): ${result.byCategory.ngo}`);
console.log(
  `  Publisher Pass holders (publishing + voice + certificates): ${result.byCategory.publisherHolders}`,
);
console.log(
  `  Builder Pass holders (builder + full plan expiry): ${result.byCategory.builderHolders}`,
);
console.log(`Credit swap offers migrated: ${result.migratedSwapOffers}`);
console.log(`Credit swap requests migrated: ${result.migratedSwapRequests}`);

if (result.accountEmails.length > 0) {
  console.log("Accounts:", result.accountEmails.join(", "));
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
