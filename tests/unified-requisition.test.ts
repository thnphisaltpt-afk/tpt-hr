import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { tzParts } from "@/lib/time";
import { todayInput } from "@/lib/format";
import { uploadAttachment } from "@/services/attachment";
import { upgradeBackup, type BackupFile } from "@/services/backup";
import { createEquipment } from "@/services/equipment";
import { monthlyExpenseReport } from "@/services/expense";
import { jobCost } from "@/services/job-cost";
import { approveLoan, issueLoan, returnLoan } from "@/services/loan";
import { acceptMaterialReturn, createMaterialReturn } from "@/services/material-return";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { addRequisitionExpense, deleteRequisitionExpense } from "@/services/requisition-expense";
import { actor, actors, makeMaterial, onHand, resetDb } from "./helpers";

const tmp = mkdtempSync(path.join(os.tmpdir(), "em-unified-"));
process.env.UPLOAD_DIR = tmp;
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let a: Awaited<ReturnType<typeof actors>>;
let asset: Awaited<ReturnType<typeof actor>>;
let categoryId: string;
beforeEach(async () => {
  await resetDb();
  a = await actors();
  asset = await actor("asset");
  categoryId = (await prisma.equipmentCategory.findFirstOrThrow()).id;
});

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000);
const newEquipment = (name = "สว่าน") => createEquipment(asset, { name, categoryId, registeredAt: "2026-01-10" });
const reqStatus = async (id: string) => (await prisma.requisition.findUniqueOrThrow({ where: { id } })).status;

describe("one requisition for materials and equipment", () => {
  it("materials + equipment on one document: one number, approved once, done only when both are handed over", async () => {
    const m = await makeMaterial({ onHand: 50, unitPrice: 20 });
    const eq = await newEquipment();
    const req = await createRequisition(a.employee, { purpose: "ติดตั้งระบบไฟ", submit: true, items: [{ materialId: m.id, requestedQty: 10 }], equipmentIds: [eq.id], dueAt: inDays(3) });
    const loan = await prisma.loan.findUniqueOrThrow({ where: { id: req.loanId! }, include: { items: true } });
    expect(loan.docNo).toBe(req.docNo);
    expect(loan.status).toBe("PENDING_APPROVAL");

    // The equipment part is approved with the requisition, not on its own.
    await expect(approveLoan(a.manager, loan.id)).rejects.toBeTruthy();
    await approveRequisition(a.manager, req.id);
    expect((await prisma.loan.findUniqueOrThrow({ where: { id: loan.id } })).status).toBe("APPROVED");

    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 10 }] });
    expect(await onHand(m.id)).toBe("40");
    expect(await reqStatus(req.id)).not.toBe("ISSUED"); // equipment not handed over yet
    await issueLoan(asset, loan.id);
    expect(await reqStatus(req.id)).toBe("ISSUED");

    await returnLoan(asset, loan.id, { items: [{ loanItemId: loan.items[0].id, conditionAfter: "GOOD" }] });
    expect((await prisma.equipment.findUniqueOrThrow({ where: { id: eq.id } })).status).toBe("AVAILABLE");
  });

  it("equipment only is a requisition too (what the old borrow form now creates); it needs a due date", async () => {
    const eq = await newEquipment("กล้อง");
    await expect(createRequisition(a.employee, { purpose: "ถ่ายภาพ", equipmentIds: [eq.id] })).rejects.toBeTruthy();
    const req = await createRequisition(a.employee, { purpose: "ถ่ายภาพหน้างาน", dueAt: inDays(2), submit: true, equipmentIds: [eq.id] });
    const loan = await prisma.loan.findUniqueOrThrow({ where: { id: req.loanId! } });
    expect([req.docNo.startsWith("REQ-"), loan.docNo === req.docNo]).toEqual([true, true]);
    // a second requisition cannot take the same item
    await approveRequisition(a.manager, req.id);
    await expect(createRequisition(a.warehouse, { purpose: "อีกงาน", dueAt: inDays(2), equipmentIds: [eq.id] })).rejects.toBeTruthy();
  });

  it("job cost = materials issued − usable materials returned + advance + emergency bills", async () => {
    const m = await makeMaterial({ onHand: 100, unitPrice: 25 });
    const req = await createRequisition(a.employee, { purpose: "ซ่อมหลังคา", submit: true, items: [{ materialId: m.id, requestedQty: 20 }] });
    await approveRequisition(a.manager, req.id);
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 20 }] }); // 500
    // the price changing later does not change what the job used
    await prisma.material.update({ where: { id: m.id }, data: { unitPrice: 99 } });

    const ret = await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: req.items[0].id, usedQty: 16, returnQty: 4 }] });
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 4, condition: "USABLE" }] });

    const today = todayInput();
    const adv = await addRequisitionExpense(a.employee, req.id, { kind: "ADVANCE", paidAt: today, description: "ค่าแรงช่างนอก", amount: 300, billNo: "B-1", vendor: "ร้าน ก" });
    // emergency purchase after approval: recorded straight away, no second approval, never enters stock
    await addRequisitionExpense(a.employee, req.id, { kind: "EMERGENCY", paidAt: today, description: "สกรูเพิ่ม", amount: 45.5 });
    expect(await reqStatus(req.id)).toBe("ISSUED");
    expect(await onHand(m.id)).toBe("80"); // the 4 returned went to the reusable twin

    const c = await jobCost(req.id);
    expect([c.materials, c.returned, c.advance, c.emergency, c.total].map(String)).toEqual(["500", "100", "300", "45.5", "745.5"]);

    // several bill photos per bill, by the people allowed to write
    await uploadAttachment(a.employee, { module: "requisition_expense", refId: adv.id, kind: "bill" }, { name: "b1.png", bytes: PNG });
    await uploadAttachment(a.employee, { module: "requisition_expense", refId: adv.id, kind: "bill" }, { name: "b2.png", bytes: PNG });
    expect(await prisma.attachment.count({ where: { module: "requisition_expense", refId: adv.id } })).toBe(2);
  });

  it("bills need an approved requisition and a permitted user; they count in monthly expenses as JOB", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const req = await createRequisition(a.employee, { purpose: "งาน", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    const bill = { kind: "ADVANCE", paidAt: todayInput(), description: "ค่าน้ำมันเครื่องตัด", amount: 120 };
    await expect(addRequisitionExpense(a.employee, req.id, bill)).rejects.toMatchObject({ code: "INVALID_STATUS" });
    await approveRequisition(a.manager, req.id);
    await expect(addRequisitionExpense(a.auditor, req.id, bill)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(addRequisitionExpense(a.employee, req.id, { ...bill, amount: 0 })).rejects.toBeTruthy();
    const e = await addRequisitionExpense(a.employee, req.id, bill);

    const { year, month } = tzParts(new Date());
    const r = await monthlyExpenseReport({ year, month });
    expect(Number(r.job.amount)).toBe(120);
    expect(Number(r.total)).toBe(120); // issued materials are not counted again (counted when purchased)
    expect(r.lines.find((l) => l.type === "JOB")?.href).toBe(`/requisitions/${req.id}`);

    await deleteRequisitionExpense(a.employee, e.id);
    expect(Number((await monthlyExpenseReport({ year, month })).job.amount)).toBe(0);
  });

  it("bills count in the month of their own date (the last day of the month included, the day before excluded)", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const req = await createRequisition(a.employee, { purpose: "งาน", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    await approveRequisition(a.manager, req.id);
    for (const [paidAt, amount] of [["2026-09-30", 1], ["2026-10-01", 10], ["2026-10-31", 100], ["2026-11-01", 1000]] as const)
      await addRequisitionExpense(a.employee, req.id, { kind: "ADVANCE", paidAt, description: "ค่าแรง", amount });
    const oct = await monthlyExpenseReport({ year: 2026, month: 10 });
    expect(Number(oct.job.amount)).toBe(110);
    expect(oct.job.billCount).toBe(2);
    expect(Number((await monthlyExpenseReport({ year: 2026, month: 9 })).job.amount)).toBe(1);
  });
});

describe("backups from before the combined requisition", () => {
  it("get the new column, an empty bills table, and every loan wrapped in a requisition with the same number", () => {
    const old = {
      tables: {
        requisitions: { columns: [{ name: "id", type: "text" }, { name: "doc_no", type: "text" }], rows: [] },
        loans: {
          columns: [],
          rows: [{ id: "L1", doc_no: "BOR-2026-0001", borrower_id: "u1", department_id: null, purpose: "ยืม", approver_id: null, approved_at: null, status: "RETURNED", note: null, created_at: "2026-10-01T00:00:00Z", created_by_id: "u1", updated_at: "2026-10-01T00:00:00Z", updated_by_id: "u1" }],
        },
        goods_receipts: { columns: [{ name: "invoice_nos", type: "ARRAY" }], rows: [] },
        vehicles: { columns: [], rows: [] },
        company_settings: { columns: [{ name: "address_no", type: "text" }, { name: "site_name", type: "text" }], rows: [] },
      },
    } as unknown as BackupFile;
    upgradeBackup(old);
    expect(old.tables.requisitions.columns.map((c) => c.name)).toContain("loan_id");
    expect(old.tables.requisition_expenses.rows).toEqual([]);
    expect(old.tables.requisitions.rows).toMatchObject([{ doc_no: "BOR-2026-0001", loan_id: "L1", status: "ISSUED" }]);
  });
});
