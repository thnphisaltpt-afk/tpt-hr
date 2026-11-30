import { Prisma, type StockTxType } from "@prisma/client";
import { assertPeriodOpen } from "@/lib/period";
import type { Tx } from "@/lib/db";
import { conflict, invalid, notFound } from "@/lib/errors";
import { D } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";

export type StockStatus = "NORMAL" | "AT_MIN" | "BELOW_MIN" | "OUT_OF_STOCK";

/** SRS 6.5. Out-of-stock wins over below-min; AT_MIN and below are shown in red with a warning. */
export function stockStatus(onHand: Prisma.Decimal.Value, min: Prisma.Decimal.Value): StockStatus {
  const q = D(onHand);
  const m = D(min);
  if (q.lte(0)) return "OUT_OF_STOCK";
  if (q.lt(m)) return "BELOW_MIN";
  if (q.eq(m)) return "AT_MIN";
  return "NORMAL";
}

export interface StockMovement {
  materialId: string;
  type: StockTxType;
  /** Signed: positive adds stock, negative removes it. */
  qtyChange: Prisma.Decimal.Value;
  refModule: "requisition" | "goods_receipt" | "material_return" | "stocktake" | "maintenance" | "manual";
  refId: string;
  refDocNo: string;
  refItemId?: string | null;
  performedById: string;
  approvedById?: string | null;
  unitCost?: Prisma.Decimal.Value | null;
  note?: string | null;
  occurredAt?: Date;
}

/**
 * The ONLY code path that changes materials.quantity_on_hand (SRS 6.6 "ห้ามแก้ไขยอดคงเหลือโดยไม่มีประวัติธุรกรรมรองรับ").
 * Locks the material row (SELECT … FOR UPDATE) so concurrent movements serialise, re-checks the
 * balance under the lock, then writes the balance and the ledger row in the caller's transaction.
 * Callers that touch several materials should lock them in a stable order (see lockMaterials).
 */
export async function postStockMovement(tx: Tx, m: StockMovement) {
  const change = D(m.qtyChange);
  if (change.isZero()) throw invalid("จำนวนที่เปลี่ยนแปลงต้องไม่เป็นศูนย์");

  const rows = await tx.$queryRaw<{ code: string; name: string; quantity_on_hand: Prisma.Decimal; status: string }[]>`
    SELECT code, name, quantity_on_hand, status::text AS status FROM materials WHERE id = ${m.materialId} FOR UPDATE`;
  const mat = rows[0];
  if (!mat) throw notFound("วัสดุ");

  const before = D(mat.quantity_on_hand);
  const after = before.plus(change);
  if (after.isNegative()) {
    throw conflict(
      "INSUFFICIENT_STOCK",
      `วัสดุ ${mat.code} ${mat.name} คงเหลือ ${before.toString()} ไม่พอสำหรับจำนวน ${change.abs().toString()}`,
      { materialId: m.materialId, onHand: before.toString(), requested: change.abs().toString() },
    );
  }

  const occurredAt = m.occurredAt ?? new Date();
  await assertPeriodOpen(tx, occurredAt, "ความเคลื่อนไหวสต็อก");
  await tx.material.update({ where: { id: m.materialId }, data: { quantityOnHand: after } });
  return tx.stockTransaction.create({
    data: {
      txNo: await nextDocNo(tx, "STX", occurredAt),
      materialId: m.materialId,
      occurredAt,
      type: m.type,
      qtyBefore: before,
      qtyChange: change,
      qtyAfter: after,
      unitCost: m.unitCost == null ? null : D(m.unitCost),
      refModule: m.refModule,
      refId: m.refId,
      refDocNo: m.refDocNo,
      refItemId: m.refItemId ?? null,
      performedById: m.performedById,
      approvedById: m.approvedById ?? null,
      note: m.note ?? null,
    },
  });
}

/** Lock several materials in id order to avoid deadlocks between concurrent multi-line documents. */
export async function lockMaterials(tx: Tx, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  if (sorted.length === 0) return;
  await tx.$queryRaw`SELECT id FROM materials WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`;
}

/** Lock a document header row; returns false when it does not exist. */
export async function lockRow(tx: Tx, table: "requisitions" | "purchase_orders" | "returns" | "stocktake_sessions" | "loans" | "jobs", id: string) {
  const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
  return rows.length > 0;
}
