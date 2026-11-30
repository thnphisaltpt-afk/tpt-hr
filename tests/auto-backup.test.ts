import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  backupHealth,
  createBackup,
  OVERDUE_HOURS,
  SYSTEM_ACTOR,
  updateBackupSettings,
} from "@/services/backup";
import { syncNotifications } from "@/services/notification";
import { actors, resetDb } from "./helpers";

const tmp = mkdtempSync(path.join(os.tmpdir(), "em-autobackup-"));
process.env.BACKUP_DIR = path.join(tmp, "backups");
process.env.UPLOAD_DIR = path.join(tmp, "uploads");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("automatic backup", () => {
  it("copies each backup to the second folder and records where", async () => {
    const copy = path.join(tmp, "offsite");
    await updateBackupSettings(a.admin, { backupCopyDir: copy });
    const r = await createBackup(SYSTEM_ACTOR, { skipPermission: true });
    expect(existsSync(path.join(copy, r.fileName))).toBe(true);
    const h = await backupHealth();
    expect(h.lastOk?.copiedTo).toBe(copy);
    expect(h.lastAuto?.status).toBe("SUCCEEDED");
    expect(h.overdue).toBe(false);
    expect(
      readdirSync(copy).filter((n) => n.startsWith(".equipmanage-write-test")),
    ).toHaveLength(0);
  });

  it("refuses a relative folder or the backups folder itself", async () => {
    await expect(
      updateBackupSettings(a.admin, { backupCopyDir: "backup-copy" }),
    ).rejects.toThrow(/ตำแหน่งโฟลเดอร์เต็ม/);
    await expect(
      updateBackupSettings(a.admin, {
        backupCopyDir: path.join(tmp, "backups", "inner"),
      }),
    ).rejects.toThrow(/นอกโฟลเดอร์ backups/);
  });

  it("only backup managers may change the setting", async () => {
    await expect(
      updateBackupSettings(a.employee, { backupCopyDir: "" }),
    ).rejects.toThrow();
  });

  it("alerts backup managers when no backup has succeeded within the limit", async () => {
    await createBackup(a.admin);
    expect((await backupHealth()).overdue).toBe(false);
    const later = new Date(Date.now() + (OVERDUE_HOURS + 1) * 3_600_000);
    expect((await backupHealth(later)).overdue).toBe(true);
    await syncNotifications({ force: true, now: later });
    const alerts = await prisma.notification.findMany({
      where: { type: "BACKUP_OVERDUE", resolvedAt: null },
    });
    expect(alerts.map((n) => n.recipientId)).toContain(a.admin.id);
    expect(alerts.map((n) => n.recipientId)).not.toContain(a.employee.id);
  });
});
