import type { Prisma, RequisitionStatus } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, assertOwnerOr, can, type Actor } from "@/lib/authz";
import { dateRange, paged, paging } from "@/lib/api";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { D, qty } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { lockMaterials, lockRow, postStockMovement } from "./stock";
import { assertAfterLastMovement, assertNotBefore, backdate, backdateNote } from "@/lib/backdate";
import { approveLoanTx, createLoanTx, displayLoanStatus, moveLoanWithRequisition, setLoanStatus, updateLoanTx } from "./loan";
import { LOAN_HANDED_OVER, syncRequisitionProgress } from "./requisition-progress";
import { assertNotOwnDocument } from "@/lib/self-approval";
import { checkJobForRequisition } from "./job";

/**
 * One requisition document (ใบเบิก) for the job: materials to issue from stock and/or equipment to lend.
 * The equipment part is a linked loan that keeps the loan rules (availability, reservation, hand-over, return);
 * edit / submit / approve / reject / cancel always move both parts together.
 */
const MODULE = "requisition";
const positiveQty = z.coerce.number().positive("จำนวนต้องมากกว่า 0");
const dateTime = z.union([z.string(), z.date()]).pipe(z.coerce.date({ errorMap: () => ({ message: "วันเวลาไม่ถูกต้อง" }) }));

export const createRequisitionSchema = z
  .object({
    purpose: z.string().trim().min(1, "กรุณาระบุวัตถุประสงค์").max(500),
    departmentId: z.string().optional().nullable(),
    note: z.string().max(1000).optional().nullable(),
    /** The job (งาน) this requisition is for; must be open. Leave empty when the job is not opened yet. */
    jobId: z.preprocess((v) => (v === "" ? null : v), z.string().min(1).nullable().optional()),
    submit: z.boolean().default(false),
    items: z.array(z.object({ materialId: z.string().min(1), requestedQty: positiveQty, note: z.string().max(500).optional() })).default([]),
    /** Equipment to borrow for the job; needs a due date. */
    equipmentIds: z.array(z.string().min(1)).max(50).default([]),
    dueAt: z.preprocess((v) => (v === "" ? null : v), dateTime.nullable().optional()),
    /** When the request was really made (paper forms keyed in later). Blank = now. */
    requestedAt: backdate,
  })
  .superRefine((d, ctx) => {
    if (d.requestedAt && d.dueAt && d.dueAt <= d.requestedAt) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "กำหนดคืนต้องอยู่หลังวันที่ขอเบิก" });
    if (d.items.length === 0 && d.equipmentIds.length === 0) ctx.addIssue({ code: "custom", path: ["items"], message: "กรุณาเลือกวัสดุหรืออุปกรณ์อย่างน้อย 1 รายการ" });
    if (d.equipmentIds.length > 0 && !d.dueAt) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "กรุณาระบุกำหนดคืนอุปกรณ์" });
  });

export const approveRequisitionSchema = z.object({
  items: z.array(z.object({ itemId: z.string(), approvedQty: z.coerce.number().min(0) })).optional(),
  note: z.string().max(1000).optional(),
});

export const issueRequisitionSchema = z.object({
  lines: z.array(z.object({ itemId: z.string(), qty: positiveQty })).min(1, "กรุณาระบุรายการที่จ่าย"),
  note: z.string().max(1000).optional(),
  /** When the material was really handed over. Blank = now. */
  issuedAt: backdate,
});

export const reasonSchema = z.object({ reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000) });

async function loadForUpdate(tx: Tx, id: string) {
  if (!(await lockRow(tx, "requisitions", id))) throw notFound("ใบเบิก");
  return tx.requisition.findUniqueOrThrow({ where: { id }, include: { items: true, loan: true } });
}

function assertStatus(current: RequisitionStatus, allowed: RequisitionStatus[], action: string) {
  if (!allowed.includes(current)) {
    throw conflict("INVALID_STATUS", `ไม่สามารถ${action}ได้ เนื่องจากใบเบิกอยู่ในสถานะ ${current}`);
  }
}

async function setStatus(tx: Tx, actor: Actor, id: string, from: RequisitionStatus, to: RequisitionStatus, note?: string | null) {
  await tx.requisition.update({ where: { id }, data: { status: to, updatedById: actor.id } });
  await recordStatus(tx, actor, MODULE, id, from, to, note);
}

/** The equipment part counts only while it is not cancelled (an edit may have removed all equipment). */
const activeLoan = <L extends { status: string }>(loan: L | null | undefined) => (loan && loan.status !== "CANCELLED" ? loan : null);

/** Material lines must exist, be active and not exceed stock on hand (checked again on issue). */
async function stockProblems(tx: Tx, items: { materialId: string; requestedQty: number }[]) {
  const ids = items.map((i) => i.materialId);
  if (new Set(ids).size !== ids.length) throw invalid("มีรายการวัสดุซ้ำในใบเบิก กรุณารวมเป็นรายการเดียว");
  const materials = await tx.material.findMany({ where: { id: { in: ids } } });
  const byId = new Map(materials.map((m) => [m.id, m]));
  return items.flatMap((i) => {
    const m = byId.get(i.materialId);
    if (!m || m.status !== "ACTIVE") return [`ไม่พบวัสดุหรือวัสดุถูกปิดใช้งาน (${i.materialId})`];
    return D(i.requestedQty).gt(m.quantityOnHand) ? [`${m.code} ${m.name}: ขอ ${i.requestedQty} แต่คงเหลือ ${m.quantityOnHand.toString()}`] : [];
  });
}

/** Step 1–4 of SRS 8.4. Checks stock on hand but does NOT reserve or move stock; equipment is checked for availability. */
export async function createRequisition(actor: Actor, input: z.input<typeof createRequisitionSchema>) {
  assertCan(actor, "requisition:create");
  const data = createRequisitionSchema.parse(input);
  if (data.equipmentIds.length) assertCan(actor, "loan:create", "ยืมอุปกรณ์");

  return inTransaction(async (tx) => {
    const problems = await stockProblems(tx, data.items);
    if (problems.length) throw conflict("INSUFFICIENT_STOCK", "จำนวนที่ขอเบิกเกินจำนวนคงเหลือ", problems);
    const job = await checkJobForRequisition(tx, data.jobId);

    const status: RequisitionStatus = data.submit ? "PENDING_APPROVAL" : "DRAFT";
    const requestedAt = data.requestedAt ?? new Date();
    const docNo = await nextDocNo(tx, "REQ", requestedAt);
    const departmentId = data.departmentId ?? actor.departmentId;
    // The equipment part carries the same document number.
    const loan = data.equipmentIds.length
      ? await createLoanTx(tx, actor, { docNo, purpose: data.purpose, dueAt: data.dueAt!, departmentId, note: data.note ?? null, equipmentIds: data.equipmentIds, status, since: data.requestedAt })
      : null;
    const req = await tx.requisition.create({
      data: {
        docNo,
        requestedAt,
        requesterId: actor.id,
        departmentId,
        purpose: data.purpose,
        note: data.note ?? null,
        status,
        loanId: loan?.id ?? null,
        jobId: job?.id ?? null,
        createdById: actor.id,
        updatedById: actor.id,
        items: { create: data.items.map((i) => ({ materialId: i.materialId, requestedQty: qty(i.requestedQty), note: i.note })) },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, req.id, null, status);
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: req.id, refDocNo: req.docNo, note: backdateNote(data.requestedAt), newValue: { ...req, equipmentIds: data.equipmentIds, dueAt: data.dueAt } });
    return req;
  });
}

export async function submitRequisition(actor: Actor, id: string) {
  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    assertOwnerOr(actor, req.requesterId, "requisition:approve", "ส่งใบเบิกของผู้อื่น");
    assertStatus(req.status, ["DRAFT"], "ส่งอนุมัติ");
    await setStatus(tx, actor, id, req.status, "PENDING_APPROVAL");
    if (activeLoan(req.loan)) await moveLoanWithRequisition(tx, actor, req.loan!.id, "PENDING_APPROVAL");
    await writeAudit(tx, actor, { action: "SUBMIT", module: MODULE, refId: id, refDocNo: req.docNo });
  });
}

/**
 * Approval sets approved quantities only — stock is untouched (SRS 8.5, Test 4) — and reserves the equipment
 * after re-checking it is still available. Both parts are approved together.
 */
export async function approveRequisition(actor: Actor, id: string, input: z.input<typeof approveRequisitionSchema> = {}) {
  assertCan(actor, "requisition:approve");
  const data = approveRequisitionSchema.parse(input);
  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    await assertNotOwnDocument(tx, actor.id, req.requesterId, "อนุมัติใบเบิกของตนเอง");
    assertStatus(req.status, ["PENDING_APPROVAL"], "อนุมัติ");
    const loan = activeLoan(req.loan);
    if (loan) assertCan(actor, "loan:approve", "อนุมัติการยืมอุปกรณ์");

    const overrides = new Map((data.items ?? []).map((i) => [i.itemId, i.approvedQty]));
    for (const key of overrides.keys()) {
      if (!req.items.some((i) => i.id === key)) throw invalid("มีรายการที่ไม่อยู่ในใบเบิกนี้");
    }
    let anyApproved = !!loan;
    for (const item of req.items) {
      const approved = qty(overrides.get(item.id) ?? item.requestedQty);
      if (approved.gt(item.requestedQty)) throw invalid("จำนวนที่อนุมัติต้องไม่เกินจำนวนที่ขอ");
      if (approved.gt(0)) anyApproved = true;
      await tx.requisitionItem.update({ where: { id: item.id }, data: { approvedQty: approved } });
    }
    if (!anyApproved) throw invalid("ไม่มีรายการที่อนุมัติ หากไม่อนุมัติทั้งหมดให้ใช้ปุ่ม 'ไม่อนุมัติ'");
    if (loan) await approveLoanTx(tx, actor, loan.id, data.note);

    await tx.requisition.update({ where: { id }, data: { approverId: actor.id, approvedAt: new Date() } });
    await setStatus(tx, actor, id, req.status, "APPROVED", data.note);
    // Materials all approved at 0 with equipment still to hand over stay "รอจ่าย"; nothing to issue means done.
    await syncRequisitionProgress(tx, actor, id);
    await writeAudit(tx, actor, { action: "APPROVE", module: MODULE, refId: id, refDocNo: req.docNo, newValue: data });
  });
}

export async function rejectRequisition(actor: Actor, id: string, input: z.input<typeof reasonSchema>) {
  assertCan(actor, "requisition:approve");
  const { reason } = reasonSchema.parse(input);
  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    await assertNotOwnDocument(tx, actor.id, req.requesterId, "พิจารณาใบเบิกของตนเอง");
    assertStatus(req.status, ["PENDING_APPROVAL"], "ไม่อนุมัติ");
    await tx.requisition.update({ where: { id }, data: { approverId: actor.id, approvedAt: new Date() } });
    await setStatus(tx, actor, id, req.status, "REJECTED", reason);
    if (activeLoan(req.loan)) await moveLoanWithRequisition(tx, actor, req.loan!.id, "CANCELLED", `ไม่อนุมัติ: ${reason}`, actor.id);
    await writeAudit(tx, actor, { action: "REJECT", module: MODULE, refId: id, refDocNo: req.docNo, note: reason });
  });
}

/** Cancelling before anything is handed over creates no stock transaction (SRS 8.5); bills must be removed first. */
export async function cancelRequisition(actor: Actor, id: string, input: z.input<typeof reasonSchema>) {
  const { reason } = reasonSchema.parse(input);
  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    assertOwnerOr(actor, req.requesterId, "requisition:approve", "ยกเลิกใบเบิกของผู้อื่น");
    assertStatus(req.status, ["DRAFT", "PENDING_APPROVAL", "APPROVED"], "ยกเลิก");
    if (req.items.some((i) => i.issuedQty.gt(0))) throw conflict("ALREADY_ISSUED", "ไม่สามารถยกเลิกได้ เนื่องจากมีการจ่ายวัสดุไปแล้ว");
    const loan = activeLoan(req.loan);
    if (loan && LOAN_HANDED_OVER.includes(loan.status)) throw conflict("ALREADY_ISSUED", "ไม่สามารถยกเลิกได้ เนื่องจากจ่ายอุปกรณ์ไปแล้ว");
    if (await tx.requisitionExpense.count({ where: { requisitionId: id } })) {
      throw conflict("HAS_EXPENSES", "ไม่สามารถยกเลิกได้ เนื่องจากมีบิลค่าใช้จ่ายของงานนี้ กรุณาลบบิลก่อน");
    }
    await setStatus(tx, actor, id, req.status, "CANCELLED", reason);
    if (loan) await moveLoanWithRequisition(tx, actor, loan.id, "CANCELLED", reason);
    await writeAudit(tx, actor, { action: "CANCEL", module: MODULE, refId: id, refDocNo: req.docNo, note: reason });
  });
}

/**
 * Physical issue from the warehouse (SRS 8.4 step 6–8). Stock is cut only by the quantity actually handed over.
 * Locks the requisition first (serialising concurrent issues of the same document), then the materials;
 * postStockMovement re-checks the balance under lock, so two clerks cannot over-issue (Test 13).
 * Each movement records the material's unit price at that moment, so the job cost does not drift with later prices.
 */
export async function issueRequisition(actor: Actor, id: string, input: z.input<typeof issueRequisitionSchema>) {
  assertCan(actor, "stock:issue");
  const data = issueRequisitionSchema.parse(input);
  const lineIds = data.lines.map((l) => l.itemId);
  if (new Set(lineIds).size !== lineIds.length) throw invalid("มีรายการซ้ำในการจ่าย");

  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    assertStatus(req.status, ["APPROVED", "PARTIALLY_ISSUED"], "จ่ายวัสดุ");
    const items = new Map(req.items.map((i) => [i.id, i]));
    await lockMaterials(tx, data.lines.map((l) => items.get(l.itemId)?.materialId ?? ""));
    const prices = new Map(
      (await tx.material.findMany({ where: { id: { in: req.items.map((i) => i.materialId) } }, select: { id: true, unitPrice: true } })).map((m) => [m.id, m.unitPrice]),
    );

    // Backdated issue: not before the request, and not before the latest movement of any material on it.
    const now = data.issuedAt ?? new Date();
    if (data.issuedAt) {
      assertNotBefore(now, req.requestedAt, "วันที่ขอเบิก");
      await assertAfterLastMovement(tx, data.lines.map((l) => items.get(l.itemId)?.materialId ?? ""), now);
    }
    const txs = [];
    for (const line of data.lines) {
      const item = items.get(line.itemId);
      if (!item) throw invalid("มีรายการที่ไม่อยู่ในใบเบิกนี้");
      const amount = qty(line.qty);
      const remaining = D(item.approvedQty ?? 0).minus(item.issuedQty);
      if (amount.gt(remaining)) {
        throw conflict("OVER_ISSUE", `จ่ายเกินจำนวนที่อนุมัติ (คงเหลือให้จ่าย ${remaining.toString()})`, { itemId: item.id });
      }
      txs.push(
        await postStockMovement(tx, {
          materialId: item.materialId,
          type: "ISSUE",
          qtyChange: amount.neg(),
          refModule: MODULE,
          refId: req.id,
          refDocNo: req.docNo,
          refItemId: item.id,
          performedById: actor.id,
          approvedById: req.approverId,
          unitCost: prices.get(item.materialId) ?? null,
          occurredAt: now,
          note: data.note,
        }),
      );
      const issued = D(item.issuedQty).plus(amount);
      await tx.requisitionItem.update({
        where: { id: item.id },
        data: { issuedQty: issued, lastIssuedAt: now, lastIssuerId: actor.id },
      });
      items.set(item.id, { ...item, issuedQty: issued });
    }

    const next = await syncRequisitionProgress(tx, actor, id);
    await writeAudit(tx, actor, {
      action: "ISSUE",
      module: MODULE,
      refId: id,
      refDocNo: req.docNo,
      note: backdateNote(data.issuedAt),
      newValue: { lines: data.lines, stockTxNos: txs.map((t) => t.txNo) },
    });
    return { status: next, transactions: txs };
  });
}

/** Owner, anyone who may read all requisitions, or — for documents with equipment — whoever handles loans. */
function assertCanRead(actor: Actor, req: { requesterId: string; loanId: string | null }) {
  if (actor.id === req.requesterId || can(actor, "requisition:read_all")) return;
  if (req.loanId && (can(actor, "loan:read_all") || can(actor, "loan:handle"))) return;
  throw forbidden("ดูใบเบิกของผู้อื่น");
}
export { assertCanRead as assertCanReadRequisition };

export async function getRequisition(actor: Actor, id: string) {
  const req = await prisma.requisition.findUnique({ where: { id }, include: { items: true, loan: { include: { items: true } } } });
  if (!req) throw notFound("ใบเบิก");
  assertCanRead(actor, req);
  return req;
}

/** The requester may change a requisition until it is approved. Stock and equipment availability are re-checked like on create. */
export async function updateRequisition(actor: Actor, id: string, input: z.input<typeof createRequisitionSchema>) {
  const data = createRequisitionSchema.parse(input);
  return inTransaction(async (tx) => {
    const req = await loadForUpdate(tx, id);
    assertOwnerOr(actor, req.requesterId, "requisition:approve", "แก้ไขใบเบิกของผู้อื่น");
    assertStatus(req.status, ["DRAFT", "PENDING_APPROVAL"], "แก้ไข");
    if (data.equipmentIds.length) assertCan(actor, "loan:create", "ยืมอุปกรณ์");
    const problems = await stockProblems(tx, data.items);
    if (problems.length) throw conflict("INSUFFICIENT_STOCK", "จำนวนที่ขอเบิกเกินจำนวนคงเหลือ", problems);
    // The job is changed only when the form sends one; keeping the current job never needs it to be open.
    const jobId = data.jobId === undefined ? req.jobId : data.jobId;
    if (jobId && jobId !== req.jobId) await checkJobForRequisition(tx, jobId);

    // Equipment part: create, replace, revive (after all equipment was removed once) or drop.
    let loanId = req.loanId;
    if (data.equipmentIds.length) {
      if (!req.loan) {
        const loan = await createLoanTx(tx, actor, {
          docNo: req.docNo,
          purpose: data.purpose,
          dueAt: data.dueAt!,
          departmentId: req.departmentId,
          note: data.note ?? null,
          equipmentIds: data.equipmentIds,
          status: req.status === "PENDING_APPROVAL" ? "PENDING_APPROVAL" : "DRAFT",
          since: data.requestedAt,
        });
        loanId = loan.id;
      } else {
        if (req.loan.status === "CANCELLED") await setLoanStatus(tx, actor, req.loan.id, "CANCELLED", req.status === "PENDING_APPROVAL" ? "PENDING_APPROVAL" : "DRAFT", "เพิ่มอุปกรณ์ในใบเบิกอีกครั้ง");
        await updateLoanTx(tx, actor, req.loan.id, { purpose: data.purpose, dueAt: data.dueAt!, note: data.note ?? null, equipmentIds: data.equipmentIds, since: data.requestedAt });
      }
    } else if (activeLoan(req.loan)) {
      await tx.loanItem.deleteMany({ where: { loanId: req.loan!.id } });
      await setLoanStatus(tx, actor, req.loan!.id, req.loan!.status, "CANCELLED", "นำอุปกรณ์ออกจากใบเบิก");
    }

    await tx.requisitionItem.deleteMany({ where: { requisitionId: id } });
    await tx.requisition.update({
      where: { id },
      data: {
        ...(data.requestedAt ? { requestedAt: data.requestedAt } : {}),
        purpose: data.purpose,
        note: data.note ?? null,
        loanId,
        jobId,
        updatedById: actor.id,
        items: { create: data.items.map((i) => ({ materialId: i.materialId, requestedQty: qty(i.requestedQty), note: i.note })) },
      },
    });
    if (data.submit && req.status === "DRAFT") {
      await setStatus(tx, actor, id, "DRAFT", "PENDING_APPROVAL");
      if (data.equipmentIds.length && loanId) await moveLoanWithRequisition(tx, actor, loanId, "PENDING_APPROVAL");
    }
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: req.docNo,
      oldValue: { purpose: req.purpose, items: req.items.map((i) => ({ materialId: i.materialId, qty: i.requestedQty })) },
      newValue: { purpose: data.purpose, items: data.items, equipmentIds: data.equipmentIds, dueAt: data.dueAt },
    });
    return { id };
  });
}

/** List with server-side filters. Employees see their own; loan handlers also see documents that carry equipment. */
export async function listRequisitions(actor: Actor, query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const q = query.get("q");
  const status = query.get("status");
  const kind = query.get("kind");
  const jobId = query.get("jobId");
  const visibility: Prisma.RequisitionWhereInput = can(actor, "requisition:read_all")
    ? {}
    : can(actor, "loan:read_all") || can(actor, "loan:handle")
      ? { OR: [{ requesterId: actor.id }, { loanId: { not: null } }] }
      : { requesterId: actor.id };
  const where: Prisma.RequisitionWhereInput = {
    AND: [
      visibility,
      status === "TO_ISSUE" ? { status: { in: ["APPROVED", "PARTIALLY_ISSUED"] } } : status ? { status: status as RequisitionStatus } : {},
      range ? { requestedAt: range } : {},
      jobId ? { jobId } : {},
      kind === "EQUIPMENT" ? { loan: { status: { not: "CANCELLED" } } } : kind === "MATERIAL" ? { items: { some: {} } } : {},
      q
        ? {
            OR: [
              { docNo: { contains: q, mode: "insensitive" } },
              { purpose: { contains: q, mode: "insensitive" } },
              { job: { OR: [{ docNo: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } },
              { items: { some: { material: { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } } } },
              { loan: { items: { some: { equipment: { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } } } } },
            ],
          }
        : {},
    ],
  };
  const [rows, total] = await Promise.all([
    prisma.requisition.findMany({
      where,
      orderBy: { requestedAt: "desc" },
      skip: p.skip,
      take: p.take,
      include: {
        items: { include: { material: { select: { code: true, name: true } } } },
        loan: { select: { status: true, dueAt: true, items: { select: { id: true } } } },
        job: { select: { id: true, docNo: true, name: true } },
      },
    }),
    prisma.requisition.count({ where }),
  ]);
  const now = new Date();
  return paged(
    rows.map((r) => ({ ...r, loan: activeLoan(r.loan) ? { ...r.loan!, displayStatus: displayLoanStatus(r.loan!, now) } : null })),
    total,
    p,
  );
}

/** Everything the detail page needs: lines with material and stock, equipment, bills, returns, ledger rows, history. */
export async function getRequisitionDetail(actor: Actor, id: string) {
  const req = await prisma.requisition.findUnique({
    where: { id },
    include: {
      items: { include: { material: { include: { unit: true } } } },
      returns: { orderBy: { createdAt: "desc" } },
      expenses: { orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] },
      job: { select: { id: true, docNo: true, name: true, status: true } },
      loan: { include: { items: { include: { equipment: { include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } } } } } } },
    },
  });
  if (!req) throw notFound("ใบเบิก");
  assertCanRead(actor, req);
  const loan = activeLoan(req.loan);
  const [history, loanHistory, ledger, billFiles, repairs, loanFiles] = await Promise.all([
    prisma.statusHistory.findMany({ where: { module: MODULE, refId: id }, orderBy: { createdAt: "asc" } }),
    req.loanId ? prisma.statusHistory.findMany({ where: { module: "loan", refId: req.loanId }, orderBy: { createdAt: "asc" } }) : [],
    prisma.stockTransaction.findMany({ where: { refModule: MODULE, refId: id }, orderBy: { txNo: "asc" }, include: { material: { select: { code: true } } } }),
    req.expenses.length
      ? prisma.attachment.findMany({ where: { module: "requisition_expense", refId: { in: req.expenses.map((e) => e.id) } }, orderBy: { createdAt: "asc" } })
      : [],
    loan ? prisma.maintenanceOrder.findMany({ where: { sourceLoanItemId: { in: loan.items.map((i) => i.id) } }, select: { id: true, docNo: true, sourceLoanItemId: true } }) : [],
    loan ? prisma.attachment.findMany({ where: { module: "loan", refId: loan.id }, orderBy: { createdAt: "asc" } }) : [],
  ]);
  const userIds = [
    req.requesterId,
    req.approverId,
    loan?.issuerId,
    ...req.items.map((i) => i.lastIssuerId),
    ...(loan?.items.map((i) => i.receiverId) ?? []),
    ...history.map((h) => h.actorId),
    ...loanHistory.map((h) => h.actorId),
    ...ledger.map((l) => l.performedById),
    ...req.expenses.map((e) => e.createdById),
  ];
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(userIds.filter((x): x is string => !!x))] } }, select: { id: true, fullName: true } });
  return {
    ...req,
    loan: loan ? { ...loan, displayStatus: displayLoanStatus(loan) } : null,
    history,
    loanHistory,
    ledger,
    billFiles,
    repairs,
    loanFiles,
    name: new Map(users.map((u) => [u.id, u.fullName])),
  };
}
