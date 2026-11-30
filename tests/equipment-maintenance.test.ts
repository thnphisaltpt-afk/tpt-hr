import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { tzParts } from "@/lib/time";
import { detectFileType } from "@/lib/storage";
import { changeEquipmentStatus, createEquipment, deleteEquipment, getEquipmentDetail, listEquipment, updateEquipment } from "@/services/equipment";
import {
  addMaintenanceCost,
  createMaintenanceOrder,
  removeMaintenanceCost,
  transitionMaintenance,
  updateMaintenanceOrder,
} from "@/services/maintenance";
import { monthlyExpenseSummary } from "@/services/expense";
import { actor, actors, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
let assetOfficer: Awaited<ReturnType<typeof actor>>;
let tech: Awaited<ReturnType<typeof actor>>;
let categoryId: string;

beforeEach(async () => {
  await resetDb();
  a = await actors();
  assetOfficer = await actor("asset");
  tech = await actor("tech");
  categoryId = (await prisma.equipmentCategory.findFirstOrThrow()).id;
});

const newEquipment = (over: Record<string, unknown> = {}) =>
  createEquipment(assetOfficer, { name: "สว่านไฟฟ้า", categoryId, registeredAt: "2026-03-15", ...over });

const status = async (id: string) => (await prisma.equipment.findUniqueOrThrow({ where: { id } })).status;
const statusOf = async (id: string) => (await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).status;

describe("Test 1: equipment register", () => {
  it("adds with auto code, edits with a diff in the audit log, finds by filters, and opens the detail", async () => {
    const eq = await newEquipment({ brand: "Bosch", serialNumber: "SN-001" });
    expect(eq.code).toMatch(/^EQ-\d{4}-0001$/);
    expect(eq.status).toBe("AVAILABLE");

    await updateEquipment(assetOfficer, eq.id, { name: "สว่านไฟฟ้า 18V", categoryId, registeredAt: "2026-03-15", brand: "Bosch", serialNumber: "SN-001" });
    const detail = (await getEquipmentDetail(eq.id))!;
    expect(detail.name).toBe("สว่านไฟฟ้า 18V");
    const upd = detail.audit.find((l) => l.action === "UPDATE")!;
    expect(upd.oldValue).toEqual({ name: "สว่านไฟฟ้า" });
    expect(upd.newValue).toEqual({ name: "สว่านไฟฟ้า 18V" });
    expect(detail.statusHistory.map((h) => h.toStatus)).toEqual(["AVAILABLE"]);

    await newEquipment({ name: "เครื่องวัดแรงดัน", registeredAt: "2026-05-02" });
    const byName = await listEquipment(new URLSearchParams({ q: "18V" }));
    expect(byName.items.map((i) => i.id)).toEqual([eq.id]);
    const byMonth = await listEquipment(new URLSearchParams({ year: "2026", month: "5" }));
    expect(byMonth.items.map((i) => i.name)).toEqual(["เครื่องวัดแรงดัน"]);
    const byRange = await listEquipment(new URLSearchParams({ from: "2026-03-01", to: "2026-03-31" }));
    expect(byRange.total).toBe(1);
    const bySerial = await listEquipment(new URLSearchParams({ q: "sn-001" }));
    expect(bySerial.total).toBe(1);
  });

  it("rejects the same code and name", async () => {
    await newEquipment({ code: "EQ-X-1" });
    await expect(newEquipment({ code: "EQ-X-1" })).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows shared codes across sizes and keeps records independent", async () => {
    const small = await newEquipment({ code: "HOIST-1", name: "รอก 1.5 ตัน" });
    const large = await newEquipment({ code: "HOIST-1", name: "รอก 5 ตัน" });
    expect(small.id).not.toBe(large.id);
    expect((await listEquipment(new URLSearchParams({ q: "HOIST-1" }))).total).toBe(2);
    await updateEquipment(assetOfficer, small.id, { code: small.code, name: small.name, categoryId, registeredAt: "2026-03-15" });
    await expect(updateEquipment(assetOfficer, large.id, { code: small.code, name: small.name, categoryId, registeredAt: "2026-03-15" })).rejects.toMatchObject({ code: "P2002" });
    await changeEquipmentStatus(assetOfficer, small.id, { status: "UNAVAILABLE", note: "ตรวจสอบ" });
    expect(await status(large.id)).toBe("AVAILABLE");
    expect((await getEquipmentDetail(large.id))!.name).toBe("รอก 5 ตัน");
  });

  it("only users with equipment:write can add", async () => {
    await expect(createEquipment(a.employee, { name: "x", categoryId, registeredAt: "2026-01-01" })).rejects.toMatchObject({ status: 403 });
  });

  it("delete removes a never-used record but retires one with history (SRS 4.6)", async () => {
    const unused = await newEquipment();
    expect(await deleteEquipment(assetOfficer, unused.id, "บันทึกผิด")).toEqual({ deleted: true, retired: false });
    expect(await prisma.equipment.findUnique({ where: { id: unused.id } })).toBeNull();

    const used = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: used.id, repairType: "ไฟฟ้า", symptom: "ไม่ติด", blocksUsage: false });
    await transitionMaintenance(tech, rep.id, { to: "CANCELLED", note: "แจ้งผิด" });
    expect(await deleteEquipment(assetOfficer, used.id, "ชำรุดถาวร")).toEqual({ deleted: false, retired: true });
    expect(await status(used.id)).toBe("RETIRED");
    expect(await prisma.maintenanceOrder.count({ where: { equipmentId: used.id } })).toBe(1); // history kept
    expect((await listEquipment(new URLSearchParams())).items.find((i) => i.id === used.id)).toBeUndefined();
    expect((await listEquipment(new URLSearchParams({ status: "RETIRED" }))).total).toBe(1);
  });
});

describe("Test 2: maintenance and equipment status", () => {
  it("reporting a repair takes equipment out of service; closing restores it per inspection", async () => {
    const eq = await newEquipment({ initialStatus: "IN_USE" });
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "เครื่องกล", symptom: "มอเตอร์มีเสียงดัง", urgency: "HIGH" });
    expect(rep.docNo).toMatch(/^REP-\d{4}-\d{4}$/);
    expect(await status(eq.id)).toBe("UNDER_REPAIR");

    // Cannot be shown as available while the repair is open (SRS 4.7).
    await expect(changeEquipmentStatus(assetOfficer, eq.id, { status: "AVAILABLE", note: "ลองดู" })).rejects.toMatchObject({ code: "OPEN_REPAIR" });

    await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
    const started = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: rep.id } });
    expect(started.startedAt).not.toBeNull();
    expect(started.technicianId).toBe(tech.id);

    await expect(transitionMaintenance(tech, rep.id, { to: "COMPLETED" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" }); // detail required
    await updateMaintenanceOrder(tech, rep.id, { repairDetail: "เปลี่ยนลูกปืน" });
    await transitionMaintenance(tech, rep.id, { to: "COMPLETED", equipmentStatusAfter: "IN_USE" });
    expect(await status(eq.id)).toBe("IN_USE");

    const history = await prisma.statusHistory.findMany({ where: { module: "maintenance", refId: rep.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["NEW", "IN_PROGRESS", "COMPLETED"]);
    expect(history.every((h) => h.actorId)).toBe(true);
  });

  it("with two open repairs, equipment stays under repair until the last one closes", async () => {
    const eq = await newEquipment();
    const r1 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "ไฟฟ้า", symptom: "สายขาด" });
    const r2 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "เครื่องกล", symptom: "หัวจับหลวม" });
    for (const r of [r1, r2]) {
      await transitionMaintenance(tech, r.id, { to: "IN_PROGRESS" });
      await updateMaintenanceOrder(tech, r.id, { repairDetail: "ซ่อมแล้ว" });
    }
    const first = await transitionMaintenance(tech, r1.id, { to: "COMPLETED" });
    expect(first.equipmentNote).toMatch(/ยังมีงานซ่อมเปิดค้างอีก 1 รายการ/);
    expect(await status(eq.id)).toBe("UNDER_REPAIR");
    await transitionMaintenance(tech, r2.id, { to: "COMPLETED" });
    expect(await status(eq.id)).toBe("AVAILABLE");
  });

  it("cancelling restores the pre-repair status; unrepairable makes it unavailable", async () => {
    const eq = await newEquipment({ initialStatus: "IN_USE" });
    const r1 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" });
    const r2 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "y", symptom: "y" });
    await transitionMaintenance(tech, r1.id, { to: "CANCELLED", note: "ซ้ำ" });
    await transitionMaintenance(tech, r2.id, { to: "CANCELLED", note: "ใช้งานได้ปกติ" });
    expect(await status(eq.id)).toBe("IN_USE"); // inherited pre-repair status, not "AVAILABLE"

    const r3 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "z", symptom: "พัง" });
    await transitionMaintenance(tech, r3.id, { to: "INSPECTING" });
    await transitionMaintenance(tech, r3.id, { to: "UNREPAIRABLE", note: "อะไหล่เลิกผลิต" });
    expect(await status(eq.id)).toBe("UNAVAILABLE");
  });

  it("enforces the workflow and its permissions", async () => {
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" });
    await expect(transitionMaintenance(tech, rep.id, { to: "COMPLETED" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await expect(transitionMaintenance(a.employee, rep.id, { to: "IN_PROGRESS" })).rejects.toMatchObject({ status: 403 });
    await transitionMaintenance(tech, rep.id, { to: "PENDING_APPROVAL" });
    await expect(transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" })).rejects.toMatchObject({ status: 403 }); // needs approver
    await transitionMaintenance(a.manager, rep.id, { to: "IN_PROGRESS" });
    expect(await statusOf(rep.id)).toBe("IN_PROGRESS");
  });

  it("the reporter can withdraw a NEW request, not one a technician has picked up", async () => {
    const eq = await newEquipment();
    const r1 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" });
    await transitionMaintenance(a.employee, r1.id, { to: "CANCELLED", note: "แจ้งผิดเครื่อง" });
    expect(await statusOf(r1.id)).toBe("CANCELLED");
    const r2 = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" });
    await transitionMaintenance(tech, r2.id, { to: "INSPECTING" });
    await expect(transitionMaintenance(a.employee, r2.id, { to: "CANCELLED", note: "x" })).rejects.toMatchObject({ status: 403 });
    await transitionMaintenance(tech, r2.id, { to: "IN_PROGRESS" });
    // In-progress work cannot be cancelled by anyone; it must end as completed or unrepairable.
    await expect(transitionMaintenance(tech, r2.id, { to: "CANCELLED", note: "x" })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("total = labour + parts + other; completed repairs count in the completion month (A3)", async () => {
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" });
    await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
    await addMaintenanceCost(tech, rep.id, { type: "LABOR", description: "ค่าแรงช่าง", quantity: 3, unitCost: 350 });
    await addMaintenanceCost(tech, rep.id, { type: "PARTS", description: "ลูกปืน", quantity: 2, unitCost: 125.5 });
    const { line } = await addMaintenanceCost(tech, rep.id, { type: "OTHER", description: "ค่าขนส่ง", unitCost: 80 });
    const { totals } = await removeMaintenanceCost(tech, rep.id, line.id);
    expect([totals.labor, totals.parts, totals.other, totals.total].map(String)).toEqual(["1050", "251", "0", "1301"]);

    const { year, month } = tzParts(new Date());
    expect((await monthlyExpenseSummary(year, month)).maintenance.amount.toString()).toBe("0"); // not yet completed
    await updateMaintenanceOrder(tech, rep.id, { repairDetail: "เปลี่ยนลูกปืน" });
    await transitionMaintenance(tech, rep.id, { to: "COMPLETED" });
    const s = await monthlyExpenseSummary(year, month);
    expect(s.maintenance.amount.toString()).toBe("1301");
    expect(s.total.toString()).toBe("1301");

    // After closing, only an approver may correct costs, and the report follows the correction.
    await expect(addMaintenanceCost(tech, rep.id, { type: "OTHER", description: "ลืม", unitCost: 99 })).rejects.toMatchObject({ status: 403 });
    await addMaintenanceCost(a.manager, rep.id, { type: "OTHER", description: "ค่าขนส่ง (แก้ไข)", unitCost: 99 });
    expect((await monthlyExpenseSummary(year, month)).maintenance.amount.toString()).toBe("1400");
  });

  it("retired equipment cannot be reported for repair", async () => {
    const eq = await newEquipment();
    await changeEquipmentStatus(assetOfficer, eq.id, { status: "RETIRED", note: "หมดอายุ" });
    await expect(createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "x" })).rejects.toMatchObject({ code: "RETIRED" });
  });
});

describe("upload type detection (SRS 21.3)", () => {
  it("identifies files by signature, not by name", () => {
    expect(detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))?.mime).toBe("image/png");
    expect(detectFileType(Buffer.from("%PDF-1.7\n"))?.mime).toBe("application/pdf");
    expect(detectFileType(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(detectFileType(Buffer.from("MZ\x90\x00"))).toBeNull(); // .exe renamed to .jpg
  });
});
