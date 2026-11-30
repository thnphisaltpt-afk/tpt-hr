import "dotenv/config";
import { writeAudit } from "../src/lib/audit";
import { prisma } from "../src/lib/db";
import { checkCopyDir, SYSTEM_ACTOR } from "../src/services/backup";

/**
 * Set (or clear with no argument) the folder every backup is copied to, from the server itself — the same check
 * as the backup page (absolute, outside backups, writable). Usage: npx tsx scripts/set-backup-copy.ts "D:\EquipManage-Backup"
 */
async function main() {
  const arg = process.argv[2]?.trim();
  const dir = arg ? await checkCopyDir(arg) : null;
  await prisma.$transaction(async (tx) => {
    const before = await tx.companySetting.findUnique({ where: { id: 1 }, select: { backupCopyDir: true } });
    await tx.companySetting.update({ where: { id: 1 }, data: { backupCopyDir: dir } });
    await writeAudit(tx, SYSTEM_ACTOR, { action: "UPDATE", module: "backup", refId: "settings", refDocNo: "ตั้งค่าสำรองอัตโนมัติ", oldValue: before ?? undefined, newValue: { backupCopyDir: dir } });
  });
  console.log(`backup copy folder: ${dir ?? "(none)"}`);
}
main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
