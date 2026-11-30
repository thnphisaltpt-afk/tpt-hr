import type { Prisma } from "@prisma/client";
import { assertPeriodOpen } from "@/lib/period";
import { z } from "zod";
import { dateRange, paged, paging } from "@/lib/api";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, assertOwnerOr, type Actor } from "@/lib/authz";
import { conflict, invalid, notFound } from "@/lib/errors";
import { money, qty, sum } from "@/lib/decimal";
import { nextDocNo } from "@/lib/docnumber";
import { writeAudit } from "@/lib/audit";
import { deleteStoredFile } from "@/lib/storage";
import { checkJobForRequisition } from "./job";
import { latestMileage, vehicleReminders } from "@/lib/vehicle-reminders";

/**
 * Company vehicles: the register (ทะเบียนรถยนต์), trips (ใบเบิกรถ — driver, purpose, mileage, cash advance)
 * and fuel bills (บิลน้ำมัน — litres and price), which count as a consumable cost in monthly expenses.
 */
const text = (max: number) =>
  z.preprocess(
    (v) => (v === "" ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );
const int = z.preprocess(
  (v) => (v === "" || v === null ? null : v),
  z.coerce.number().int().min(0).max(9_999_999).nullable().optional(),
);
const when = z.coerce.date({ errorMap: () => ({ message: "วันเวลาไม่ถูกต้อง" }) });
/** Optional date-only field from <input type="date"> ("YYYY-MM-DD" → UTC midnight; empty → null). */
const day = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง")
    .transform((s) => new Date(`${s}T00:00:00Z`))
    .nullable()
    .optional(),
);

// ---------- Register ----------

export const vehicleSchema = z.object({
  plateNo: z.string().trim().min(1, "กรุณาระบุทะเบียนรถ").max(30),
  province: text(100),
  brand: text(100),
  model: text(100),
  color: text(50),
  vehicleType: text(100),
  fuelType: text(50),
  year: z.preprocess(
    (v) => (v === "" || v === null ? null : v),
    z.coerce.number().int().min(1950).max(2700).nullable().optional(),
  ),
  departmentId: text(50),
  note: text(1000),
  isActive: z.boolean().default(true),
  taxDueAt: day,
  actDueAt: day,
  insuranceDueAt: day,
  insurer: text(200),
  serviceEveryKm: int,
  nextServiceKm: int,
  nextServiceAt: day,
});

async function lockVehicle(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM vehicles WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound("รถยนต์");
  return tx.vehicle.findUniqueOrThrow({ where: { id } });
}

async function plateTaken(tx: Tx, plateNo: string, exceptId?: string) {
  const v = await tx.vehicle.findUnique({ where: { plateNo } });
  if (v && v.id !== exceptId)
    throw conflict("DUPLICATE", `ทะเบียน ${plateNo} มีอยู่ในระบบแล้ว`);
}

export async function createVehicle(
  actor: Actor,
  input: z.input<typeof vehicleSchema>,
) {
  assertCan(actor, "vehicle:manage");
  const data = vehicleSchema.parse(input);
  return inTransaction(async (tx) => {
    await plateTaken(tx, data.plateNo);
    const v = await tx.vehicle.create({
      data: { ...data, createdById: actor.id, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: "vehicle",
      refId: v.id,
      refDocNo: v.plateNo,
      newValue: v,
    });
    return v;
  });
}

export async function updateVehicle(
  actor: Actor,
  id: string,
  input: z.input<typeof vehicleSchema>,
) {
  assertCan(actor, "vehicle:manage");
  const data = vehicleSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await lockVehicle(tx, id);
    await plateTaken(tx, data.plateNo, id);
    const after = await tx.vehicle.update({
      where: { id },
      data: { ...data, updatedById: actor.id },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "vehicle",
      refId: id,
      refDocNo: after.plateNo,
      oldValue: before,
      newValue: after,
    });
    return after;
  });
}

/** A vehicle with trips or fuel bills is deactivated instead, so the history and expenses stay intact. */
export async function deleteVehicle(actor: Actor, id: string) {
  assertCan(actor, "vehicle:manage");
  const files: string[] = [];
  const result = await inTransaction(async (tx) => {
    const v = await lockVehicle(tx, id);
    const [trips, fuels] = await Promise.all([
      tx.vehicleTrip.count({ where: { vehicleId: id } }),
      tx.fuelRecord.count({ where: { vehicleId: id } }),
    ]);
    if (trips + fuels > 0) {
      if (
        await tx.vehicleTrip.count({ where: { vehicleId: id, status: "OUT" } })
      )
        throw conflict("IN_USE", "รถคันนี้ถูกเบิกออกไปอยู่ ต้องคืนรถก่อน");
      await tx.vehicle.update({
        where: { id },
        data: { isActive: false, updatedById: actor.id },
      });
      await writeAudit(tx, actor, {
        action: "CANCEL",
        module: "vehicle",
        refId: id,
        refDocNo: v.plateNo,
        note: "ปิดใช้งานแทนการลบ (มีประวัติการเบิก/น้ำมัน)",
      });
      return { deleted: false, deactivated: true };
    }
    const atts = await tx.attachment.findMany({
      where: { module: "vehicle", refId: id },
    });
    files.push(...atts.map((a) => a.storageKey));
    await tx.attachment.deleteMany({ where: { module: "vehicle", refId: id } });
    await tx.vehicle.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: "vehicle",
      refId: id,
      refDocNo: v.plateNo,
      oldValue: v,
    });
    return { deleted: true, deactivated: false };
  });
  await Promise.all(files.map(deleteStoredFile));
  return result;
}

export async function listVehicles() {
  const vehicles = await prisma.vehicle.findMany({
    orderBy: [{ isActive: "desc" }, { plateNo: "asc" }],
    include: {
      department: { select: { name: true } },
      trips: {
        where: { status: "OUT" },
        select: { id: true, docNo: true, driverName: true },
      },
    },
  });
  const miles = await currentMileages(vehicles.map((v) => v.id));
  return vehicles.map(({ trips, ...v }) => ({
    ...v,
    currentTrip: trips[0] ?? null,
    mileage: miles.get(v.id) ?? null,
    reminders: vehicleReminders(v, miles.get(v.id) ?? null),
  }));
}

/** Latest odometer reading of each vehicle: the highest mileage on its trips (out and back) and fuel bills. */
export async function currentMileages(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await prisma.$queryRaw<{ id: string; km: number | null }[]>`
    SELECT v.id, GREATEST(
      (SELECT MAX(GREATEST(COALESCE(t.end_mileage, 0), COALESCE(t.start_mileage, 0))) FROM vehicle_trips t WHERE t.vehicle_id = v.id AND t.status <> 'CANCELLED'),
      (SELECT MAX(f.mileage) FROM fuel_records f WHERE f.vehicle_id = v.id),
      v.last_service_km
    )::int AS km
    FROM vehicles v WHERE v.id = ANY(${ids})`;
  return new Map(
    rows
      .filter((r) => r.km != null && r.km > 0)
      .map((r) => [r.id, Number(r.km)]),
  );
}

export const serviceDoneSchema = z.object({
  servicedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง"),
  mileage: z.coerce
    .number({ invalid_type_error: "กรุณาระบุเลขไมล์" })
    .int()
    .min(0, "เลขไมล์ไม่ถูกต้อง")
    .max(9_999_999),
  nextServiceKm: int,
  nextServiceAt: day,
});

/**
 * Record that the vehicle was serviced: keeps the date and mileage, and sets the next service. Next mileage defaults to
 * this mileage + the vehicle's "every N km"; the next date is only what the user enters.
 */
export async function recordService(
  actor: Actor,
  id: string,
  input: z.input<typeof serviceDoneSchema>,
) {
  assertCan(actor, "vehicle:manage");
  const d = serviceDoneSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await lockVehicle(tx, id);
    const nextKm =
      d.nextServiceKm ??
      (before.serviceEveryKm ? d.mileage + before.serviceEveryKm : null);
    if (nextKm != null && nextKm <= d.mileage)
      throw invalid("เลขไมล์เช็กระยะครั้งถัดไปต้องมากกว่าเลขไมล์ปัจจุบัน", {
        nextServiceKm: "ต้องมากกว่าเลขไมล์ที่เช็กระยะ",
      });
    const after = await tx.vehicle.update({
      where: { id },
      data: {
        lastServiceAt: new Date(`${d.servicedAt}T00:00:00Z`),
        lastServiceKm: d.mileage,
        nextServiceKm: nextKm,
        nextServiceAt: d.nextServiceAt ?? null,
        updatedById: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "vehicle",
      refId: id,
      refDocNo: after.plateNo,
      note: `บันทึกเช็กระยะ ${d.servicedAt} ที่ ${d.mileage.toLocaleString("en-US")} กม.`,
      oldValue: {
        lastServiceAt: before.lastServiceAt,
        lastServiceKm: before.lastServiceKm,
        nextServiceKm: before.nextServiceKm,
        nextServiceAt: before.nextServiceAt,
      },
      newValue: {
        lastServiceAt: after.lastServiceAt,
        lastServiceKm: after.lastServiceKm,
        nextServiceKm: after.nextServiceKm,
        nextServiceAt: after.nextServiceAt,
      },
    });
    return after;
  });
}

export async function getVehicleDetail(id: string) {
  const v = await prisma.vehicle.findUnique({
    where: { id },
    include: {
      department: { select: { name: true } },
      trips: { orderBy: { departAt: "desc" }, take: 50 },
      fuels: { orderBy: { filledAt: "desc" }, take: 50 },
    },
  });
  if (!v) return null;
  const [totals, miles] = await Promise.all([
    prisma.fuelRecord.aggregate({
      where: { vehicleId: id },
      _sum: { liters: true, amount: true },
      _count: true,
    }),
    currentMileages([id]),
  ]);
  const mileage = miles.get(id) ?? null;
  return {
    ...v,
    mileage,
    reminders: vehicleReminders(v, mileage),
    fuelTotals: {
      liters: totals._sum.liters,
      amount: totals._sum.amount,
      count: totals._count,
    },
  };
}

// ---------- Trips (ใบเบิกรถ) ----------

export const createTripSchema = z.object({
  vehicleId: z.string().min(1, "กรุณาเลือกรถ"),
  driverName: z.string().trim().min(1, "กรุณาระบุชื่อคนขับ").max(200),
  purpose: z.string().trim().min(1, "กรุณาระบุวัตถุประสงค์").max(1000),
  destination: text(500),
  departAt: when,
  expectedReturnAt: z.preprocess(
    (v) => (v === "" ? null : v),
    when.nullable().optional(),
  ),
  startMileage: int,
  advanceAmount: z.coerce
    .number()
    .min(0, "ยอดสำรองจ่ายต้องไม่ติดลบ")
    .max(10_000_000)
    .default(0),
  note: text(1000),
  /** The job (งาน) the trip is for; must be open. Its fuel bills then count in the job cost. */
  jobId: text(50),
});

export const returnTripSchema = z.object({
  returnedAt: when,
  endMileage: int,
  advanceUsed: z.preprocess(
    (v) => (v === "" ? null : v),
    z.coerce.number().min(0).max(10_000_000).nullable().optional(),
  ),
  note: text(1000),
});

export const cancelTripSchema = z.object({
  reason: z.string().trim().min(1, "กรุณาระบุเหตุผล").max(1000),
});

async function lockTrip(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM vehicle_trips WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound("ใบเบิกรถ");
  return tx.vehicleTrip.findUniqueOrThrow({ where: { id } });
}

/** One vehicle can be out on only one trip at a time (the vehicle row lock serialises concurrent requests). */
export async function createTrip(
  actor: Actor,
  input: z.input<typeof createTripSchema>,
) {
  assertCan(actor, "vehicle:use");
  const data = createTripSchema.parse(input);
  if (data.expectedReturnAt && data.expectedReturnAt < data.departAt)
    throw invalid("วันที่คาดว่าจะคืนต้องไม่ก่อนวันที่ออก");
  return inTransaction(async (tx) => {
    const v = await lockVehicle(tx, data.vehicleId);
    if (!v.isActive)
      throw conflict("INACTIVE", `รถทะเบียน ${v.plateNo} ปิดใช้งานอยู่`);
    const out = await tx.vehicleTrip.findFirst({
      where: { vehicleId: v.id, status: "OUT" },
    });
    if (out)
      throw conflict(
        "IN_USE",
        `รถทะเบียน ${v.plateNo} ถูกเบิกอยู่ตามใบ ${out.docNo} ต้องคืนรถก่อน`,
      );
    await checkJobForRequisition(tx, data.jobId);
    const trip = await tx.vehicleTrip.create({
      data: {
        ...data,
        advanceAmount: money(data.advanceAmount),
        docNo: await nextDocNo(tx, "VT", data.departAt),
        requesterId: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: "vehicle_trip",
      refId: trip.id,
      refDocNo: trip.docNo,
      newValue: trip,
    });
    return trip;
  });
}

export async function returnTrip(
  actor: Actor,
  id: string,
  input: z.input<typeof returnTripSchema>,
) {
  assertCan(actor, "vehicle:use");
  const data = returnTripSchema.parse(input);
  return inTransaction(async (tx) => {
    const trip = await lockTrip(tx, id);
    assertOwnerOr(
      actor,
      trip.requesterId,
      "vehicle:manage",
      "คืนรถตามใบเบิกของผู้อื่น",
    );
    if (trip.status !== "OUT")
      throw conflict("INVALID_STATE", "ใบเบิกรถนี้ปิดไปแล้ว");
    if (data.returnedAt < trip.departAt)
      throw invalid("วันเวลาคืนรถต้องไม่ก่อนวันเวลาออก");
    if (
      data.endMileage != null &&
      trip.startMileage != null &&
      data.endMileage < trip.startMileage
    )
      throw invalid("เลขไมล์ตอนคืนต้องไม่น้อยกว่าเลขไมล์ตอนออก");
    const after = await tx.vehicleTrip.update({
      where: { id },
      data: {
        status: "RETURNED",
        returnedAt: data.returnedAt,
        endMileage: data.endMileage ?? null,
        advanceUsed: data.advanceUsed == null ? null : money(data.advanceUsed),
        note: data.note ?? trip.note,
      },
    });
    await writeAudit(tx, actor, {
      action: "RETURN",
      module: "vehicle_trip",
      refId: id,
      refDocNo: trip.docNo,
      oldValue: { status: trip.status },
      newValue: after,
    });
    return after;
  });
}

export async function cancelTrip(
  actor: Actor,
  id: string,
  input: z.input<typeof cancelTripSchema>,
) {
  assertCan(actor, "vehicle:use");
  const { reason } = cancelTripSchema.parse(input);
  return inTransaction(async (tx) => {
    const trip = await lockTrip(tx, id);
    assertOwnerOr(
      actor,
      trip.requesterId,
      "vehicle:manage",
      "ยกเลิกใบเบิกรถของผู้อื่น",
    );
    if (trip.status !== "OUT")
      throw conflict("INVALID_STATE", "ใบเบิกรถนี้ปิดไปแล้ว");
    if (await tx.fuelRecord.count({ where: { tripId: id } }))
      throw conflict("HAS_FUEL", "มีบิลน้ำมันในใบเบิกนี้ ให้ลบบิลก่อน หรือบันทึกคืนรถแทน");
    const after = await tx.vehicleTrip.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: reason },
    });
    await writeAudit(tx, actor, {
      action: "CANCEL",
      module: "vehicle_trip",
      refId: id,
      refDocNo: trip.docNo,
      note: reason,
    });
    return after;
  });
}

export async function listTrips(query: URLSearchParams) {
  const p = paging(query);
  const q = query.get("q")?.trim();
  const status = query.get("status");
  const range = dateRange(query);
  const where: Prisma.VehicleTripWhereInput = {
    ...(query.get("vehicleId") ? { vehicleId: query.get("vehicleId")! } : {}),
    ...(status === "OUT" || status === "RETURNED" || status === "CANCELLED"
      ? { status }
      : {}),
    ...(range ? { departAt: range } : {}),
    ...(q
      ? {
          OR: [
            { docNo: { contains: q, mode: "insensitive" } },
            { driverName: { contains: q, mode: "insensitive" } },
            { purpose: { contains: q, mode: "insensitive" } },
            { vehicle: { plateNo: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.vehicleTrip.findMany({
      where,
      orderBy: [{ departAt: "desc" }, { docNo: "desc" }],
      skip: p.skip,
      take: p.take,
      include: {
        vehicle: {
          select: { plateNo: true, province: true, brand: true, model: true },
        },
        fuels: { select: { amount: true, liters: true } },
      },
    }),
    prisma.vehicleTrip.count({ where }),
  ]);
  return paged(
    items.map(({ fuels, ...t }) => ({
      ...t,
      fuelAmount: sum(fuels.map((f) => f.amount)),
      fuelLiters: sum(fuels.map((f) => f.liters)),
    })),
    total,
    p,
  );
}

export async function getTripDetail(id: string) {
  const trip = await prisma.vehicleTrip.findUnique({
    where: { id },
    include: {
      vehicle: { include: { department: { select: { name: true } } } },
      fuels: { orderBy: { filledAt: "asc" } },
      job: { select: { id: true, docNo: true, name: true, status: true } },
    },
  });
  if (!trip) return null;
  const requester = await prisma.user.findUnique({
    where: { id: trip.requesterId },
    select: { fullName: true },
  });
  const fuelAmount = sum(trip.fuels.map((f) => f.amount));
  const fuelLiters = sum(trip.fuels.map((f) => f.liters));
  // Advance settlement: what was spent (as entered, else the fuel bills) vs the cash taken.
  const used =
    trip.advanceUsed ?? (trip.status === "RETURNED" ? fuelAmount : null);
  const balance = used == null ? null : trip.advanceAmount.minus(used);
  return {
    ...trip,
    requesterName: requester?.fullName ?? "-",
    fuelAmount,
    fuelLiters,
    settlement: { used, balance },
  };
}

// ---------- Fuel bills ----------

export const fuelSchema = z.object({
  vehicleId: z.string().min(1, "กรุณาเลือกรถ"),
  tripId: text(50),
  filledAt: when,
  billNo: text(100),
  liters: z.coerce.number().positive("จำนวนลิตรต้องมากกว่า 0").max(100_000),
  amount: z.coerce.number().min(0, "ราคาต้องไม่ติดลบ").max(10_000_000),
  station: text(200),
  mileage: int,
  note: text(1000),
});

async function assertFuelTrip(
  tx: Tx,
  actor: Actor,
  vehicleId: string,
  tripId: string | null | undefined,
) {
  if (!tripId)
    return assertCan(actor, "vehicle:manage", "บันทึกบิลน้ำมันที่ไม่ผูกกับใบเบิกรถ");
  const trip = await tx.vehicleTrip.findUnique({ where: { id: tripId } });
  if (!trip) throw notFound("ใบเบิกรถ");
  if (trip.vehicleId !== vehicleId)
    throw invalid("บิลน้ำมันต้องเป็นของรถคันเดียวกับใบเบิก");
  if (trip.status === "CANCELLED")
    throw conflict("INVALID_STATE", "ใบเบิกรถนี้ถูกยกเลิกแล้ว");
  assertOwnerOr(
    actor,
    trip.requesterId,
    "vehicle:manage",
    "บันทึกน้ำมันในใบเบิกรถของผู้อื่น",
  );
}

export async function createFuel(
  actor: Actor,
  input: z.input<typeof fuelSchema>,
) {
  assertCan(actor, "vehicle:use");
  const data = fuelSchema.parse(input);
  return inTransaction(async (tx) => {
    const v = await tx.vehicle.findUnique({ where: { id: data.vehicleId } });
    if (!v) throw notFound("รถยนต์");
    await assertFuelTrip(tx, actor, v.id, data.tripId);
    await assertPeriodOpen(tx, data.filledAt, "บิลน้ำมัน");
    const f = await tx.fuelRecord.create({
      data: {
        ...data,
        liters: qty(data.liters),
        amount: money(data.amount),
        createdById: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "CREATE",
      module: "fuel",
      refId: f.id,
      refDocNo: data.billNo ?? v.plateNo,
      newValue: f,
    });
    return f;
  });
}

export async function updateFuel(
  actor: Actor,
  id: string,
  input: z.input<typeof fuelSchema>,
) {
  assertCan(actor, "vehicle:use");
  const data = fuelSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.fuelRecord.findUnique({ where: { id } });
    if (!before) throw notFound("บิลน้ำมัน");
    assertOwnerOr(
      actor,
      before.createdById,
      "vehicle:manage",
      "แก้ไขบิลน้ำมันของผู้อื่น",
    );
    await assertFuelTrip(tx, actor, data.vehicleId, data.tripId);
    await assertPeriodOpen(tx, before.filledAt, "บิลน้ำมัน");
    await assertPeriodOpen(tx, data.filledAt, "บิลน้ำมัน");
    const after = await tx.fuelRecord.update({
      where: { id },
      data: {
        ...data,
        tripId: data.tripId ?? null,
        liters: qty(data.liters),
        amount: money(data.amount),
      },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "fuel",
      refId: id,
      refDocNo: after.billNo,
      oldValue: before,
      newValue: after,
    });
    return after;
  });
}

export async function deleteFuel(actor: Actor, id: string) {
  assertCan(actor, "vehicle:use");
  const files: string[] = [];
  await inTransaction(async (tx) => {
    const f = await tx.fuelRecord.findUnique({ where: { id } });
    if (!f) throw notFound("บิลน้ำมัน");
    assertOwnerOr(actor, f.createdById, "vehicle:manage", "ลบบิลน้ำมันของผู้อื่น");
    await assertPeriodOpen(tx, f.filledAt, "บิลน้ำมัน");
    const atts = await tx.attachment.findMany({
      where: { module: "fuel", refId: id },
    });
    files.push(...atts.map((a) => a.storageKey));
    await tx.attachment.deleteMany({ where: { module: "fuel", refId: id } });
    await tx.fuelRecord.delete({ where: { id } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: "fuel",
      refId: id,
      refDocNo: f.billNo,
      oldValue: f,
    });
  });
  await Promise.all(files.map(deleteStoredFile));
}

/** Fuel bills for the list page / expenses, with vehicle and trip. */
export async function listFuel(query: URLSearchParams) {
  const p = paging(query);
  const range = dateRange(query);
  const where: Prisma.FuelRecordWhereInput = {
    ...(query.get("vehicleId") ? { vehicleId: query.get("vehicleId")! } : {}),
    ...(range ? { filledAt: range } : {}),
  };
  const [items, total, totals] = await Promise.all([
    prisma.fuelRecord.findMany({
      where,
      orderBy: [{ filledAt: "desc" }],
      skip: p.skip,
      take: p.take,
      include: {
        vehicle: { select: { plateNo: true } },
        trip: { select: { id: true, docNo: true, driverName: true } },
      },
    }),
    prisma.fuelRecord.count({ where }),
    prisma.fuelRecord.aggregate({
      where,
      _sum: { liters: true, amount: true },
    }),
  ]);
  return {
    ...paged(items, total, p),
    totals: { liters: totals._sum.liters, amount: totals._sum.amount },
  };
}
