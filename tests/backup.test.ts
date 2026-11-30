import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { saveFile, uploadRoot } from "@/lib/storage";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { createBackup, restoreBackup, validateBackup, type BackupFile } from "@/services/backup";
import { setPackUnits } from "@/services/pack-units";
import { createPurchaseOrder } from "@/services/purchasing";
import { actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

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

/** A small but connected data set: stock, an issued requisition (ledger + documents) and an attachment. */
async function sampleData() {
  const m = await makeMaterial({ onHand: 50 });
  const req = await createRequisition(a.employee, { purpose: "ทดสอบสำรองข้อมูล", submit: true, items: [{ materialId: m.id, requestedQty: 10 }] });
  await approveRequisition(a.manager, req.id);
  await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 10 }] });
  const file = await saveFile(PNG);
  const att = await prisma.attachment.create({
    data: { module: "material", refId: m.id, kind: "image", fileName: "a.png", mimeType: file.mimeType, sizeBytes: file.sizeBytes, storageKey: file.storageKey, sha256: file.sha256, createdById: a.admin.id },
  });
  return { m, req, att };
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

describe("Test 14: backup and restore", () => {
  it("restores exactly what was backed up, keeps the ledger consistent, and clears sessions", async () => {
    const { m, req, att } = await sampleData();
    const backup = await createBackup(a.admin);
    expect(backup.fileName).toMatch(/^backup-\d{8}-\d{6}\.json\.gz$/);
    expect(backup.files).toBe(1);

    // Change things after the backup: more stock movement and a new material.
    const extra = await makeMaterial({ onHand: 7 });
    const req2 = await createRequisition(a.employee, { purpose: "หลังสำรอง", submit: true, items: [{ materialId: m.id, requestedQty: 5 }] });
    await approveRequisition(a.manager, req2.id);
    await issueRequisition(a.warehouse, req2.id, { lines: [{ itemId: req2.items[0].id, qty: 5 }] });
    await prisma.session.create({ data: { id: "s1", userId: a.employee.id, expiresAt: new Date(Date.now() + 3600_000) } });
    expect(await prisma.session.count()).toBe(1);
    rmSync(path.join(uploadRoot(), att.storageKey)); // a lost upload is brought back by the restore
    expect(await onHand(m.id)).toBe("35");

    const report = await validateBackup(a.admin, backup.fileName);
    expect(report).toMatchObject({ ok: true, errors: [] });

    const done = await restoreBackup(a.admin, backup.fileName);
    expect(done.safetyBackup).toMatch(/^pre-restore-/);
    expect(done.filesWritten).toBe(1);

    expect(await onHand(m.id)).toBe("40");
    expect((await ledger(m.id)).map((t) => t.qtyChange.toString())).toEqual(["50", "-10"]);
    expect(await prisma.material.findUnique({ where: { id: extra.id } })).toBeNull();
    expect(await prisma.requisition.findUnique({ where: { id: req2.id } })).toBeNull();
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("ISSUED");
    expect(createHash("sha256").update(readFileSync(path.join(uploadRoot(), att.storageKey))).digest("hex")).toBe(att.sha256);
    expect(await prisma.session.count()).toBe(0);

    // History survives the restore and records it; the audit trail has the restore entry.
    const jobs = await prisma.backupJob.findMany({ orderBy: { startedAt: "asc" } });
    expect(jobs.map((j) => `${j.kind}:${j.status}`)).toEqual(["BACKUP:SUCCEEDED", "BACKUP:SUCCEEDED", "RESTORE:SUCCEEDED"]);
    expect(await prisma.auditLog.count({ where: { action: "RESTORE" } })).toBe(1);
    expect(existsSync(path.join(process.env.BACKUP_DIR!, done.safetyBackup))).toBe(true);

    // The safety backup really holds the pre-restore state: restoring it brings the later changes back.
    await restoreBackup(a.admin, done.safetyBackup);
    expect(await onHand(m.id)).toBe("35");
    expect(await prisma.material.findUnique({ where: { id: extra.id } })).not.toBeNull();
  });

  it("rejects a file whose content was changed (checksum)", async () => {
    await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => void (b.tables.materials.rows[0].name = "แก้ไขแล้ว"), { keepChecksum: true });
    const r = await validateBackup(a.admin, bad);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain("checksum");
  });

  it("restores base units from pre-0024 backups and preserves pack quantities in current backups", async () => {
    const { m, att } = await sampleData();
    const material = await prisma.material.findUniqueOrThrow({ where: { id: m.id }, include: { unit: true } });
    const supplier = await prisma.supplier.findFirstOrThrow();
    const order = (unitName: string) =>
      createPurchaseOrder(a.purchasing, {
        supplierId: supplier.id,
        orderDate: new Date(),
        items: [{ materialId: m.id, description: "Test material", unitName, orderedQty: 2, unitPrice: 100 }],
      });
    const baseOrder = await order(material.unit.name);
    const beforePacks = await createBackup(a.admin);
    const legacy = tamper(beforePacks.fileName, (b) => {
      delete b.tables.material_pack_units;
      delete b.counts.material_pack_units;
      const items = b.tables.purchase_order_items;
      items.columns = items.columns.filter((c) => c.name !== "unit_factor");
      for (const row of items.rows) delete row.unit_factor;
    });

    await setPackUnits(a.admin, m.id, { packs: [{ name: "Test pack", factor: 12 }] });
    const packOrder = await order("Test pack");
    const current = await createBackup(a.admin);
    const incomplete = tamper(current.fileName, (b) => {
      const items = b.tables.purchase_order_items;
      items.columns = items.columns.filter((c) => c.name !== "unit_factor");
      for (const row of items.rows) delete row.unit_factor;
    });
    expect(await validateBackup(a.admin, incomplete)).toMatchObject({ ok: false });

    expect(await validateBackup(a.admin, legacy)).toMatchObject({ ok: true, errors: [] });
    rmSync(path.join(uploadRoot(), att.storageKey));
    await restoreBackup(a.admin, legacy);
    const baseItem = await prisma.purchaseOrderItem.findUniqueOrThrow({ where: { id: baseOrder.items[0].id } });
    expect(baseItem.unitFactor.toString()).toBe("1");
    expect(baseItem.orderedQty.toString()).toBe("2");
    expect(await onHand(m.id)).toBe("40");
    expect((await ledger(m.id)).map((t) => t.qtyChange.toString())).toEqual(["50", "-10"]);
    expect(readFileSync(path.join(uploadRoot(), att.storageKey))).toEqual(PNG);

    await restoreBackup(a.admin, current.fileName);
    const packItem = await prisma.purchaseOrderItem.findUniqueOrThrow({ where: { id: packOrder.items[0].id } });
    expect(packItem.unitFactor.toString()).toBe("12");
    expect(packItem.orderedQty.toString()).toBe("2");
  });

  it("finds broken relationships between rows, including ones that are not database foreign keys", async () => {
    const { m } = await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => {
      b.tables.materials.rows = b.tables.materials.rows.filter((r) => r.id !== m.id); // ledger + requisition items now dangle
      b.tables.requisitions.rows[0].requester_id = "no-such-user"; // logical reference
    });
    const r = await validateBackup(a.admin, bad);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toMatch(/stock_transactions\.material_id อ้างถึง materials/);
    expect(r.errors.join("\n")).toMatch(/requisition_items\.material_id อ้างถึง materials/);
    expect(r.errors.join("\n")).toMatch(/requisitions\.requester_id อ้างถึง users/);

    // Restoring it is refused and nothing changes.
    await expect(restoreBackup(a.admin, bad)).rejects.toMatchObject({ code: "BACKUP_INVALID" });
    expect(await onHand(m.id)).toBe("40");
  });

  it("finds a stock balance that does not match its ledger", async () => {
    const { m } = await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => void (b.tables.materials.rows.find((r) => r.id === m.id)!.quantity_on_hand = 999));
    const r = await validateBackup(a.admin, bad);
    expect(r.errors.join("\n")).toContain("ยอดคงเหลือวัสดุ 1 รายการไม่ตรง");
  });

  it("refuses a backup that would leave nobody able to manage the system", async () => {
    await sampleData();
    const { fileName } = await createBackup(a.admin);
    const bad = tamper(fileName, (b) => b.tables.users.rows.forEach((u) => (u.is_active = false)));
    const r = await validateBackup(a.admin, bad);
    expect(r.errors.join("\n")).toContain("ไม่มีผู้ใช้ที่ใช้งานได้");
  });

  it("a restore that fails part-way leaves the current data untouched", async () => {
    const { m } = await sampleData();
    const { fileName } = await createBackup(a.admin);
    // Passes the file checks but the database rejects it (unknown enum value) in the middle of the copy.
    const bad = tamper(fileName, (b) => void (b.tables.requisitions.rows[0].status = "NOT_A_STATUS"));
    expect((await validateBackup(a.admin, bad)).ok).toBe(true);
    const extra = await makeMaterial({ onHand: 3 });

    await expect(restoreBackup(a.admin, bad)).rejects.toMatchObject({ code: "RESTORE_FAILED" });
    expect(await onHand(m.id)).toBe("40");
    expect(await prisma.material.findUnique({ where: { id: extra.id } })).not.toBeNull();
    expect((await prisma.backupJob.findFirstOrThrow({ where: { kind: "RESTORE" } })).status).toBe("FAILED");
  });

  it("only users with the backup permission can back up, read or restore", async () => {
    await expect(createBackup(a.manager)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { fileName } = await createBackup(a.admin);
    await expect(validateBackup(a.warehouse, fileName)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(restoreBackup(a.employee, fileName)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(validateBackup(a.admin, "../../etc/passwd.json.gz")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
