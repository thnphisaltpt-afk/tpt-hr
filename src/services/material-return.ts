import type { MaterialReturnStatus, Prisma } from "@prisma/client";
import { assertAfterLastMovement, assertNotBefore, backdate, backdateNote } from "@/lib/backdate";
import { z } from "zod";
import { dateRange, paged, paging } from "@/lib/api";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, assertOwnerOr, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { D, qty, ZERO } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { lockMaterials, lockRow, postStockMovement } from "./stock";
import { reusableTwin } from "./material";
import { assertNotOwnDocument } from "@/lib/self-approval";

/** Leftover-material returns (SRS 10). Deliberately separate from equipment loan returns. */
const MODULE = "material_return";

/**
 * A return either references a requisition (lines are its items: capped at what was issued, valued at the issue price,
 * credited back to the job) or stands alone (lines are any active materials, valued at the material's unit price).
 * Lines left blank or 0 are dropped; at least one line must have a quantity.
 */
const blankZero = (v: unknown) => (v === "" || v == null ? 0 : v);
export const createMaterialReturnSchema = z
  .object({
    requisitionId: z.preprocess((v) => (v === "" ? null : v), z.string().min(1).nullable().optional()),
    note: z.string().max(1000).optional().nullable(),
    /** When the leftovers were really brought back (paper forms keyed in later). Blank = now. */
    returnedAt: backdate,
    items: z
      .array(
        z.object({
          requisitionItemId: z.string().min(1).optional(),
          materialId: z.string().min(1).optional(),
          usedQty: z.preprocess(blankZero, z.coerce.number().min(0)).default(0),
          returnQty: z.preprocess(blankZero, z.coerce.number().min(0, "จำนวนที่คืนต้องไม่ติดลบ")),
          /** What the returner says about the returned quantity; the warehouse confirms or changes it on inspection. */
          condition: z.enum(["USABLE", "DAMAGED"]).default("USABLE"),
          note: z.string().max(500).optional(),
        }),
      )
      .default([])
      // A line counts when something was returned, or (against a requisition) when usage was reported: "used it all".
      .transform((items) => items.filter((i) => i.returnQty > 0 || i.usedQty > 0)),
  })
  .superRefine((d, ctx) => {
    if (d.items.length === 0) ctx.addIssue({ code: "custom", path: ["items"], message: d.requisitionId ? "กรุณาระบุจำนวนที่ใช้ไปหรือที่นำมาคืนอย่างน้อย 1 รายการ" : "กรุณาระบุจำนวนที่คืนอย่างน้อย 1 รายการ" });
    if (!d.requisitionId && d.items.some((i) => i.returnQty <= 0)) ctx.addIssue({ code: "custom", path: ["items"], message: "กรุณาระบุจำนวนที่คืน" });
    for (const [n, i] of d.items.entries()) {
      if (d.requisitionId ? !i.requisitionItemId : !i.materialId) ctx.addIssue({ code: "custom", path: ["items", n], message: d.requisitionId ? "รายการไม่อยู่ในใบเบิกอ้างอิง" : "กรุณาเลือกวัสดุ" });
    }
  });

export const acceptMaterialReturnSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string(),
        acceptedQty: z.coerce.number().min(0),
        condition: z.enum(["USABLE", "DAMAGED"]),
        note: z.string().max(500).optional(),
      }),
    )
    .min(1),
  note: z.string().max(1000).optional(),
  /** When the warehouse really inspected and took the material back. Blank = now. */
  acceptedAt: backdate,
});

/**
 * Quantity still open on a requisition line: issued − already accepted back − reserved by other open returns
 * − quantity reported as used up (on open or accepted returns).
 */
async function returnable(tx: Tx, requisitionItemId: string, issued: typeof ZERO, returned: typeof ZERO, excludeReturnId?: string) {
  const other = excludeReturnId ? { id: { not: excludeReturnId } } : {};
  const [pending, used] = await Promise.all([
    tx.materialReturnItem.aggregate({ _sum: { returnQty: true }, where: { requisitionItemId, materialReturn: { status: "SUBMITTED", ...other } } }),
    tx.materialReturnItem.aggregate({ _sum: { usedQty: true }, where: { requisitionItemId, materialReturn: { status: { in: ["SUBMITTED", "ACCEPTED"] }, ...other } } }),
  ]);
  return D(issued).minus(returned).minus(pending._sum.returnQty ?? 0).minus(used._sum.usedQty ?? 0);
}

/** Step 1–2 of SRS 10.3. Nothing enters stock until a warehouse officer inspects and accepts. */
export async function createMaterialReturn(actor: Actor, input: z.input<typeof createMaterialReturnSchema>) {
  assertCan(actor, "return:create");
  const data = createMaterialReturnSchema.parse(input);
  const ids = data.items.map((i) => (data.requisitionId ? i.requisitionItemId : i.materialId));
  if (new Set(ids).size !== ids.length) throw invalid("มีรายการซ้ำในใบคืน");
  const requisitionId = data.requisitionId;
  if (!requisitionId) return createStandaloneReturn(actor, data);

  return inTransaction(async (tx) => {
    // Lock the requisition so concurrent return documents cannot both reserve the same quantity.
    if (!(await lockRow(tx, "requisitions", requisitionId))) throw notFound("ใบเบิกอ้างอิง");
    const req = await tx.requisition.findUniqueOrThrow({ where: { id: requisitionId }, include: { items: true } });
    assertOwnerOr(actor, req.requesterId, "return:inspect", "คืนวัสดุของใบเบิกผู้อื่น");
    if (!["ISSUED", "PARTIALLY_ISSUED"].includes(req.status)) throw conflict("INVALID_STATUS", "ใบเบิกนี้ยังไม่มีการจ่ายวัสดุ จึงไม่สามารถคืนได้");
    if (data.returnedAt) assertNotBefore(data.returnedAt, req.requestedAt, "วันที่ขอเบิกของใบเบิกอ้างอิง");

    const items = new Map(req.items.map((i) => [i.id, i]));
    const rows = [];
    for (const line of data.items) {
      const item = items.get(line.requisitionItemId!);
      if (!item) throw invalid("มีรายการที่ไม่อยู่ในใบเบิกนี้");
      const max = await returnable(tx, item.id, item.issuedQty, item.returnedQty);
      if (D(line.returnQty).gt(max)) {
        throw conflict("OVER_RETURN", `จำนวนคืนเกินกว่าที่คืนได้ (คืนได้อีก ${max.toString()})`, { requisitionItemId: item.id });
      }
      if (D(line.usedQty).plus(line.returnQty).gt(max)) {
        throw invalid(`จำนวนที่ใช้ไปรวมกับจำนวนที่คืนต้องไม่เกินที่เหลือจากการเบิก (${max.toString()})`);
      }
      rows.push({
        requisitionItemId: item.id,
        materialId: item.materialId,
        issuedQty: item.issuedQty,
        usedQty: qty(line.usedQty),
        returnQty: qty(line.returnQty),
        // Nothing returned on this line (used up): nothing to inspect, recorded as 0 accepted.
        ...(line.returnQty > 0 ? { condition: line.condition } : { acceptedQty: qty(0) }),
        note: line.note,
      });
    }
    // Everything was used up: there is nothing for the warehouse to inspect, so the document closes at once.
    const usedUp = data.items.every((l) => l.returnQty === 0);

    const ret = await tx.materialReturn.create({
      data: {
        docNo: await nextDocNo(tx, "RET", data.returnedAt ?? new Date()),
        ...(data.returnedAt ? { returnedAt: data.returnedAt } : {}),
        returnerId: actor.id,
        departmentId: actor.departmentId,
        requisitionId: req.id,
        status: usedUp ? "ACCEPTED" : "SUBMITTED",
        ...(usedUp ? { inspectedAt: data.returnedAt ?? new Date() } : {}),
        note: data.note ?? null,
        createdById: actor.id,
        updatedById: actor.id,
        items: { create: rows },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, ret.id, null, ret.status, usedUp ? "แจ้งใช้หมด ไม่มีวัสดุคืน" : undefined);
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: ret.id, refDocNo: ret.docNo, note: backdateNote(data.returnedAt), newValue: ret });
    return ret;
  });
}

/** A return without a requisition: any active materials, no cap (the warehouse checks the real quantity on inspection). */
async function createStandaloneReturn(actor: Actor, data: z.output<typeof createMaterialReturnSchema>) {
  return inTransaction(async (tx) => {
    const ids = data.items.map((i) => i.materialId!);
    const found = await tx.material.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    if (found.length !== ids.length) throw invalid("มีวัสดุที่ไม่พบในระบบ");
    if (found.some((m) => m.status !== "ACTIVE")) throw invalid("มีวัสดุที่ปิดใช้งานแล้ว");
    const ret = await tx.materialReturn.create({
      data: {
        docNo: await nextDocNo(tx, "RET", data.returnedAt ?? new Date()),
        ...(data.returnedAt ? { returnedAt: data.returnedAt } : {}),
        returnerId: actor.id,
        departmentId: actor.departmentId,
        requisitionId: null,
        status: "SUBMITTED",
        note: data.note ?? null,
        createdById: actor.id,
        updatedById: actor.id,
        items: { create: data.items.map((l) => ({ materialId: l.materialId!, issuedQty: null, usedQty: qty(0), returnQty: qty(l.returnQty), condition: l.condition, note: l.note })) },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, ret.id, null, "SUBMITTED");
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: ret.id, refDocNo: ret.docNo, newValue: ret });
    return ret;
  });
}

/**
 * Inspect and accept (SRS 10.3 step 3–6). Only USABLE accepted quantity enters stock (A9).
 * The return row lock + SUBMITTED status check make a second accept of the same document fail (no double receipt).
 */
export async function acceptMaterialReturn(actor: Actor, id: string, input: z.input<typeof acceptMaterialReturnSchema>) {
  assertCan(actor, "return:inspect");
  const data = acceptMaterialReturnSchema.parse(input);

  return inTransaction(async (tx) => {
    if (!(await lockRow(tx, "returns", id))) throw notFound("ใบคืนวัสดุ");
    const ret = await tx.materialReturn.findUniqueOrThrow({ where: { id }, include: { items: true } });
    if (ret.status !== "SUBMITTED") throw conflict("ALREADY_PROCESSED", "ใบคืนนี้ถูกตรวจรับหรือดำเนินการไปแล้ว");
    await assertNotOwnDocument(tx, actor.id, ret.returnerId, "ตรวจรับใบคืนของตนเอง");
    const acceptedAt = data.acceptedAt ?? new Date();
    if (data.acceptedAt) assertNotBefore(acceptedAt, ret.returnedAt, "วันที่คืน");
    if (ret.requisitionId) await lockRow(tx, "requisitions", ret.requisitionId);

    // Lines reported as used up (nothing returned) need no inspection.
    const toInspect = ret.items.filter((i) => D(i.returnQty).gt(0));
    const decisions = new Map(data.items.map((d) => [d.itemId, d]));
    if (toInspect.some((i) => !decisions.has(i.id))) {
      throw invalid("กรุณาระบุผลตรวจรับให้ครบทุกรายการ");
    }
    await lockMaterials(tx, toInspect.map((i) => i.materialId));

    const stockTxNos: string[] = [];
    for (const item of toInspect) {
      const d = decisions.get(item.id)!;
      const accepted = qty(d.acceptedQty);
      if (accepted.gt(item.returnQty)) throw invalid("จำนวนที่รับคืนจริงต้องไม่เกินจำนวนที่นำมาคืน");
      // Without a requisition there is no issued quantity to check against and no job to credit.
      const reqItem = item.requisitionItemId ? await tx.requisitionItem.findUniqueOrThrow({ where: { id: item.requisitionItemId } }) : null;
      if (reqItem && D(reqItem.returnedQty).plus(accepted).gt(reqItem.issuedQty)) throw conflict("OVER_RETURN", "จำนวนรับคืนรวมเกินจำนวนที่จ่ายไป");

      if (d.condition === "USABLE" && accepted.gt(0)) {
        // Valued at the price it was issued at, so the job is credited exactly what it was charged.
        const issuedAt = reqItem
          ? await tx.stockTransaction.findFirst({
              where: { refModule: "requisition", refItemId: reqItem.id, type: "ISSUE", unitCost: { not: null } },
              orderBy: { txNo: "desc" },
              select: { unitCost: true },
            })
          : null;
        const unitCost = issuedAt?.unitCost ?? (await tx.material.findUniqueOrThrow({ where: { id: item.materialId }, select: { unitPrice: true } })).unitPrice;
        // Reusable leftovers go to the material's reusable twin, not back into new consumable stock.
        const twin = await reusableTwin(tx, actor, item.materialId);
        await lockMaterials(tx, [twin.id]);
        if (data.acceptedAt) await assertAfterLastMovement(tx, [twin.id], acceptedAt);
        const stx = await postStockMovement(tx, {
          materialId: twin.id,
          type: "RETURN",
          qtyChange: accepted,
          refModule: MODULE,
          refId: ret.id,
          refDocNo: ret.docNo,
          refItemId: item.id,
          performedById: actor.id,
          unitCost,
          occurredAt: acceptedAt,
          note: d.note,
        });
        stockTxNos.push(stx.txNo);
      }
      await tx.materialReturnItem.update({
        where: { id: item.id },
        data: { acceptedQty: accepted, condition: d.condition, note: d.note ?? item.note },
      });
      // Damaged quantity is also recorded as returned so it cannot be "returned" a second time.
      if (reqItem) await tx.requisitionItem.update({ where: { id: reqItem.id }, data: { returnedQty: D(reqItem.returnedQty).plus(accepted) } });
    }

    await tx.materialReturn.update({
      where: { id },
      data: { status: "ACCEPTED", inspectorId: actor.id, inspectedAt: acceptedAt, approverId: actor.id, updatedById: actor.id },
    });
    await recordStatus(tx, actor, MODULE, id, "SUBMITTED", "ACCEPTED", data.note);
    await writeAudit(tx, actor, { action: "RETURN", module: MODULE, refId: id, refDocNo: ret.docNo, newValue: { items: data.items, stockTxNos } });
    return { stockTxNos };
  });
}

export async function rejectMaterialReturn(actor: Actor, id: string, reason: string) {
  assertCan(actor, "return:inspect");
  if (!reason?.trim()) throw invalid("กรุณาระบุเหตุผล");
  return inTransaction(async (tx) => {
    if (!(await lockRow(tx, "returns", id))) throw notFound("ใบคืนวัสดุ");
    const ret = await tx.materialReturn.findUniqueOrThrow({ where: { id } });
    if (ret.status !== "SUBMITTED") throw conflict("ALREADY_PROCESSED", "ใบคืนนี้ถูกตรวจรับหรือดำเนินการไปแล้ว");
    await tx.materialReturn.update({ where: { id }, data: { status: "REJECTED", inspectorId: actor.id, inspectedAt: new Date(), updatedById: actor.id } });
    await recordStatus(tx, actor, MODULE, id, "SUBMITTED", "REJECTED", reason);
    await writeAudit(tx, actor, { action: "REJECT", module: MODULE, refId: id, refDocNo: ret.docNo, note: reason });
  });
}

export async function listMaterialReturns(actor: Actor, query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const q = query.get("q");
  const status = query.get("status");
  const where: Prisma.MaterialReturnWhereInput = {
    ...(can(actor, "return:read_all") || can(actor, "return:inspect") ? {} : { returnerId: actor.id }),
    ...(status ? { status: status as MaterialReturnStatus } : {}),
    ...(range ? { returnedAt: range } : {}),
    ...(q ? { OR: [{ docNo: { contains: q, mode: "insensitive" } }, { requisition: { docNo: { contains: q, mode: "insensitive" } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.materialReturn.findMany({
      where,
      orderBy: { returnedAt: "desc" },
      skip: p.skip,
      take: p.take,
      include: { requisition: { select: { docNo: true } }, items: { include: { material: { select: { code: true, name: true } } } } },
    }),
    prisma.materialReturn.count({ where }),
  ]);
  return paged(rows, total, p);
}

export async function getMaterialReturnDetail(actor: Actor, id: string) {
  const ret = await prisma.materialReturn.findUnique({
    where: { id },
    include: { requisition: true, items: { include: { material: { include: { unit: true } } } } },
  });
  if (!ret) throw notFound("ใบคืนวัสดุ");
  if (ret.returnerId !== actor.id && !can(actor, "return:read_all") && !can(actor, "return:inspect")) throw forbidden("ดูใบคืนของผู้อื่น");
  const [history, ledger] = await Promise.all([
    prisma.statusHistory.findMany({ where: { module: MODULE, refId: id }, orderBy: { createdAt: "asc" } }),
    prisma.stockTransaction.findMany({ where: { refModule: MODULE, refId: id }, orderBy: { txNo: "asc" } }),
  ]);
  const ids = [ret.returnerId, ret.inspectorId, ...history.map((h) => h.actorId)].filter((x): x is string => !!x);
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } });
  return { ...ret, history, ledger, name: new Map(users.map((u) => [u.id, u.fullName])) };
}

/** Requisitions the actor can return leftovers from, with the quantity still returnable per line. */
export async function returnableRequisitions(actor: Actor) {
  const reqs = await prisma.requisition.findMany({
    where: { status: { in: ["ISSUED", "PARTIALLY_ISSUED"] }, ...(can(actor, "return:inspect") ? {} : { requesterId: actor.id }) },
    orderBy: { requestedAt: "desc" },
    take: 200,
    include: { items: { include: { material: { include: { unit: true } } } } },
  });
  const lineIds = reqs.flatMap((r) => r.items.map((i) => i.id));
  const [pending, used] = await Promise.all([
    prisma.materialReturnItem.groupBy({ by: ["requisitionItemId"], _sum: { returnQty: true }, where: { materialReturn: { status: "SUBMITTED" }, requisitionItemId: { in: lineIds } } }),
    prisma.materialReturnItem.groupBy({ by: ["requisitionItemId"], _sum: { usedQty: true }, where: { materialReturn: { status: { in: ["SUBMITTED", "ACCEPTED"] } }, requisitionItemId: { in: lineIds } } }),
  ]);
  // Reserved by open returns plus reported as used up: neither can be returned again.
  const reserved = new Map(pending.map((p) => [p.requisitionItemId!, D(p._sum.returnQty ?? 0)]));
  for (const u of used) reserved.set(u.requisitionItemId!, (reserved.get(u.requisitionItemId!) ?? ZERO).plus(u._sum.usedQty ?? 0));
  return reqs
    .map((r) => ({
      id: r.id,
      docNo: r.docNo,
      purpose: r.purpose,
      items: r.items
        .map((i) => ({
          id: i.id,
          material: `${i.material.code} · ${i.material.name}`,
          unit: i.material.unit.name,
          issued: i.issuedQty.toString(),
          returnable: D(i.issuedQty).minus(i.returnedQty).minus(reserved.get(i.id) ?? 0).toString(),
        }))
        .filter((i) => D(i.returnable).gt(0)),
    }))
    .filter((r) => r.items.length > 0);
}
