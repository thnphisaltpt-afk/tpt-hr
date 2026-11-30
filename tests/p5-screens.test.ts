import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createEquipment } from "@/services/equipment";
import { updateMaterial } from "@/services/material";
import { createMaterialReturn, returnableRequisitions } from "@/services/material-return";
import { approvePurchaseOrder, createPurchaseOrder, getPurchaseOrderDetail, listPurchaseOrders, markPurchaseOrderOrdered, receiveGoods, updatePurchaseOrder } from "@/services/purchasing";
import { approveRequisition, createRequisition, issueRequisition, listRequisitions, updateRequisition } from "@/services/requisition";
import { approveStocktake, createStocktake, getStocktakeDetail, recordCounts, submitStocktake } from "@/services/stocktake";
import { actor, actors, ledger, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("requisition edit and list", () => {
  it("requester edits until approved, stock re-checked; TO_ISSUE filter finds approved ones", async () => {
    const m1 = await makeMaterial({ onHand: 10 });
    const m2 = await makeMaterial({ onHand: 3 });
    const req = await createRequisition(a.employee, { purpose: "เดิม", items: [{ materialId: m1.id, requestedQty: 2 }] });
    await expect(updateRequisition(a.employee, req.id, { purpose: "ใหม่", items: [{ materialId: m2.id, requestedQty: 4 }] })).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
    });
    await updateRequisition(a.employee, req.id, { purpose: "ใหม่", submit: true, items: [{ materialId: m2.id, requestedQty: 3 }] });
    const fresh = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id }, include: { items: true } });
    expect([fresh.status, fresh.purpose, fresh.items.map((i) => i.materialId)]).toEqual(["PENDING_APPROVAL", "ใหม่", [m2.id]]);
    await expect(updateRequisition(a.purchasing, req.id, { purpose: "x", items: [{ materialId: m1.id, requestedQty: 1 }] })).rejects.toMatchObject({ status: 403 });

    await approveRequisition(a.manager, req.id);
    await expect(updateRequisition(a.employee, req.id, { purpose: "x", items: [{ materialId: m1.id, requestedQty: 1 }] })).rejects.toMatchObject({ code: "INVALID_STATUS" });
    const toIssue = await listRequisitions(a.warehouse, new URLSearchParams({ status: "TO_ISSUE" }));
    expect(toIssue.items.map((r) => r.id)).toEqual([req.id]);
    const byMaterial = await listRequisitions(a.warehouse, new URLSearchParams({ q: m2.name }));
    expect(byMaterial.total).toBe(1);
  });
});

describe("purchase order edit, list and detail", () => {
  it("recomputes totals on edit; lists outstanding value; detail shows each receipt", async () => {
    const m = await makeMaterial();
    const supplier = await prisma.supplier.findFirstOrThrow();
    const po = await createPurchaseOrder(a.purchasing, {
      supplierId: supplier.id,
      orderDate: new Date(),
      items: [{ materialId: m.id, description: "x", unitName: "ชิ้น", orderedQty: 10, unitPrice: 10 }],
    });
    await updatePurchaseOrder(a.purchasing, po.id, {
      supplierId: supplier.id,
      orderDate: new Date(),
      taxAmount: 14,
      submit: true,
      items: [{ materialId: m.id, description: "x", unitName: "ชิ้น", orderedQty: 20, unitPrice: 10 }],
    });
    const edited = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    expect([edited.status, edited.grandTotal.toString(), edited.items[0].orderedQty.toString()]).toEqual(["PENDING_APPROVAL", "214", "20"]);

    await approvePurchaseOrder(a.manager, po.id);
    await expect(
      updatePurchaseOrder(a.purchasing, po.id, { supplierId: supplier.id, orderDate: new Date(), items: [{ description: "x", unitName: "ชิ้น", orderedQty: 1, unitPrice: 1 }] }),
    ).rejects.toMatchObject({ code: "INVALID_STATUS" });
    await markPurchaseOrderOrdered(a.purchasing, po.id);
    const item = edited.items[0];
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: item.id, qty: 5 }] });
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: item.id, qty: 5 }] });

    const list = await listPurchaseOrders(new URLSearchParams({ status: "AWAITING" }));
    expect(list.items[0].received.toString()).toBe("107"); // 100 goods + 7 tax share
    expect(list.items[0].outstanding.toString()).toBe("107");
    const detail = await getPurchaseOrderDetail(po.id);
    expect(detail.receipts).toHaveLength(2);
    expect(detail.supplier.id).toBe(supplier.id);
    expect(await onHand(m.id)).toBe("10");
  });
});

describe("material returns helpers", () => {
  it("offers only issued lines with quantity left to return, net of pending returns", async () => {
    const m = await makeMaterial({ onHand: 50 });
    const req = await createRequisition(a.employee, { purpose: "x", submit: true, items: [{ materialId: m.id, requestedQty: 10 }] });
    await approveRequisition(a.manager, req.id);
    expect(await returnableRequisitions(a.employee)).toHaveLength(0); // nothing issued yet
    await issueRequisition(a.warehouse, req.id, { lines: [{ itemId: req.items[0].id, qty: 10 }] });
    await createMaterialReturn(a.employee, { requisitionId: req.id, items: [{ requisitionItemId: req.items[0].id, returnQty: 4 }] });
    const options = await returnableRequisitions(a.employee);
    expect(options[0].items[0].returnable).toBe("6");
    expect(await returnableRequisitions(a.purchasing)).toHaveLength(0); // someone else's requisition
  });
});

describe("equipment stocktake (A13)", () => {
  it("records found / not found without changing equipment status", async () => {
    const asset = await actor("asset");
    const cat = await prisma.equipmentCategory.findFirstOrThrow();
    const loc = await prisma.location.findFirstOrThrow();
    const e1 = await createEquipment(asset, { name: "A", categoryId: cat.id, registeredAt: "2026-01-01", locationId: loc.id });
    const e2 = await createEquipment(asset, { name: "B", categoryId: cat.id, registeredAt: "2026-01-01", locationId: loc.id });
    const st = await createStocktake(a.warehouse, { kind: "EQUIPMENT", countDate: "2026-10-28", locationId: loc.id });
    expect(st.items.map((i) => i.systemQty.toString())).toEqual(["1", "1"]);
    const [i1, i2] = (await getStocktakeDetail(st.id)).items;
    await expect(recordCounts(a.warehouse, st.id, { items: [{ itemId: i1.id, countedQty: 2 }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await recordCounts(a.warehouse, st.id, {
      items: [
        { itemId: i1.id, countedQty: 1 },
        { itemId: i2.id, countedQty: 0, varianceReason: "ไม่พบที่ชั้นวาง" },
      ],
    });
    await submitStocktake(a.warehouse, st.id);
    await approveStocktake(a.manager, st.id);
    expect([(await prisma.equipment.findUniqueOrThrow({ where: { id: e1.id } })).status, (await prisma.equipment.findUniqueOrThrow({ where: { id: e2.id } })).status]).toEqual([
      "AVAILABLE",
      "AVAILABLE",
    ]);
    expect(await prisma.stockTransaction.count()).toBe(0);
  });

  it("material stocktake over all materials with all=true", async () => {
    await makeMaterial({ onHand: 5 });
    await makeMaterial({ onHand: 7 });
    const st = await createStocktake(a.warehouse, { kind: "MATERIAL", countDate: "2026-10-28", all: true });
    expect(st.items).toHaveLength(2);
  });
});

describe("material edit", () => {
  it("changes master data, never the balance, and audits a diff", async () => {
    const m = await makeMaterial({ onHand: 12, min: 2 });
    await updateMaterial(a.warehouse, m.id, {
      name: "ถุงมือผ้า (แพ็ก)",
      categoryId: m.categoryId,
      unitId: m.unitId,
      minQuantity: 20,
      unitPrice: 18,
      status: "INACTIVE",
      // Even if a client sends a balance, the schema has no such field — it is ignored.
      ...({ quantityOnHand: 999 } as object),
    });
    const fresh = await prisma.material.findUniqueOrThrow({ where: { id: m.id } });
    expect([fresh.name, fresh.minQuantity.toString(), fresh.status, fresh.quantityOnHand.toString()]).toEqual(["ถุงมือผ้า (แพ็ก)", "20", "INACTIVE", "12"]);
    expect(await ledger(m.id)).toHaveLength(1);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { module: "material", refId: m.id, action: "UPDATE" } });
    expect(Object.keys(log.newValue as object).sort()).toEqual(["minQuantity", "name", "status", "unitPrice"]);
    await expect(updateMaterial(a.employee, m.id, { name: "x", categoryId: m.categoryId, unitId: m.unitId })).rejects.toMatchObject({ status: 403 });
  });
});
