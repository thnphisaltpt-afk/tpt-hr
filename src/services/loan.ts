import { Prisma, type EquipmentStatus, type LoanStatus } from "@prisma/client";
import { backdate, backdateNote } from "@/lib/backdate";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, assertOwnerOr, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { dateRange, paged, paging } from "@/lib/api";
import {
  countOpenRepairs,
  OPEN_MAINTENANCE,
  setEquipmentStatus,
} from "./equipment";
import { createMaintenanceOrderTx } from "./maintenance";
import { syncRequisitionProgress } from "./requisition-progress";
import { assertNotOwnDocument } from "@/lib/self-approval";

/**
 * Equipment loans (SRS 9) — separate from leftover-material returns (SRS 10).
 * Flow: DRAFT → PENDING_APPROVAL → APPROVED → ON_LOAN → PARTIALLY_RETURNED → RETURNED; CANCELLED before issue.
 * "เกินกำหนด" is derived (due date passed while items are still out), never stored, so it cannot go stale.
 * Equipment status: ON_LOAN on issue; on return it is decided by the condition recorded and any open repair.
 */
const MODULE = "loan";
const OUT: LoanStatus[] = ["ON_LOAN", "PARTIALLY_RETURNED"];

export const CONDITIONS = ["GOOD", "FAIR", "DAMAGED", "LOST"] as const;

const dateTime = z
  .union([z.string(), z.date()])
  .pipe(z.coerce.date({ errorMap: () => ({ message: "วันเวลาไม่ถูกต้อง" }) }));

export const loanSchema = z.object({
  purpose: z.string().trim().min(1, "กรุณาระบุวัตถุประสงค์").max(500),
  dueAt: dateTime,
  departmentId: z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().nullable().optional(),
  ),
  note: z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(1000).nullable().optional(),
  ),
  submit: z.boolean().default(false),
  equipmentIds: z
    .array(z.string().min(1))
    .min(1, "กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ")
    .max(50),
});

export const issueSchema = z.object({
  items: z
    .array(
      z.object({
        loanItemId: z.string(),
        conditionBefore: z.enum(CONDITIONS).exclude(["LOST"]),
      }),
    )
    .optional(),
  note: z.string().max(1000).optional(),
  /** When the equipment was really handed over. Blank = now. */
  issuedAt: backdate,
});

export const returnSchema = z.object({
  returnedAt: dateTime.optional(),
  receiverId: z.string().optional(),
  items: z
    .array(
      z.object({
        loanItemId: z.string(),
        conditionAfter: z.enum(CONDITIONS),
        note: z.preprocess(
          (v) => (v === "" ? undefined : v),
          z.string().trim().max(1000).optional(),
        ),
        /** For DAMAGED: open a maintenance order in the same step (SRS 9.6). */
        createRepair: z.boolean().default(false),
      }),
    )
    .min(1, "กรุณาเลือกอุปกรณ์ที่รับคืนอย่างน้อย 1 รายการ"),
});

export const reasonSchema = z.object({
  reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000),
});

/** Status to show: stored status, or OVERDUE when the due date has passed with items still out. */
export function displayLoanStatus(
  loan: { status: LoanStatus; dueAt: Date },
  now = new Date(),
): LoanStatus | "OVERDUE" {
  return OUT.includes(loan.status) && loan.dueAt < now
    ? "OVERDUE"
    : loan.status;
}

async function lockLoan(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM loans WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound("ใบยืม");
  return tx.loan.findUniqueOrThrow({
    where: { id },
    include: { items: { include: { equipment: true } } },
  });
}

/** Lock equipment rows in id order (avoids deadlocks between concurrent multi-item loans). */
async function lockEquipment(tx: Tx, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  if (sorted.length)
    await tx.$queryRaw`SELECT id FROM equipment WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`;
}

function assertStatus(
  current: LoanStatus,
  allowed: LoanStatus[],
  action: string,
) {
  if (!allowed.includes(current))
    throw conflict(
      "INVALID_STATUS",
      `ไม่สามารถ${action}ได้ เนื่องจากใบยืมอยู่ในสถานะ ${current}`,
    );
}

export async function setLoanStatus(
  tx: Tx,
  actor: Actor,
  id: string,
  from: LoanStatus,
  to: LoanStatus,
  note?: string | null,
) {
  await tx.loan.update({
    where: { id },
    data: { status: to, updatedById: actor.id },
  });
  await recordStatus(tx, actor, MODULE, id, from, to, note);
}
const setStatus = setLoanStatus;

/**
 * Loans are the equipment part of a requisition (one document). Request-side steps — edit, submit, approve,
 * reject, cancel — happen on that requisition so both parts move together; hand-over and return stay here.
 */
async function assertNotPartOfRequisition(tx: Tx, loanId: string) {
  const req = await tx.requisition.findUnique({
    where: { loanId },
    select: { docNo: true },
  });
  if (req)
    throw conflict(
      "PART_OF_REQUISITION",
      `อุปกรณ์ชุดนี้อยู่ในใบเบิก ${req.docNo} — กรุณาดำเนินการที่ใบเบิก`,
    );
}

/** Create the equipment part inside the caller's transaction (availability is checked here). */
export async function createLoanTx(
  tx: Tx,
  actor: Actor,
  data: {
    docNo: string;
    purpose: string;
    dueAt: Date;
    departmentId: string | null;
    note: string | null;
    equipmentIds: string[];
    status: LoanStatus;
    since?: Date;
  },
) {
  if (new Set(data.equipmentIds).size !== data.equipmentIds.length)
    throw invalid("มีอุปกรณ์ซ้ำในรายการ");
  assertDue(data.dueAt, data.since);
  const problems = await availabilityProblems(tx, data.equipmentIds);
  if (problems.length)
    throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
  const loan = await tx.loan.create({
    data: {
      docNo: data.docNo,
      borrowerId: actor.id,
      departmentId: data.departmentId,
      purpose: data.purpose,
      dueAt: data.dueAt,
      note: data.note,
      status: data.status,
      createdById: actor.id,
      updatedById: actor.id,
      items: {
        create: data.equipmentIds.map((equipmentId) => ({ equipmentId })),
      },
    },
    include: { items: true },
  });
  await recordStatus(tx, actor, MODULE, loan.id, null, data.status);
  return loan;
}

/** Replace the equipment of a not-yet-approved loan (requisition edit). */
/** Due date: in the future, or — for a requisition dated in the past — after that date. */
function assertDue(dueAt: Date, since?: Date) {
  if (since) {
    if (dueAt <= since)
      throw invalid("กำหนดคืนต้องอยู่หลังวันที่ขอเบิก", [
        { path: "dueAt", message: "กำหนดคืนต้องอยู่หลังวันที่ขอเบิก" },
      ]);
  } else if (dueAt <= new Date())
    throw invalid("กำหนดคืนต้องเป็นเวลาในอนาคต", [
      { path: "dueAt", message: "กำหนดคืนต้องเป็นเวลาในอนาคต" },
    ]);
}

export async function updateLoanTx(
  tx: Tx,
  actor: Actor,
  id: string,
  data: {
    purpose: string;
    dueAt: Date;
    note: string | null;
    equipmentIds: string[];
    since?: Date;
  },
) {
  if (new Set(data.equipmentIds).size !== data.equipmentIds.length)
    throw invalid("มีอุปกรณ์ซ้ำในรายการ");
  assertDue(data.dueAt, data.since);
  const loan = await lockLoan(tx, id);
  assertStatus(loan.status, ["DRAFT", "PENDING_APPROVAL"], "แก้ไข");
  const problems = await availabilityProblems(tx, data.equipmentIds, id);
  if (problems.length)
    throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
  await tx.loanItem.deleteMany({ where: { loanId: id } });
  await tx.loan.update({
    where: { id },
    data: {
      purpose: data.purpose,
      dueAt: data.dueAt,
      note: data.note,
      updatedById: actor.id,
      items: {
        create: data.equipmentIds.map((equipmentId) => ({ equipmentId })),
      },
    },
  });
  return loan;
}

/** Approve the equipment part (re-checks availability and reserves it). Approval rights are checked by the caller. */
export async function approveLoanTx(
  tx: Tx,
  actor: Actor,
  id: string,
  note?: string | null,
) {
  const loan = await lockLoan(tx, id);
  assertStatus(loan.status, ["PENDING_APPROVAL"], "อนุมัติ");
  await lockEquipment(
    tx,
    loan.items.map((i) => i.equipmentId),
  );
  const problems = await availabilityProblems(
    tx,
    loan.items.map((i) => i.equipmentId),
    id,
  );
  if (problems.length)
    throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
  await tx.loan.update({
    where: { id },
    data: { approverId: actor.id, approvedAt: new Date() },
  });
  await setStatus(tx, actor, id, loan.status, "APPROVED", note);
}

/** Move the equipment part along with its requisition (submit / reject / cancel); nothing may be out yet. */
export async function moveLoanWithRequisition(
  tx: Tx,
  actor: Actor,
  id: string,
  to: "PENDING_APPROVAL" | "CANCELLED",
  note?: string | null,
  approverId?: string,
) {
  const loan = await lockLoan(tx, id);
  if (to === "PENDING_APPROVAL") assertStatus(loan.status, ["DRAFT"], "ส่งอนุมัติ");
  else
    assertStatus(
      loan.status,
      ["DRAFT", "PENDING_APPROVAL", "APPROVED"],
      "ยกเลิก",
    );
  if (approverId)
    await tx.loan.update({
      where: { id },
      data: { approverId, approvedAt: new Date() },
    });
  await setStatus(tx, actor, id, loan.status, to, note);
}

/**
 * Equipment must be available now and not promised to another approved-but-not-issued loan
 * (one item, one borrower at a time — SRS 9.6, 20.3). Returns problems as readable lines.
 */
async function availabilityProblems(
  tx: Tx,
  equipmentIds: string[],
  excludeLoanId?: string,
) {
  const equipment = await tx.equipment.findMany({
    where: { id: { in: equipmentIds } },
  });
  const byId = new Map(equipment.map((e) => [e.id, e]));
  const reserved = await tx.loanItem.findMany({
    where: {
      equipmentId: { in: equipmentIds },
      loan: {
        status: { in: ["APPROVED", ...OUT] },
        ...(excludeLoanId ? { id: { not: excludeLoanId } } : {}),
      },
    },
    include: { loan: { select: { docNo: true, status: true } } },
  });
  const problems: string[] = [];
  for (const id of equipmentIds) {
    const eq = byId.get(id);
    if (!eq) problems.push(`ไม่พบอุปกรณ์ (${id})`);
    else if (eq.status !== "AVAILABLE")
      problems.push(`${eq.code} ${eq.name}: สถานะ ${eq.status} ไม่พร้อมให้ยืม`);
    const r = reserved.find(
      (x) => x.equipmentId === id && (x.loan.status === "APPROVED" || x.isOut),
    );
    if (eq && r)
      problems.push(
        `${eq.code} ${eq.name}: ถูกจองหรือถูกยืมอยู่ในใบยืม ${r.loan.docNo}`,
      );
  }
  return problems;
}

export async function createLoan(
  actor: Actor,
  input: z.input<typeof loanSchema>,
) {
  assertCan(actor, "loan:create");
  const data = loanSchema.parse(input);
  if (new Set(data.equipmentIds).size !== data.equipmentIds.length)
    throw invalid("มีอุปกรณ์ซ้ำในใบยืม");
  if (data.dueAt <= new Date())
    throw invalid("กำหนดคืนต้องเป็นเวลาในอนาคต", [
      { path: "dueAt", message: "กำหนดคืนต้องเป็นเวลาในอนาคต" },
    ]);
  return inTransaction(async (tx) => {
    const problems = await availabilityProblems(tx, data.equipmentIds);
    if (problems.length)
      throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
    const status: LoanStatus = data.submit ? "PENDING_APPROVAL" : "DRAFT";
    const loan = await tx.loan.create({
      data: {
        docNo: await nextDocNo(tx, "BOR"),
        borrowerId: actor.id,
        departmentId: data.departmentId ?? actor.departmentId,
        purpose: data.purpose,
        dueAt: data.dueAt,
        note: data.note ?? null,
        status,
        createdById: actor.id,
        updatedById: actor.id,
        items: {
          create: data.equipmentIds.map((equipmentId) => ({ equipmentId })),
        },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, loan.id, null, status);
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: MODULE,
      refId: loan.id,
      refDocNo: loan.docNo,
      newValue: loan,
    });
    return loan;
  });
}

/** The borrower may change a loan until it is approved ("แก้ไขตามสิทธิ์", SRS 9.4). */
export async function updateLoan(
  actor: Actor,
  id: string,
  input: z.input<typeof loanSchema>,
) {
  const data = loanSchema.parse(input);
  if (new Set(data.equipmentIds).size !== data.equipmentIds.length)
    throw invalid("มีอุปกรณ์ซ้ำในใบยืม");
  if (data.dueAt <= new Date())
    throw invalid("กำหนดคืนต้องเป็นเวลาในอนาคต", [
      { path: "dueAt", message: "กำหนดคืนต้องเป็นเวลาในอนาคต" },
    ]);
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    await assertNotPartOfRequisition(tx, id);
    assertOwnerOr(actor, loan.borrowerId, "loan:approve", "แก้ไขใบยืมของผู้อื่น");
    assertStatus(loan.status, ["DRAFT", "PENDING_APPROVAL"], "แก้ไข");
    const problems = await availabilityProblems(tx, data.equipmentIds, id);
    if (problems.length)
      throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
    await tx.loanItem.deleteMany({ where: { loanId: id } });
    await tx.loan.update({
      where: { id },
      data: {
        purpose: data.purpose,
        dueAt: data.dueAt,
        note: data.note ?? null,
        updatedById: actor.id,
        items: {
          create: data.equipmentIds.map((equipmentId) => ({ equipmentId })),
        },
      },
    });
    if (data.submit && loan.status === "DRAFT")
      await setStatus(tx, actor, id, "DRAFT", "PENDING_APPROVAL");
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      oldValue: {
        purpose: loan.purpose,
        dueAt: loan.dueAt,
        equipmentIds: loan.items.map((i) => i.equipmentId),
      },
      newValue: {
        purpose: data.purpose,
        dueAt: data.dueAt,
        equipmentIds: data.equipmentIds,
      },
    });
    return { id };
  });
}

export async function submitLoan(actor: Actor, id: string) {
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    await assertNotPartOfRequisition(tx, id);
    assertOwnerOr(actor, loan.borrowerId, "loan:approve", "ส่งใบยืมของผู้อื่น");
    assertStatus(loan.status, ["DRAFT"], "ส่งอนุมัติ");
    await setStatus(tx, actor, id, loan.status, "PENDING_APPROVAL");
    await writeAudit(tx, actor, {
      action: "SUBMIT",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
    });
  });
}

/** Approval re-checks availability: status and reservations may have changed since the request (SRS 9.6). */
export async function approveLoan(actor: Actor, id: string, note?: string) {
  assertCan(actor, "loan:approve");
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    await assertNotPartOfRequisition(tx, id);
    await assertNotOwnDocument(
      tx,
      actor.id,
      loan.borrowerId,
      "อนุมัติใบยืมของตนเอง",
    );
    assertStatus(loan.status, ["PENDING_APPROVAL"], "อนุมัติ");
    await lockEquipment(
      tx,
      loan.items.map((i) => i.equipmentId),
    );
    const problems = await availabilityProblems(
      tx,
      loan.items.map((i) => i.equipmentId),
      id,
    );
    if (problems.length)
      throw conflict("NOT_AVAILABLE", "มีอุปกรณ์ที่ไม่พร้อมให้ยืม", problems);
    await tx.loan.update({
      where: { id },
      data: { approverId: actor.id, approvedAt: new Date() },
    });
    await setStatus(tx, actor, id, loan.status, "APPROVED", note);
    await writeAudit(tx, actor, {
      action: "APPROVE",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      note,
    });
  });
}

/** Reject = cancel with reason (SRS 9.3 has no separate "rejected" status). */
export async function rejectLoan(
  actor: Actor,
  id: string,
  input: z.input<typeof reasonSchema>,
) {
  assertCan(actor, "loan:approve");
  const { reason } = reasonSchema.parse(input);
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    await assertNotPartOfRequisition(tx, id);
    await assertNotOwnDocument(
      tx,
      actor.id,
      loan.borrowerId,
      "พิจารณาใบยืมของตนเอง",
    );
    assertStatus(loan.status, ["PENDING_APPROVAL"], "ไม่อนุมัติ");
    await tx.loan.update({
      where: { id },
      data: { approverId: actor.id, approvedAt: new Date() },
    });
    await setStatus(
      tx,
      actor,
      id,
      loan.status,
      "CANCELLED",
      `ไม่อนุมัติ: ${reason}`,
    );
    await writeAudit(tx, actor, {
      action: "REJECT",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      note: reason,
    });
  });
}

export async function cancelLoan(
  actor: Actor,
  id: string,
  input: z.input<typeof reasonSchema>,
) {
  const { reason } = reasonSchema.parse(input);
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    await assertNotPartOfRequisition(tx, id);
    if (
      actor.id !== loan.borrowerId &&
      !can(actor, "loan:approve") &&
      !can(actor, "loan:handle")
    )
      throw forbidden("ยกเลิกใบยืมของผู้อื่น");
    assertStatus(
      loan.status,
      ["DRAFT", "PENDING_APPROVAL", "APPROVED"],
      "ยกเลิก",
    );
    await setStatus(tx, actor, id, loan.status, "CANCELLED", reason);
    await writeAudit(tx, actor, {
      action: "CANCEL",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      note: reason,
    });
  });
}

/**
 * Hand the equipment over (ผู้จ่ายอุปกรณ์). Locks every item, re-checks it is AVAILABLE with no open repair,
 * marks loan items out (a partial unique index guarantees one open loan per item even under concurrency),
 * and sets the equipment to ON_LOAN.
 */
export async function issueLoan(
  actor: Actor,
  id: string,
  input: z.input<typeof issueSchema> = {},
) {
  assertCan(actor, "loan:handle");
  const data = issueSchema.parse(input);
  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    assertStatus(loan.status, ["APPROVED"], "จ่ายอุปกรณ์");
    await lockEquipment(
      tx,
      loan.items.map((i) => i.equipmentId),
    );
    const conditions = new Map(
      (data.items ?? []).map((i) => [i.loanItemId, i.conditionBefore]),
    );
    const now = data.issuedAt ?? new Date();
    for (const item of loan.items) {
      const eq = await tx.equipment.findUniqueOrThrow({
        where: { id: item.equipmentId },
      });
      if (eq.status !== "AVAILABLE")
        throw conflict(
          "NOT_AVAILABLE",
          `${eq.code} ${eq.name} ไม่พร้อมให้ยืม (สถานะ ${eq.status})`,
        );
      if ((await countOpenRepairs(tx, eq.id)) > 0)
        throw conflict("OPEN_REPAIR", `${eq.code} มีงานซ่อมค้างอยู่`);
      await tx.loanItem.update({
        where: { id: item.id },
        data: {
          isOut: true,
          conditionBefore: conditions.get(item.id) ?? item.conditionBefore,
        },
      });
      await setEquipmentStatus(
        tx,
        actor,
        eq.id,
        eq.status,
        "ON_LOAN",
        `ยืมตาม ${loan.docNo}`,
      );
    }
    await tx.loan.update({
      where: { id },
      data: { loanedAt: now, issuerId: actor.id },
    });
    await setStatus(tx, actor, id, loan.status, "ON_LOAN", data.note);
    await writeAudit(tx, actor, {
      action: "ISSUE",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      note: backdateNote(data.issuedAt),
      newValue: { items: loan.items.map((i) => i.equipment.code) },
    });
    // The requisition this loan belongs to moves to "จ่ายบางส่วน/จ่ายครบ" together with its materials.
    const req = await tx.requisition.findUnique({
      where: { loanId: id },
      select: { id: true },
    });
    if (req) await syncRequisitionProgress(tx, actor, req.id);
  });
}

/**
 * Receive equipment back, possibly part of the loan at a time (SRS 9.5–9.6).
 * Equipment status after return:
 *   LOST                         → LOST
 *   DAMAGED + createRepair       → new maintenance order → UNDER_REPAIR
 *   DAMAGED without repair       → UNAVAILABLE
 *   GOOD/FAIR with an open repair (reported during the loan) → UNDER_REPAIR
 *   otherwise                    → AVAILABLE
 */
export async function returnLoan(
  actor: Actor,
  id: string,
  input: z.input<typeof returnSchema>,
) {
  assertCan(actor, "loan:handle");
  const data = returnSchema.parse(input);
  const ids = data.items.map((i) => i.loanItemId);
  if (new Set(ids).size !== ids.length) throw invalid("มีรายการซ้ำ");
  const returnedAt = data.returnedAt ?? new Date();
  if (returnedAt > new Date(Date.now() + 5 * 60_000))
    throw invalid("วันที่คืนต้องไม่เป็นเวลาในอนาคต");

  return inTransaction(async (tx) => {
    const loan = await lockLoan(tx, id);
    assertStatus(loan.status, OUT, "รับคืนอุปกรณ์");
    if (loan.loanedAt && returnedAt < loan.loanedAt)
      throw invalid("วันที่คืนต้องไม่ก่อนวันที่ยืม");
    const receiverId = data.receiverId || actor.id;
    if (
      receiverId !== actor.id &&
      !(await tx.user.findFirst({ where: { id: receiverId, isActive: true } }))
    )
      throw invalid("ไม่พบผู้รับคืน");

    const items = new Map(loan.items.map((i) => [i.id, i]));
    await lockEquipment(
      tx,
      data.items.map((d) => items.get(d.loanItemId)?.equipmentId ?? ""),
    );
    const repairs: string[] = [];
    for (const d of data.items) {
      const item = items.get(d.loanItemId);
      if (!item) throw invalid("มีรายการที่ไม่อยู่ในใบยืมนี้");
      if (!item.isOut)
        throw conflict("ALREADY_RETURNED", `${item.equipment.code} รับคืนไปแล้ว`);
      if (
        (d.conditionAfter === "DAMAGED" || d.conditionAfter === "LOST") &&
        !d.note
      ) {
        throw invalid(`กรุณาระบุรายละเอียดความเสียหายของ ${item.equipment.code}`);
      }
      await tx.loanItem.update({
        where: { id: item.id },
        data: {
          isOut: false,
          returnedAt,
          conditionAfter: d.conditionAfter,
          receiverId,
          returnNote: d.note ?? null,
        },
      });

      const eq = await tx.equipment.findUniqueOrThrow({
        where: { id: item.equipmentId },
      });
      let next: EquipmentStatus;
      if (d.conditionAfter === "LOST") next = "LOST";
      else if (d.conditionAfter === "DAMAGED" && d.createRepair) {
        // Release from ON_LOAN first so the new order records AVAILABLE as the pre-repair status.
        await setEquipmentStatus(
          tx,
          actor,
          eq.id,
          eq.status,
          "AVAILABLE",
          `รับคืนจาก ${loan.docNo}`,
        );
        const order = await createMaintenanceOrderTx(
          tx,
          actor,
          {
            equipmentId: eq.id,
            repairType: "ซ่อมแก้ไข (ชำรุด/เสีย)",
            urgency: "NORMAL",
            symptom: `ชำรุดเมื่อรับคืนตาม ${loan.docNo}: ${d.note}`,
            blocksUsage: true,
            isPreventive: false,
          },
          { sourceLoanItemId: item.id },
        );
        repairs.push(order.docNo);
        continue; // createMaintenanceOrderTx has set UNDER_REPAIR
      } else if (d.conditionAfter === "DAMAGED") next = "UNAVAILABLE";
      else if ((await countOpenRepairs(tx, eq.id)) > 0) {
        next = "UNDER_REPAIR";
        // Repairs reported while the item was out did not record a pre-repair status; it was available stock.
        await tx.maintenanceOrder.updateMany({
          where: {
            equipmentId: eq.id,
            status: { in: [...OPEN_MAINTENANCE] },
            equipmentStatusBefore: null,
          },
          data: { equipmentStatusBefore: "AVAILABLE" },
        });
      } else next = "AVAILABLE";
      await setEquipmentStatus(
        tx,
        actor,
        eq.id,
        eq.status,
        next,
        `รับคืนจาก ${loan.docNo}`,
      );
    }

    const stillOut = loan.items.filter(
      (i) => i.isOut && !ids.includes(i.id),
    ).length;
    const status: LoanStatus =
      stillOut === 0 ? "RETURNED" : "PARTIALLY_RETURNED";
    if (status === "RETURNED")
      await tx.loan.update({ where: { id }, data: { returnedAt } });
    if (status !== loan.status)
      await setStatus(tx, actor, id, loan.status, status);
    await writeAudit(tx, actor, {
      action: "RETURN",
      module: MODULE,
      refId: id,
      refDocNo: loan.docNo,
      newValue: {
        items: data.items.map((d) => ({
          code: items.get(d.loanItemId)!.equipment.code,
          condition: d.conditionAfter,
        })),
        repairs,
      },
    });
    return { status, stillOut, repairs };
  });
}

/** List (SRS 9.4). Employees see their own loans; filters by status (incl. derived OVERDUE) and month. */
export async function listLoans(actor: Actor, query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const q = query.get("q");
  const status = query.get("status");
  const now = new Date();
  const where: Prisma.LoanWhereInput = {
    // Equipment removed from a requisition during editing leaves an empty cancelled loan; it is not a loan to list.
    items: { some: {} },
    ...(can(actor, "loan:read_all") ? {} : { borrowerId: actor.id }),
    ...(status === "OVERDUE"
      ? { status: { in: OUT }, dueAt: { lt: now } }
      : status === "OUT"
        ? { status: { in: OUT } }
        : status
          ? { status: status as LoanStatus }
          : {}),
    // Month filter on the loan date; requests not yet issued are filtered by when they were made.
    ...(range
      ? { OR: [{ loanedAt: range }, { loanedAt: null, createdAt: range }] }
      : {}),
    ...(q
      ? {
          AND: [
            {
              OR: [
                { docNo: { contains: q, mode: "insensitive" } },
                { purpose: { contains: q, mode: "insensitive" } },
                {
                  items: {
                    some: {
                      equipment: {
                        OR: [
                          { code: { contains: q, mode: "insensitive" } },
                          { name: { contains: q, mode: "insensitive" } },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.loan.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: p.skip,
      take: p.take,
      include: {
        items: {
          include: { equipment: { select: { code: true, name: true } } },
        },
        requisition: { select: { id: true } },
      },
    }),
    prisma.loan.count({ where }),
  ]);
  return paged(
    rows.map((l) => ({ ...l, displayStatus: displayLoanStatus(l, now) })),
    total,
    p,
  );
}

/** Equipment that can be requested now: AVAILABLE and not promised to another approved/out loan. */
export async function loanableEquipment(excludeLoanId?: string) {
  const rows = await prisma.equipment.findMany({
    where: {
      status: "AVAILABLE",
      loanItems: {
        none: {
          loan: {
            status: { in: ["APPROVED", ...OUT] },
            ...(excludeLoanId ? { id: { not: excludeLoanId } } : {}),
          },
        },
      },
    },
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      category: { select: { name: true } },
    },
  });
  return rows.map((e) => ({
    id: e.id,
    code: e.code,
    name: e.name,
    category: e.category.name,
  }));
}

export async function getLoanDetail(actor: Actor, id: string) {
  const loan = await prisma.loan.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          equipment: {
            include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } },
          },
        },
      },
    },
  });
  if (!loan) throw notFound("ใบยืม");
  assertOwnerOr(actor, loan.borrowerId, "loan:read_all", "ดูใบยืมของผู้อื่น");
  const [history, attachments, repairs] = await Promise.all([
    prisma.statusHistory.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.attachment.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.maintenanceOrder.findMany({
      where: { sourceLoanItemId: { in: loan.items.map((i) => i.id) } },
      select: { id: true, docNo: true, sourceLoanItemId: true },
    }),
  ]);
  const userIds = [
    loan.borrowerId,
    loan.approverId,
    loan.issuerId,
    ...loan.items.map((i) => i.receiverId),
    ...history.map((h) => h.actorId),
  ].filter((x): x is string => !!x);
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(userIds)] } },
    select: { id: true, fullName: true },
  });
  return {
    ...loan,
    displayStatus: displayLoanStatus(loan),
    history,
    attachments,
    repairs,
    name: new Map(users.map((u) => [u.id, u.fullName])),
  };
}
