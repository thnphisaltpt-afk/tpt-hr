import "dotenv/config";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../src/lib/db";
import { backupDir, restoreBackup, SYSTEM_ACTOR, validateBackupFile } from "../src/services/backup";

/**
 * Disaster recovery from the command line — works on a fresh, empty database (run `npm run db:setup` first).
 *   npm run restore -- <file.json.gz>          validate only
 *   npm run restore -- <file.json.gz> --yes    validate, back up current data, then replace it
 * A file outside the backups folder is copied in first.
 */
async function main() {
  const [arg, flag] = process.argv.slice(2);
  if (!arg) throw new Error("usage: npm run restore -- <file.json.gz> [--yes]");
  let fileName = path.basename(arg);
  if (path.resolve(arg) !== path.join(backupDir(), fileName)) {
    await mkdir(backupDir(), { recursive: true });
    fileName = `uploaded-${Date.now()}-${fileName}`;
    await copyFile(arg, path.join(backupDir(), fileName));
  }
  const r = await validateBackupFile(fileName);
  console.log(`${r.ok ? "OK" : "INVALID"}: ${fileName} (created ${r.createdAt ?? "?"} by ${r.createdBy ?? "?"})`);
  for (const e of r.errors) console.log("  error:   " + e);
  for (const w of r.warnings) console.log("  warning: " + w);
  if (!r.ok) return void (process.exitCode = 1);
  if (flag !== "--yes") return console.log("Validation only. Re-run with --yes to replace ALL current data with this backup.");
  const done = await restoreBackup(SYSTEM_ACTOR, fileName, { skipPermission: true });
  console.log(`restored. previous data saved as ${done.safetyBackup}; ${done.filesWritten} files written. All users must sign in again.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
