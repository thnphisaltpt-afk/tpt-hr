import { Prisma, type ClockMethod, type Employee, type Site } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { bangkokNow } from "@/lib/clock";
import { hrSettings } from "@/lib/hr-settings";
import { clockStatus, dayHours, distanceM, isNight, isTime, type SiteRules } from "@/lib/attendance";
import { dayOf, ymd } from "@/lib/workday";

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const timeSchema = z.string().refine(isTime, "เวลาไม่ถูกต้อง กรุณากรอกแบบ 24 ชั่วโมง เช่น 08:00");
const optText = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());

export const clockSchema = z.object({
  employeeId: z.string().optional(),
  kind: z.enum(["IN", "OUT"]),
  workDate: ymdSchema.optional(),
  time: timeSchema.optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  siteId: z.string().optional(),
  reason: optText(60),
  note: optText(300),
  /** แรง typed by hand (0–9); only with time:write. null clears it. */
  workUnits: z.number().min(0).max(9).nullable().optional(),
});

/** The employee record of the signed-in user, if their account is linked to one. */
export const ownEmployee = (actor: Actor) => prisma.employee.findUnique({ where: { userId: actor.id } });

/** Site an employee works at on a day: the day's assignment, else their home site, else the first site. */
export async function siteFor(db: Tx | typeof prisma, employee: Pick<Employee, "id" | "siteId">, workDate: Date) {
  const a = await db.siteAssignment.findUnique({ where: { employeeId_date: { employeeId: employee.id, date: workDate } }, include: { site: true } });
  if (a) return a.site;
  if (employee.siteId) {
    const s = await db.site.findUnique({ where: { id: employee.siteId } });
    if (s) return s;
  }
  // Like the old app (its first site in the list), not alphabetical.
  return db.site.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
}

export const rulesOf = (s: Site | null): SiteRules => ({ startTime: s?.startTime ?? "08:00", endTime: s?.endTime ?? "16:45", graceMinutes: s?.graceMinutes ?? 15 });

function uniqueClash(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

export interface ClockResult {
  id: string;
  employee: { id: string; code: string; fullName: string };
  kind: "IN" | "OUT";
  workDate: string;
  time: string;
  status: string;
  siteName: string | null;
  distanceM: number | null;
  outsideRadius: boolean;
}

/**
 * Record a clock-in or clock-out (old clock()).
 *  - Anyone with time:clock_self records their own, for today, at the server's current time.
 *  - time:write records for anyone, on any past day or today, at a given time (backdating), and may set แรง.
 *  - One IN and one OUT per person per day (also a database rule); OUT needs an IN first, and must be after it
 *    unless it is a night shift.
 *  - With GPS, the distance to the site is kept; outside the radius is recorded as "นอกพื้นที่ (ห่าง N ม.)".
 */
export async function clock(
  actor: Actor | null,
  input: z.input<typeof clockSchema>,
  opts: { method?: ClockMethod; device?: { id: string; name: string }; now?: Date; tx?: Tx } = {},
): Promise<ClockResult> {
  const d = clockSchema.parse(input);
  const now = bangkokNow(opts.now);
  // A registered scanner (opts.device) was authenticated by its token by the caller and acts for no user.
  if (!actor && !opts.device) throw forbidden("ลงเวลา");
  const own = actor ? await ownEmployee(actor) : null;
  const forOther = !!d.employeeId && d.employeeId !== own?.id;
  const backdated = (!!d.workDate && d.workDate !== now.date) || (!!d.time && d.time !== now.time);
  const writer = !!actor && can(actor, "time:write");
  if (actor && (forOther || backdated || d.workUnits !== undefined)) assertCan(actor, "time:write", forOther ? "ลงเวลาแทนผู้อื่น" : "ลงเวลาย้อนหลังหรือกำหนดเวลาเอง");
  else if (actor) assertCan(actor, "time:clock_self", "ลงเวลา");
  const who = actor ?? { id: null, fullName: `เครื่องสแกน: ${opts.device!.name}` };
  const employeeId = d.employeeId ?? own?.id;
  if (!employeeId) throw invalid("บัญชีของคุณยังไม่ได้ผูกกับแฟ้มพนักงาน กรุณาติดต่อฝ่ายบุคคล");

  const workDate = d.workDate ?? now.date;
  const time = d.time ?? now.time;
  if (workDate > now.date || (workDate === now.date && time > now.time)) throw invalid("ลงเวลาล่วงหน้าไม่ได้");

  const run = async (tx: Tx) => {
    const emp = await tx.employee.findUnique({ where: { id: employeeId } });
    if (!emp || emp.status !== "ACTIVE") throw notFound("พนักงาน");
    const day = dayOf(workDate);
    const existing = await tx.timeLog.findMany({ where: { employeeId, workDate: day } });
    const inLog = existing.find((l) => l.kind === "IN");
    if (existing.some((l) => l.kind === d.kind)) throw conflict("ALREADY_CLOCKED", `${emp.fullName} ลงเวลา${d.kind === "IN" ? "เข้า" : "ออก"}ของวันที่นี้แล้ว`);
    if (d.kind === "OUT" && !inLog) throw invalid("ยังไม่มีการลงเวลาเข้างานของวันที่เลือก");
    const night = isNight(d.reason ?? inLog?.reason, d.note ?? inLog?.note);
    if (d.kind === "OUT" && inLog && !night && time <= inLog.time) throw invalid(`เวลาออก ${time} น. ต้องอยู่หลังเวลาเข้างาน ${inLog.time} น.`);

    // Choosing another site for the day moves the person there for that day (as the old app's schedule did).
    let site = await siteFor(tx, emp, day);
    if (d.siteId && d.siteId !== site?.id) {
      const chosen = await tx.site.findUnique({ where: { id: d.siteId } });
      if (!chosen || !chosen.isActive) throw notFound("ไซต์งาน");
      await tx.siteAssignment.upsert({ where: { employeeId_date: { employeeId, date: day } }, update: { siteId: chosen.id }, create: { employeeId, date: day, siteId: chosen.id } });
      site = chosen;
    }
    let dist: number | null = null;
    if (d.latitude != null && d.longitude != null && site?.latitude != null && site.longitude != null)
      dist = Math.round(distanceM(Number(site.latitude), Number(site.longitude), d.latitude, d.longitude));
    const outside = dist != null && !!site && dist > site.radiusM;
    // A clock-out without its own reason takes the day's (night shift, half-day leave) from the clock-in.
    const status = clockStatus(d.kind, time, rulesOf(site), d.reason ?? inLog?.reason, d.note ?? inLog?.note);

    const log = await tx.timeLog
      .create({
        data: {
          employeeId,
          workDate: day,
          kind: d.kind,
          time,
          scannedAt: opts.now ?? new Date(),
          method: opts.method ?? (forOther || backdated ? "MANUAL" : "GPS"),
          siteId: site?.id ?? null,
          siteName: outside ? `นอกพื้นที่ (ห่าง ${dist} ม.)` : (site?.name ?? null),
          status,
          latitude: d.latitude ?? null,
          longitude: d.longitude ?? null,
          workUnits: d.kind === "IN" && writer && d.workUnits != null ? new Prisma.Decimal(d.workUnits) : null,
          reason: d.reason ?? null,
          note: d.note ?? null,
          deviceId: opts.device?.id ?? null,
          createdById: actor?.id ?? null,
        },
      })
      .catch((e) => {
        if (uniqueClash(e)) throw conflict("ALREADY_CLOCKED", `${emp.fullName} ลงเวลา${d.kind === "IN" ? "เข้า" : "ออก"}ของวันที่นี้แล้ว`);
        throw e;
      });
    // A reason/note given at clock-out also belongs to the day's clock-in (night shift, half-day leave).
    if (d.kind === "OUT" && inLog && (d.reason || d.note) && (inLog.reason !== (d.reason ?? inLog.reason) || inLog.note !== (d.note ?? inLog.note)))
      await tx.timeLog.update({ where: { id: inLog.id }, data: { reason: d.reason ?? inLog.reason, note: d.note ?? inLog.note, updatedById: actor?.id ?? null } });
    // A night shift is never late or early (old nightFix).
    if (night && inLog && inLog.status !== "ปกติ") await tx.timeLog.update({ where: { id: inLog.id }, data: { status: "ปกติ" } });
    await writeAudit(tx, who, {
      action: opts.device ? "SCAN" : "CLOCK",
      module: "time",
      refId: log.id,
      refDocNo: `${emp.code} ${workDate} ${d.kind}`,
      newValue: { time, status, method: log.method, site: log.siteName, distanceM: dist },
    });
    return {
      id: log.id,
      employee: { id: emp.id, code: emp.code, fullName: emp.fullName },
      kind: d.kind,
      workDate,
      time,
      status,
      siteName: log.siteName,
      distanceM: dist,
      outsideRadius: outside,
    } satisfies ClockResult;
  };
  return opts.tx ? run(opts.tx) : inTransaction(run);
}

export const bulkOutSchema = z.object({ employeeIds: z.array(z.string()).min(1, "กรุณาเลือกพนักงาน").max(500), workDate: ymdSchema, time: timeSchema });

/** Clock out several people at once (old v67.3); people without a clock-in, or already out, are skipped and listed. */
export async function bulkClockOut(actor: Actor, input: z.input<typeof bulkOutSchema>, opts: { now?: Date } = {}) {
  assertCan(actor, "time:write", "ลงเวลาออกหลายคน");
  const d = bulkOutSchema.parse(input);
  const done: ClockResult[] = [];
  const skipped: { employeeId: string; reason: string }[] = [];
  for (const employeeId of d.employeeIds) {
    try {
      done.push(await clock(actor, { employeeId, kind: "OUT", workDate: d.workDate, time: d.time }, { method: "BULK", now: opts.now }));
    } catch (e) {
      skipped.push({ employeeId, reason: e instanceof Error ? e.message : "บันทึกไม่ได้" });
    }
  }
  return { done, skipped };
}

export const editLogSchema = z.object({
  time: timeSchema.optional(),
  reason: optText(60),
  note: optText(300),
  workUnits: z.number().min(0).max(9).nullable().optional(),
});

/** Correct an entry (time:write). Status is recomputed; the audit log keeps the old and new values. */
export async function updateLog(actor: Actor, id: string, input: z.input<typeof editLogSchema>) {
  assertCan(actor, "time:write", "แก้ไขเวลาทำงาน");
  const d = editLogSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.timeLog.findUnique({ where: { id }, include: { employee: true } });
    if (!before) throw notFound("รายการลงเวลา");
    const site = await siteFor(tx, before.employee, before.workDate);
    const time = d.time ?? before.time;
    const reason = d.reason === undefined ? before.reason : d.reason;
    const note = d.note === undefined ? before.note : d.note;
    const after = await tx.timeLog.update({
      where: { id },
      data: {
        time,
        reason,
        note,
        status: clockStatus(before.kind, time, rulesOf(site), reason, note),
        ...(d.workUnits !== undefined && before.kind === "IN" ? { workUnits: d.workUnits == null ? null : new Prisma.Decimal(d.workUnits) } : {}),
        updatedById: actor.id,
      },
    });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "time",
      refId: id,
      refDocNo: `${before.employee.code} ${ymd(before.workDate)} ${before.kind}`,
      oldValue: { time: before.time, status: before.status, reason: before.reason, note: before.note, workUnits: before.workUnits },
      newValue: { time: after.time, status: after.status, reason: after.reason, note: after.note, workUnits: after.workUnits },
    });
    return after;
  });
}

/** Remove an entry (time:write). Removing a clock-in also removes that day's clock-out, which cannot stand alone. */
export async function deleteLog(actor: Actor, id: string) {
  assertCan(actor, "time:write", "ลบเวลาทำงาน");
  return inTransaction(async (tx) => {
    const log = await tx.timeLog.findUnique({ where: { id }, include: { employee: true } });
    if (!log) throw notFound("รายการลงเวลา");
    const gone = await tx.timeLog.findMany({ where: { employeeId: log.employeeId, workDate: log.workDate, ...(log.kind === "IN" ? {} : { kind: "OUT" }) } });
    await tx.timeLog.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });
    await writeAudit(tx, actor, {
      action: "DELETE",
      module: "time",
      refId: id,
      refDocNo: `${log.employee.code} ${ymd(log.workDate)}`,
      oldValue: gone.map((g) => ({ kind: g.kind, time: g.time, status: g.status, method: g.method })),
    });
    return { deleted: gone.length };
  });
}

export interface DayRow {
  employee: { id: string; code: string; fullName: string; position: string | null; department: string | null; photoId: string | null };
  site: string | null;
  in: { id: string; time: string; status: string; method: ClockMethod; siteName: string | null; workUnits: string | null; reason: string | null; note: string | null } | null;
  out: { id: string; time: string; status: string; method: ClockMethod } | null;
  leave: string | null;
  hours: number | null;
}

/** Everyone still employed, with their clock-in/out, leave and hours for one day (the "ลงเวลา" page). */
export async function daySheet(actor: Actor, workDate: string, opts: { now?: Date } = {}) {
  const all = can(actor, "time:read_all");
  const own = all ? null : await ownEmployee(actor);
  if (!all && !own) throw forbidden("ดูเวลาทำงานของผู้อื่น");
  const day = dayOf(workDate);
  const today = bangkokNow(opts.now).date;
  const [emps, logs, leaves, holiday, settings, assignments, sites] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE", ...(own ? { id: own.id } : {}) },
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true, position: true, siteId: true, photoId: true, department: { select: { name: true } } },
    }),
    prisma.timeLog.findMany({ where: { workDate: day, ...(own ? { employeeId: own.id } : {}) } }),
    prisma.leaveRecord.findMany({ where: { fromDate: { lte: day }, toDate: { gte: day }, status: "APPROVED", ...(own ? { employeeId: own.id } : {}) } }),
    prisma.holiday.findUnique({ where: { date: day } }),
    hrSettings(),
    prisma.siteAssignment.findMany({ where: { date: day } }),
    prisma.site.findMany(),
  ]);
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const assigned = new Map(assignments.map((a) => [a.employeeId, a.siteId]));
  const rows: DayRow[] = emps.map((e) => {
    const i = logs.find((l) => l.employeeId === e.id && l.kind === "IN");
    const o = logs.find((l) => l.employeeId === e.id && l.kind === "OUT");
    const site = siteById.get(assigned.get(e.id) ?? e.siteId ?? "") ?? sites[0] ?? null;
    const lv = leaves.find((l) => l.employeeId === e.id);
    return {
      employee: { id: e.id, code: e.code, fullName: e.fullName, position: e.position, department: e.department?.name ?? null, photoId: e.photoId },
      site: site?.name ?? null,
      in: i ? { id: i.id, time: i.time, status: i.status, method: i.method, siteName: i.siteName, workUnits: i.workUnits?.toString() ?? null, reason: i.reason, note: i.note } : null,
      out: o ? { id: o.id, time: o.time, status: o.status, method: o.method } : null,
      leave: lv?.type ?? null,
      hours: i ? dayHours({ site: rulesOf(site), payDayEnd: settings.payDay.end, inTime: i.time, outTime: o?.time, isPast: workDate < today, reason: i.reason, note: i.note }) : null,
    };
  });
  const weekday = day.getUTCDay();
  return {
    workDate,
    holiday: holiday?.name ?? (settings.weeklyOff.includes(weekday) ? "วันหยุดประจำสัปดาห์" : null),
    rows,
    counts: {
      total: rows.length,
      present: rows.filter((r) => r.in).length,
      late: rows.filter((r) => r.in?.status === "มาสาย").length,
      out: rows.filter((r) => r.out).length,
      leave: rows.filter((r) => !r.in && r.leave).length,
      absent: rows.filter((r) => !r.in && !r.leave).length,
    },
  };
}
