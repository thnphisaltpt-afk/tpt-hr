import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { packBreakdown, parsePackQty, toBase } from "@/lib/pack";
import { setPackUnits } from "@/services/pack-units";
import { approvePurchaseOrder, createPurchaseOrder, markPurchaseOrderOrdered, receiveGoods } from "@/services/purchasing";
import { actors, makeMaterial, onHand, resetDb } from "./helpers";

let a: Awaited<ReturnType<typeof actors>>;
beforeEach(async () => {
  await resetDb();
  a = await actors();
});

describe("pack helpers", () => {
  const packs = [
    { name: "โหล", factor: 12 },
    { name: "กล่อง", factor: 100 },
  ];
  it("converts, reads mixed counts and shows a breakdown", () => {
    expect(toBase(5, "โหล", "คู่", packs)).toBe(60);
    expect(toBase(7, "คู่", "คู่", packs)).toBe(7);
    expect(toBase(1, "ลัง", "คู่", packs)).toBeNull();
    expect(parsePackQty("3 กล่อง 7", "คู่", packs)).toBe(307);
    expect(parsePackQty("2 โหล 5 คู่", "คู่", packs)).toBe(29);
    expect(parsePackQty("40", "คู่", packs)).toBe(40);
    expect(parsePackQty("2 ลัง", "คู่", packs)).toBeNull();
    expect(packBreakdown(65, "คู่", [packs[0]])).toBe("≈ 5 โหล 5 คู่");
    expect(packBreakdown(5, "คู่", packs)).toBe("");
  });
});

describe("ordering and receiving in packs", () => {
  it("receives 5 โหล as 60 in stock at the per-unit cost, and refuses a unit the material does not have", async () => {
    const m = await makeMaterial({ onHand: 0 });
    const base = (await prisma.material.findUniqueOrThrow({ where: { id: m.id }, include: { unit: true } })).unit.name;
    await setPackUnits(a.admin, m.id, { packs: [{ name: "โหล", factor: 12 }] });
    const s = await prisma.supplier.findFirstOrThrow();
    const line = (unitName: string) => ({ materialId: m.id, description: "ถุงมือ", unitName, orderedQty: 5, unitPrice: 240 });

    await expect(
      createPurchaseOrder(a.purchasing, { supplierId: s.id, orderDate: new Date(), items: [line("ลัง")] }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const po = await createPurchaseOrder(a.purchasing, { supplierId: s.id, orderDate: new Date(), submit: true, items: [line("โหล")] });
    expect(po.items[0].unitFactor.toString()).toBe("12");
    await approvePurchaseOrder(a.manager, po.id);
    await markPurchaseOrderOrdered(a.purchasing, po.id);
    await receiveGoods(a.warehouse, po.id, { lines: [{ poItemId: po.items[0].id, qty: 5 }] });

    expect(await onHand(m.id)).toBe("60");
    const tx = await prisma.stockTransaction.findFirstOrThrow({ where: { materialId: m.id, type: "RECEIPT" } });
    expect(tx.unitCost?.toString()).toBe("20");
    // Ordered in the material's own unit: factor 1, as before.
    const po2 = await createPurchaseOrder(a.purchasing, { supplierId: s.id, orderDate: new Date(), items: [line(base)] });
    expect(po2.items[0].unitFactor.toString()).toBe("1");
  });

  it("only material writers can set pack units, and the base unit cannot be a pack", async () => {
    const m = await makeMaterial();
    const base = (await prisma.material.findUniqueOrThrow({ where: { id: m.id }, include: { unit: true } })).unit.name;
    await expect(setPackUnits(a.employee, m.id, { packs: [{ name: "โหล", factor: 12 }] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setPackUnits(a.admin, m.id, { packs: [{ name: base, factor: 10 }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      setPackUnits(a.admin, m.id, { packs: [{ name: "โหล", factor: 12 }, { name: "โหล", factor: 10 }] }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
