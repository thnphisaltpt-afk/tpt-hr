import "dotenv/config";
import path from "node:path";
import { prisma } from "../src/lib/db";
import { backupDir, createBackup, SYSTEM_ACTOR } from "../src/services/backup";

/**
 * Server-side backup for Windows Task Scheduler / cron (SRS 17.4: real backups run on the server,
 * not only from the web page). Writes backups/backup-YYYYMMDD-HHMMSS.json.gz and keeps the newest BACKUP_KEEP (30).
 * Copy the backups folder off this machine regularly.
 */
createBackup(SYSTEM_ACTOR, { skipPermission: true })
  .then((r) => console.log(`backup: ${path.join(backupDir(), r.fileName)} (${Math.round(r.sizeBytes / 1024)} KB, ${r.files} files${r.missingFiles.length ? `, ${r.missingFiles.length} attachment files missing` : ""})`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
