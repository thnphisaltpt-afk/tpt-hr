import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createPurchaseOrder } from "@/services/purchasing";
import {
  createReorderPurchaseOrders,
  reorderSuggestions,
  suggestQty,
} from "@/services/reorder";
import { actors, makeMaterial, resetDb } from "./helpers";

describe("reorder suggestion (pure)", () => {
  it("tops up to twice the minimum, less what is on order", () => {
    expect(suggestQty(3, 10, 0)).toBe(17);
    expect(suggestQty(0, 10, 15)).toBe(5);
    expect(suggestQty(5, 10, 20)).toBe(0); // already covered by an open order
    expect(suggestQty(0, 0, 0)).toBe(1); // no minimum set but out of stock
  });
});

describe("reorder from low stock", () => {
  let a: Awaited<ReturnType<typeof actors>>;
  beforeEach(async () => {
    await resetDb();
    a = await actors();
  });

  it("lists only low materials, counts open orders, and uses the last purchase price and shop", async () => {
    const low = await makeMaterial({ onHand: 2, min: 10, unitPrice: 50 });
    await makeMaterial({ onHand: 100, min: 10 }); // fine, not listed
    const supplier = await prisma.supplier.findFirstOrThrow();
    await createPurchaseOrder(a.purchasing, {
      supplierId: supplier.id,
      orderDate: new Date(),
      items: [
        {
          materialId: low.id,
          description: "x",
          unitName: "ชิ้น",
          orderedQty: 5,
          unitPrice: 62,
        },
      ],
    });

    const lines = await reorderSuggestions();
    expect(lines.map((l) => l.materialId)).toEqual([low.id]);
    expect(lines[0]).toMatchObject({
      onHand: 2,
      min: 10,
      onOrder: 5,
      suggested: 13,
      unitPrice: 62,
      priceFrom: "last-po",
      supplierId: supplier.id,
    });
  });

  it("creates one draft purchase order per shop, with VAT", async () => {
    const m1 = await makeMaterial({ onHand: 0, min: 5, unitPrice: 10 });
    const m2 = await makeMaterial({ onHand: 1, min: 5, unitPrice: 20 });
    const m3 = await makeMaterial({ onHand: 1, min: 5, unitPrice: 30 });
    const [s1, s2] = await prisma.supplier.findMany({
      take: 2,
      orderBy: { code: "asc" },
    });
    const shop2 =
      s2 ??
      (await prisma.supplier.create({
        data: { code: "SUP-T2", name: "ร้านทดสอบ 2" },
      }));

    const r = await createReorderPurchaseOrders(a.purchasing, {
      vat: true,
      lines: [
        { materialId: m1.id, supplierId: s1.id, qty: 10, unitPrice: 10 },
        { materialId: m2.id, supplierId: s1.id, qty: 5, unitPrice: 20 },
        { materialId: m3.id, supplierId: shop2.id, qty: 2, unitPrice: 30 },
      ],
    });
    expect(r.created).toHaveLength(2);
    const pos = await prisma.purchaseOrder.findMany({
      where: { id: { in: r.created.map((c) => c.id) } },
      include: { items: true },
    });
    const first = pos.find((p) => p.supplierId === s1.id)!;
    expect(first.status).toBe("DRAFT");
    expect(first.items).toHaveLength(2);
    expect([
      first.subtotal.toString(),
      first.taxAmount.toString(),
      first.grandTotal.toString(),
    ]).toEqual(["200", "14", "214"]);

    // Now on order: the suggestion for m1 drops (target 10, on order 10).
    const after = await reorderSuggestions();
    expect(after.find((l) => l.materialId === m1.id)?.suggested).toBe(0);
  });

  it("needs purchase-order permission and a shop on every line", async () => {
    const m = await makeMaterial({ onHand: 0, min: 5 });
    const s = await prisma.supplier.findFirstOrThrow();
    await expect(
      createReorderPurchaseOrders(a.employee, {
        lines: [{ materialId: m.id, supplierId: s.id, qty: 1, unitPrice: 1 }],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      createReorderPurchaseOrders(a.purchasing, {
        lines: [{ materialId: m.id, supplierId: "", qty: 1, unitPrice: 1 }],
      }),
    ).rejects.toThrow();
  });
});
