import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { approveRequisition, cancelRequisition, createRequisition, issueRequisition } from "@/services/requisition";
import { actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

async function approvedRequisition(qty: number, onHandQty = 100) {
  const m = await makeMaterial({ onHand: onHandQty });
  const req = await createRequisition(a.employee, { purpose: "งานซ่อมไลน์ 2", submit: true, items: [{ materialId: m.id, requestedQty: qty }] });
  await approveRequisition(a.manager, req.id);
  return { m, req, itemId: req.items[0].id };
}

describe("Test 4: requisition approval does not move stock", () => {
  it("create → approve leaves stock and ledger unchanged", async () => {
    const m = await makeMaterial({ onHand: 100 });
    const req = await createRequisition(a.employee, { purpose: "ทดสอบ", submit: true, items: [{ materialId: m.id, requestedQty: 30 }] });
    expect(req.docNo).toMatch(/^REQ-\d{4}-\d{4}$/);
    expect(req.status).toBe("PENDING_APPROVAL");
    await approveRequisition(a.manager, req.id);

    const after = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id }, include: { items: true } });
    expect(after.status).toBe("APPROVED");
    expect(after.items[0].approvedQty?.toString()).toBe("30");
    expect(await onHand(m.id)).toBe("100");
    expect(await ledger(m.id)).toHaveLength(1); // only the opening balance
  });

  it("rejects a request larger than stock on hand", async () => {
    const m = await makeMaterial({ onHand: 5 });
    await expect(createRequisition(a.employee, { purpose: "x", items: [{ materialId: m.id, requestedQty: 6 }] })).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
    });
  });

  it("requester cannot approve their own requisition; employees cannot approve at all", async () => {
    const m = await makeMaterial({ onHand: 10 });
    const own = await createRequisition(a.manager, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    await expect(approveRequisition(a.manager, own.id)).rejects.toMatchObject({ status: 403 });
    const other = await createRequisition(a.employee, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: 1 }] });
    await expect(approveRequisition(a.employee, other.id)).rejects.toMatchObject({ status: 403 });
  });

  it("cancelling an unissued requisition creates no stock transaction", async () => {
    const { m, req } = await approvedRequisition(10);
    await cancelRequisition(a.employee, req.id, { reason: "ไม่ต้องใช้แล้ว" });
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("CANCELLED");
    expect(await ledger(m.id)).toHaveLength(1);
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 1 }] })).rejects.toMatchObject({
      code: "INVALID_STATUS",
    });
  });
});

describe("Test 5: partial issue", () => {
  it("cuts only the issued quantity, in two rounds, with matching ledger rows", async () => {
    const { m, req, itemId } = await approvedRequisition(30);

    const first = await issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 12 }] });
    expect(first.status).toBe("PARTIALLY_ISSUED");
    expect(await onHand(m.id)).toBe("88");

    const second = await issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 18 }] });
    expect(second.status).toBe("ISSUED");
    expect(await onHand(m.id)).toBe("70");

    const rows = await ledger(m.id);
    expect(rows.slice(1).map((r) => [r.type, r.qtyBefore.toString(), r.qtyChange.toString(), r.qtyAfter.toString(), r.refDocNo])).toEqual([
      ["ISSUE", "100", "-12", "88", req.docNo],
      ["ISSUE", "88", "-18", "70", req.docNo],
    ]);
    const item = await prisma.requisitionItem.findUniqueOrThrow({ where: { id: itemId } });
    expect(item.issuedQty.toString()).toBe("30");
  });

  it("refuses to issue more than approved, and after completion refuses any further issue", async () => {
    const { m, req, itemId } = await approvedRequisition(10);
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 11 }] })).rejects.toMatchObject({ code: "OVER_ISSUE" });
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 10 }] });
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 1 }] })).rejects.toMatchObject({ code: "INVALID_STATUS" });
    expect(await onHand(m.id)).toBe("90");
  });

  it("re-checks stock at issue time (stock consumed after approval)", async () => {
    const { m, req, itemId } = await approvedRequisition(8, 10);
    const other = await createRequisition(a.employee, { purpose: "อีกงาน", submit: true, items: [{ materialId: m.id, requestedQty: 5 }] });
    await approveRequisition(a.manager, other.id);
    await issueRequisition(a.warehouse, other.id, { lines: [{ itemId: other.items[0].id, qty: 5 }] });
    await expect(issueRequisition(a.warehouse, req.id, { lines: [{ itemId, qty: 8 }] })).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(await onHand(m.id)).toBe("5");
  });

  it("only users with stock:issue can issue", async () => {
    const { req, itemId } = await approvedRequisition(5);
    await expect(issueRequisition(a.employee, req.id, { lines: [{ itemId, qty: 5 }] })).rejects.toMatchObject({ status: 403 });
    await expect(issueRequisition(a.auditor, req.id, { lines: [{ itemId, qty: 5 }] })).rejects.toMatchObject({ status: 403 });
  });
});
