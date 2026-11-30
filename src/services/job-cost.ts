import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { D, money, ZERO } from "@/lib/decimal";

export interface JobCost {
  /** Materials issued from stock, at the unit price recorded when issued. */
  materials: Prisma.Decimal;
  /** Leftover materials accepted back into stock (usable), deducted from the job. */
  returned: Prisma.Decimal;
  /** Bills paid in advance by staff (สำรองจ่าย). */
  advance: Prisma.Decimal;
  /** Emergency purchases for the job (ซื้อฉุกเฉิน) — an expense only, never stock. */
  emergency: Prisma.Decimal;
  total: Prisma.Decimal;
}

const empty = (): JobCost => ({ materials: ZERO, returned: ZERO, advance: ZERO, emergency: ZERO, total: ZERO });

/**
 * Cost of each job (one requisition = one job): materials issued − materials returned + advance payments + emergency purchases.
 * Movements made before unit costs were recorded fall back to the material's current unit price.
 * Material values here are for the job only; the monthly expense counts materials when they are purchased, not when issued.
 */
export async function jobCosts(requisitionIds: string[]): Promise<Map<string, JobCost>> {
  const out = new Map(requisitionIds.map((id) => [id, empty()]));
  if (requisitionIds.length === 0) return out;
  const returns = await prisma.materialReturn.findMany({ where: { requisitionId: { in: requisitionIds } }, select: { id: true, requisitionId: true } });
  const returnOf = new Map(returns.map((r) => [r.id, r.requisitionId]));
  const [issues, backs, bills] = await Promise.all([
    prisma.stockTransaction.findMany({
      where: { refModule: "requisition", refId: { in: requisitionIds }, type: "ISSUE" },
      select: { refId: true, qtyChange: true, unitCost: true, material: { select: { unitPrice: true } } },
    }),
    returns.length
      ? prisma.stockTransaction.findMany({
          where: { refModule: "material_return", refId: { in: returns.map((r) => r.id) }, type: "RETURN" },
          select: { refId: true, qtyChange: true, unitCost: true, material: { select: { unitPrice: true } } },
        })
      : [],
    prisma.requisitionExpense.groupBy({ by: ["requisitionId", "kind"], _sum: { amount: true }, where: { requisitionId: { in: requisitionIds } } }),
  ]);
  const value = (t: { qtyChange: Prisma.Decimal; unitCost: Prisma.Decimal | null; material: { unitPrice: Prisma.Decimal } }) => D(t.qtyChange).abs().times(t.unitCost ?? t.material.unitPrice);
  for (const t of issues) {
    const c = out.get(t.refId)!;
    c.materials = c.materials.plus(value(t));
  }
  for (const t of backs) {
    const c = out.get(returnOf.get(t.refId)!)!;
    c.returned = c.returned.plus(value(t));
  }
  for (const b of bills) {
    const c = out.get(b.requisitionId)!;
    if (b.kind === "ADVANCE") c.advance = c.advance.plus(b._sum.amount ?? 0);
    else c.emergency = c.emergency.plus(b._sum.amount ?? 0);
  }
  for (const c of out.values()) {
    c.materials = money(c.materials);
    c.returned = money(c.returned);
    c.total = c.materials.minus(c.returned).plus(c.advance).plus(c.emergency);
  }
  return out;
}

export async function jobCost(requisitionId: string) {
  return (await jobCosts([requisitionId])).get(requisitionId)!;
}
