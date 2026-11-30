import { nextPmAfter } from "@/lib/equipment-pm";
import { assertPeriodOpen } from "@/lib/period";
import { todayDateOnly } from "@/lib/vehicle-reminders";
import type {
  EquipmentStatus,
  MaintenanceStatus,
  Prisma,
} from "@prisma/client";
import { backdate } from "@/lib/backdate";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { money, qty, sum } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { recordStatus, writeAudit } from "@/lib/audit";
import { dateRange, paged, paging } from "@/lib/api";
import {
  countOpenRepairs,
  OPEN_MAINTENANCE,
  setEquipmentStatus,
} from "./equipment";
import { checkJobForRequisition } from "./job";
import { postStockMovement } from "./stock";
import { REPAIR_VEHICLE } from "@/lib/repair-target";

/**
 * Maintenance orders (SRS 5) and their link to equipment status (SRS 5.6):
 *  - an order that blocks usage moves the equipment to UNDER_REPAIR;
 *  - the equipment leaves UNDER_REPAIR only when its last open blocking order closes,
 *    to the status chosen at close (completed → per inspection; unrepairable → unavailable/retired;
 *    cancelled → the status it had before the repair);
 *  - equipment out on loan keeps ON_LOAN; the loan return (P4) decides its status.
 * Expense recognition (A3): total_cost of COMPLETED/UNREPAIRABLE orders, dated completed_at.
 * A repair is for equipment OR a vehicle (vehicles have no repair status of their own), may belong to a job
 * (its cost then counts in the job summary), and its parts may be taken from stock (issued on the ledger).
 */
const MODULE = "maintenance";
const CLOSED: MaintenanceStatus[] = ["COMPLETED", "UNREPAIRABLE", "CANCELLED"];

/** Allowed transitions and the permission each needs. */
const TRANSITIONS: Record<
  MaintenanceStatus,
  Partial<Record<MaintenanceStatus, "maintenance:work" | "maintenance:approve">>
> = {
  NEW: {
    INSPECTING: "maintenance:work",
    PENDING_APPROVAL: "maintenance:work",
    IN_PROGRESS: "maintenance:work",
    CANCELLED: "maintenance:work",
  },
  INSPECTING: {
    PENDING_APPROVAL: "maintenance:work",
    IN_PROGRESS: "maintenance:work",
    UNREPAIRABLE: "maintenance:work",
    CANCELLED: "maintenance:work",
  },
  PENDING_APPROVAL: {
    IN_PROGRESS: "maintenance:approve",
    CANCELLED: "maintenance:approve",
  },
  IN_PROGRESS: {
    WAITING_PARTS: "maintenance:work",
    COMPLETED: "maintenance:work",
    UNREPAIRABLE: "maintenance:work",
  },
  WAITING_PARTS: {
    IN_PROGRESS: "maintenance:work",
    COMPLETED: "maintenance:work",
    UNREPAIRABLE: "maintenance:work",
  },
  COMPLETED: {},
  UNREPAIRABLE: {},
  CANCELLED: {},
};

export function allowedTransitions(
  actor: Actor,
  order: { status: MaintenanceStatus; reporterId: string },
) {
  const out = Object.entries(TRANSITIONS[order.status])
    .filter(([, perm]) => can(actor, perm!))
    .map(([to]) => to as MaintenanceStatus);
  // The reporter may withdraw a request nobody has picked up yet.
  if (
    order.status === "NEW" &&
    order.reporterId === actor.id &&
    !out.includes("CANCELLED")
  )
    out.push("CANCELLED");
  return out;
}

const text = (max: number) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const optionalId = z.preprocess(
  (v) => (v === "" ? null : v),
  z.string().nullable().optional(),
);

export const createMaintenanceSchema = z
  .object({
    equipmentId: optionalId,
    vehicleId: optionalId,
    jobId: optionalId,
    repairType: z.string().trim().min(1, "กรุณาระบุประเภทการซ่อม").max(100),
    urgency: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).default("NORMAL"),
    symptom: z.string().trim().min(1, "กรุณาระบุอาการเสีย").max(2000),
    blocksUsage: z.boolean().default(true),
    departmentId: text(50),
    note: text(1000),
    /** Scheduled preventive maintenance (equipment only): closing it as completed sets the next PM date. */
    isPreventive: z.boolean().default(false),
    /** When the problem was really reported (paper forms keyed in later). Blank = now. */
    reportedAt: backdate,
  })
  .superRefine((d, ctx) => {
    if (!d.equipmentId && !d.vehicleId)
      ctx.addIssue({
        code: "custom",
        path: ["equipmentId"],
        message: "กรุณาเลือกอุปกรณ์หรือรถที่จะแจ้งซ่อม",
      });
    if (d.equipmentId && d.vehicleId)
      ctx.addIssue({
        code: "custom",
        path: ["vehicleId"],
        message: "เลือกได้อย่างใดอย่างหนึ่ง: อุปกรณ์ หรือ รถ",
      });
  });

export const updateMaintenanceSchema = z.object({
  jobId: optionalId,
  repairType: z.string().trim().min(1).max(100).optional(),
  urgency: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).optional(),
  technicianId: z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().nullable().optional(),
  ),
  repairDetail: text(4000),
  partsUsed: text(2000),
  vendorName: text(200),
  note: text(1000),
});

export const transitionSchema = z.object({
  to: z.enum([
    "INSPECTING",
    "PENDING_APPROVAL",
    "IN_PROGRESS",
    "WAITING_PARTS",
    "COMPLETED",
    "UNREPAIRABLE",
    "CANCELLED",
  ]),
  note: text(1000),
  /** Required when closing as COMPLETED or UNREPAIRABLE: the equipment status after inspection. */
  equipmentStatusAfter: z
    .enum(["AVAILABLE", "IN_USE", "UNAVAILABLE", "RETIRED"])
    .optional(),
});

export const costLineSchema = z.object({
  type: z.enum(["LABOR", "PARTS", "OTHER"]),
  /** Part taken from stock: quantity is issued from the warehouse at the material's current price. */
  materialId: optionalId,
  description: z.string().trim().max(300).default(""),
  quantity: z.coerce.number().positive("จำนวนต้องมากกว่า 0").default(1),
  unitCost: z.coerce.number().min(0, "ราคาต้องไม่ติดลบ"),
});

async function lockOrder(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string; equipment_id: string | null }[]
  >`SELECT id, equipment_id FROM maintenance_orders WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound("ใบแจ้งซ่อม");
  // Lock the equipment too, so status decisions for one item never interleave.
  if (rows[0].equipment_id)
    await tx.$queryRaw`SELECT id FROM equipment WHERE id = ${rows[0].equipment_id} FOR UPDATE`;
  return tx.maintenanceOrder.findUniqueOrThrow({
    where: { id },
    include: { equipment: true },
  });
}

/** Report a problem (SRS 5.2). Any user with maintenance:create. */
export async function createMaintenanceOrder(
  actor: Actor,
  input: z.input<typeof createMaintenanceSchema>,
) {
  assertCan(actor, "maintenance:create");
  const data = createMaintenanceSchema.parse(input);
  return inTransaction((tx) => createMaintenanceOrderTx(tx, actor, data));
}

/**
 * Same as createMaintenanceOrder, inside the caller's transaction (used by the loan return,
 * which reports damage found at return in one atomic step).
 */
export async function createMaintenanceOrderTx(
  tx: Tx,
  actor: Actor,
  data: z.infer<typeof createMaintenanceSchema>,
  extra: { sourceLoanItemId?: string } = {},
) {
  const job = await checkJobForRequisition(tx, data.jobId);
  if (data.vehicleId)
    return createVehicleRepairTx(
      tx,
      actor,
      data,
      data.vehicleId,
      job?.id ?? null,
    );
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM equipment WHERE id = ${data.equipmentId ?? ""} FOR UPDATE`;
  if (!rows.length) throw notFound("อุปกรณ์");
  const eq = await tx.equipment.findUniqueOrThrow({
    where: { id: rows[0].id },
  });
  if (eq.status === "RETIRED")
    throw conflict("RETIRED", "อุปกรณ์นี้เลิกใช้งานแล้ว ไม่สามารถแจ้งซ่อมได้");

  const takesOutOfService =
    data.blocksUsage && eq.status !== "ON_LOAN" && eq.status !== "UNDER_REPAIR";
  // A second repair on an item already under repair inherits the pre-repair status from the open order,
  // so cancelling the last one still restores what the item was before the whole episode.
  const statusBefore = takesOutOfService
    ? eq.status
    : eq.status === "UNDER_REPAIR"
      ? ((
          await tx.maintenanceOrder.findFirst({
            where: {
              equipmentId: eq.id,
              status: { in: [...OPEN_MAINTENANCE] },
              equipmentStatusBefore: { not: null },
            },
            orderBy: { reportedAt: "asc" },
          })
        )?.equipmentStatusBefore ?? null)
      : null;
  const order = await tx.maintenanceOrder.create({
    data: {
      docNo: await nextDocNo(tx, "REP", data.reportedAt ?? new Date()),
      ...(data.reportedAt ? { reportedAt: data.reportedAt } : {}),
      equipmentId: eq.id,
      jobId: job?.id ?? null,
      reporterId: actor.id,
      departmentId: data.departmentId ?? actor.departmentId,
      repairType: data.repairType,
      urgency: data.urgency,
      symptom: data.symptom,
      blocksUsage: data.blocksUsage,
      note: data.note ?? null,
      equipmentStatusBefore: statusBefore,
      isPreventive: data.isPreventive,
      sourceLoanItemId: extra.sourceLoanItemId ?? null,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await recordStatus(tx, actor, MODULE, order.id, null, "NEW");
  if (takesOutOfService) {
    await setEquipmentStatus(
      tx,
      actor,
      eq.id,
      eq.status,
      "UNDER_REPAIR",
      `แจ้งซ่อม ${order.docNo}`,
    );
  }
  await writeAudit(tx, actor, {
    action: "CREATE",
    module: MODULE,
    refId: order.id,
    refDocNo: order.docNo,
    newValue: order,
  });
  return order;
}

/** A vehicle repair: same document and workflow, without equipment status changes. */
async function createVehicleRepairTx(
  tx: Tx,
  actor: Actor,
  data: z.infer<typeof createMaintenanceSchema>,
  vehicleId: string,
  jobId: string | null,
) {
  const v = await tx.vehicle.findUnique({ where: { id: vehicleId } });
  if (!v) throw notFound("รถ");
  if (!v.isActive)
    throw conflict("INACTIVE", "รถคันนี้เลิกใช้งานแล้ว ไม่สามารถแจ้งซ่อมได้");
  const order = await tx.maintenanceOrder.create({
    data: {
      docNo: await nextDocNo(tx, "REP", data.reportedAt ?? new Date()),
      ...(data.reportedAt ? { reportedAt: data.reportedAt } : {}),
      vehicleId: v.id,
      jobId,
      reporterId: actor.id,
      departmentId: data.departmentId ?? v.departmentId ?? actor.departmentId,
      repairType: data.repairType,
      urgency: data.urgency,
      symptom: data.symptom,
      blocksUsage: data.blocksUsage,
      note: data.note ?? null,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await recordStatus(tx, actor, MODULE, order.id, null, "NEW");
  await writeAudit(tx, actor, {
    action: "CREATE",
    module: MODULE,
    refId: order.id,
    refDocNo: order.docNo,
    newValue: order,
  });
  return order;
}

export async function updateMaintenanceOrder(
  actor: Actor,
  id: string,
  input: z.input<typeof updateMaintenanceSchema>,
) {
  assertCan(actor, "maintenance:work");
  const data = updateMaintenanceSchema.parse(input);
  return inTransaction(async (tx) => {
    const order = await lockOrder(tx, id);
    if (CLOSED.includes(order.status))
      throw conflict("CLOSED", "งานซ่อมนี้ปิดแล้ว แก้ไขไม่ได้");
    if (data.technicianId) {
      const tech = await tx.user.findUnique({
        where: { id: data.technicianId },
      });
      if (!tech?.isActive) throw invalid("ไม่พบผู้รับผิดชอบงานซ่อม");
    }
    if (data.jobId && data.jobId !== order.jobId)
      await checkJobForRequisition(tx, data.jobId);
    const after = await tx.maintenanceOrder.update({
      where: { id },
      data: { ...data, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: order.docNo,
      newValue: data,
    });
    return after;
  });
}

/** Move along the workflow (SRS 5.3); every change is recorded with actor and time. */
export async function transitionMaintenance(
  actor: Actor,
  id: string,
  input: z.input<typeof transitionSchema>,
) {
  const data = transitionSchema.parse(input);
  return inTransaction(async (tx) => {
    const order = await lockOrder(tx, id);
    if (!allowedTransitions(actor, order).includes(data.to)) {
      const exists = data.to in TRANSITIONS[order.status];
      if (!exists && !(order.status === "NEW" && data.to === "CANCELLED")) {
        throw conflict(
          "INVALID_TRANSITION",
          `ไม่สามารถเปลี่ยนจากสถานะ ${order.status} เป็น ${data.to} ได้`,
        );
      }
      throw forbidden("เปลี่ยนสถานะงานซ่อมนี้");
    }
    if (data.to === "CANCELLED" && !data.note)
      throw invalid("กรุณาระบุเหตุผลการยกเลิก");
    if (data.to === "COMPLETED" && !order.repairDetail?.trim() && !data.note)
      throw invalid("กรุณาบันทึกรายละเอียดการซ่อมก่อนปิดงาน");
    if (
      data.to === "CANCELLED" &&
      (await tx.maintenanceCost.count({
        where: { maintenanceOrderId: id, stockTxId: { not: null } },
      }))
    ) {
      throw conflict(
        "STOCK_PARTS",
        "มีอะไหล่ที่เบิกจากคลังในงานนี้ ให้ลบรายการอะไหล่ (ของจะคืนเข้าคลัง) ก่อนยกเลิกงานซ่อม",
      );
    }

    const now = new Date();
    const patch: Prisma.MaintenanceOrderUpdateInput = {
      status: data.to,
      updatedById: actor.id,
    };
    if (data.to === "IN_PROGRESS" && !order.startedAt) {
      patch.startedAt = now;
      if (!order.technicianId && can(actor, "maintenance:work"))
        patch.technicianId = actor.id;
    }
    if (data.to === "COMPLETED" && !order.repairDetail?.trim())
      patch.repairDetail = data.note;

    // Equipment status after close (SRS 5.6).
    let after: EquipmentStatus | null = null;
    if (CLOSED.includes(data.to)) {
      patch.completedAt = data.to === "CANCELLED" ? null : now;
      after =
        data.to === "COMPLETED"
          ? (data.equipmentStatusAfter ?? "AVAILABLE")
          : data.to === "UNREPAIRABLE"
            ? data.equipmentStatusAfter === "RETIRED"
              ? "RETIRED"
              : "UNAVAILABLE"
            : (order.equipmentStatusBefore ?? "AVAILABLE");
      if (data.to === "COMPLETED" && after === "RETIRED")
        throw invalid(
          "งานที่ซ่อมเสร็จไม่ควรตั้งอุปกรณ์เป็นเลิกใช้งาน ให้เลือก 'ซ่อมไม่ได้' แทน",
        );
      patch.equipmentStatusAfter = data.to === "CANCELLED" ? null : after;
    }
    await tx.maintenanceOrder.update({ where: { id }, data: patch });
    await recordStatus(tx, actor, MODULE, id, order.status, data.to, data.note);

    // Scheduled maintenance done: remember the date and move the next one on by the equipment's interval.
    if (data.to === "COMPLETED" && order.isPreventive && order.equipmentId) {
      const eq = await tx.equipment.findUniqueOrThrow({
        where: { id: order.equipmentId },
        select: { pmEveryMonths: true, nextPmAt: true, lastPmAt: true },
      });
      const lastPmAt = todayDateOnly(now);
      const nextPmAt = eq.pmEveryMonths
        ? nextPmAfter(now, eq.pmEveryMonths)
        : null;
      await tx.equipment.update({
        where: { id: order.equipmentId },
        data: { lastPmAt, nextPmAt, updatedById: actor.id },
      });
      await writeAudit(tx, actor, {
        action: "UPDATE",
        module: "equipment",
        refId: order.equipmentId,
        refDocNo: order.docNo,
        note: `บำรุงรักษาตามรอบเสร็จ (${order.docNo})`,
        oldValue: { lastPmAt: eq.lastPmAt, nextPmAt: eq.nextPmAt },
        newValue: { lastPmAt, nextPmAt },
      });
    }

    let equipmentNote: string | null = null;
    if (
      after &&
      order.equipmentId &&
      order.blocksUsage &&
      order.equipment?.status === "UNDER_REPAIR"
    ) {
      const stillOpen = await countOpenRepairs(tx, order.equipmentId, id);
      if (stillOpen > 0) {
        equipmentNote = `อุปกรณ์ยังมีงานซ่อมเปิดค้างอีก ${stillOpen} รายการ จึงคงสถานะ "อยู่ระหว่างซ่อม"`;
      } else {
        await setEquipmentStatus(
          tx,
          actor,
          order.equipmentId,
          "UNDER_REPAIR",
          after,
          `ปิดงานซ่อม ${order.docNo} (${data.to})`,
        );
      }
    }
    await writeAudit(tx, actor, {
      action: "STATUS_CHANGE",
      module: MODULE,
      refId: id,
      refDocNo: order.docNo,
      oldValue: { status: order.status },
      newValue: { status: data.to, equipmentStatusAfter: after },
      note: data.note,
    });
    return { status: data.to, equipmentNote };
  });
}

/** Recompute labor/parts/other and total from the cost lines (SRS 5.5: total = labor + parts + other). */
async function recomputeCosts(tx: Tx, orderId: string) {
  const lines = await tx.maintenanceCost.findMany({
    where: { maintenanceOrderId: orderId },
  });
  const by = (t: string) =>
    money(sum(lines.filter((l) => l.type === t).map((l) => l.amount)));
  const labor = by("LABOR");
  const parts = by("PARTS");
  const other = by("OTHER");
  await tx.maintenanceOrder.update({
    where: { id: orderId },
    data: {
      laborCost: labor,
      partsCost: parts,
      otherCost: other,
      totalCost: labor.plus(parts).plus(other),
    },
  });
  return { labor, parts, other, total: labor.plus(parts).plus(other) };
}

/**
 * Cost lines can be added while the job is open. After COMPLETED/UNREPAIRABLE only an approver may
 * correct them (the monthly expense report then reflects the corrected total — SRS 12.4); every change is audited.
 */
async function assertCanEditCosts(actor: Actor, status: MaintenanceStatus) {
  if (status === "CANCELLED")
    throw conflict("CLOSED", "งานซ่อมที่ยกเลิกแล้วบันทึกค่าใช้จ่ายไม่ได้");
  if (CLOSED.includes(status))
    assertCan(actor, "maintenance:approve", "แก้ไขค่าใช้จ่ายของงานที่ปิดแล้ว");
  else assertCan(actor, "maintenance:work", "บันทึกค่าใช้จ่ายซ่อม");
}

/** Parts for a repair may be taken from stock by the warehouse (stock:issue) or by the repair staff themselves (maintenance:work). */
export const canTakeParts = (actor: Actor) =>
  can(actor, "stock:issue") || can(actor, "maintenance:work");
function assertCanTakeParts(actor: Actor, what: string) {
  if (!canTakeParts(actor)) throw forbidden(what);
}

export async function addMaintenanceCost(
  actor: Actor,
  id: string,
  input: z.input<typeof costLineSchema>,
) {
  const data = costLineSchema.parse(input);
  if (!data.materialId && !data.description)
    throw invalid("กรุณาระบุรายการ", [
      { path: "description", message: "กรุณาระบุรายการ" },
    ]);
  if (data.materialId && data.type !== "PARTS")
    throw invalid("วัสดุจากคลังบันทึกได้เฉพาะประเภทอะไหล่");
  return inTransaction(async (tx) => {
    const order = await lockOrder(tx, id);
    await assertCanEditCosts(actor, order.status);
    await assertPeriodOpen(tx, order.completedAt, "ค่าใช้จ่ายของงานซ่อม");
    const quantity = qty(data.quantity);
    let unitCost = money(data.unitCost);
    let description = data.description;
    let stockTxId: string | null = null;
    if (data.materialId) {
      // Part taken from stock: issue it on the ledger at the material's current price (like a requisition issue).
      assertCanTakeParts(actor, "เบิกอะไหล่จากคลัง");
      const mat = await tx.material.findUnique({
        where: { id: data.materialId },
        include: { unit: { select: { name: true } } },
      });
      if (!mat || mat.status !== "ACTIVE") throw notFound("วัสดุ");
      unitCost = money(mat.unitPrice);
      description =
        description || `${mat.name} (${mat.code}) · ${mat.unit.name}`;
      const stx = await postStockMovement(tx, {
        materialId: mat.id,
        type: "ISSUE",
        qtyChange: quantity.neg(),
        refModule: MODULE,
        refId: id,
        refDocNo: order.docNo,
        performedById: actor.id,
        unitCost,
        note: `อะไหล่ซ่อม ${order.docNo}`,
      });
      stockTxId = stx.id;
    }
    const line = await tx.maintenanceCost.create({
      data: {
        maintenanceOrderId: id,
        type: data.type,
        description,
        quantity,
        unitCost,
        amount: money(quantity.times(unitCost)),
        materialId: data.materialId ?? null,
        stockTxId,
        createdById: actor.id,
      },
    });
    const totals = await recomputeCosts(tx, id);
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: order.docNo,
      newValue: { addCost: line, total: totals.total },
      note: "เพิ่มค่าใช้จ่ายซ่อม",
    });
    return { line, totals };
  });
}

export async function removeMaintenanceCost(
  actor: Actor,
  id: string,
  costId: string,
) {
  return inTransaction(async (tx) => {
    const order = await lockOrder(tx, id);
    await assertCanEditCosts(actor, order.status);
    await assertPeriodOpen(tx, order.completedAt, "ค่าใช้จ่ายของงานซ่อม");
    const line = await tx.maintenanceCost.findFirst({
      where: { id: costId, maintenanceOrderId: id },
    });
    if (!line) throw notFound("รายการค่าใช้จ่าย");
    if (line.materialId && line.stockTxId) {
      // The part goes back on the shelf: the ledger is append-only, so a matching return is posted.
      assertCanTakeParts(actor, "คืนอะไหล่เข้าคลัง");
      await postStockMovement(tx, {
        materialId: line.materialId,
        type: "RETURN",
        qtyChange: line.quantity,
        refModule: MODULE,
        refId: id,
        refDocNo: order.docNo,
        performedById: actor.id,
        unitCost: line.unitCost,
        note: `ลบอะไหล่ออกจากงานซ่อม ${order.docNo} (คืนเข้าคลัง)`,
      });
    }
    await tx.maintenanceCost.delete({ where: { id: costId } });
    const totals = await recomputeCosts(tx, id);
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: order.docNo,
      oldValue: { removeCost: line },
      newValue: { total: totals.total },
      note: "ลบค่าใช้จ่ายซ่อม",
    });
    return { totals };
  });
}

/** List (SRS 5.4) filtered by report month/date range, status, equipment and text. */
export async function listMaintenance(actor: Actor, query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const q = query.get("q");
  const status = query.get("status");
  const where: Prisma.MaintenanceOrderWhereInput = {
    ...(can(actor, "maintenance:read") ? {} : { reporterId: actor.id }),
    ...(status === "OPEN"
      ? { status: { in: [...OPEN_MAINTENANCE] } }
      : status
        ? { status: status as MaintenanceStatus }
        : {}),
    ...(query.get("equipmentId")
      ? { equipmentId: query.get("equipmentId")! }
      : {}),
    ...(query.get("vehicleId") ? { vehicleId: query.get("vehicleId")! } : {}),
    ...(query.get("jobId") ? { jobId: query.get("jobId")! } : {}),
    ...(query.get("target") === "vehicle"
      ? { vehicleId: { not: null } }
      : query.get("target") === "equipment"
        ? { equipmentId: { not: null } }
        : {}),
    ...(query.get("technicianId")
      ? { technicianId: query.get("technicianId")! }
      : {}),
    ...(range ? { reportedAt: range } : {}),
    ...(q
      ? {
          OR: [
            { docNo: { contains: q, mode: "insensitive" } },
            { symptom: { contains: q, mode: "insensitive" } },
            { equipment: { code: { contains: q, mode: "insensitive" } } },
            { equipment: { name: { contains: q, mode: "insensitive" } } },
            { vehicle: { plateNo: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.maintenanceOrder.findMany({
      where,
      orderBy: { reportedAt: "desc" },
      skip: p.skip,
      take: p.take,
      include: {
        equipment: {
          include: { images: { orderBy: { sortOrder: "asc" }, take: 1 } },
        },
        vehicle: REPAIR_VEHICLE,
        job: { select: { id: true, docNo: true, name: true } },
      },
    }),
    prisma.maintenanceOrder.count({ where }),
  ]);
  return paged(rows, total, p);
}

export async function getMaintenanceDetail(actor: Actor, id: string) {
  const order = await prisma.maintenanceOrder.findUnique({
    where: { id },
    include: {
      equipment: { include: { category: true } },
      vehicle: REPAIR_VEHICLE,
      job: { select: { id: true, docNo: true, name: true, status: true } },
      costs: {
        orderBy: { createdAt: "asc" },
        include: { material: { select: { id: true, code: true, name: true } } },
      },
    },
  });
  if (!order) throw notFound("ใบแจ้งซ่อม");
  if (!can(actor, "maintenance:read") && order.reporterId !== actor.id)
    throw forbidden("ดูใบแจ้งซ่อมนี้");
  const [history, attachments, users] = await Promise.all([
    prisma.statusHistory.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.attachment.findMany({
      where: { module: MODULE, refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findMany({
      where: { id: { in: [order.reporterId, order.technicianId ?? ""] } },
      select: { id: true, fullName: true },
    }),
  ]);
  const historyActors = await prisma.user.findMany({
    where: { id: { in: history.map((h) => h.actorId ?? "") } },
    select: { id: true, fullName: true },
  });
  const name = new Map(
    [...users, ...historyActors].map((u) => [u.id, u.fullName]),
  );
  return {
    ...order,
    history,
    attachments,
    name,
    transitions: allowedTransitions(actor, order),
  };
}

export const isClosed = (s: MaintenanceStatus) => CLOSED.includes(s);
