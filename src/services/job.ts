import type { JobStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { paged, paging } from "@/lib/api";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { D, money, qty, sum, ZERO } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { writeAudit } from "@/lib/audit";
import { lockRow } from "./stock";
import { jobCosts, type JobCost } from "./job-cost";

/**
 * Jobs (งาน): one job draws on several requisitions and vehicle trips, often over several days. The job summary adds up
 * the job cost of every linked requisition (materials issued − returned + advance payments + emergency purchases) and
 * the spending of every linked vehicle trip into one set of figures (see tripCost).
 * Managers (requisition:approve) open, edit and close jobs; anyone who may read every requisition sees the summaries;
 * a requester may put their own requisition or trip into an open job.
 */
const MODULE = "job";
export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  OPEN: "กำลังดำเนินการ",
  CLOSED: "ปิดงานแล้ว",
};

const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");

export const jobSchema = z
  .object({
    name: z.string().trim().min(1, "กรุณาระบุชื่องาน").max(300),
    location: text(300),
    customer: text(300),
    description: text(2000),
    startDate: day,
    endDate: z.preprocess(
      (v) => (v === "" ? null : v),
      day.nullable().optional(),
    ),
  })
  .superRefine((d, ctx) => {
    if (d.endDate && d.endDate < d.startDate)
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "วันสิ้นสุดต้องไม่ก่อนวันเริ่มงาน",
      });
  });

export const linkSchema = z.object({
  requisitionIds: z.array(z.string().min(1)).min(1, "กรุณาเลือกใบเบิก").max(100),
});
export const linkTripsSchema = z.object({
  tripIds: z.array(z.string().min(1)).min(1, "กรุณาเลือกใบเบิกรถ").max(100),
});
export const setJobSchema = z.object({ jobId: z.string().min(1).nullable() });

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const toData = (d: z.output<typeof jobSchema>) => ({
  ...d,
  startDate: asDate(d.startDate),
  endDate: d.endDate ? asDate(d.endDate) : null,
});

async function lockJob(tx: Tx, id: string) {
  if (!(await lockRow(tx, "jobs", id))) throw notFound("งาน");
  return tx.job.findUniqueOrThrow({ where: { id } });
}

/** A job must be open to take more requisitions. */
async function openJob(tx: Tx, id: string) {
  const job = await lockJob(tx, id);
  if (job.status !== "OPEN")
    throw conflict("JOB_CLOSED", `งาน ${job.docNo} ปิดแล้ว เพิ่มใบเบิกไม่ได้`);
  return job;
}
export { openJob as assertJobOpen };

export async function createJob(
  actor: Actor,
  input: z.input<typeof jobSchema>,
) {
  assertCan(actor, "requisition:approve", "เปิดงาน");
  const data = toData(jobSchema.parse(input));
  return inTransaction(async (tx) => {
    const docNo = await nextDocNo(tx, "JOB");
    const job = await tx.job.create({
      data: { ...data, docNo, createdById: actor.id, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: MODULE,
      refId: job.id,
      refDocNo: docNo,
      newValue: job,
    });
    return job;
  });
}

export async function updateJob(
  actor: Actor,
  id: string,
  input: z.input<typeof jobSchema>,
) {
  assertCan(actor, "requisition:approve", "แก้ไขงาน");
  const data = toData(jobSchema.parse(input));
  return inTransaction(async (tx) => {
    const before = await lockJob(tx, id);
    const after = await tx.job.update({
      where: { id },
      data: { ...data, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: after.docNo,
      oldValue: before,
      newValue: after,
    });
    return after;
  });
}

/** Closing locks the list of requisitions; the end date defaults to the day it is closed. */
export async function closeJob(actor: Actor, id: string) {
  assertCan(actor, "requisition:approve", "ปิดงาน");
  return inTransaction(async (tx) => {
    const job = await lockJob(tx, id);
    if (job.status === "CLOSED")
      throw conflict("INVALID_STATUS", "งานนี้ปิดไปแล้ว");
    const now = new Date();
    const endDate =
      job.endDate ??
      asDate(
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(
          now,
        ),
      );
    await tx.job.update({
      where: { id },
      data: {
        status: "CLOSED",
        closedAt: now,
        closedById: actor.id,
        endDate,
        updatedById: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "APPROVE",
      module: MODULE,
      refId: id,
      refDocNo: job.docNo,
      note: "ปิดงาน",
    });
  });
}

export async function reopenJob(actor: Actor, id: string) {
  assertCan(actor, "requisition:approve", "เปิดงานอีกครั้ง");
  return inTransaction(async (tx) => {
    const job = await lockJob(tx, id);
    if (job.status === "OPEN") throw conflict("INVALID_STATUS", "งานนี้ยังเปิดอยู่");
    await tx.job.update({
      where: { id },
      data: {
        status: "OPEN",
        closedAt: null,
        closedById: null,
        updatedById: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: id,
      refDocNo: job.docNo,
      note: "เปิดงานอีกครั้ง",
    });
  });
}

/** Only an empty job may be deleted; take its requisitions out first. */
export async function deleteJob(actor: Actor, id: string) {
  assertCan(actor, "requisition:approve", "ลบงาน");
  return inTransaction(async (tx) => {
    const job = await lockJob(tx, id);
    if (
      (await tx.requisition.count({ where: { jobId: id } })) +
      (await tx.vehicleTrip.count({ where: { jobId: id } }))
    ) {
      throw conflict(
        "IN_USE",
        "งานนี้มีใบเบิกหรือใบเบิกรถอยู่ ต้องนำออกจากงานก่อนจึงจะลบได้",
      );
    }
    await tx.job.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: MODULE,
      refId: id,
      refDocNo: job.docNo,
      oldValue: job,
    });
  });
}

/** Managers add existing requisitions (made before the job was opened, or without one) to an open job. */
export async function linkRequisitions(
  actor: Actor,
  jobId: string,
  input: z.input<typeof linkSchema>,
) {
  assertCan(actor, "requisition:approve", "เพิ่มใบเบิกเข้างาน");
  const { requisitionIds } = linkSchema.parse(input);
  return inTransaction(async (tx) => {
    const job = await openJob(tx, jobId);
    const reqs = await tx.requisition.findMany({
      where: { id: { in: requisitionIds } },
      select: { id: true, docNo: true, jobId: true },
    });
    if (reqs.length !== new Set(requisitionIds).size) throw notFound("ใบเบิก");
    const elsewhere = reqs.filter((r) => r.jobId && r.jobId !== jobId);
    if (elsewhere.length)
      throw conflict(
        "IN_OTHER_JOB",
        `ใบเบิก ${elsewhere.map((r) => r.docNo).join(", ")} อยู่ในงานอื่นแล้ว ให้นำออกจากงานเดิมก่อน`,
      );
    await tx.requisition.updateMany({
      where: { id: { in: requisitionIds } },
      data: { jobId, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: jobId,
      refDocNo: job.docNo,
      note: `เพิ่มใบเบิก ${reqs.map((r) => r.docNo).join(", ")}`,
    });
    return { count: reqs.length };
  });
}

/**
 * Put one requisition into a job, move it, or take it out (jobId null). The requester may do this for their own
 * requisition while both jobs are open; managers may always, except into a closed job.
 */
export async function setRequisitionJob(
  actor: Actor,
  requisitionId: string,
  input: z.input<typeof setJobSchema>,
) {
  const { jobId } = setJobSchema.parse(input);
  return inTransaction(async (tx) => {
    if (!(await lockRow(tx, "requisitions", requisitionId)))
      throw notFound("ใบเบิก");
    const req = await tx.requisition.findUniqueOrThrow({
      where: { id: requisitionId },
      include: { job: true },
    });
    const manager = can(actor, "requisition:approve");
    if (!manager && req.requesterId !== actor.id)
      throw forbidden("เปลี่ยนงานของใบเบิกของผู้อื่น");
    if (req.jobId === jobId) return { id: requisitionId };
    if (req.job?.status === "CLOSED" && !manager)
      throw conflict(
        "JOB_CLOSED",
        `งาน ${req.job.docNo} ปิดแล้ว ติดต่อผู้จัดการเพื่อย้ายใบเบิก`,
      );
    const target = jobId ? await openJob(tx, jobId) : null;
    await tx.requisition.update({
      where: { id: requisitionId },
      data: { jobId, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "requisition",
      refId: requisitionId,
      refDocNo: req.docNo,
      oldValue: { job: req.job?.docNo ?? null },
      newValue: { job: target?.docNo ?? null },
      note: target
        ? `ย้ายเข้างาน ${target.docNo}`
        : `นำออกจากงาน ${req.job?.docNo ?? ""}`,
    });
    return { id: requisitionId };
  });
}

/** Managers add existing vehicle trips to an open job. */
export async function linkTrips(
  actor: Actor,
  jobId: string,
  input: z.input<typeof linkTripsSchema>,
) {
  assertCan(actor, "requisition:approve", "เพิ่มใบเบิกรถเข้างาน");
  const { tripIds } = linkTripsSchema.parse(input);
  return inTransaction(async (tx) => {
    const job = await openJob(tx, jobId);
    const trips = await tx.vehicleTrip.findMany({
      where: { id: { in: tripIds } },
      select: { id: true, docNo: true, jobId: true },
    });
    if (trips.length !== new Set(tripIds).size) throw notFound("ใบเบิกรถ");
    const elsewhere = trips.filter((t) => t.jobId && t.jobId !== jobId);
    if (elsewhere.length)
      throw conflict(
        "IN_OTHER_JOB",
        `ใบเบิกรถ ${elsewhere.map((t) => t.docNo).join(", ")} อยู่ในงานอื่นแล้ว ให้นำออกจากงานเดิมก่อน`,
      );
    await tx.vehicleTrip.updateMany({
      where: { id: { in: tripIds } },
      data: { jobId },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: MODULE,
      refId: jobId,
      refDocNo: job.docNo,
      note: `เพิ่มใบเบิกรถ ${trips.map((t) => t.docNo).join(", ")}`,
    });
    return { count: trips.length };
  });
}

/** Same rules as setRequisitionJob, for a vehicle trip: its requester, or a vehicle or job manager. */
export async function setTripJob(
  actor: Actor,
  tripId: string,
  input: z.input<typeof setJobSchema>,
) {
  const { jobId } = setJobSchema.parse(input);
  return inTransaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM vehicle_trips WHERE id = ${tripId} FOR UPDATE`;
    if (!rows.length) throw notFound("ใบเบิกรถ");
    const trip = await tx.vehicleTrip.findUniqueOrThrow({
      where: { id: tripId },
      include: { job: true },
    });
    const manager =
      can(actor, "requisition:approve") || can(actor, "vehicle:manage");
    if (!manager && trip.requesterId !== actor.id)
      throw forbidden("เปลี่ยนงานของใบเบิกรถของผู้อื่น");
    if (trip.jobId === jobId) return { id: tripId };
    if (trip.job?.status === "CLOSED" && !manager)
      throw conflict(
        "JOB_CLOSED",
        `งาน ${trip.job.docNo} ปิดแล้ว ติดต่อผู้จัดการเพื่อย้ายใบเบิกรถ`,
      );
    const target = jobId ? await openJob(tx, jobId) : null;
    await tx.vehicleTrip.update({ where: { id: tripId }, data: { jobId } });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "vehicle_trip",
      refId: tripId,
      refDocNo: trip.docNo,
      oldValue: { job: trip.job?.docNo ?? null },
      newValue: { job: target?.docNo ?? null },
      note: target
        ? `ย้ายเข้างาน ${target.docNo}`
        : `นำออกจากงาน ${trip.job?.docNo ?? ""}`,
    });
    return { id: tripId };
  });
}

/** Open jobs for the requisition form's "งาน" picker (names only — no costs). */
export function openJobOptions() {
  return prisma.job.findMany({
    where: { status: "OPEN" },
    orderBy: [{ startDate: "desc" }, { docNo: "desc" }],
    select: { id: true, docNo: true, name: true },
  });
}

/**
 * What one vehicle trip cost the job: the amount actually spent, as entered when the car came back (fuel, tolls…
 * paid from the cash advance), or the fuel bills if they add up to more (paid some other way). The cash taken out is
 * never the cost by itself, and the bills are never added on top of the spent amount, so nothing is counted twice.
 */
export function tripCost(t: {
  advanceUsed: Prisma.Decimal | null;
  fuels: { amount: Prisma.Decimal }[];
}) {
  const bills = sum(t.fuels.map((f) => f.amount));
  return t.advanceUsed != null && t.advanceUsed.gt(bills)
    ? t.advanceUsed
    : bills;
}

/** Job totals: the requisition cost parts plus the vehicle trips' cost (`fuel`, included in `total`). */
/** fuel = vehicle trips; repair = repair orders linked to the job (labour, parts incl. parts from stock, other). */
export type JobTotal = JobCost & {
  fuel: Prisma.Decimal;
  repair: Prisma.Decimal;
};

const addCost = <T extends JobCost>(a: T, b: JobCost): T => ({
  ...a,
  materials: a.materials.plus(b.materials),
  returned: a.returned.plus(b.returned),
  advance: a.advance.plus(b.advance),
  emergency: a.emergency.plus(b.emergency),
  total: a.total.plus(b.total),
});
export const emptyCost = (): JobTotal => ({
  materials: ZERO,
  returned: ZERO,
  advance: ZERO,
  emergency: ZERO,
  fuel: ZERO,
  repair: ZERO,
  total: ZERO,
});
const withFuel = (c: JobTotal, fuel: Prisma.Decimal): JobTotal => ({
  ...c,
  fuel: c.fuel.plus(fuel),
  total: c.total.plus(fuel),
});
const withRepair = (c: JobTotal, repair: Prisma.Decimal): JobTotal => ({
  ...c,
  repair: c.repair.plus(repair),
  total: c.total.plus(repair),
});
const liveTrip = (t: { status: string }) => t.status !== "CANCELLED";

/** Job list with each job's requisition count, first/last requisition date and total cost. */
export async function listJobs(actor: Actor, query: URLSearchParams) {
  assertCan(actor, "requisition:read_all", "ดูสรุปงาน");
  const p = paging(query);
  const where = jobWhere(query);
  const [items, total] = await Promise.all([
    jobRows(where, p.skip, p.take),
    prisma.job.count({ where }),
  ]);
  return paged(items, total, p);
}

/** Jobs with their totals for the job cost report (the report checks the permission); `start` filters on the start date. */
export function jobCostRows(
  query: URLSearchParams,
  start: { gte: Date; lt: Date } | undefined,
  limit: number,
) {
  const where = jobWhere(query);
  return jobRows(
    start ? { AND: [where, { startDate: start }] } : where,
    0,
    limit,
    [{ startDate: "asc" }, { docNo: "asc" }],
  );
}

function jobWhere(query: URLSearchParams): Prisma.JobWhereInput {
  const q = query.get("q")?.trim();
  const status = query.get("status");
  return {
    AND: [
      status === "OPEN" || status === "CLOSED" ? { status } : {},
      q
        ? {
            OR: [
              { docNo: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { location: { contains: q, mode: "insensitive" } },
              { customer: { contains: q, mode: "insensitive" } },
              {
                requisitions: {
                  some: { docNo: { contains: q, mode: "insensitive" } },
                },
              },
              {
                trips: {
                  some: { docNo: { contains: q, mode: "insensitive" } },
                },
              },
            ],
          }
        : {},
    ],
  };
}

async function jobRows(
  where: Prisma.JobWhereInput,
  skip: number,
  take: number,
  orderBy: Prisma.JobOrderByWithRelationInput[] = [
    { status: "asc" },
    { startDate: "desc" },
    { docNo: "desc" },
  ],
) {
  const rows = await prisma.job.findMany({
    where,
    orderBy,
    skip,
    take,
    include: {
      requisitions: { select: { id: true, requestedAt: true, status: true } },
      trips: {
        select: {
          status: true,
          departAt: true,
          advanceUsed: true,
          fuels: { select: { amount: true } },
        },
      },
      repairs: {
        where: { status: { not: "CANCELLED" } },
        select: { totalCost: true },
      },
    },
  });
  const costs = await jobCosts(
    rows.flatMap((j) => j.requisitions.map((r) => r.id)),
  );
  return rows.map(({ requisitions, trips, repairs, ...j }) => {
    const live = requisitions.filter(
      (r) => r.status !== "CANCELLED" && r.status !== "REJECTED",
    );
    const liveTrips = trips.filter(liveTrip);
    const dates = [
      ...live.map((r) => r.requestedAt.getTime()),
      ...liveTrips.map((t) => t.departAt.getTime()),
    ];
    const fuel = sum(liveTrips.map(tripCost));
    return {
      ...j,
      requisitionCount: live.length,
      tripCount: liveTrips.length,
      firstAt: dates.length ? new Date(Math.min(...dates)) : null,
      lastAt: dates.length ? new Date(Math.max(...dates)) : null,
      repairCount: repairs.length,
      cost: withRepair(
        withFuel(
          requisitions.reduce(
            (c, r) => addCost(c, costs.get(r.id)!),
            emptyCost(),
          ),
          fuel,
        ),
        sum(repairs.map((m) => m.totalCost)),
      ),
    };
  });
}

/** Requisitions a manager can add to a job: not in any job yet, not cancelled or rejected, newest first. */
export async function linkableRequisitions(actor: Actor, q?: string | null) {
  assertCan(actor, "requisition:approve");
  const rows = await prisma.requisition.findMany({
    where: {
      jobId: null,
      status: { notIn: ["CANCELLED", "REJECTED"] },
      ...(q
        ? {
            OR: [
              { docNo: { contains: q, mode: "insensitive" } },
              { purpose: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { requestedAt: "desc" },
    take: 50,
    select: {
      id: true,
      docNo: true,
      purpose: true,
      requestedAt: true,
      status: true,
      requesterId: true,
    },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.requesterId))] } },
    select: { id: true, fullName: true },
  });
  const name = new Map(users.map((u) => [u.id, u.fullName]));
  return rows.map((r) => ({
    ...r,
    requesterName: name.get(r.requesterId) ?? "-",
  }));
}

/**
 * Everything the job summary needs in one set: each requisition with its own cost, the totals, materials added up
 * across all requisitions (issued, returned, net, value), every bill, and the equipment borrowed for the job.
 */
export async function getJobSummary(actor: Actor, id: string) {
  assertCan(actor, "requisition:read_all", "ดูสรุปงาน");
  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      requisitions: {
        orderBy: { requestedAt: "asc" },
        include: {
          expenses: { orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] },
          loan: {
            include: {
              items: {
                include: {
                  equipment: { select: { id: true, code: true, name: true } },
                },
              },
            },
          },
        },
      },
      trips: {
        orderBy: { departAt: "asc" },
        include: {
          vehicle: { select: { plateNo: true, brand: true, model: true } },
          fuels: { orderBy: { filledAt: "asc" } },
        },
      },
      repairs: {
        orderBy: { reportedAt: "asc" },
        include: {
          equipment: { select: { id: true, code: true, name: true } },
          vehicle: {
            select: { id: true, plateNo: true, brand: true, model: true },
          },
        },
      },
    },
  });
  if (!job) throw notFound("งาน");
  const reqIds = job.requisitions.map((r) => r.id);
  const returns = reqIds.length
    ? await prisma.materialReturn.findMany({
        where: { requisitionId: { in: reqIds } },
        select: { id: true, docNo: true, requisitionId: true, status: true },
      })
    : [];
  const [costs, issues, backs] = await Promise.all([
    jobCosts(reqIds),
    reqIds.length
      ? prisma.stockTransaction.findMany({
          where: {
            refModule: "requisition",
            refId: { in: reqIds },
            type: "ISSUE",
          },
          select: {
            materialId: true,
            qtyChange: true,
            unitCost: true,
            occurredAt: true,
            material: {
              select: {
                code: true,
                name: true,
                unitPrice: true,
                unit: { select: { name: true } },
              },
            },
          },
        })
      : [],
    returns.length
      ? prisma.stockTransaction.findMany({
          where: {
            refModule: "material_return",
            refId: { in: returns.map((r) => r.id) },
            type: "RETURN",
          },
          select: {
            materialId: true,
            qtyChange: true,
            unitCost: true,
            material: {
              select: {
                code: true,
                name: true,
                unitPrice: true,
                reuseOfId: true,
                unit: { select: { name: true } },
              },
            },
          },
        })
      : [],
  ]);

  type Line = (typeof issues)[number];
  const value = (t: Pick<Line, "qtyChange" | "unitCost" | "material">) =>
    D(t.qtyChange)
      .abs()
      .times(t.unitCost ?? t.material.unitPrice);
  const byMaterial = new Map<
    string,
    {
      materialId: string;
      code: string;
      name: string;
      unit: string;
      issued: Prisma.Decimal;
      returned: Prisma.Decimal;
      issuedValue: Prisma.Decimal;
      returnedValue: Prisma.Decimal;
    }
  >();
  const row = (
    t: Pick<Line, "materialId" | "material">,
    key = t.materialId,
  ) => {
    let m = byMaterial.get(key);
    if (!m) {
      m = {
        materialId: key,
        code: t.material.code,
        name: t.material.name,
        unit: t.material.unit?.name ?? "",
        issued: ZERO,
        returned: ZERO,
        issuedValue: ZERO,
        returnedValue: ZERO,
      };
      byMaterial.set(key, m);
    }
    return m;
  };
  for (const t of issues) {
    const m = row(t);
    m.issued = m.issued.plus(D(t.qtyChange).abs());
    m.issuedValue = m.issuedValue.plus(value(t));
  }
  for (const t of backs) {
    // Reusable leftovers are stocked on the material's twin; count them against the material that was issued.
    const m = row(t, t.material.reuseOfId ?? t.materialId);
    m.returned = m.returned.plus(D(t.qtyChange).abs());
    m.returnedValue = m.returnedValue.plus(value(t));
  }
  const materials = [...byMaterial.values()]
    .map((m) => ({
      ...m,
      issued: qty(m.issued),
      returned: qty(m.returned),
      net: qty(m.issued.minus(m.returned)),
      value: money(m.issuedValue).minus(money(m.returnedValue)),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const userIds = [
    ...job.requisitions.map((r) => r.requesterId),
    ...job.trips.map((t) => t.requesterId),
    job.createdById,
    job.closedById,
  ].filter((x): x is string => !!x);
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(userIds)] } },
    select: { id: true, fullName: true },
  });
  const name = new Map(users.map((u) => [u.id, u.fullName]));

  const requisitions = job.requisitions.map((r) => ({
    id: r.id,
    docNo: r.docNo,
    purpose: r.purpose,
    requestedAt: r.requestedAt,
    status: r.status,
    requesterName: name.get(r.requesterId) ?? "-",
    cost: costs.get(r.id)!,
  }));
  // Trips: the cost is tripCost; the cash advance taken out is shown for settling, never added.
  const trips = job.trips.map((t) => {
    const fuelAmount = sum(t.fuels.map((f) => f.amount));
    return {
      id: t.id,
      docNo: t.docNo,
      status: t.status,
      plateNo: t.vehicle.plateNo,
      vehicle: [t.vehicle.brand, t.vehicle.model].filter(Boolean).join(" "),
      driverName: t.driverName,
      purpose: t.purpose,
      destination: t.destination,
      departAt: t.departAt,
      returnedAt: t.returnedAt,
      distance:
        t.startMileage != null && t.endMileage != null
          ? t.endMileage - t.startMileage
          : null,
      requesterName: name.get(t.requesterId) ?? "-",
      advanceAmount: t.advanceAmount,
      advanceUsed: t.advanceUsed,
      fuelAmount,
      cost: liveTrip(t) ? tripCost(t) : ZERO,
      /** True when the cost comes from the spent amount entered on return rather than from fuel bills. */
      costFromSpent: t.advanceUsed != null && t.advanceUsed.gt(fuelAmount),
      fuelLiters: qty(sum(t.fuels.map((f) => f.liters))),
      fuelCount: t.fuels.length,
    };
  });
  const fuels = job.trips.flatMap((t) =>
    t.fuels.map((f) => ({
      ...f,
      tripDocNo: t.docNo,
      plateNo: t.vehicle.plateNo,
    })),
  );
  // Repairs for the job: every cost recorded so far (labour, parts — including parts taken from stock — and other).
  const repairs = job.repairs.map((m) => ({
    id: m.id,
    docNo: m.docNo,
    status: m.status,
    reportedAt: m.reportedAt,
    completedAt: m.completedAt,
    target: m.vehicle
      ? `รถ ${m.vehicle.plateNo}`
      : m.equipment
        ? `${m.equipment.code} ${m.equipment.name}`
        : "-",
    symptom: m.symptom,
    labor: m.laborCost,
    parts: m.partsCost,
    other: m.otherCost,
    cost: m.status === "CANCELLED" ? ZERO : m.totalCost,
  }));
  const total = withRepair(
    withFuel(
      requisitions.reduce((c, r) => addCost(c, r.cost), emptyCost()),
      sum(trips.map((t) => t.cost)),
    ),
    sum(repairs.map((m) => m.cost)),
  );
  const live = job.requisitions.filter(
    (r) => r.status !== "CANCELLED" && r.status !== "REJECTED",
  );
  const liveTrips = job.trips.filter(liveTrip);
  const ymd = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);
  const days = new Set([
    ...live.map((r) => ymd(r.requestedAt)),
    ...liveTrips.map((t) => ymd(t.departAt)),
  ]);
  const bills = job.requisitions.flatMap((r) =>
    r.expenses.map((e) => ({ ...e, requisitionDocNo: r.docNo })),
  );
  const equipment = job.requisitions.flatMap((r) =>
    r.loan && r.loan.status !== "CANCELLED"
      ? r.loan.items.map((i) => ({
          id: i.id,
          requisitionDocNo: r.docNo,
          code: i.equipment.code,
          name: i.equipment.name,
          isOut: i.isOut,
          returnedAt: i.returnedAt,
          loanStatus: r.loan!.status,
        }))
      : [],
  );

  return {
    job,
    createdByName: job.createdById ? (name.get(job.createdById) ?? null) : null,
    closedByName: job.closedById ? (name.get(job.closedById) ?? null) : null,
    requisitions,
    total,
    workDays: days.size,
    materials,
    bills,
    billTotal: sum(bills.map((b) => b.amount)),
    equipment,
    returns,
    trips,
    fuels,
    repairs,
    advanceTotal: sum(liveTrips.map((t) => t.advanceAmount)),
  };
}

/** Vehicle trips a manager can add to a job: not in any job yet and not cancelled, newest first. */
export async function linkableTrips(actor: Actor, q?: string | null) {
  assertCan(actor, "requisition:approve");
  const rows = await prisma.vehicleTrip.findMany({
    where: {
      jobId: null,
      status: { not: "CANCELLED" },
      ...(q
        ? {
            OR: [
              { docNo: { contains: q, mode: "insensitive" } },
              { purpose: { contains: q, mode: "insensitive" } },
              { driverName: { contains: q, mode: "insensitive" } },
              { vehicle: { plateNo: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: { departAt: "desc" },
    take: 50,
    select: {
      id: true,
      docNo: true,
      purpose: true,
      departAt: true,
      driverName: true,
      vehicle: { select: { plateNo: true } },
    },
  });
  return rows.map(({ vehicle, departAt, driverName, ...t }) => ({
    ...t,
    requestedAt: departAt,
    requesterName: `${vehicle.plateNo} · ${driverName}`,
  }));
}

/** Throws unless the job exists and is open — used when a requisition or vehicle trip is created or edited with a job. */
export async function checkJobForRequisition(
  tx: Tx,
  jobId: string | null | undefined,
) {
  if (!jobId) return null;
  const job = await tx.job.findUnique({
    where: { id: jobId },
    select: { id: true, docNo: true, status: true },
  });
  if (!job)
    throw invalid("ไม่พบงานที่เลือก", [{ path: "jobId", message: "ไม่พบงานที่เลือก" }]);
  if (job.status !== "OPEN")
    throw invalid(`งาน ${job.docNo} ปิดแล้ว`, [
      { path: "jobId", message: `งาน ${job.docNo} ปิดแล้ว เลือกงานอื่น` },
    ]);
  return job;
}
