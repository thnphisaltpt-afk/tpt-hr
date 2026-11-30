import type { Prisma, StocktakeStatus } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { dateOnly } from "@/lib/time";
import { assertCan, type Actor } from "@/lib/authz";
import { dateRange, paged, paging } from "@/lib/api";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { D, qty } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { lockMaterials, lockRow, postStockMovement } from "./stock";
import { assertNotOwnDocument } from "@/lib/self-approval";

/**
 * Stocktake (SRS 7). Counting and approving are separate steps.
 * - MATERIAL: stock changes only on approval, by the variance recorded at count time (A6), via ADJUSTMENT entries.
 * - EQUIPMENT: each item is counted as found (1) or not found (0). Approval records the result but does NOT
 *   change equipment status automatically (A13) — missing items are listed for the asset officer to follow up,
 *   because marking an asset lost has consequences beyond one count.
 */
const MODULE = "stocktake";

export const createStocktakeSchema = z
  .object({
    countDate: z.union([z.string(), z.date()]).pipe(z.coerce.date()),
    kind: z.enum(["MATERIAL", "EQUIPMENT"]).default("MATERIAL"),
    locationId: z.preprocess((v) => (v === "" ? null : v), z.string().nullable().optional()),
    materialIds: z.array(z.string()).optional(),
    /** Count every active material / every non-retired equipment item. */
    all: z.boolean().default(false),
    note: z.preprocess((v) => (v === "" ? null : v), z.string().max(1000).nullable().optional()),
  })
  .refine((v) => v.all || v.locationId || v.materialIds?.length, "กรุณาเลือกสถานที่ รายการ หรือเลือกตรวจนับทั้งหมด");

export const recordCountsSchema = z.object({
  items: z
    .array(z.object({ itemId: z.string(), countedQty: z.coerce.number().min(0, "จำนวนต้องไม่ติดลบ"), varianceReason: z.string().max(500).optional().nullable() }))
    .min(1),
});

async function loadForUpdate(tx: Tx, id: string) {
  if (!(await lockRow(tx, "stocktake_sessions", id))) throw notFound("ใบตรวจนับ");
  return tx.stocktakeSession.findUniqueOrThrow({ where: { id }, include: { items: true } });
}

function assertStatus(current: StocktakeStatus, allowed: StocktakeStatus[], action: string) {
  if (!allowed.includes(current)) throw conflict("INVALID_STATUS", `ไม่สามารถ${action}ได้ เนื่องจากใบตรวจนับอยู่ในสถานะ ${current}`);
}

export async function createStocktake(actor: Actor, input: z.input<typeof createStocktakeSchema>) {
  assertCan(actor, "stocktake:count");
  const data = createStocktakeSchema.parse(input);
  return inTransaction(async (tx) => {
    // system_qty is a snapshot taken now; later movements do not change it.
    let items: { materialId?: string; equipmentId?: string; systemQty: Prisma.Decimal.Value }[];
    if (data.kind === "MATERIAL") {
      const materials = await tx.material.findMany({
        where: {
          status: "ACTIVE",
          ...(data.materialIds?.length ? { id: { in: data.materialIds } } : {}),
          ...(data.locationId ? { locationId: data.locationId } : {}),
        },
        orderBy: { code: "asc" },
      });
      items = materials.map((m) => ({ materialId: m.id, systemQty: m.quantityOnHand }));
    } else {
      // Items on loan are expected away from their location, so they are not counted there.
      const equipment = await tx.equipment.findMany({
        where: { status: { notIn: ["RETIRED", "ON_LOAN"] }, ...(data.locationId ? { locationId: data.locationId } : {}) },
        orderBy: { code: "asc" },
      });
      items = equipment.map((e) => ({ equipmentId: e.id, systemQty: e.status === "LOST" ? 0 : 1 }));
    }
    if (items.length === 0) throw invalid(data.kind === "MATERIAL" ? "ไม่พบวัสดุที่ตรงกับเงื่อนไข" : "ไม่พบอุปกรณ์ที่ตรงกับเงื่อนไข");

    const session = await tx.stocktakeSession.create({
      data: {
        docNo: await nextDocNo(tx, "STK", data.countDate),
        countDate: data.countDate,
        kind: data.kind,
        counterId: actor.id,
        locationId: data.locationId ?? null,
        status: "COUNTING",
        note: data.note ?? null,
        createdById: actor.id,
        updatedById: actor.id,
        items: { create: items },
      },
      include: { items: true },
    });
    await recordStatus(tx, actor, MODULE, session.id, null, "COUNTING");
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: session.id, refDocNo: session.docNo });
    return session;
  });
}

/** Saving counts never changes stock (SRS 7.4, Test 8). */
export async function recordCounts(actor: Actor, id: string, input: z.input<typeof recordCountsSchema>) {
  assertCan(actor, "stocktake:count");
  const data = recordCountsSchema.parse(input);
  return inTransaction(async (tx) => {
    const s = await loadForUpdate(tx, id);
    assertStatus(s.status, ["COUNTING"], "บันทึกผลนับ");
    const items = new Map(s.items.map((i) => [i.id, i]));
    for (const line of data.items) {
      const item = items.get(line.itemId);
      if (!item) throw invalid("มีรายการที่ไม่อยู่ในใบตรวจนับนี้");
      const counted = qty(line.countedQty);
      if (item.equipmentId && !(counted.eq(0) || counted.eq(1))) throw invalid("อุปกรณ์นับได้เป็น 1 (พบ) หรือ 0 (ไม่พบ) เท่านั้น");
      await tx.stocktakeItem.update({
        where: { id: item.id },
        data: { countedQty: counted, variance: counted.minus(item.systemQty), varianceReason: line.varianceReason ?? null },
      });
    }
    await writeAudit(tx, actor, { action: "UPDATE", module: MODULE, refId: id, refDocNo: s.docNo, newValue: data });
  });
}

export async function submitStocktake(actor: Actor, id: string) {
  assertCan(actor, "stocktake:count");
  return inTransaction(async (tx) => {
    const s = await loadForUpdate(tx, id);
    assertStatus(s.status, ["COUNTING"], "ส่งตรวจสอบ");
    const uncounted = s.items.filter((i) => i.countedQty === null).length;
    if (uncounted) throw invalid(`ยังไม่ได้บันทึกผลนับ ${uncounted} รายการ`);
    const noReason = s.items.filter((i) => !D(i.variance ?? 0).isZero() && !i.varianceReason?.trim()).length;
    if (noReason) throw invalid(`กรุณาระบุสาเหตุของผลต่าง ${noReason} รายการ`);
    await tx.stocktakeSession.update({ where: { id }, data: { status: "SUBMITTED", updatedById: actor.id } });
    await recordStatus(tx, actor, MODULE, id, s.status, "SUBMITTED");
    await writeAudit(tx, actor, { action: "SUBMIT", module: MODULE, refId: id, refDocNo: s.docNo });
  });
}

/** Approve and post ADJUSTMENT transactions for every non-zero variance. */
export async function approveStocktake(actor: Actor, id: string, note?: string) {
  assertCan(actor, "stocktake:approve");
  return inTransaction(async (tx) => {
    const s = await loadForUpdate(tx, id);
    assertStatus(s.status, ["SUBMITTED"], "อนุมัติ");
    await assertNotOwnDocument(tx, actor.id, s.counterId, "อนุมัติผลตรวจนับที่ตนเองเป็นผู้นับ");

    const toAdjust = s.items.filter((i) => i.materialId && !D(i.variance ?? 0).isZero());
    await lockMaterials(tx, toAdjust.map((i) => i.materialId!));
    const now = new Date();
    for (const item of toAdjust) {
      const stx = await postStockMovement(tx, {
        materialId: item.materialId!,
        type: "ADJUSTMENT",
        qtyChange: item.variance!,
        refModule: MODULE,
        refId: s.id,
        refDocNo: s.docNo,
        refItemId: item.id,
        performedById: actor.id,
        approvedById: actor.id,
        occurredAt: now,
        note: item.varianceReason,
      });
      await tx.stocktakeItem.update({ where: { id: item.id }, data: { adjustmentTxId: stx.id } });
    }
    await tx.stocktakeSession.update({
      where: { id },
      data: { status: "APPROVED", approverId: actor.id, approvedAt: now, reviewerId: actor.id, reviewedAt: now, updatedById: actor.id },
    });
    await recordStatus(tx, actor, MODULE, id, s.status, "APPROVED", note);
    await writeAudit(tx, actor, { action: "ADJUST", module: MODULE, refId: id, refDocNo: s.docNo, note, newValue: { adjusted: toAdjust.length } });
    return { adjusted: toAdjust.length };
  });
}

export async function rejectStocktake(actor: Actor, id: string, reason: string) {
  assertCan(actor, "stocktake:approve");
  if (!reason?.trim()) throw invalid("กรุณาระบุเหตุผล");
  return inTransaction(async (tx) => {
    const s = await loadForUpdate(tx, id);
    assertStatus(s.status, ["SUBMITTED"], "ไม่อนุมัติ");
    await tx.stocktakeSession.update({ where: { id }, data: { status: "REJECTED", reviewerId: actor.id, reviewedAt: new Date(), updatedById: actor.id } });
    await recordStatus(tx, actor, MODULE, id, s.status, "REJECTED", reason);
    await writeAudit(tx, actor, { action: "REJECT", module: MODULE, refId: id, refDocNo: s.docNo, note: reason });
  });
}

export async function listStocktakes(query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const where: Prisma.StocktakeSessionWhereInput = {
    ...(query.get("status") ? { status: query.get("status") as StocktakeStatus } : {}),
    ...(query.get("kind") ? { kind: query.get("kind") === "EQUIPMENT" ? "EQUIPMENT" : "MATERIAL" } : {}),
    ...(range ? { countDate: dateOnly(range) } : {}),
    ...(query.get("q") ? { docNo: { contains: query.get("q")!, mode: "insensitive" } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.stocktakeSession.findMany({
      where,
      orderBy: [{ countDate: "desc" }, { docNo: "desc" }],
      skip: p.skip,
      take: p.take,
      include: { items: { select: { countedQty: true, variance: true } } },
    }),
    prisma.stocktakeSession.count({ where }),
  ]);
  return paged(
    rows.map((s) => ({
      ...s,
      itemCount: s.items.length,
      counted: s.items.filter((i) => i.countedQty !== null).length,
      varianceCount: s.items.filter((i) => i.variance && !i.variance.isZero()).length,
    })),
    total,
    p,
  );
}

export async function getStocktakeDetail(id: string) {
  const s = await prisma.stocktakeSession.findUnique({
    where: { id },
    include: {
      items: {
        include: { material: { include: { unit: true, packUnits: { orderBy: { factor: "asc" } } } }, equipment: { select: { id: true, code: true, name: true, status: true, locationId: true } } },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!s) throw notFound("ใบตรวจนับ");
  const [history, location] = await Promise.all([
    prisma.statusHistory.findMany({ where: { module: MODULE, refId: id }, orderBy: { createdAt: "asc" } }),
    s.locationId ? prisma.location.findUnique({ where: { id: s.locationId } }) : null,
  ]);
  const ids = [s.counterId, s.approverId, s.reviewerId, ...history.map((h) => h.actorId)].filter((x): x is string => !!x);
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } });
  // Stable order for counting sheets: by code.
  const items = [...s.items].sort((a, b) => (a.material?.code ?? a.equipment?.code ?? "").localeCompare(b.material?.code ?? b.equipment?.code ?? ""));
  return { ...s, items, history, location, name: new Map(users.map((u) => [u.id, u.fullName])) };
}
