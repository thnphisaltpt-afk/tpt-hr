import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { D, sum } from "@/lib/decimal";
import { approvePurchaseOrder, cancelPurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods } from "@/services/purchasing";
import { actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

type Line = { materialId?: string; orderedQty: number; unitPrice: number; discount?: number };

async function orderedPo(items: Line[], extra = { taxAmount: 0, shippingCost: 0 }) {
  const supplier = await prisma.supplier.findFirstOrThrow();
  const po = await createPurchaseOrder(a.purchasing, {
    supplierId: supplier.id,
    orderDate: new Date(),
    submit: true,
    ...extra,
    items: items.map((i, n) => ({ description: `รายการ ${n + 1}`, unitName: "ชิ้น", ...i })),
  });
  await approvePurchaseOrder(a.manager, po.id);
  await markPurchaseOrderOrdered(a.purchasing, po.id);
  return po;
}

describe("Test 3: partial goods receipt", () => {
  it("order 100, receive 60 then 40 — stock grows only by what was received", async () => {
    const m = await makeMaterial();
    const po = await orderedPo([{ materialId: m.id, orderedQty: 100, unitPrice: 25 }]);
    expect(po.grandTotal.toString()).toBe("2500");
    expect(await onHand(m.id)).toBe("0"); // approving and ordering add nothing

    const r1 = await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 60 }] });
    expect(r1.status).toBe("PARTIALLY_RECEIVED");
    expect(await onHand(m.id)).toBe("60");
    const mid = await prisma.purchaseOrderItem.findUniqueOrThrow({ where: { id: po.items[0].id } });
    expect(mid.orderedQty.minus(mid.receivedQty).toString()).toBe("40"); // outstanding shown on the PO

    const r2 = await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 40 }] });
    expect(r2.status).toBe("RECEIVED");
    expect(await onHand(m.id)).toBe("100");

    expect(r1.goodsReceipt.docNo).not.toBe(r2.goodsReceipt.docNo);
    const rows = await ledger(m.id);
    expect(rows.map((r) => [r.type, r.qtyChange.toString(), r.refDocNo])).toEqual([
      ["RECEIPT", "60", r1.goodsReceipt.docNo],
      ["RECEIPT", "40", r2.goodsReceipt.docNo],
    ]);
    const history = await prisma.statusHistory.findMany({ where: { refId: po.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["PENDING_APPROVAL", "APPROVED", "ORDERED", "PARTIALLY_RECEIVED", "RECEIVED"]);
  });

  it("refuses over-receipt (A5)", async () => {
    const m = await makeMaterial();
    const po = await orderedPo([{ materialId: m.id, orderedQty: 10, unitPrice: 5 }]);
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 7 }] });
    await expect(receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 4 }] })).rejects.toMatchObject({ code: "OVER_RECEIPT" });
    expect(await onHand(m.id)).toBe("7");
  });

  it("cannot receive before the PO is ordered", async () => {
    const m = await makeMaterial();
    const supplier = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.purchasing, {
      supplierId: supplier.id,
      orderDate: new Date(),
      items: [{ materialId: m.id, description: "x", unitName: "ชิ้น", orderedQty: 5, unitPrice: 1 }],
    });
    await expect(receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 5 }] })).rejects.toMatchObject({
      code: "INVALID_STATUS",
    });
  });

  it("receipt values (incl. allocated tax & shipping) sum exactly to the PO total", async () => {
    const m1 = await makeMaterial();
    const m2 = await makeMaterial();
    const po = await orderedPo(
      [
        { materialId: m1.id, orderedQty: 3, unitPrice: 33.33, discount: 0.99 },
        { materialId: m2.id, orderedQty: 7, unitPrice: 10 },
      ],
      { taxAmount: 11.11, shippingCost: 50 },
    );
    const [i1, i2] = po.items;
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: i1.id, qty: 1 }, { poItemId: i2.id, qty: 2 }] });
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: i1.id, qty: 1 }] });
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: i1.id, qty: 1 }, { poItemId: i2.id, qty: 5 }] });

    const receipts = await prisma.goodsReceipt.findMany({ where: { purchaseOrderId: po.id } });
    const fresh = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(sum(receipts.map((r) => r.totalValue)).toString()).toBe(fresh.grandTotal.toString());
    expect(sum(receipts.map((r) => r.allocatedTax)).toString()).toBe(D(11.11).toString());
    expect(fresh.status).toBe("RECEIVED");
  });

  it("cancelling a partially received PO closes it short; received stock stays", async () => {
    const m = await makeMaterial();
    const po = await orderedPo([{ materialId: m.id, orderedQty: 10, unitPrice: 5 }]);
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 4 }] });
    const res = await cancelPurchaseOrder(a.purchasing, po.id, { reason: "ผู้จำหน่ายส่งของไม่ครบ" });
    expect(res.closedShort).toBe(true);
    const fresh = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(fresh.status).toBe("RECEIVED");
    expect(fresh.closedShortAt).not.toBeNull();
    expect(await onHand(m.id)).toBe("4");
  });

  it("preparer cannot approve their own PO", async () => {
    const supplier = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.admin, {
      supplierId: supplier.id,
      orderDate: new Date(),
      submit: true,
      items: [{ description: "x", unitName: "ชิ้น", orderedQty: 1, unitPrice: 1 }],
    });
    await expect(approvePurchaseOrder(a.admin, po.id)).rejects.toMatchObject({ status: 403 });
  });
});
