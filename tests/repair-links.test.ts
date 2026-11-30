import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { tzParts } from "@/lib/time";
import { createEquipment } from "@/services/equipment";
import { monthlyExpenseSummary } from "@/services/expense";
import { createJob, getJobSummary, listJobs } from "@/services/job";
import { addMaintenanceCost, createMaintenanceOrder, removeMaintenanceCost, transitionMaintenance, updateMaintenanceOrder } from "@/services/maintenance";
import { createVehicle } from "@/services/vehicle";
import { actor, actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
let tech: Awaited<ReturnType<typeof actor>>;
let asset: Awaited<ReturnType<typeof actor>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
  tech = await actor("tech");
  asset = await actor("asset");
});

const newEquipment = async () =>
  createEquipment(asset, { name: "ปั๊มน้ำ", categoryId: (await prisma.equipmentCategory.findFirstOrThrow()).id, registeredAt: "2026-03-15" });

describe("1. repair parts taken from stock", () => {
  it("issues the part on the ledger, and deleting the line puts it back", async () => {
    const bearing = await makeMaterial({ onHand: 10, unitPrice: 120 });
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "ซ่อมแก้ไข", symptom: "เสียงดัง" });

    const { line, totals } = await addMaintenanceCost(a.admin, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 2, unitCost: 0 });
    expect(await onHand(bearing.id)).toBe("8");
    expect(line.unitCost.toString()).toBe("120"); // the material's price, not what was typed
    expect(totals.total.toString()).toBe("240");
    const tx = (await ledger(bearing.id)).at(-1)!;
    expect(tx.type).toBe("ISSUE");
    expect(tx.refModule).toBe("maintenance");
    expect(tx.refDocNo).toBe(rep.docNo);

    await removeMaintenanceCost(a.admin, rep.id, line.id);
    expect(await onHand(bearing.id)).toBe("10");
    expect((await ledger(bearing.id)).at(-1)!.type).toBe("RETURN");
  });

  it("refuses more than is on hand; technicians may take parts, other staff may not", async () => {
    const bearing = await makeMaterial({ onHand: 1, unitPrice: 50 });
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "ซ่อมแก้ไข", symptom: "เสีย" });
    await expect(addMaintenanceCost(a.admin, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 3, unitCost: 0 })).rejects.toThrow(/ไม่พอ/);
    await expect(addMaintenanceCost(a.employee, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 1, unitCost: 0 })).rejects.toThrow();
    expect(await onHand(bearing.id)).toBe("1");
    const { line } = await addMaintenanceCost(tech, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 1, unitCost: 0 });
    expect(await onHand(bearing.id)).toBe("0");
    await removeMaintenanceCost(tech, rep.id, line.id);
    expect(await onHand(bearing.id)).toBe("1");
  });

  it("is not counted again in the monthly expense (it was an expense when purchased), and blocks cancelling", async () => {
    const bearing = await makeMaterial({ onHand: 10, unitPrice: 100 });
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "ซ่อมแก้ไข", symptom: "เสีย" });
    await addMaintenanceCost(a.admin, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 1, unitCost: 0 });
    await addMaintenanceCost(tech, rep.id, { type: "LABOR", description: "ค่าแรง", quantity: 1, unitCost: 500 });

    await transitionMaintenance(tech, rep.id, { to: "INSPECTING" });
    await expect(transitionMaintenance(tech, rep.id, { to: "CANCELLED", note: "ไม่ซ่อม" })).rejects.toThrow(/คืนเข้าคลัง/);

    await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
    await updateMaintenanceOrder(tech, rep.id, { repairDetail: "เปลี่ยนลูกปืน" });
    await transitionMaintenance(tech, rep.id, { to: "COMPLETED" });
    const { year, month } = tzParts(new Date());
    const s = await monthlyExpenseSummary(year, month);
    expect(s.maintenance.amount.toString()).toBe("500"); // order total 600, minus the 100 part from stock
    expect((await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: rep.id } })).totalCost.toString()).toBe("600");
  });
});

describe("2. vehicle repairs", () => {
  it("a repair can be for a vehicle; it counts in the monthly expense and never touches equipment status", async () => {
    const v = await createVehicle(a.admin, { plateNo: "1กข 1234" });
    const rep = await createMaintenanceOrder(a.employee, { vehicleId: v.id, repairType: "บำรุงรักษาตามแผน", symptom: "ถึงระยะเปลี่ยนน้ำมันเครื่อง" });
    expect(rep.vehicleId).toBe(v.id);
    expect(rep.equipmentId).toBeNull();
    await addMaintenanceCost(tech, rep.id, { type: "OTHER", description: "ค่าเช็กระยะ", quantity: 1, unitCost: 1800 });
    await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
    await transitionMaintenance(tech, rep.id, { to: "COMPLETED", note: "เปลี่ยนน้ำมันเครื่องแล้ว" });
    const { year, month } = tzParts(new Date());
    expect((await monthlyExpenseSummary(year, month)).maintenance.amount.toString()).toBe("1800");
  });

  it("needs exactly one of equipment or vehicle", async () => {
    const v = await createVehicle(a.admin, { plateNo: "2กข 2222" });
    const eq = await newEquipment();
    await expect(createMaintenanceOrder(a.employee, { repairType: "ซ่อม", symptom: "เสีย" })).rejects.toThrow();
    await expect(createMaintenanceOrder(a.employee, { equipmentId: eq.id, vehicleId: v.id, repairType: "ซ่อม", symptom: "เสีย" })).rejects.toThrow();
  });
});

describe("3. repairs in a job", () => {
  it("adds the repair cost to the job summary and the job list", async () => {
    const job = await createJob(a.manager, { name: "ซ่อมบำรุงไลน์ผลิต", startDate: "2026-10-01" });
    const bearing = await makeMaterial({ onHand: 5, unitPrice: 200 });
    const eq = await newEquipment();
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, jobId: job.id, repairType: "ซ่อมแก้ไข", symptom: "มอเตอร์ไหม้" });
    await addMaintenanceCost(tech, rep.id, { type: "LABOR", description: "ค่าแรง", quantity: 1, unitCost: 700 });
    await addMaintenanceCost(a.admin, rep.id, { type: "PARTS", materialId: bearing.id, quantity: 1, unitCost: 0 });

    const s = await getJobSummary(a.manager, job.id);
    expect(s.repairs.map((r) => r.docNo)).toEqual([rep.docNo]);
    expect(s.total.repair.toString()).toBe("900");
    expect(s.total.total.toString()).toBe("900");
    const listed = (await listJobs(a.manager, new URLSearchParams())).items.find((j) => j.id === job.id)!;
    expect(listed.cost.total.toString()).toBe("900");

    // A repair moved out of the job stops counting there.
    await updateMaintenanceOrder(tech, rep.id, { jobId: "" });
    expect((await getJobSummary(a.manager, job.id)).total.total.toString()).toBe("0");
  });
});
