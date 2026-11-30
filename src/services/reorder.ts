import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { assertCan, type Actor } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { D, ZERO } from "@/lib/decimal";
import { invalid } from "@/lib/errors";
import { createPurchaseOrder } from "./purchasing";

/**
 * Reorder (สั่งซื้อจากรายการวัสดุใกล้หมด): materials at or below their minimum, what is already on order, a suggested
 * quantity, and the price / shop to buy from. The suggestion tops stock up to twice the minimum, counting what is
 * already ordered and not yet received, so the same shortage is never ordered twice.
 */
const OPEN_PO = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "ORDERED",
  "PARTIALLY_RECEIVED",
] as const;
export const VAT_RATE = 0.07;

export interface ReorderLine {
  materialId: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  onHand: number;
  min: number;
  /** Ordered on open purchase orders and not yet received. */
  onOrder: number;
  onOrderDocs: string[];
  suggested: number;
  unitPrice: number;
  /** Where the price came from: the last purchase order, or the material's own price. */
  priceFrom: "last-po" | "material";
  supplierId: string | null;
  supplierName: string | null;
  outOfStock: boolean;
}

const n = (v: Prisma.Decimal | number | null | undefined) =>
  v == null ? 0 : Number(v.toString());

/** Suggested order: up to twice the minimum, less what is on hand and on order; at least 1 when nothing is on order. */
export function suggestQty(onHand: number, min: number, onOrder: number) {
  const target = Math.max(min * 2, min + 1);
  const need = Math.ceil(target - onHand - onOrder);
  return onOrder > 0 ? Math.max(0, need) : Math.max(1, need);
}

export async function reorderSuggestions(): Promise<ReorderLine[]> {
  const low = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM materials WHERE status = 'ACTIVE' AND reuse_of_id IS NULL AND quantity_on_hand <= min_quantity`;
  if (!low.length) return [];
  const ids = low.map((r) => r.id);
  const [materials, openItems, lastItems, suppliers] = await Promise.all([
    prisma.material.findMany({
      where: { id: { in: ids } },
      include: { unit: true, category: true },
      orderBy: [{ category: { name: "asc" } }, { code: "asc" }],
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        materialId: { in: ids },
        purchaseOrder: { status: { in: [...OPEN_PO] } },
      },
      select: {
        materialId: true,
        orderedQty: true,
        receivedQty: true,
        purchaseOrder: { select: { docNo: true } },
      },
    }),
    // Newest purchase line of each material (any status but cancelled): its price and shop.
    prisma.purchaseOrderItem.findMany({
      where: {
        materialId: { in: ids },
        purchaseOrder: { status: { not: "CANCELLED" } },
      },
      orderBy: { purchaseOrder: { orderDate: "desc" } },
      distinct: ["materialId"],
      select: {
        materialId: true,
        unitPrice: true,
        purchaseOrder: { select: { supplierId: true } },
      },
    }),
    prisma.supplier.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
    }),
  ]);
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
  const onOrder = new Map<string, { qty: Prisma.Decimal; docs: Set<string> }>();
  for (const i of openItems) {
    const left = D(i.orderedQty).minus(i.receivedQty);
    if (left.lte(0)) continue;
    const o = onOrder.get(i.materialId!) ?? {
      qty: ZERO,
      docs: new Set<string>(),
    };
    o.qty = o.qty.plus(left);
    o.docs.add(i.purchaseOrder.docNo);
    onOrder.set(i.materialId!, o);
  }
  const last = new Map(lastItems.map((i) => [i.materialId!, i]));
  return materials.map((m) => {
    const o = onOrder.get(m.id);
    const l = last.get(m.id);
    const onHand = n(m.quantityOnHand);
    const min = n(m.minQuantity);
    const ordered = n(o?.qty);
    // The material's main shop first; otherwise the shop it was last bought from (only if still active).
    const supplierId =
      [m.mainSupplierId, l?.purchaseOrder.supplierId].find(
        (s) => s && supplierName.has(s),
      ) ?? null;
    const price = l && n(l.unitPrice) > 0 ? n(l.unitPrice) : n(m.unitPrice);
    return {
      materialId: m.id,
      code: m.code,
      name: m.name,
      category: m.category.name,
      unit: m.unit.name,
      onHand,
      min,
      onOrder: ordered,
      onOrderDocs: [...(o?.docs ?? [])],
      suggested: suggestQty(onHand, min, ordered),
      unitPrice: price,
      priceFrom: l && n(l.unitPrice) > 0 ? "last-po" : "material",
      supplierId,
      supplierName: supplierId ? supplierName.get(supplierId)! : null,
      outOfStock: onHand <= 0,
    };
  });
}

export const createReorderSchema = z.object({
  vat: z.boolean().default(true),
  lines: z
    .array(
      z.object({
        materialId: z.string().min(1),
        supplierId: z.string().min(1, "กรุณาเลือกร้านค้าให้ทุกรายการที่เลือก"),
        qty: z.coerce.number().positive("จำนวนต้องมากกว่า 0"),
        unitPrice: z.coerce.number().min(0, "ราคาต้องไม่ติดลบ"),
      }),
    )
    .min(1, "กรุณาเลือกรายการอย่างน้อย 1 รายการ")
    .max(300),
});

/** One draft purchase order per shop from the ticked lines (draft = still editable and must be submitted for approval). */
export async function createReorderPurchaseOrders(
  actor: Actor,
  input: z.input<typeof createReorderSchema>,
) {
  assertCan(actor, "po:write");
  const data = createReorderSchema.parse(input);
  if (new Set(data.lines.map((l) => l.materialId)).size !== data.lines.length)
    throw invalid("มีวัสดุซ้ำในรายการ");
  const materials = new Map(
    (
      await prisma.material.findMany({
        where: { id: { in: data.lines.map((l) => l.materialId) } },
        include: { unit: true },
      })
    ).map((m) => [m.id, m]),
  );
  const bySupplier = new Map<string, typeof data.lines>();
  for (const l of data.lines) {
    if (!materials.has(l.materialId)) throw invalid("มีรหัสวัสดุที่ไม่พบในระบบ");
    bySupplier.set(l.supplierId, [...(bySupplier.get(l.supplierId) ?? []), l]);
  }
  const created: {
    id: string;
    docNo: string;
    supplierId: string;
    items: number;
    grandTotal: string;
  }[] = [];
  for (const [supplierId, lines] of bySupplier) {
    const subtotal = lines.reduce(
      (s, l) => s + Math.round(l.qty * l.unitPrice * 100) / 100,
      0,
    );
    const po = await createPurchaseOrder(actor, {
      supplierId,
      orderDate: new Date(),
      taxAmount: data.vat ? Math.round(subtotal * VAT_RATE * 100) / 100 : 0,
      note: "สร้างจากรายการวัสดุใกล้หมด",
      items: lines.map((l) => {
        const m = materials.get(l.materialId)!;
        return {
          materialId: m.id,
          description: `${m.code} ${m.name}`,
          orderedQty: l.qty,
          unitName: m.unit.name,
          unitPrice: l.unitPrice,
        };
      }),
    });
    created.push({
      id: po.id,
      docNo: po.docNo,
      supplierId,
      items: lines.length,
      grandTotal: po.grandTotal.toString(),
    });
  }
  return { created };
}
