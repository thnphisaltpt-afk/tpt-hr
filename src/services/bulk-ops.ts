import { z } from "zod";
import { assertCan, can, type Actor } from "@/lib/authz";
import { D } from "@/lib/decimal";
import { prisma } from "@/lib/db";
import { AppError, invalid } from "@/lib/errors";
import { changeEquipmentStatus } from "./equipment";
import { issueLoan, returnLoan } from "./loan";
import { transitionMaintenance } from "./maintenance";
import { acceptMaterialReturn } from "./material-return";
import { cancelPurchaseOrder, receiveGoods } from "./purchasing";
import { cancelRequisition, issueRequisition } from "./requisition";

/**
 * Work on many documents at once (v1.33): issue, receive, return, approve, inspect, change status, cancel drafts.
 * Each document goes through the very same service call as on its own page (own transaction, same checks); one that
 * cannot be done is reported with the reason and skipped, the others still go through.
 */
export const bulkSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, "กรุณาเลือกอย่างน้อย 1 รายการ")
    .max(200, "ทำได้ครั้งละไม่เกิน 200 รายการ"),
  note: z.string().trim().max(1000).optional(),
  choice: z.string().optional(),
});
export type BulkInput = z.input<typeof bulkSchema>;

export interface BulkOutcome {
  approved: string[];
  failed: { docNo: string; reason: string }[];
}

async function each(
  ids: string[],
  label: Map<string, string>,
  act: (id: string) => Promise<unknown>,
  fallback: string,
): Promise<BulkOutcome> {
  const out: BulkOutcome = { approved: [], failed: [] };
  for (const id of [...new Set(ids)]) {
    const docNo = label.get(id) ?? id;
    try {
      await act(id);
      out.approved.push(docNo);
    } catch (e) {
      out.failed.push({ docNo, reason: e instanceof AppError ? e.message : fallback });
    }
  }
  return out;
}

/** A1 – hand out everything still owed on approved requisitions (materials, and the equipment when allowed). */
async function issueRequisitions(actor: Actor, { ids }: z.output<typeof bulkSchema>) {
  assertCan(actor, "stock:issue");
  const reqs = await prisma.requisition.findMany({
    where: { id: { in: ids } },
    include: { items: true, loan: { select: { id: true, status: true } } },
  });
  const byId = new Map(reqs.map((r) => [r.id, r]));
  return each(
    ids,
    new Map(reqs.map((r) => [r.id, r.docNo])),
    async (id) => {
      const r = byId.get(id);
      if (!r) throw invalid("ไม่พบใบเบิก");
      const lines = r.items
        .map((i) => ({ itemId: i.id, qty: D(i.approvedQty ?? i.requestedQty).minus(i.issuedQty) }))
        .filter((l) => l.qty.gt(0))
        .map((l) => ({ itemId: l.itemId, qty: l.qty.toNumber() }));
      const lendNow = r.loan?.status === "APPROVED" && can(actor, "loan:handle");
      if (!lines.length && !lendNow) throw invalid("ไม่มีวัสดุค้างจ่าย");
      if (lines.length) await issueRequisition(actor, id, { lines });
      if (lendNow) await issueLoan(actor, r.loan!.id);
    },
    "จ่ายไม่สำเร็จ",
  );
}

/** A2 – receive everything still outstanding on ordered purchase orders. */
async function receivePurchaseOrders(actor: Actor, { ids, note }: z.output<typeof bulkSchema>) {
  assertCan(actor, "po:receive");
  const pos = await prisma.purchaseOrder.findMany({ where: { id: { in: ids } }, include: { items: true } });
  const byId = new Map(pos.map((p) => [p.id, p]));
  return each(
    ids,
    new Map(pos.map((p) => [p.id, p.docNo])),
    async (id) => {
      const lines = (byId.get(id)?.items ?? [])
        .map((i) => ({ poItemId: i.id, qty: D(i.orderedQty).minus(i.receivedQty) }))
        .filter((l) => l.qty.gt(0))
        .map((l) => ({ poItemId: l.poItemId, qty: l.qty.toNumber() }));
      if (!lines.length) throw invalid("ไม่มีรายการค้างรับ");
      await receiveGoods(actor, id, { lines, note: note || undefined });
    },
    "รับสินค้าไม่สำเร็จ",
  );
}

/** A3 – take back loan items (ids are loan items), each in the condition it went out in; one return per loan. */
async function returnLoanItems(actor: Actor, { ids }: z.output<typeof bulkSchema>) {
  assertCan(actor, "loan:handle");
  const items = await prisma.loanItem.findMany({
    where: { id: { in: ids }, returnedAt: null },
    include: { loan: { select: { id: true, docNo: true } }, equipment: { select: { code: true } } },
  });
  const byLoan = new Map<string, typeof items>();
  for (const i of items) byLoan.set(i.loanId, [...(byLoan.get(i.loanId) ?? []), i]);
  const out: BulkOutcome = { approved: [], failed: [] };
  const found = new Set(items.map((i) => i.id));
  for (const id of ids) if (!found.has(id)) out.failed.push({ docNo: id, reason: "รับคืนไปแล้วหรือไม่พบรายการ" });
  for (const [loanId, list] of byLoan) {
    const docNo = `${list[0].loan.docNo} (${list.map((i) => i.equipment.code).join(", ")})`;
    try {
      await returnLoan(actor, loanId, {
        items: list.map((i) => ({
          loanItemId: i.id,
          conditionAfter: i.conditionBefore === "LOST" ? "GOOD" : i.conditionBefore,
        })),
      });
      out.approved.push(docNo);
    } catch (e) {
      out.failed.push({ docNo, reason: e instanceof AppError ? e.message : "รับคืนไม่สำเร็จ" });
    }
  }
  return out;
}

/** A4 – approve repair orders waiting for approval (they move on to "กำลังซ่อม"). */
async function approveMaintenance(actor: Actor, { ids, note }: z.output<typeof bulkSchema>) {
  assertCan(actor, "maintenance:approve");
  const rows = await prisma.maintenanceOrder.findMany({ where: { id: { in: ids } }, select: { id: true, docNo: true } });
  return each(
    ids,
    new Map(rows.map((r) => [r.id, r.docNo])),
    (id) => transitionMaintenance(actor, id, { to: "IN_PROGRESS", note: note || undefined }),
    "อนุมัติไม่สำเร็จ",
  );
}

/** B5 – accept material returns as reported: the full quantity back into stock in usable condition. */
async function acceptReturns(actor: Actor, { ids, note }: z.output<typeof bulkSchema>) {
  assertCan(actor, "return:inspect");
  const rows = await prisma.materialReturn.findMany({ where: { id: { in: ids } }, include: { items: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return each(
    ids,
    new Map(rows.map((r) => [r.id, r.docNo])),
    async (id) => {
      const r = byId.get(id);
      if (!r) throw invalid("ไม่พบใบคืนวัสดุ");
      await acceptMaterialReturn(actor, id, {
        items: r.items.map((i) => ({ itemId: i.id, acceptedQty: i.returnQty.toNumber(), condition: "USABLE" as const })),
        note: note || undefined,
      });
    },
    "ตรวจรับไม่สำเร็จ",
  );
}

const STATUS_CHOICES = ["AVAILABLE", "IN_USE", "UNAVAILABLE", "LOST", "RETIRED"] as const;

/** B8 – set the same status on many pieces of equipment (e.g. retire at the year-end register check). */
async function equipmentStatus(actor: Actor, { ids, note, choice }: z.output<typeof bulkSchema>) {
  assertCan(actor, "equipment:write");
  const status = z.enum(STATUS_CHOICES, { errorMap: () => ({ message: "กรุณาเลือกสถานะใหม่" }) }).parse(choice);
  if (status === "RETIRED") assertCan(actor, "equipment:retire");
  if (!note) throw invalid("กรุณาระบุเหตุผลในการเปลี่ยนสถานะ");
  const rows = await prisma.equipment.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } });
  return each(
    ids,
    new Map(rows.map((r) => [r.id, r.code])),
    (id) => changeEquipmentStatus(actor, id, { status, note }),
    "เปลี่ยนสถานะไม่สำเร็จ",
  );
}

const draftReason = (note?: string) => note || "ยกเลิกใบร่างที่ค้าง";

/** C11 – cancel draft requisitions (own drafts; approvers may clear anyone's). */
async function cancelRequisitionDrafts(actor: Actor, { ids, note }: z.output<typeof bulkSchema>) {
  const rows = await prisma.requisition.findMany({ where: { id: { in: ids } }, select: { id: true, docNo: true, status: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return each(
    ids,
    new Map(rows.map((r) => [r.id, r.docNo])),
    async (id) => {
      if (byId.get(id)?.status !== "DRAFT") throw invalid("ไม่ใช่ใบร่าง");
      await cancelRequisition(actor, id, { reason: draftReason(note) });
    },
    "ยกเลิกไม่สำเร็จ",
  );
}

/** C11 – cancel draft purchase orders. */
async function cancelPurchaseOrderDrafts(actor: Actor, { ids, note }: z.output<typeof bulkSchema>) {
  assertCan(actor, "po:write");
  const rows = await prisma.purchaseOrder.findMany({ where: { id: { in: ids } }, select: { id: true, docNo: true, status: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return each(
    ids,
    new Map(rows.map((r) => [r.id, r.docNo])),
    async (id) => {
      if (byId.get(id)?.status !== "DRAFT") throw invalid("ไม่ใช่ใบร่าง");
      await cancelPurchaseOrder(actor, id, { reason: draftReason(note) });
    },
    "ยกเลิกไม่สำเร็จ",
  );
}

export const BULK_ACTIONS = {
  "issue-requisitions": issueRequisitions,
  "receive-purchase-orders": receivePurchaseOrders,
  "return-loan-items": returnLoanItems,
  "approve-maintenance": approveMaintenance,
  "accept-returns": acceptReturns,
  "equipment-status": equipmentStatus,
  "cancel-requisition-drafts": cancelRequisitionDrafts,
  "cancel-purchase-order-drafts": cancelPurchaseOrderDrafts,
} as const;
export type BulkAction = keyof typeof BULK_ACTIONS;
export const isBulkAction = (a: string): a is BulkAction => a in BULK_ACTIONS;

export function runBulk(actor: Actor, action: BulkAction, input: BulkInput) {
  return BULK_ACTIONS[action](actor, bulkSchema.parse(input));
}
