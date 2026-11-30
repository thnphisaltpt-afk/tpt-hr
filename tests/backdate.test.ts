import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { createMaintenanceOrder } from "@/services/maintenance";
import { acceptMaterialReturn, createMaterialReturn } from "@/services/material-return";
import { actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

describe("backdating documents keyed in after the fact", () => {
  it("a requisition and its issue can be dated in the past, in order, and the stock history follows that date", async () => {
    const m = await makeMaterial({ onHand: 50, openedAt: daysAgo(30) });
    const req = await createRequisition(a.employee, { purpose: "ใบเบิกกระดาษ", submit: true, requestedAt: daysAgo(10), items: [{ materialId: m.id, requestedQty: 5 }] });
    expect(req.requestedAt.getTime()).toBeLessThan(daysAgo(9).getTime());
    await approveRequisition(a.manager, req.id);

    // Not before the request date.
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 5 }], issuedAt: daysAgo(12) })).rejects.toThrow(/วันที่ขอเบิก/);
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 5 }], issuedAt: daysAgo(9) });
    expect(await onHand(m.id)).toBe("45");
    const last = (await ledger(m.id)).at(-1)!;
    expect(last.occurredAt.getTime()).toBeLessThan(daysAgo(8).getTime());
    const audit = await prisma.auditLog.findFirst({ where: { refId: req.id, action: "ISSUE" } });
    expect(audit?.note).toMatch(/ลงย้อนหลัง/);
  });

  it("refuses dates in the future and stock movements dated before the material's latest movement", async () => {
    const m = await makeMaterial({ onHand: 20 }); // latest movement = now
    await expect(createRequisition(a.employee, { purpose: "x", requestedAt: new Date(Date.now() + 3_600_000), items: [{ materialId: m.id, requestedQty: 1 }] })).rejects.toThrow();
    const req = await createRequisition(a.employee, { purpose: "ใบเก่า", submit: true, requestedAt: daysAgo(5), items: [{ materialId: m.id, requestedQty: 2 }] });
    await approveRequisition(a.manager, req.id);
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 2 }], issuedAt: daysAgo(4) })).rejects.toThrow(/การเคลื่อนไหวล่าสุด/);
    expect(await onHand(m.id)).toBe("20");
  });

  it("equipment on a backdated requisition may have a due date in the past, as long as it is after the request", async () => {
    const eq = await prisma.equipment.findFirst({ where: { status: "AVAILABLE" } });
    if (!eq) return; // seed without equipment: nothing to check
    await expect(createRequisition(a.employee, { purpose: "ยืม", requestedAt: daysAgo(6), equipmentIds: [eq.id], dueAt: daysAgo(7) })).rejects.toThrow();
    const req = await createRequisition(a.employee, { purpose: "ยืม", requestedAt: daysAgo(6), equipmentIds: [eq.id], dueAt: daysAgo(3) });
    expect(req.loanId).toBeTruthy();
  });

  it("repair reports and material returns keep the date they really happened", async () => {
    const eq = await prisma.equipment.findFirst({ where: { status: { not: "RETIRED" } } });
    if (eq) {
      const mo = await createMaintenanceOrder(a.employee, { equipmentId: eq.id, repairType: "ซ่อมแก้ไข", symptom: "เสีย", reportedAt: daysAgo(3) });
      expect(mo.reportedAt.getTime()).toBeLessThan(daysAgo(2).getTime());
    }
    const m = await makeMaterial({ onHand: 1 });
    const ret = await createMaterialReturn(a.employee, { returnedAt: daysAgo(2), items: [{ materialId: m.id, returnQty: 3 }] });
    expect(ret.returnedAt.getTime()).toBeLessThan(daysAgo(1).getTime());
    await expect(acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 3, condition: "USABLE" }], acceptedAt: daysAgo(3) })).rejects.toThrow(/วันที่คืน/);
    await acceptMaterialReturn(a.warehouse, ret.id, { items: [{ itemId: ret.items[0].id, acceptedQty: 3, condition: "USABLE" }], acceptedAt: daysAgo(1) });
    const twin = await prisma.material.findUniqueOrThrow({ where: { reuseOfId: m.id } });
    expect((await ledger(twin.id)).at(-1)!.occurredAt.getTime()).toBeLessThan(Date.now() - 3_600_000);
  });
});
