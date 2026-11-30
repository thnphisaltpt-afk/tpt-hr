import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { saveFile, uploadRoot } from "@/lib/storage";
import { createBackup, restoreBackup, validateBackup, type BackupFile } from "@/services/backup";
import { actors, makeEmployee, resetDb } from "./helpers";

const tmp = mkdtempSync(path.join(os.tmpdir(), "em-backup-"));
process.env.BACKUP_DIR = path.join(tmp, "backups");
process.env.UPLOAD_DIR = path.join(tmp, "uploads");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const logCount = (employeeId: string) => prisma.timeLog.count({ where: { employeeId } });

/** A small but connected data set: an employee with time logs and a leave record, and their photo. */
async function sampleData() {
  const e = await makeEmployee();
  await prisma.timeLog.createMany({
    data: [
      { employeeId: e.id, workDate: day("2026-11-02"), kind: "IN", time: "07:55", method: "QR", status: "ปกติ" },
      { employeeId: e.id, workDate: day("2026-11-02"), kind: "OUT", time: "17:01", method: "QR", status: "ปกติ" },
    ],
  });
  const leave = await prisma.leaveRecord.create({ data: { employeeId: e.id, type: "ลาป่วย", fromDate: day("2026-11-03"), toDate: day("2026-11-03"), days: 1, requestedById: a.employee.id } });
  const file = await saveFile(PNG);
  const att = await prisma.attachment.create({
    data: { module: "employee", refId: e.id, kind: "photo", fileName: "a.png", mimeType: file.mimeType, sizeBytes: file.sizeBytes, storageKey: file.storageKey, sha256: file.sha256, createdById: a.admin.id },
  });
  await prisma.employee.update({ where: { id: e.id }, data: { photoId: att.id } });
  return { e, leave, att };
}

/** Rewrite a backup file through `edit`, recomputing the checksum so only the content checks can catch it. */
function tamper(fileName: string, edit: (b: BackupFile) => void, opts: { keepChecksum?: boolean } = {}) {
  const dir = process.env.BACKUP_DIR!;
  const b = JSON.parse(gunzipSync(readFileSync(path.join(dir, fileName))).toString("utf8")) as BackupFile;
  edit(b);
  if (!opts.keepChecksum) b.checksum = createHash("sha256").update(JSON.stringify(b.tables)).update(JSON.stringify(b.files)).digest("hex");
  const out = `uploaded-test-${Math.random().toString(36).slice(2, 8)}.json.gz`;
  writeFileSync(path.join(dir, out), gzipSync(Buffer.from(JSON.stringify(b))));
  return out;
}

describe("backup and restore", () => {
  it("restores exactly what was backed up and clears sessions", async () => {
    const { e, att } = await sampleData();
    const backup = await createBackup(a.admin);
    expect(backup.fileName).toMatch(/^backup-\d{8}-\d{6}\.json\.gz$/);
    expect(backup.files).toBe(1);

    // Change things after the backup: another clock-in and a new employee.
    const extra = await makeEmployee();
    await prisma.timeLog.create({ data: { employeeId: e.id, workDate: day("2026-11-04"), kind: "IN", time: "08:20", method: "GPS", status: "มาสาย" } });
    await prisma.session.create({ data: { id: "s1", userId: a.employee.id, expiresAt: new Date(Date.now() + 3600_000) } });
    rmSync(path.join(uploadRoot(), att.storageKey)); // a lost upload is brought back by the restore
    expect(await logCount(e.id)).toBe(3);

    const report = await validateBackup(a.admin, backup.fileName);
    expect(report).toMatchObject({ ok: true, errors: [] });

    const done = await restoreBackup(a.admin, backup.fileName);
    expect(done.safetyBackup).toMatch(/^pre-restore-/);
    expect(done.filesWritten).toBe(1);

    expect(await logCount(e.id)).toBe(2);
    expect(await prisma.employee.findUnique({ where: { id: extra.id } })).toBeNull();
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: e.id } })).photoId).toBe(att.id);
    expect(createHash("sha256").update(readFileSync(path.join(uploadRoot(), att.storageKey))).digest("hex")).toBe(att.sha256);
    expect(await prisma.session.count()).toBe(0);

    const jobs = await prisma.backupJob.findMany({ orderBy: { startedAt: "asc" } });
    expect(jobs.map((j) => `${j.kind}:${j.status}`)).toEqual(["BACKUP:SUCCEEDED", "BACKUP:SUCCEEDED", "RESTORE:SUCCEEDED"]);
    expect(await prisma.auditLog.count({ where: { action: "RESTORE" } })).toBe(1);
    expect(existsSync(path.join(process.env.BACKUP_DIR!, done.safetyBackup))).toBe(true);

    // The safety backup really holds the pre-restore state: restoring it brings the later changes back.
    await restoreBackup(a.admin, done.safetyBackup);
    expect(await logCount(e.id)).toBe(3);
    expect(await prisma.employee.findUnique({ where: { id: extra.id } })).not.toBeNull();
  });

  it("rejects a file whose content was changed (checksum)", async () => {
    await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => void (b.tables.employees.rows[0].full_name = "แก้ไขแล้ว"), { keepChecksum: true });
    const r = await validateBackup(a.admin, bad);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain("checksum");
  });

  it("finds broken relationships between rows, including ones that are not database foreign keys", async () => {
    const { e } = await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => {
      b.tables.employees.rows = b.tables.employees.rows.filter((r) => r.id !== e.id); // time logs + leave now dangle
      b.tables.leave_records.rows[0].requested_by_id = "no-such-user"; // logical reference
    });
    const r = await validateBackup(a.admin, bad);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/time_logs\.employee_id อ้างถึง employees/);
    expect(r.errors.join("\n")).toMatch(/leave_records\.requested_by_id อ้างถึง users/);

    await expect(restoreBackup(a.admin, bad)).rejects.toMatchObject({ code: "BACKUP_INVALID" });
    expect(await logCount(e.id)).toBe(2);
  });

  it("refuses a backup that would leave nobody able to manage the system", async () => {
    await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => b.tables.users.rows.forEach((u) => (u.is_active = false)));
    const r = await validateBackup(a.admin, bad);
    expect(r.errors.join("\n")).toContain("ไม่มีผู้ใช้ที่ใช้งานได้");
  });

  it("a restore that fails part-way leaves the current data untouched", async () => {
    const { e } = await sampleData();
    const { fileName } = await createBackup(a.admin);
    // Passes the file checks but the database rejects it (unknown enum value) in the middle of the copy.
    const bad = tamper(fileName, (b) => void (b.tables.time_logs.rows[0].kind = "NOT_A_KIND"));
    expect((await validateBackup(a.admin, bad)).ok).toBe(true);
    const extra = await makeEmployee();

    await expect(restoreBackup(a.admin, bad)).rejects.toMatchObject({ code: "RESTORE_FAILED" });
    expect(await logCount(e.id)).toBe(2);
    expect(await prisma.employee.findUnique({ where: { id: extra.id } })).not.toBeNull();
    expect((await prisma.backupJob.findFirstOrThrow({ where: { kind: "RESTORE" } })).status).toBe("FAILED");
  });

  it("only users with the backup permission can back up, read or restore", async () => {
    await expect(createBackup(a.hr)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { fileName } = await createBackup(a.admin);
    await expect(validateBackup(a.supervisor, fileName)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restoreBackup(a.employee, fileName)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(validateBackup(a.admin, "../../etc/passwd.json.gz")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
