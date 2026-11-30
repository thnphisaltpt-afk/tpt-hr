import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { paged, paging } from "@/lib/api";
import { stockStatus } from "./stock";
import { assertCan, type Actor } from "@/lib/authz";
import { invalid, notFound } from "@/lib/errors";
import { money, qty } from "@/lib/decimal";
import { nextFreeCode } from "@/lib/docnumber";
import { writeAudit } from "@/lib/audit";
import { deleteStoredFile } from "@/lib/storage";

const MODULE = "material";

/** Category that holds the reusable twins of materials. */
export const REUSE_CATEGORY = { code: "REUSE", name: "วัสดุนำกลับมาใช้ใหม่" } as const;

/**
 * The reusable twin of a material ("ชื่อ (ใช้ซ้ำ)", code "รหัส-R"), created on first use. Leftovers returned as reusable
 * are stocked here so new consumable stock, its minimum and low-stock alerts are not affected. A twin is its own twin.
 */
export async function reusableTwin(tx: Tx, actor: Actor, materialId: string) {
  const m = await tx.material.findUniqueOrThrow({ where: { id: materialId }, include: { reusable: true } });
  if (m.reuseOfId) return m;
  if (m.reusable) return m.reusable;
  let cat = await tx.materialCategory.findUnique({ where: { code: REUSE_CATEGORY.code } });
  if (!cat) {
    cat = await tx.materialCategory.create({ data: REUSE_CATEGORY });
    await writeAudit(tx, actor, { action: "CREATE", module: "master_data", refId: cat.id, refDocNo: `material-categories:${cat.code}`, newValue: cat });
  }
  let code = `${m.code}-R`;
  for (let n = 2; await tx.material.findUnique({ where: { code } }); n++) code = `${m.code}-R${n}`;
  const twin = await tx.material.create({
    data: {
      code,
      name: `${m.name} (ใช้ซ้ำ)`,
      categoryId: cat.id,
      unitId: m.unitId,
      locationId: m.locationId,
      unitPrice: m.unitPrice,
      minQuantity: 0,
      reuseOfId: m.id,
      note: `ของที่คืนกลับมาใช้ใหม่ของ ${m.code} ${m.name}`,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: twin.id, refDocNo: twin.code, newValue: twin, note: "สร้างอัตโนมัติจากการรับคืนวัสดุที่นำกลับมาใช้ใหม่ได้" });
  return twin;
}

/** Master data only. quantity_on_hand is not accepted here: stock enters through receipts/adjustments. */
export const materialSchema = z.object({
  code: z.string().trim().max(50).optional(), // blank → auto MAT-YYYY-NNNN
  name: z.string().trim().min(1, "กรุณาระบุชื่อวัสดุ").max(200),
  categoryId: z.string().min(1, "กรุณาเลือกประเภทวัสดุ"),
  unitId: z.string().min(1, "กรุณาเลือกหน่วยนับ"),
  description: z.string().max(2000).optional().nullable(),
  minQuantity: z.coerce.number().min(0).default(0),
  locationId: z.string().optional().nullable(),
  unitPrice: z.coerce.number().min(0).default(0),
  mainSupplierId: z.string().optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
});

export async function createMaterial(actor: Actor, input: z.input<typeof materialSchema>) {
  assertCan(actor, "material:write");
  const data = materialSchema.parse(input);
  return inTransaction(async (tx) => {
    const m = await tx.material.create({
      data: {
        ...data,
        code: data.code || (await nextFreeCode(tx, "MAT", async (code) => !!(await tx.material.findUnique({ where: { code } })))),
        minQuantity: qty(data.minQuantity),
        unitPrice: money(data.unitPrice),
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    await writeAudit(tx, actor, { action: "CREATE", module: MODULE, refId: m.id, refDocNo: m.code, newValue: m });
    return m;
  });
}

/**
 * Edit master data (name, category, minimum, price, location…). The balance is never editable here —
 * it changes only through receipts, issues, returns and approved stocktakes (SRS 6.6).
 * Deactivating hides the material from new requisitions/POs but keeps its history.
 */
export async function updateMaterial(actor: Actor, id: string, input: z.input<typeof materialSchema> & { status?: "ACTIVE" | "INACTIVE" }) {
  assertCan(actor, "material:write");
  const data = materialSchema.parse(input);
  const status = input.status === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  return inTransaction(async (tx) => {
    const before = await tx.material.findUnique({ where: { id } });
    if (!before) throw notFound("วัสดุ");
    const after = await tx.material.update({
      where: { id },
      data: {
        ...data,
        code: data.code || before.code,
        minQuantity: qty(data.minQuantity),
        unitPrice: money(data.unitPrice),
        status,
        updatedById: actor.id,
      },
    });
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
      (k) => !["updatedAt", "updatedById"].includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    );
    if (changed.length) {
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: MODULE,
        refId: id,
        refDocNo: after.code,
        oldValue: Object.fromEntries(changed.map((k) => [k, before[k]])),
        newValue: Object.fromEntries(changed.map((k) => [k, after[k]])),
      });
    }
    return after;
  });
}

/**
 * Delete a material. One that has ever moved in stock or appears on any document is deactivated instead,
 * so the ledger and old documents stay readable; only never-used records are removed for real.
 */
export async function deleteMaterial(actor: Actor, id: string, reason: string) {
  assertCan(actor, "material:write");
  if (!reason?.trim()) throw invalid("กรุณาระบุเหตุผล");
  const outcome: { deleted: boolean; deactivated: boolean; files?: string[] } = await inTransaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM materials WHERE id = ${id} FOR UPDATE`;
    if (!rows.length) throw notFound("วัสดุ");
    const m = await tx.material.findUniqueOrThrow({ where: { id } });
    const used = (
      await Promise.all([
        tx.stockTransaction.count({ where: { materialId: id } }),
        tx.stocktakeItem.count({ where: { materialId: id } }),
        tx.requisitionItem.count({ where: { materialId: id } }),
        tx.materialReturnItem.count({ where: { materialId: id } }),
        tx.purchaseOrderItem.count({ where: { materialId: id } }),
        tx.goodsReceiptItem.count({ where: { materialId: id } }),
      ])
    ).reduce((a, b) => a + b, 0);
    if (used > 0 || !m.quantityOnHand.isZero()) {
      await tx.material.update({ where: { id }, data: { status: "INACTIVE", updatedById: actor.id } });
      await writeAudit(tx, actor, { action: "CANCEL", module: MODULE, refId: id, refDocNo: m.code, note: `เลิกใช้งานแทนการลบ: ${reason}` });
      return { deleted: false, deactivated: true };
    }
    const photos = await tx.attachment.findMany({ where: { module: "material", refId: id }, select: { storageKey: true } });
    await tx.attachment.deleteMany({ where: { module: "material", refId: id } });
    await tx.material.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: MODULE, refId: id, refDocNo: m.code, oldValue: m, note: reason });
    return { deleted: true, deactivated: false, files: photos.map((p) => p.storageKey) };
  });
  // Photo files go only once the delete is committed, so a rolled-back delete keeps its pictures.
  const { files = [], ...result } = outcome;
  await Promise.all(files.map(deleteStoredFile));
  return result;
}

/** Stock-status filter values. LOW = at, below, or out (the red "needs attention" group, SRS 6.5). */
const STOCK_STATUS_SQL: Record<string, string> = {
  // Reusable twins have no minimum and never count as "needs restocking".
  OUT_OF_STOCK: "quantity_on_hand <= 0 AND reuse_of_id IS NULL",
  BELOW_MIN: "quantity_on_hand > 0 AND quantity_on_hand < min_quantity AND reuse_of_id IS NULL",
  AT_MIN: "quantity_on_hand > 0 AND quantity_on_hand = min_quantity AND reuse_of_id IS NULL",
  NORMAL: "quantity_on_hand > min_quantity AND quantity_on_hand > 0",
  LOW: "quantity_on_hand <= min_quantity AND reuse_of_id IS NULL",
};

/** Photos of one material, oldest first (the first is the cover). */
export function materialPhotos(materialId: string) {
  return prisma.attachment.findMany({
    where: { module: "material", refId: materialId, kind: "image" },
    orderBy: { createdAt: "asc" },
    select: { id: true, fileName: true, mimeType: true, kind: true },
  });
}

/** Cover photo (first uploaded) per material id, for lists. */
export async function materialCovers(ids: string[]) {
  const map = new Map<string, string>();
  if (!ids.length) return map;
  const photos = await prisma.attachment.findMany({
    where: { module: "material", kind: "image", refId: { in: ids } },
    orderBy: { createdAt: "asc" },
    select: { id: true, refId: true },
  });
  for (const p of photos) if (p.refId && !map.has(p.refId)) map.set(p.refId, p.id);
  return map;
}

/** The material list's filters as a Prisma where (shared by the list and the per-category counts). */
export async function materialWhere(query: URLSearchParams): Promise<Prisma.MaterialWhereInput> {
  const q = query.get("q");
  const where: Prisma.MaterialWhereInput = {
    ...(q ? { OR: [{ code: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : {}),
    ...(query.get("categoryId") ? { categoryId: query.get("categoryId")! } : {}),
    ...(query.get("locationId") ? { locationId: query.get("locationId")! } : {}),
    ...(query.get("status") ? { status: query.get("status") === "INACTIVE" ? "INACTIVE" : "ACTIVE" } : {}),
  };
  const status = query.get("stockStatus");
  if (status && Object.hasOwn(STOCK_STATUS_SQL, status)) {
    // Compares two columns, which Prisma's query API cannot express. The SQL fragment comes from the fixed map above.
    const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM materials WHERE ${STOCK_STATUS_SQL[status]}`);
    where.id = { in: rows.map((r) => r.id) };
  }
  return where;
}

/**
 * Material list with server-side search, filters and pagination; shared by the page and GET /api/materials.
 * byCategory sorts by category first, so the page can draw one heading per category.
 */
export async function listMaterials(query: URLSearchParams, opts: { byCategory?: boolean } = {}) {
  const p = paging(query);
  const where = await materialWhere(query);
  const [rows, total] = await Promise.all([
    prisma.material.findMany({ where, orderBy: [...(opts.byCategory ? [{ category: { name: "asc" as const } }, { categoryId: "asc" as const }] : []), { code: "asc" }], skip: p.skip, take: p.take, include: { unit: true, category: true, packUnits: { orderBy: { factor: "asc" } } } }),
    prisma.material.count({ where }),
  ]);
  const cover = await materialCovers(rows.map((m) => m.id));
  const items = rows.map((m) => ({
    ...m,
    photoId: cover.get(m.id) ?? null,
    stockStatus: stockStatus(m.quantityOnHand, m.minQuantity),
    stockValue: m.quantityOnHand.times(m.unitPrice).toDecimalPlaces(2),
  }));
  return paged(items, total, p);
}
