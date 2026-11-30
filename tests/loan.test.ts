import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createEquipment } from "@/services/equipment";
import { createMaintenanceOrder, transitionMaintenance, updateMaintenanceOrder } from "@/services/maintenance";
import { approveLoan, cancelLoan, createLoan, displayLoanStatus, issueLoan, listLoans, rejectLoan, returnLoan, updateLoan } from "@/services/loan";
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

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000);
const newEquipment = (name = "สว่าน") => createEquipment(assetOfficer, { name, categoryId, registeredAt: "2026-01-10" });
const status = async (id: string) => (await prisma.equipment.findUniqueOrThrow({ where: { id } })).status;
const loanStatus = async (id: string) => (await prisma.loan.findUniqueOrThrow({ where: { id } })).status;

/** Borrow → approve → issue, returning the loan with its items. */
async function onLoan(equipmentIds: string[], borrower = a.employee) {
  const loan = await createLoan(borrower, { purpose: "งานติดตั้งหน้างาน", dueAt: inDays(3), submit: true, equipmentIds });
  await approveLoan(a.manager, loan.id);
  await issueLoan(assetOfficer, loan.id);
  return loan;
}

describe("Test 7: borrow and return equipment", () => {
  it("borrow two items, return one, then the other — statuses and history follow", async () => {
    const e1 = await newEquipment("สว่าน");
    const e2 = await newEquipment("เครื่องเจียร");
    const loan = await createLoan(a.employee, { purpose: "งานติดตั้งหน้างาน", dueAt: inDays(3), submit: true, equipmentIds: [e1.id, e2.id] });
    expect(loan.docNo).toMatch(/^BOR-\d{4}-\d{4}$/);
    expect(await status(e1.id)).toBe("AVAILABLE"); // nothing changes before issue

    await approveLoan(a.manager, loan.id);
    expect(await status(e1.id)).toBe("AVAILABLE"); // approval alone does not hand anything over
    await issueLoan(assetOfficer, loan.id, { items: loan.items.map((i) => ({ loanItemId: i.id, conditionBefore: "GOOD" })) });
    expect([await status(e1.id), await status(e2.id)]).toEqual(["ON_LOAN", "ON_LOAN"]);
    expect(await loanStatus(loan.id)).toBe("ON_LOAN");

    const i1 = loan.items.find((i) => i.equipmentId === e1.id)!;
    const i2 = loan.items.find((i) => i.equipmentId === e2.id)!;
    const partial = await returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: i1.id, conditionAfter: "GOOD" }] });
    expect(partial).toMatchObject({ status: "PARTIALLY_RETURNED", stillOut: 1 });
    expect([await status(e1.id), await status(e2.id)]).toEqual(["AVAILABLE", "ON_LOAN"]);

    // Returning the same item again is refused.
    await expect(returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: i1.id, conditionAfter: "GOOD" }] })).rejects.toMatchObject({ code: "ALREADY_RETURNED" });

    const full = await returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: i2.id, conditionAfter: "FAIR", note: "มีรอยขีดข่วน" }] });
    expect(full.status).toBe("RETURNED");
    const done = await prisma.loan.findUniqueOrThrow({ where: { id: loan.id }, include: { items: true } });
    expect(done.returnedAt).not.toBeNull();
    expect(done.items.every((i) => !i.isOut && i.receiverId === assetOfficer.id && i.returnedAt)).toBe(true);

    const history = await prisma.statusHistory.findMany({ where: { module: "loan", refId: loan.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["PENDING_APPROVAL", "APPROVED", "ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"]);
    const eqHistory = await prisma.statusHistory.findMany({ where: { module: "equipment", refId: e1.id }, orderBy: { createdAt: "asc" } });
    expect(eqHistory.map((h) => h.toStatus)).toEqual(["AVAILABLE", "ON_LOAN", "AVAILABLE"]);
  });

  it("damaged on return can open a repair in the same step; lost marks the item lost", async () => {
    const e1 = await newEquipment("สว่าน");
    const e2 = await newEquipment("ตลับเมตร");
    const loan = await onLoan([e1.id, e2.id]);
    const [i1, i2] = [loan.items.find((i) => i.equipmentId === e1.id)!, loan.items.find((i) => i.equipmentId === e2.id)!];
    await expect(returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: i1.id, conditionAfter: "DAMAGED" }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const r = await returnLoan(assetOfficer, loan.id, {
      items: [
        { loanItemId: i1.id, conditionAfter: "DAMAGED", note: "หัวจับแตก", createRepair: true },
        { loanItemId: i2.id, conditionAfter: "LOST", note: "หายที่หน้างาน" },
      ],
    });
    expect(r.repairs).toHaveLength(1);
    expect(await status(e1.id)).toBe("UNDER_REPAIR");
    expect(await status(e2.id)).toBe("LOST");
    const order = await prisma.maintenanceOrder.findFirstOrThrow({ where: { equipmentId: e1.id } });
    expect(order.sourceLoanItemId).toBe(i1.id);
    expect(order.equipmentStatusBefore).toBe("AVAILABLE");
  });

  it("a repair reported while on loan keeps ON_LOAN, then takes over at return and releases on completion", async () => {
    const eq = await newEquipment();
    const loan = await onLoan([eq.id]);
    const rep = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "x", symptom: "เสียระหว่างใช้งาน" });
    expect(await status(eq.id)).toBe("ON_LOAN");
    await returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: loan.items[0].id, conditionAfter: "FAIR" }] });
    expect(await status(eq.id)).toBe("UNDER_REPAIR");
    await transitionMaintenance(tech, rep.id, { to: "IN_PROGRESS" });
    await updateMaintenanceOrder(tech, rep.id, { repairDetail: "ซ่อมแล้ว" });
    await transitionMaintenance(tech, rep.id, { to: "COMPLETED" });
    expect(await status(eq.id)).toBe("AVAILABLE");
  });
});

describe("one item, one borrower (SRS 9.6, 20.3)", () => {
  it("cannot request equipment that is out, under repair, or promised to an approved loan", async () => {
    const eq = await newEquipment();
    const first = await createLoan(a.employee, { purpose: "x", dueAt: inDays(2), submit: true, equipmentIds: [eq.id] });
    const second = await createLoan(a.purchasing, { purpose: "y", dueAt: inDays(2), submit: true, equipmentIds: [eq.id] });
    await approveLoan(a.manager, first.id);
    await expect(approveLoan(a.manager, second.id)).rejects.toMatchObject({ code: "NOT_AVAILABLE" });
    await expect(createLoan(a.purchasing, { purpose: "z", dueAt: inDays(2), equipmentIds: [eq.id] })).rejects.toMatchObject({ code: "NOT_AVAILABLE" });

    const broken = await newEquipment("เสีย");
    await createMaintenanceOrder(a.employee, { equipmentId: broken.id, repairType: "x", symptom: "x" });
    await expect(createLoan(a.employee, { purpose: "x", dueAt: inDays(2), equipmentIds: [broken.id] })).rejects.toMatchObject({ code: "NOT_AVAILABLE" });
  });

  it("two clerks issuing the same approved loan at once hand it over once", async () => {
    const eq = await newEquipment();
    const loan = await createLoan(a.employee, { purpose: "x", dueAt: inDays(2), submit: true, equipmentIds: [eq.id] });
    await approveLoan(a.manager, loan.id);
    const results = await Promise.allSettled([issueLoan(assetOfficer, loan.id), issueLoan(a.admin, loan.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.statusHistory.count({ where: { module: "equipment", refId: eq.id, toStatus: "ON_LOAN" } })).toBe(1);
  });

  it("the database refuses a second open loan line for the same item even if the service were bypassed", async () => {
    const eq = await newEquipment();
    const loan = await onLoan([eq.id]);
    const other = await prisma.loan.create({ data: { docNo: "BYPASS-1", borrowerId: a.purchasing.id, purpose: "x", dueAt: inDays(1) } });
    await expect(prisma.loanItem.create({ data: { loanId: other.id, equipmentId: eq.id, isOut: true } })).rejects.toThrow();
    expect(loan.items).toHaveLength(1);
  });
});

describe("permissions and lifecycle", () => {
  it("borrower cannot approve own loan; employees cannot approve or issue", async () => {
    const eq = await newEquipment();
    const own = await createLoan(a.manager, { purpose: "x", dueAt: inDays(1), submit: true, equipmentIds: [eq.id] });
    await expect(approveLoan(a.manager, own.id)).rejects.toMatchObject({ status: 403 });
    await cancelLoan(a.manager, own.id, { reason: "ไม่ใช้แล้ว" });

    const loan = await createLoan(a.employee, { purpose: "x", dueAt: inDays(1), submit: true, equipmentIds: [eq.id] });
    await expect(approveLoan(a.employee, loan.id)).rejects.toMatchObject({ status: 403 });
    await approveLoan(a.manager, loan.id);
    await expect(issueLoan(a.employee, loan.id)).rejects.toMatchObject({ status: 403 });
  });

  it("borrower can edit until approved; rejection cancels with the reason recorded", async () => {
    const e1 = await newEquipment("A");
    const e2 = await newEquipment("B");
    const loan = await createLoan(a.employee, { purpose: "x", dueAt: inDays(1), equipmentIds: [e1.id] });
    await updateLoan(a.employee, loan.id, { purpose: "แก้ไขแล้ว", dueAt: inDays(2), equipmentIds: [e2.id], submit: true });
    const updated = await prisma.loan.findUniqueOrThrow({ where: { id: loan.id }, include: { items: true } });
    expect([updated.status, updated.purpose, updated.items.map((i) => i.equipmentId)]).toEqual(["PENDING_APPROVAL", "แก้ไขแล้ว", [e2.id]]);
    await rejectLoan(a.manager, loan.id, { reason: "ไม่มีงานรองรับ" });
    expect(await loanStatus(loan.id)).toBe("CANCELLED");
    await expect(updateLoan(a.employee, loan.id, { purpose: "x", dueAt: inDays(2), equipmentIds: [e2.id] })).rejects.toMatchObject({ code: "INVALID_STATUS" });
  });

  it("overdue is derived from the due date and appears in the OVERDUE filter", async () => {
    const eq = await newEquipment();
    const loan = await onLoan([eq.id]);
    await prisma.loan.update({ where: { id: loan.id }, data: { dueAt: new Date(Date.now() - 3600_000) } });
    const fresh = await prisma.loan.findUniqueOrThrow({ where: { id: loan.id } });
    expect(displayLoanStatus(fresh)).toBe("OVERDUE");
    const res = await listLoans(a.manager, new URLSearchParams({ status: "OVERDUE" }));
    expect(res.items.map((l) => l.id)).toEqual([loan.id]);
    await returnLoan(assetOfficer, loan.id, { items: [{ loanItemId: loan.items[0].id, conditionAfter: "GOOD" }] });
    expect(displayLoanStatus(await prisma.loan.findUniqueOrThrow({ where: { id: loan.id } }))).toBe("RETURNED");
  });

  it("employees list only their own loans", async () => {
    const e1 = await newEquipment("A");
    const e2 = await newEquipment("B");
    await createLoan(a.employee, { purpose: "ของฉัน", dueAt: inDays(1), equipmentIds: [e1.id] });
    await createLoan(a.purchasing, { purpose: "ของคนอื่น", dueAt: inDays(1), equipmentIds: [e2.id] });
    const mine = await listLoans(a.employee, new URLSearchParams());
    expect(mine.items.map((l) => l.purpose)).toEqual(["ของฉัน"]);
    expect((await listLoans(a.manager, new URLSearchParams())).total).toBe(2);
  });
});
