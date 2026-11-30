import type { LoanStatus, RequisitionStatus } from "@prisma/client";
import type { Tx } from "@/lib/db";
import type { Actor } from "@/lib/authz";
import { recordStatus } from "@/lib/audit";
import { D } from "@/lib/decimal";

/** Equipment has left the store (whether or not it has come back since). */
export const LOAN_HANDED_OVER: LoanStatus[] = ["ON_LOAN", "PARTIALLY_RETURNED", "RETURNED"];

/**
 * Hand-over progress of one document covering both parts (shared by material issue and equipment hand-over):
 *   ISSUED            every approved material line fully issued AND the equipment (if any) handed over
 *   PARTIALLY_ISSUED  something handed over, not everything
 *   APPROVED          nothing handed over yet
 * Returns of equipment do not change it — they show on the equipment part's own status.
 */
export async function syncRequisitionProgress(tx: Tx, actor: Actor, id: string): Promise<RequisitionStatus> {
  const req = await tx.requisition.findUniqueOrThrow({ where: { id }, include: { items: true, loan: { select: { status: true } } } });
  if (!["APPROVED", "PARTIALLY_ISSUED", "ISSUED"].includes(req.status)) return req.status;
  const loan = req.loan && req.loan.status !== "CANCELLED" ? req.loan : null;
  const equipmentOut = !!loan && LOAN_HANDED_OVER.includes(loan.status);
  const materialsDone = req.items.every((i) => D(i.issuedQty).gte(i.approvedQty ?? 0));
  const anyHanded = req.items.some((i) => D(i.issuedQty).gt(0)) || equipmentOut;
  const next: RequisitionStatus = materialsDone && (!loan || equipmentOut) ? "ISSUED" : anyHanded ? "PARTIALLY_ISSUED" : "APPROVED";
  if (next !== req.status) {
    await tx.requisition.update({ where: { id }, data: { status: next, updatedById: actor.id } });
    await recordStatus(tx, actor, "requisition", id, req.status, next);
  }
  return next;
}
