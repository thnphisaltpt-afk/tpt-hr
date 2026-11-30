import type { RequisitionStatus } from "@prisma/client";
import { assertPeriodOpen } from "@/lib/period";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { money } from "@/lib/decimal";
import { writeAudit } from "@/lib/audit";
import { deleteStoredFile } from "@/lib/storage";
import { todayInput } from "@/lib/format";
import { lockRow } from "./stock";

/**
 * Bills of a job (requisition): advance payments (สำรองจ่าย) and emergency purchases (ซื้อฉุกเฉิน).
 * Recorded once the requisition is approved — emergency purchases may be added after approval without approving again.
 * Bill photos are attachments (module "requisition_expense", kind "bill"), several per bill.
 */
export const EXPENSE_KIND_LABEL = { ADVANCE: "สำรองจ่าย", EMERGENCY: "ซื้อฉุกเฉิน" } as const;
const OPEN: RequisitionStatus[] = ["APPROVED", "PARTIALLY_ISSUED", "ISSUED"];

const text = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional());

export const expenseSchema = z.object({
  kind: z.enum(["ADVANCE", "EMERGENCY"], { errorMap: () => ({ message: "กรุณาเลือกประเภท" }) }),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "กรุณาระบุวันที่จ่าย"),
  billNo: text(100),
  vendor: text(200),
  description: z.string().trim().min(1, "กรุณาระบุว่าซื้ออะไร / จ่ายค่าอะไร").max(500),
  amount: z.coerce.number({ invalid_type_error: "กรุณาระบุจำนวนเงิน" }).positive("จำนวนเงินต้องมากกว่า 0").max(100_000_000),
  note: text(1000),
});

/** The requester, approvers and warehouse staff record the job's bills. */
export function canManageExpenses(actor: Actor, req: { requesterId: string }) {
  return actor.id === req.requesterId || can(actor, "requisition:approve") || can(actor, "stock:issue");
}

async function lockRequisition(tx: Tx, id: string) {
  if (!(await lockRow(tx, "requisitions", id))) throw notFound("ใบเบิก");
  return tx.requisition.findUniqueOrThrow({ where: { id }, select: { id: true, docNo: true, requesterId: true, status: true } });
}

function assertCanWrite(actor: Actor, req: { requesterId: string; status: RequisitionStatus }) {
  if (!canManageExpenses(actor, req)) throw forbidden("บันทึกค่าใช้จ่ายของใบเบิกนี้");
  if (!OPEN.includes(req.status)) throw conflict("INVALID_STATUS", "บันทึกบิลค่าใช้จ่ายได้เมื่อใบเบิกได้รับอนุมัติแล้ว");
}

function parse(input: unknown) {
  const data = expenseSchema.parse(input);
  if (data.paidAt > todayInput()) throw invalid("วันที่จ่ายต้องไม่เป็นวันในอนาคต", [{ path: "paidAt", message: "วันที่จ่ายต้องไม่เป็นวันในอนาคต" }]);
  return { ...data, paidAt: new Date(`${data.paidAt}T00:00:00Z`), amount: money(data.amount) };
}

export async function addRequisitionExpense(actor: Actor, requisitionId: string, input: unknown) {
  const data = parse(input);
  return inTransaction(async (tx) => {
    const req = await lockRequisition(tx, requisitionId);
    assertCanWrite(actor, req);
    await assertPeriodOpen(tx, data.paidAt, "บิลค่าใช้จ่าย");
    const e = await tx.requisitionExpense.create({ data: { ...data, requisitionId, createdById: actor.id, updatedById: actor.id } });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: "requisition",
      refId: requisitionId,
      refDocNo: req.docNo,
      newValue: e,
      note: `บิล${EXPENSE_KIND_LABEL[e.kind]}: ${e.description} ${e.amount.toString()} บาท`,
    });
    return e;
  });
}

export async function updateRequisitionExpense(actor: Actor, id: string, input: unknown) {
  const data = parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.requisitionExpense.findUnique({ where: { id } });
    if (!before) throw notFound("บิลค่าใช้จ่าย");
    const req = await lockRequisition(tx, before.requisitionId);
    assertCanWrite(actor, req);
    await assertPeriodOpen(tx, before.paidAt, "บิลค่าใช้จ่าย");
    await assertPeriodOpen(tx, data.paidAt, "บิลค่าใช้จ่าย");
    const after = await tx.requisitionExpense.update({ where: { id }, data: { ...data, updatedById: actor.id } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "requisition", refId: req.id, refDocNo: req.docNo, oldValue: before, newValue: after, note: "แก้ไขบิลค่าใช้จ่าย" });
    return after;
  });
}

export async function deleteRequisitionExpense(actor: Actor, id: string) {
  const files: string[] = [];
  await inTransaction(async (tx) => {
    const e = await tx.requisitionExpense.findUnique({ where: { id } });
    if (!e) throw notFound("บิลค่าใช้จ่าย");
    const req = await lockRequisition(tx, e.requisitionId);
    assertCanWrite(actor, req);
    await assertPeriodOpen(tx, e.paidAt, "บิลค่าใช้จ่าย");
    const atts = await tx.attachment.findMany({ where: { module: "requisition_expense", refId: id } });
    files.push(...atts.map((a) => a.storageKey));
    await tx.attachment.deleteMany({ where: { module: "requisition_expense", refId: id } });
    await tx.requisitionExpense.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "requisition", refId: req.id, refDocNo: req.docNo, oldValue: e, note: `ลบบิล${EXPENSE_KIND_LABEL[e.kind]}: ${e.description}` });
  });
  await Promise.all(files.map(deleteStoredFile));
}

/** For attachment rules: may this actor add/remove photos of this bill? */
export async function canWriteExpenseFiles(actor: Actor, expenseId: string) {
  const e = await prisma.requisitionExpense.findUnique({ where: { id: expenseId }, select: { requisition: { select: { requesterId: true, status: true } } } });
  if (!e) throw notFound("บิลค่าใช้จ่าย");
  return canManageExpenses(actor, e.requisition) && OPEN.includes(e.requisition.status);
}
