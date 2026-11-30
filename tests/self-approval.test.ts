import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveLoan, createLoan, issueLoan } from "@/services/loan";
import { approvePurchaseOrder, createPurchaseOrder } from "@/services/purchasing";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { approveStocktake, createStocktake, recordCounts, submitStocktake } from "@/services/stocktake";
import { updateCompany } from "@/services/settings";
import { actors, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const setSelfApproval = (on: boolean) => updateCompany(a.admin, { name: "บริษัททดสอบ", allowSelfApproval: on });

describe("single-administrator mode (self-approval setting)", () => {
  it("is off by default: nobody approves their own requisition", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const req = await createRequisition(a.admin, { purpose: "ของตัวเอง", submit: true, items: [{ materialId: m.id, requestedQty: 2 }] });
    await expect(approveRequisition(a.admin, req.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("when on, one admin runs every workflow alone and is recorded as both requester and approver", async () => {
    await setSelfApproval(true);
    const m = await makeMaterial({ onHand: 10 });

    const req = await createRequisition(a.admin, { purpose: "ของตัวเอง", submit: true, items: [{ materialId: m.id, requestedQty: 2 }] });
    await approveRequisition(a.admin, req.id);
    await issueRequisition(a.admin, req.id, { lines: [{ itemId: req.items[0].id, qty: 2 }] });
    expect(await onHand(m.id)).toBe("8");
    const saved = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } });
    expect([saved.requesterId, saved.approverId]).toEqual([a.admin.id, a.admin.id]);

    const supplier = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.admin, { supplierId: supplier.id, orderDate: new Date(), submit: true, items: [{ description: "x", orderedQty: 1, unitName: "ชิ้น", unitPrice: 5 }] });
    await approvePurchaseOrder(a.admin, po.id);

    const st = await createStocktake(a.admin, { countDate: new Date(), materialIds: [m.id] });
    await recordCounts(a.admin, st.id, { items: [{ itemId: st.items[0].id, countedQty: 7, varianceReason: "นับจริง" }] });
    await submitStocktake(a.admin, st.id);
    await approveStocktake(a.admin, st.id);
    expect(await onHand(m.id)).toBe("7");

    const cat = await prisma.equipmentCategory.findFirstOrThrow();
    const eq = await prisma.equipment.create({ data: { code: "SA-1", name: "อุปกรณ์", categoryId: cat.id, registeredAt: new Date() } });
    const loan = await createLoan(a.admin, { purpose: "ใช้งาน", dueAt: new Date(Date.now() + 86400_000).toISOString(), submit: true, equipmentIds: [eq.id] });
    await approveLoan(a.admin, loan.id);
    await issueLoan(a.admin, loan.id, {});
    expect((await prisma.equipment.findUniqueOrThrow({ where: { id: eq.id } })).status).toBe("ON_LOAN");
  });

  it("turning it back off restores separation of duties, and the change is audited", async () => {
    await setSelfApproval(true);
    await setSelfApproval(false);
    const m = await makeMaterial({ onHand: 10 });
    const req = await createRequisition(a.admin, { purpose: "ของตัวเอง", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    await expect(approveRequisition(a.admin, req.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const logs = await prisma.auditLog.findMany({ where: { module: "settings", refDocNo: "company" } });
    expect(logs.length).toBe(2);
  });

  it("only users with settings permission can change it", async () => {
    await expect(updateCompany(a.manager, { name: "x", allowSelfApproval: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
