import type { Prisma, PurchaseOrderStatus } from "@prisma/client";
import { assertPeriodOpen } from "@/lib/period";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { dateOnly } from "@/lib/time";
import { dateRange, paged, paging } from "@/lib/api";
import { assertCan, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { D, money, qty, sum, ZERO } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { lockMaterials, lockRow, postStockMovement } from "./stock";
import { assertNotOwnDocument } from "@/lib/self-approval";

const MODULE = "purchase_order";
const nonNeg = z.coerce.number().min(0, "ต้องไม่ติดลบ");

export const poItemSchema = z.object({
  materialId: z.string().optional().nullable(),
  description: z.string().trim().min(1, "กรุณาระบุรายการสินค้า").max(500),
  orderedQty: z.coerce.number().positive("จำนวนต้องมากกว่า 0"),
  unitName: z.string().trim().min(1).max(50),
  unitPrice: nonNeg,
  discount: nonNeg.default(0),
});

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().min(1, "กรุณาเลือกผู้จำหน่าย"),
  orderDate: z.coerce.date(),
  expectedAt: z.coerce.date().optional().nullable(),
  taxAmount: nonNeg.default(0),
  shippingCost: nonNeg.default(0),
  note: z.string().max(1000).optional().nullable(),
  submit: z.boolean().default(false),
  items: z.array(poItemSchema).min(1, "กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ"),
});

/** Delivery note / tax invoice numbers: trimmed, blanks dropped, no duplicates (one receipt may cover several bills). */
const invoiceNos = z
  .array(z.string().trim().max(100, "เลขที่เอกสารยาวเกิน 100 ตัวอักษร"))
  .max(20, "ระบุได้ไม่เกิน 20 เลขที่")
  .default([])
  .transform((list) => [...new Set(list.filter(Boolean))]);

export const receiveGoodsSchema = z.object({
  receivedAt: z.coerce.date().optional(),
  invoiceNos,
  note: z.string().max(1000).optional().nullable(),
  lines: z.array(z.object({ poItemId: z.string(), qty: z.coerce.number().positive("จำนวนรับต้องมากกว่า 0") })).min(1),
});

export const reasonSchema = z.object({ reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000) });

/** Totals shared by create/update so the stored figures always come from one formula (SRS 11.4 step 3). */
export function computePoTotals(items: z.infer<typeof poItemSchema>[], taxAmount: number, shippingCost: number) {
  const lines = items.map((i) => {
    const gross = money(D(i.orderedQty).times(i.unitPrice));
    const discount = money(i.discount);
    if (discount.gt(gross)) throw invalid(`ส่วนลดของ "${i.description}" มากกว่ามูลค่ารายการ`);
    return { ...i, lineTotal: gross.minus(discount) };
  });
  const subtotal = sum(lines.map((l) => l.lineTotal));
  const discountTotal = sum(items.map((i) => money(i.discount)));
  const grandTotal = subtotal.plus(money(taxAmount)).plus(money(shippingCost));
  return { lines, subtotal, discountTotal, grandTotal };
}

async function loadForUpdate(tx: Tx, id: string) {
  if (!(await lockRow(tx, "purchase_orders", id))) throw notFound("ใบสั่งซื้อ");
  return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { items: true, receipts: true } });
}

function assertStatus(current: PurchaseOrderStatus, allowed: PurchaseOrderStatus[], action: string) {
  if (!allowed.includes(current)) throw conflict("INVALID_STATUS", `ไม่สามารถ${action}ได้ เนื่องจากใบสั่งซื้ออยู่ในสถานะ ${current}`);
}

async function setStatus(tx: Tx, actor: Actor, id: string, from: PurchaseOrderStatus, to: PurchaseOrderStatus, note?: string | null) {
  await tx.purchaseOrder.update({ where: { id }, data: { status: to, updatedById: actor.id } });
  await recordStatus(tx, actor, MODULE, id, from, to, note);
}

/**
 * Base units per ordered unit for each line (v1.37), decided by the server from the unit chosen: the material's own
 * unit = 1, one of its pack units = that pack's size. Any other unit on a stock line is refused, so an order written
 * in โหล can no longer be received as if it were คู่. Lines that are not stock items keep 1.
 */
async function lineFactors(tx: Tx, lines: { materialId?: string | null; unitName: string; description: string }[]) {
  const ids = [...new Set(lines.map((l) => l.materialId).filter((x): x is string => !!x))];
  const mats = new Map(
    (await tx.material.findMany({ where: { id: { in: ids } }, include: { unit: true, packUnits: true } })).map((m) => [m.id, m]),
  );
  return lines.map((l) => {
    if (!l.materialId) return 1;
    const m = mats.get(l.materialId);
    if (!m) throw invalid("มีรหัสวัสดุที่ไม่พบในระบบ");
    const unit = l.unitName.trim();
    if (unit === m.unit.name) return 1;
    const pack = m.packUnits.find((p) => p.name === unit);
    if (pack) return Number(pack.factor);
    const allowed = [m.unit.name, ...m.packUnits.map((p) => p.name)].join(", ");
    throw invalid(`“${l.description}”: หน่วย “${unit}” ไม่ใช่หน่วยของวัสดุนี้ (ใช้ได้: ${allowed}) — เพิ่มหน่วยบรรจุได้ที่หน้าวัสดุ`);
  });
}

/** Creating or approving a PO never touches stock (SRS 11.6). */
export async function createPurchaseOrder(actor: Actor, input: z.input<typeof createPurchaseOrderSchema>) {
  assertCan(actor, "po:write");
  const data = createPurchaseOrderSchema.parse(input);
  const totals = computePoTotals(data.items, data.taxAmount, data.shippingCost);

  return inTransaction(async (tx) => {
    const supplier = await tx.supplier.findUnique({ where: { id: data.supplierId } });
    if (!supplier || !supplier.isActive) throw invalid("ไม่พบผู้จำหน่ายหรือผู้จำหน่ายถูกปิดใช้งาน");
    const materialIds = data.items.map((i) => i.materialId).filter((x): x is string => !!x);
    if (materialIds.length) {
      const found = await tx.material.count({ where: { id: { in: materialIds } } });
      if (found !== new Set(materialIds).size) throw invalid("มีรหัสวัสดุที่ไม่พบในระบบ");
    }

    const factors = await lineFactors(tx, totals.lines);
    const status: PurchaseOrderStatus = data.submit ? "PENDING_APPROVAL" : "DRAFT";
    const po = await tx.purchaseOrder.create({
      data: {
        docNo: await nextDocNo(tx, "PO", data.orderDate),
        orderDate: data.orderDate,
        expectedAt: data.expectedAt ?? null,
        preparedById: actor.id,
        supplierId: data.supplierId,
        taxAmount: money(data.taxAmount),
        shippingCost: money(data.shippingCost),
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        grandTotal: totals.grandTotal,
        note: data.note ?? null,
        status,
        createdById: actor.id,
        updatedById: actor.id,
        items: {
          create: totals.lines.map((l, k) => ({
            materialId: l.materialId ?? null,
            description: l.description,
            orderedQty: qty(l.orderedQty),
            unitName: l.unitName,
            unitFactor: qty(factors[k]),
            unitPrice: money(l.unitPrice),
            discount: money(l.discount),
            lineTotal: l.lineTotal,
          })),
        },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, po.id, null, status);
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: po.id, refDocNo: po.docNo, newValue: po });
    return po;
  });
}

export async function submitPurchaseOrder(actor: Actor, id: string) {
  assertCan(actor, "po:write");
  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, id);
    assertStatus(po.status, ["DRAFT"], "ส่งอนุมัติ");
    await setStatus(tx, actor, id, po.status, "PENDING_APPROVAL");
    await writeAudit(tx, actor, { action: "SUBMIT", module: MODULE, refId: id, refDocNo: po.docNo });
  });
}

export async function approvePurchaseOrder(actor: Actor, id: string, note?: string) {
  assertCan(actor, "po:approve");
  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, id);
    await assertNotOwnDocument(tx, actor.id, po.preparedById, "อนุมัติใบสั่งซื้อที่ตนเองจัดทำ");
    assertStatus(po.status, ["PENDING_APPROVAL"], "อนุมัติ");
    await tx.purchaseOrder.update({ where: { id }, data: { approverId: actor.id, approvedAt: new Date() } });
    await setStatus(tx, actor, id, po.status, "APPROVED", note);
    await writeAudit(tx, actor, { action: "APPROVE", module: MODULE, refId: id, refDocNo: po.docNo, note });
  });
}

/** "ยืนยันการสั่งซื้อ" — the PO has been sent to the supplier. Goods can be received from here on. */
export async function markPurchaseOrderOrdered(actor: Actor, id: string) {
  assertCan(actor, "po:write");
  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, id);
    assertStatus(po.status, ["APPROVED"], "ยืนยันการสั่งซื้อ");
    await setStatus(tx, actor, id, po.status, "ORDERED");
    await writeAudit(tx, actor, { action: "STATUS_CHANGE", module: MODULE, refId: id, refDocNo: po.docNo, newValue: { status: "ORDERED" } });
  });
}

/**
 * Receive goods, possibly partially and many times (SRS 11.5, Test 3).
 * - Each call creates its own goods receipt (GR-…) as the reference document.
 * - Stock increases only by the quantity received now.
 * - Over-receipt is refused (assumption A5).
 * - Expense value (A1/A2): received qty × net unit price, plus PO-level tax and shipping allocated by value;
 *   the final receipt takes the rounding remainder so receipts always sum to the PO's tax and shipping exactly.
 */
export async function receiveGoods(actor: Actor, poId: string, input: z.input<typeof receiveGoodsSchema>) {
  assertCan(actor, "po:receive");
  const data = receiveGoodsSchema.parse(input);
  const lineIds = data.lines.map((l) => l.poItemId);
  if (new Set(lineIds).size !== lineIds.length) throw invalid("มีรายการซ้ำในการรับสินค้า");
  const receivedAt = data.receivedAt ?? new Date();

  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, poId);
    assertStatus(po.status, ["ORDERED", "PARTIALLY_RECEIVED"], "รับสินค้า");
    await assertPeriodOpen(tx, receivedAt, "การรับสินค้า");
    const items = new Map(po.items.map((i) => [i.id, i]));
    await lockMaterials(tx, data.lines.map((l) => items.get(l.poItemId)?.materialId ?? "").filter(Boolean));

    const prepared = data.lines.map((line) => {
      const item = items.get(line.poItemId);
      if (!item) throw invalid("มีรายการที่ไม่อยู่ในใบสั่งซื้อนี้");
      const amount = qty(line.qty);
      const outstanding = D(item.orderedQty).minus(item.receivedQty);
      if (amount.gt(outstanding)) {
        throw conflict("OVER_RECEIPT", `"${item.description}" รับเกินจำนวนที่สั่ง (ค้างรับ ${outstanding.toString()})`, { poItemId: item.id });
      }
      const netUnit = D(item.lineTotal).div(item.orderedQty);
      // Value by cumulative difference: Σ receipts of a line always equals lineTotal exactly once fully received.
      const cumulative = (q: typeof ZERO) => (q.gte(item.orderedQty) ? D(item.lineTotal) : money(q.times(netUnit)));
      const value = cumulative(D(item.receivedQty).plus(amount)).minus(cumulative(D(item.receivedQty)));
      return { item, amount, netUnit, value };
    });

    const goodsValue = sum(prepared.map((p) => p.value));
    const fullyReceivedAfter = po.items.every((i) => {
      const p = prepared.find((x) => x.item.id === i.id);
      return D(i.receivedQty).plus(p?.amount ?? 0).gte(i.orderedQty);
    });
    const prevTax = sum(po.receipts.map((r) => r.allocatedTax));
    const prevShip = sum(po.receipts.map((r) => r.allocatedShipping));
    const share = (total: typeof ZERO, prev: typeof ZERO) =>
      fullyReceivedAfter ? total.minus(prev) : po.subtotal.isZero() ? ZERO : money(total.times(goodsValue).div(po.subtotal));
    const allocatedTax = share(po.taxAmount, prevTax);
    const allocatedShipping = share(po.shippingCost, prevShip);

    const gr = await tx.goodsReceipt.create({
      data: {
        docNo: await nextDocNo(tx, "GR", receivedAt),
        purchaseOrderId: po.id,
        receivedAt,
        receiverId: actor.id,
        goodsValue,
        allocatedTax,
        allocatedShipping,
        totalValue: goodsValue.plus(allocatedTax).plus(allocatedShipping),
        invoiceNos: data.invoiceNos,
        note: data.note ?? null,
        createdById: actor.id,
      },
    });

    for (const p of prepared) {
      const stockTx = p.item.materialId
        ? await postStockMovement(tx, {
            materialId: p.item.materialId,
            type: "RECEIPT",
            // Ordered in packs: stock and cost are kept per base unit (5 โหล → 60 คู่ at 1/12 of the price).
            qtyChange: p.amount.times(p.item.unitFactor),
            unitCost: money(p.netUnit.div(p.item.unitFactor)),
            refModule: "goods_receipt",
            refId: gr.id,
            refDocNo: gr.docNo,
            refItemId: p.item.id,
            performedById: actor.id,
            occurredAt: receivedAt,
            note: `รับตาม ${po.docNo}`,
          })
        : null;
      await tx.goodsReceiptItem.create({
        data: {
          goodsReceiptId: gr.id,
          purchaseOrderItemId: p.item.id,
          materialId: p.item.materialId,
          receivedQty: p.amount,
          unitPrice: money(p.netUnit),
          amount: p.value,
          stockTxId: stockTx?.id ?? null,
        },
      });
      await tx.purchaseOrderItem.update({ where: { id: p.item.id }, data: { receivedQty: D(p.item.receivedQty).plus(p.amount) } });
    }

    const next: PurchaseOrderStatus = fullyReceivedAfter ? "RECEIVED" : "PARTIALLY_RECEIVED";
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { lastReceivedAt: receivedAt } });
    if (next !== po.status) await setStatus(tx, actor, po.id, po.status, next, `รับสินค้า ${gr.docNo}`);
    await writeAudit(tx, actor, { action: "RECEIVE", module: MODULE, refId: po.id, refDocNo: po.docNo, newValue: { goodsReceipt: gr.docNo, lines: data.lines } });
    return { goodsReceipt: gr, status: next };
  });
}

export const receiptInvoicesSchema = z.object({ invoiceNos });

/** Correct or add delivery note / tax invoice numbers after the receipt was recorded (quantities never change). */
export async function updateReceiptInvoices(actor: Actor, receiptId: string, input: z.input<typeof receiptInvoicesSchema>) {
  assertCan(actor, "po:receive");
  const data = receiptInvoicesSchema.parse(input);
  return inTransaction(async (tx) => {
    const gr = await tx.goodsReceipt.findUnique({ where: { id: receiptId } });
    if (!gr) throw notFound("ใบรับสินค้า");
    const after = await tx.goodsReceipt.update({ where: { id: receiptId }, data: { invoiceNos: data.invoiceNos } });
    await writeAudit(tx, actor, { action: "UPDATE", module: MODULE, refId: gr.purchaseOrderId, refDocNo: gr.docNo, oldValue: { invoiceNos: gr.invoiceNos }, newValue: { invoiceNos: after.invoiceNos } });
    return after;
  });
}

/**
 * Cancel a PO. With nothing received it becomes CANCELLED.
 * With partial receipts it is closed short (A10): status RECEIVED + closedShortAt, so received value stays
 * an expense and the outstanding balance stops counting as "รอรับสินค้า".
 */
export async function cancelPurchaseOrder(actor: Actor, id: string, input: z.input<typeof reasonSchema>) {
  assertCan(actor, "po:write");
  const { reason } = reasonSchema.parse(input);
  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, id);
    assertStatus(po.status, ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ORDERED", "PARTIALLY_RECEIVED"], "ยกเลิก");
    const anyReceived = po.items.some((i) => i.receivedQty.gt(0));
    if (anyReceived) {
      await tx.purchaseOrder.update({ where: { id }, data: { closedShortAt: new Date() } });
      await setStatus(tx, actor, id, po.status, "RECEIVED", `ปิดยอดค้างรับ: ${reason}`);
    } else {
      await setStatus(tx, actor, id, po.status, "CANCELLED", reason);
    }
    await writeAudit(tx, actor, { action: "CANCEL", module: MODULE, refId: id, refDocNo: po.docNo, note: reason });
    return { closedShort: anyReceived };
  });
}

/** The preparer may change a PO until it is approved; totals are recomputed from the same formula as create. */
export async function updatePurchaseOrder(actor: Actor, id: string, input: z.input<typeof createPurchaseOrderSchema>) {
  assertCan(actor, "po:write");
  const data = createPurchaseOrderSchema.parse(input);
  const totals = computePoTotals(data.items, data.taxAmount, data.shippingCost);
  return inTransaction(async (tx) => {
    const po = await loadForUpdate(tx, id);
    assertStatus(po.status, ["DRAFT", "PENDING_APPROVAL"], "แก้ไข");
    const supplier = await tx.supplier.findUnique({ where: { id: data.supplierId } });
    if (!supplier || !supplier.isActive) throw invalid("ไม่พบผู้จำหน่ายหรือผู้จำหน่ายถูกปิดใช้งาน");
    const factors = await lineFactors(tx, totals.lines);
    await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
    await tx.purchaseOrder.update({
      where: { id },
      data: {
        supplierId: data.supplierId,
        orderDate: data.orderDate,
        expectedAt: data.expectedAt ?? null,
        taxAmount: money(data.taxAmount),
        shippingCost: money(data.shippingCost),
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        grandTotal: totals.grandTotal,
        note: data.note ?? null,
        updatedById: actor.id,
        items: {
          create: totals.lines.map((l, k) => ({
            materialId: l.materialId ?? null,
            description: l.description,
            orderedQty: qty(l.orderedQty),
            unitName: l.unitName,
            unitFactor: qty(factors[k]),
            unitPrice: money(l.unitPrice),
            discount: money(l.discount),
            lineTotal: l.lineTotal,
          })),
        },
      },
    });
    if (data.submit && po.status === "DRAFT") await setStatus(tx, actor, id, "DRAFT", "PENDING_APPROVAL");
    await writeAudit(tx, actor, { action: "UPDATE", module: MODULE, refId: id, refDocNo: po.docNo, oldValue: { grandTotal: po.grandTotal }, newValue: { grandTotal: totals.grandTotal, items: data.items } });
    return { id };
  });
}

/** Value still to be received on a PO: grand total minus everything already received (SRS 11.6, 12.4 D). */
export const outstandingValue = (po: { grandTotal: Prisma.Decimal; receipts: { totalValue: Prisma.Decimal }[] }) =>
  po.grandTotal.minus(sum(po.receipts.map((r) => r.totalValue)));

export async function listPurchaseOrders(query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const q = query.get("q");
  const status = query.get("status");
  const where: Prisma.PurchaseOrderWhereInput = {
    ...(status === "AWAITING" ? { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } } : status ? { status: status as PurchaseOrderStatus } : {}),
    ...(query.get("supplierId") ? { supplierId: query.get("supplierId")! } : {}),
    ...(range ? { orderDate: dateOnly(range) } : {}),
    ...(q ? { OR: [{ docNo: { contains: q, mode: "insensitive" } }, { items: { some: { description: { contains: q, mode: "insensitive" } } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where,
      orderBy: [{ orderDate: "desc" }, { docNo: "desc" }],
      skip: p.skip,
      take: p.take,
      include: { supplier: { select: { name: true } }, items: { select: { id: true } }, receipts: { select: { totalValue: true } } },
    }),
    prisma.purchaseOrder.count({ where }),
  ]);
  return paged(
    rows.map((po) => ({ ...po, received: sum(po.receipts.map((r) => r.totalValue)), outstanding: outstandingValue(po) })),
    total,
    p,
  );
}

export async function getPurchaseOrderDetail(id: string) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: true,
      items: { include: { material: { select: { code: true, name: true, unit: { select: { name: true } } } } }, orderBy: { id: "asc" } },
      receipts: { orderBy: { receivedAt: "asc" }, include: { items: true } },
    },
  });
  if (!po) throw notFound("ใบสั่งซื้อ");
  const [history, files] = await Promise.all([
    prisma.statusHistory.findMany({ where: { module: MODULE, refId: id }, orderBy: { createdAt: "asc" } }),
    prisma.attachment.findMany({ where: { module: "goods_receipt", refId: { in: po.receipts.map((r) => r.id) } }, orderBy: { createdAt: "asc" } }),
  ]);
  const userIds = [po.preparedById, po.approverId, ...po.receipts.map((r) => r.receiverId), ...history.map((h) => h.actorId)];
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(userIds.filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } });
  const receiptFiles = (receiptId: string) => files.filter((f) => f.refId === receiptId);
  return { ...po, history, receiptFiles, outstanding: outstandingValue(po), name: new Map(users.map((u) => [u.id, u.fullName])) };
}
