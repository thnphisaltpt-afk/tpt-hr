import { addMonths } from "@/lib/equipment-pm";
import { warrantySoonRange } from "@/lib/equipment-warranty";
import { todayDateOnly } from "@/lib/vehicle-reminders";
import type { EquipmentStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { conflict, invalid, notFound } from "@/lib/errors";
import { money } from "@/lib/decimal";
import { nextFreeCode } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { dateRange, paged, paging } from "@/lib/api";
import { deleteStoredFile } from "@/lib/storage";

/** Equipment register (SRS 4). One row per physical item; code and name together are unique. */
const MODULE = "equipment";

/** Maintenance statuses that still count as "open" (SRS 5.6). */
export const OPEN_MAINTENANCE = [
  "NEW",
  "INSPECTING",
  "PENDING_APPROVAL",
  "IN_PROGRESS",
  "WAITING_PARTS",
] as const;

/** Accepts "yyyy-mm-dd" strings from forms/JSON as well as Date objects. */
const dateLike = (message?: string) =>
  z
    .union([z.string(), z.date()], {
      errorMap: () => ({ message: message ?? "วันที่ไม่ถูกต้อง" }),
    })
    .pipe(
      z.coerce.date({ errorMap: () => ({ message: message ?? "วันที่ไม่ถูกต้อง" }) }),
    );
const optionalDate = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  dateLike().nullable(),
);
const optionalId = z.preprocess(
  (v) => (v === "" ? null : v),
  z.string().nullable().optional(),
);
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

export const equipmentSchema = z
  .object({
    code: z.string().trim().max(50).optional(), // blank → auto EQ-YYYY-NNNN
    name: z.string().trim().min(1, "กรุณาระบุชื่ออุปกรณ์").max(200),
    categoryId: z.string().min(1, "กรุณาเลือกประเภทอุปกรณ์"),
    brand: optionalText(100),
    model: optionalText(100),
    serialNumber: optionalText(100),
    specification: optionalText(4000),
    registeredAt: dateLike("กรุณาระบุวันที่ขึ้นทะเบียน"),
    purchasedAt: optionalDate,
    purchasePrice: z.preprocess(
      (v) => (v === "" || v == null ? null : v),
      z.coerce.number().min(0, "ราคาต้องไม่ติดลบ").nullable(),
    ),
    supplierId: optionalId,
    locationId: optionalId,
    departmentId: optionalId,
    custodianId: optionalId,
    warrantyUntil: optionalDate,
    note: optionalText(2000),
    /** Preventive maintenance: every N months (blank = none), the next date, and what to check. */
    pmEveryMonths: z.preprocess(
      (v) => (v === "" || v == null ? null : v),
      z.coerce
        .number()
        .int("ระบุเป็นจำนวนเดือนเต็ม")
        .min(1, "อย่างน้อย 1 เดือน")
        .max(120, "ไม่เกิน 120 เดือน")
        .nullable()
        .optional(),
    ),
    nextPmAt: optionalDate.optional(),
    pmChecklist: optionalText(2000),
    /** Only on create: equipment starts as available or in regular use. */
    initialStatus: z.enum(["AVAILABLE", "IN_USE"]).optional(),
  })
  .refine(
    (v) =>
      !v.purchasedAt || !v.warrantyUntil || v.warrantyUntil >= v.purchasedAt,
    {
      message: "วันหมดประกันต้องไม่ก่อนวันที่ซื้อ",
      path: ["warrantyUntil"],
    },
  );

export const changeStatusSchema = z.object({
  status: z.enum(["AVAILABLE", "IN_USE", "UNAVAILABLE", "RETIRED", "LOST"]),
  note: z.string().trim().min(1, "กรุณาระบุเหตุผลในการเปลี่ยนสถานะ").max(1000),
});

function toData(d: z.infer<typeof equipmentSchema>) {
  const { initialStatus: _ignored, code: _code, purchasePrice, ...rest } = d;
  // An interval without a date starts counting from today.
  const nextPmAt =
    rest.nextPmAt ??
    (rest.pmEveryMonths
      ? addMonths(todayDateOnly(), rest.pmEveryMonths)
      : null);
  return {
    ...rest,
    nextPmAt,
    purchasePrice: purchasePrice == null ? null : money(purchasePrice),
  };
}

async function lockEquipment(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM equipment WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound("อุปกรณ์");
  return tx.equipment.findUniqueOrThrow({ where: { id } });
}

export async function countOpenRepairs(
  tx: Tx,
  equipmentId: string,
  excludeOrderId?: string,
) {
  return tx.maintenanceOrder.count({
    where: {
      equipmentId,
      blocksUsage: true,
      status: { in: [...OPEN_MAINTENANCE] },
      ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
    },
  });
}

/** Status change + history row; the single place equipment.status is written. */
export async function setEquipmentStatus(
  tx: Tx,
  actor: Actor,
  equipmentId: string,
  from: EquipmentStatus,
  to: EquipmentStatus,
  note?: string | null,
) {
  if (from === to) return;
  await tx.equipment.update({
    where: { id: equipmentId },
    data: { status: to, updatedById: actor.id },
  });
  await recordStatus(tx, actor, MODULE, equipmentId, from, to, note);
}

export async function createEquipment(
  actor: Actor,
  input: z.input<typeof equipmentSchema>,
) {
  assertCan(actor, "equipment:write");
  const data = equipmentSchema.parse(input);
  return inTransaction(async (tx) => {
    const code =
      data.code ||
      (await nextFreeCode(
        tx,
        "EQ",
        async (c) => !!(await tx.equipment.findFirst({ where: { code: c } })),
      ));
    const status = data.initialStatus ?? "AVAILABLE";
    const eq = await tx.equipment.create({
      data: {
        ...toData(data),
        code,
        status,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    await recordStatus(tx, actor, MODULE, eq.id, null, status, "ขึ้นทะเบียน");
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: MODULE,
      refId: eq.id,
      refDocNo: eq.code,
      newValue: eq,
    });
    return eq;
  });
}

/** Edits register data. Status is not editable here — see changeEquipmentStatus (SRS 4.7). */
export async function updateEquipment(
  actor: Actor,
  id: string,
  input: z.input<typeof equipmentSchema>,
) {
  assertCan(actor, "equipment:write");
  const data = equipmentSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await lockEquipment(tx, id);
    const after = await tx.equipment.update({
      where: { id },
      data: {
        ...toData(data),
        ...(data.code ? { code: data.code } : {}),
        updatedById: actor.id,
      },
    });
    // Keep only changed fields in the audit entry so the history reads as a diff (SRS 4.5 ส่วนที่ 8).
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
      (k) =>
        !["updatedAt", "updatedById"].includes(k) &&
        JSON.stringify(before[k]) !== JSON.stringify(after[k]),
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
 * Manual status change (SRS 4.7, 20.3):
 *  - ON_LOAN and UNDER_REPAIR are set only by the loan and maintenance workflows;
 *  - equipment out on loan cannot be changed by hand;
 *  - returning to AVAILABLE / IN_USE requires that no blocking repair is still open.
 */
export async function changeEquipmentStatus(
  actor: Actor,
  id: string,
  input: z.input<typeof changeStatusSchema>,
) {
  assertCan(actor, "equipment:write");
  const { status, note } = changeStatusSchema.parse(input);
  return inTransaction(async (tx) => {
    const eq = await lockEquipment(tx, id);
    if (eq.status === "ON_LOAN")
      throw conflict("ON_LOAN", "อุปกรณ์อยู่ระหว่างการยืม เปลี่ยนสถานะได้เมื่อรับคืนแล้ว");
    if (eq.status === status) throw invalid("สถานะใหม่ต้องต่างจากสถานะปัจจุบัน");
    const open = await countOpenRepairs(tx, id);
    // While a repair is open the repair workflow owns the status; only "lost" may override it.
    if (open > 0 && status !== "LOST") {
      throw conflict(
        "OPEN_REPAIR",
        `ยังมีงานซ่อมที่เปิดค้างอยู่ ${open} รายการ ต้องปิดงานซ่อมก่อนเปลี่ยนสถานะ`,
      );
    }
    await setEquipmentStatus(tx, actor, id, eq.status, status, note);
    await writeAudit(tx, actor, {
      action: "STATUS_CHANGE",
      module: MODULE,
      refId: id,
      refDocNo: eq.code,
      oldValue: { status: eq.status },
      newValue: { status },
      note,
    });
    return { status };
  });
}

/**
 * Delete (SRS 4.6): equipment with any history (repairs, loans, stocktakes) is retired instead,
 * so that history is never lost. Only never-used records are removed for real.
 */
export async function deleteEquipment(
  actor: Actor,
  id: string,
  reason: string,
) {
  assertCan(actor, "equipment:retire");
  if (!reason?.trim()) throw invalid("กรุณาระบุเหตุผล");
  const files: string[] = [];
  const result = await inTransaction(async (tx) => {
    const eq = await lockEquipment(tx, id);
    if (eq.status === "ON_LOAN")
      throw conflict("ON_LOAN", "อุปกรณ์อยู่ระหว่างการยืม ไม่สามารถลบหรือเลิกใช้งานได้");
    if ((await countOpenRepairs(tx, id)) > 0)
      throw conflict("OPEN_REPAIR", "ยังมีงานซ่อมที่เปิดค้างอยู่ ต้องปิดงานซ่อมก่อน");
    const [repairs, loans, counts] = await Promise.all([
      tx.maintenanceOrder.count({ where: { equipmentId: id } }),
      tx.loanItem.count({ where: { equipmentId: id } }),
      tx.stocktakeItem.count({ where: { equipmentId: id } }),
    ]);
    if (repairs + loans + counts > 0) {
      await setEquipmentStatus(tx, actor, id, eq.status, "RETIRED", reason);
      await writeAudit(tx, actor, {
        action: "CANCEL",
        module: MODULE,
        refId: id,
        refDocNo: eq.code,
        note: `เลิกใช้งานแทนการลบ: ${reason}`,
      });
      return { deleted: false, retired: true };
    }
    const atts = await tx.attachment.findMany({
      where: { module: MODULE, refId: id },
    });
    files.push(...atts.map((a) => a.storageKey));
    await tx.equipmentImage.deleteMany({ where: { equipmentId: id } });
    await tx.attachment.deleteMany({ where: { module: MODULE, refId: id } });
    await tx.equipment.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: MODULE,
      refId: id,
      refDocNo: eq.code,
      oldValue: eq,
      note: reason,
    });
    return { deleted: true, retired: false };
  });
  await Promise.all(files.map(deleteStoredFile));
  return result;
}

/** The register's filters as a Prisma where (shared by the list and the per-category counts). */
export function equipmentWhere(query: URLSearchParams): Prisma.EquipmentWhereInput {
  const q = query.get("q");
  const range = dateRange(query); // ?from&to or ?month&year on registered_at
  const where: Prisma.EquipmentWhereInput = {
    ...(q
      ? {
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
            { serialNumber: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(query.get("code")
      ? { code: { contains: query.get("code")!, mode: "insensitive" } }
      : {}),
    ...(query.get("categoryId")
      ? { categoryId: query.get("categoryId")! }
      : {}),
    ...(query.get("locationId")
      ? { locationId: query.get("locationId")! }
      : {}),
    ...(query.get("custodianId")
      ? { custodianId: query.get("custodianId")! }
      : {}),
    ...(range ? { registeredAt: range } : {}),
    ...(query.get("warranty") === "soon" ? { warrantyUntil: warrantySoonRange() } : {}),
  };
  const status = query.get("status");
  if (status === "UNAVAILABLE_GROUP")
    where.status = { in: ["UNDER_REPAIR", "UNAVAILABLE", "LOST"] };
  else if (status) where.status = status as EquipmentStatus;
  else where.status = { not: "RETIRED" }; // retired items only when asked for
  return where;
}

/**
 * Register list with server-side filters (SRS 4.4) and pagination.
 * byCategory sorts by category first, so the page can draw one heading per category.
 */
export async function listEquipment(query: URLSearchParams, opts: { byCategory?: boolean } = {}) {
  const p = paging(query);
  const where = equipmentWhere(query);
  const [rows, total] = await Promise.all([
    prisma.equipment.findMany({
      where,
      orderBy: [
        ...(opts.byCategory ? [{ category: { name: "asc" as const } }, { categoryId: "asc" as const }] : []),
        { registeredAt: "desc" },
        { code: "desc" },
      ],
      skip: p.skip,
      take: p.take,
      include: {
        category: true,
        images: { orderBy: { sortOrder: "asc" }, take: 1 },
      },
    }),
    prisma.equipment.count({ where }),
  ]);
  return paged(rows, total, p);
}

/** Everything the detail page needs, sections 1–8 (SRS 4.5). */
export async function getEquipmentDetail(id: string) {
  const eq = await prisma.equipment.findUnique({
    where: { id },
    include: {
      category: true,
      images: { orderBy: { sortOrder: "asc" } },
      maintenanceOrders: { orderBy: { reportedAt: "desc" } },
      loanItems: {
        include: { loan: true },
        orderBy: { loan: { createdAt: "desc" } },
      },
    },
  });
  if (!eq) return null;
  const [
    supplier,
    location,
    department,
    custodian,
    attachments,
    statusHistory,
    audit,
  ] = await Promise.all([
    eq.supplierId
      ? prisma.supplier.findUnique({ where: { id: eq.supplierId } })
      : null,
    eq.locationId
      ? prisma.location.findUnique({ where: { id: eq.locationId } })
      : null,
    eq.departmentId
      ? prisma.department.findUnique({ where: { id: eq.departmentId } })
      : null,
    eq.custodianId
      ? prisma.user.findUnique({
          where: { id: eq.custodianId },
          select: { id: true, fullName: true },
        })
      : null,
    prisma.attachment.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.statusHistory.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditLog.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);
  return {
    ...eq,
    supplier,
    location,
    department,
    custodian,
    attachments,
    statusHistory,
    audit,
  };
}
