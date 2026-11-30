import { Prisma, type RequestStatus } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { conflict, forbidden, invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { nextDocNo } from "@/lib/docnumber";
import { hrSettings } from "@/lib/hr-settings";
import { isTime } from "@/lib/attendance";
import { selfApprovalAllowed } from "@/lib/self-approval";
import { LEAVE_TYPES, otAmount, otHours, otUnits, paidCap } from "@/lib/ot";
import { addDays, dayOf, ymd } from "@/lib/workday";

const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const timeSchema = z.string().refine(isTime, "เวลาไม่ถูกต้อง กรุณากรอกแบบ 24 ชั่วโมง เช่น 17:30");
const optText = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable().optional());

const ownEmployee = (actor: Actor, db: Tx | typeof prisma = prisma) => db.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });

/** Calendar of days off: weekly days off and holidays, for counting work days. */
export async function dayOffCalendar(db: Tx | typeof prisma, from: Date, to: Date) {
  const [settings, hols] = await Promise.all([hrSettings(), db.holiday.findMany({ where: { date: { gte: from, lte: addDays(to, 1) } } })]);
  const holidays = new Set(hols.map((h) => ymd(h.date)));
  return {
    isWorkday: (d: Date) => !settings.weeklyOff.includes(d.getUTCDay()) && !holidays.has(ymd(d)),
    isHoliday: (d: Date) => holidays.has(ymd(d)),
    payDayEnd: settings.payDay.end,
  };
}

/** Work days between two dates, both included (old workDays). */
export async function workDays(db: Tx | typeof prisma, from: Date, to: Date) {
  const cal = await dayOffCalendar(db, from, to);
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (cal.isWorkday(d)) n++;
  return n;
}

/**
 * Who may decide: someone with the permission who is neither the person who asked nor the person it is for —
 * unless the company turned on single-administrator mode.
 */
async function assertMayDecide(tx: Tx, actor: Actor, r: { requestedById: string | null; employee: { userId: string | null } }, what: string) {
  const own = r.requestedById === actor.id || r.employee.userId === actor.id;
  if (own && !(await selfApprovalAllowed(tx))) throw forbidden(`${what}ของตนเอง (ต้องให้ผู้อื่นอนุมัติ)`);
}

// ───────────────────────── Leave ─────────────────────────

export const leaveSchema = z
  .object({
    employeeId: z.string().optional(),
    type: z.string().refine((t) => LEAVE_TYPES.some((l) => l.type === t), "ประเภทการลาไม่ถูกต้อง"),
    fromDate: ymdSchema,
    toDate: ymdSchema,
    /** Leave this empty to count work days; 0.5 for a half day. */
    days: z.number().min(0.5).max(366).multipleOf(0.5).optional(),
    note: optText(300),
  })
  .refine((d) => d.toDate >= d.fromDate, { message: "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม", path: ["toDate"] });

/**
 * Leave. Your own: leave:request, waits for approval. For someone else (HR recording it): leave:approve, and it is
 * approved at once (HR recorded it), as in the old app. Overlapping leave for the same person is refused.
 */
export async function createLeave(actor: Actor, input: z.input<typeof leaveSchema>) {
  const d = leaveSchema.parse(input);
  return inTransaction(async (tx) => {
    const own = await ownEmployee(actor, tx);
    const employeeId = d.employeeId ?? own?.id;
    if (!employeeId) throw invalid("บัญชีของคุณยังไม่ได้ผูกกับแฟ้มพนักงาน กรุณาติดต่อฝ่ายบุคคล");
    const forOther = employeeId !== own?.id;
    assertCan(actor, forOther ? "leave:approve" : "leave:request", forOther ? "บันทึกการลาให้ผู้อื่น" : "แจ้งลา");
    const emp = await tx.employee.findUnique({ where: { id: employeeId } });
    if (!emp || emp.status !== "ACTIVE") throw notFound("พนักงาน");
    const from = dayOf(d.fromDate);
    const to = dayOf(d.toDate);
    const clash = await tx.leaveRecord.findFirst({ where: { employeeId, status: { in: ["PENDING", "APPROVED"] }, fromDate: { lte: to }, toDate: { gte: from } } });
    if (clash) throw conflict("LEAVE_OVERLAP", `${emp.fullName} มีการลา (${clash.type}) ในช่วง ${ymd(clash.fromDate)} – ${ymd(clash.toDate)} อยู่แล้ว`);
    const days = d.days ?? (await workDays(tx, from, to));
    if (days <= 0 && d.type !== "วันพัก") throw invalid("ช่วงวันที่เลือกเป็นวันหยุดทั้งหมด ไม่ต้องลา");
    const approved = forOther;
    const row = await tx.leaveRecord.create({
      data: {
        docNo: await nextDocNo(tx, "LV"),
        employeeId,
        type: d.type,
        fromDate: from,
        toDate: to,
        days: new Prisma.Decimal(Math.max(days, 0.5)),
        note: d.note ?? null,
        status: approved ? "APPROVED" : "PENDING",
        requestedById: actor.id,
        ...(approved ? { decidedById: actor.id, decidedAt: new Date() } : {}),
      },
    });
    await writeAudit(tx, actor, { action: approved ? "CREATE" : "SUBMIT", module: "leave", refId: row.id, refDocNo: row.docNo, newValue: { employee: emp.code, type: row.type, from: d.fromDate, to: d.toDate, days: row.days, status: row.status } });
    return row;
  });
}

export const decideSchema = z.object({ approve: z.boolean(), note: optText(300) });

export async function decideLeave(actor: Actor, id: string, input: z.input<typeof decideSchema>) {
  assertCan(actor, "leave:approve", "อนุมัติการลา");
  const d = decideSchema.parse(input);
  return inTransaction(async (tx) => {
    const r = await tx.leaveRecord.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw notFound("ใบลา");
    if (r.status !== "PENDING") throw conflict("NOT_PENDING", "ใบลานี้ไม่ได้รออนุมัติแล้ว");
    await assertMayDecide(tx, actor, r, "อนุมัติการลา");
    const status: RequestStatus = d.approve ? "APPROVED" : "REJECTED";
    const after = await tx.leaveRecord.update({ where: { id }, data: { status, decidedById: actor.id, decidedAt: new Date(), ...(d.note ? { note: [r.note, `ผู้อนุมัติ: ${d.note}`].filter(Boolean).join(" · ") } : {}) } });
    await writeAudit(tx, actor, { action: d.approve ? "APPROVE" : "REJECT", module: "leave", refId: id, refDocNo: r.docNo, oldValue: { status: r.status }, newValue: { status }, note: d.note ?? null });
    return after;
  });
}

/** Withdraw: the person who asked (or whose leave it is) while it waits; an approver at any time. */
export async function cancelLeave(actor: Actor, id: string) {
  return inTransaction(async (tx) => {
    const r = await tx.leaveRecord.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw notFound("ใบลา");
    const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
    if (!(can(actor, "leave:approve") || (mine && r.status === "PENDING"))) throw forbidden("ยกเลิกใบลานี้");
    if (r.status === "CANCELLED") throw conflict("ALREADY_CANCELLED", "ยกเลิกไปแล้ว");
    await tx.leaveRecord.update({ where: { id }, data: { status: "CANCELLED" } });
    await writeAudit(tx, actor, { action: "CANCEL", module: "leave", refId: id, refDocNo: r.docNo, oldValue: { status: r.status } });
    return { ok: true };
  });
}

/** This year's leave per type for one person: used, paid allowance, and what is left of it. */
export async function leaveBalance(employeeId: string, year: number) {
  const rows = await prisma.leaveRecord.groupBy({
    by: ["type"],
    where: { employeeId, status: "APPROVED", fromDate: { gte: dayOf(`${year}-01-01`), lt: dayOf(`${year + 1}-01-01`) } },
    _sum: { days: true },
  });
  return LEAVE_TYPES.filter((t) => t.type !== "วันพัก").map((t) => {
    const used = Number(rows.find((r) => r.type === t.type)?._sum.days ?? 0);
    const cap = paidCap(t.type);
    return { type: t.type, used, paidDays: cap, left: Number.isFinite(cap) ? Math.max(0, cap - used) : null };
  });
}

// ───────────────────────── OT ─────────────────────────

export const otSchema = z
  .object({
    employeeId: z.string().optional(),
    workDate: ymdSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    location: optText(120),
    reason: optText(300),
    orderedBy: optText(120),
    payMode: z.enum(["UNITS", "MULTIPLIER", "FIXED"]).default("UNITS"),
    multiplier: z.number().min(0).max(10).nullable().optional(),
    ratePerHour: z.number().min(0).max(100_000).nullable().optional(),
    fixedAmount: z.number().min(0).max(1_000_000).nullable().optional(),
  })
  .refine((d) => d.startTime !== d.endTime, { message: "เวลาเริ่มและเวลาเลิกต้องไม่เท่ากัน", path: ["endTime"] })
  .refine((d) => d.payMode !== "MULTIPLIER" || (d.multiplier ?? 0) > 0, { message: "กรุณาระบุอัตราทวีคูณ", path: ["multiplier"] })
  .refine((d) => d.payMode !== "FIXED" || (d.fixedAmount ?? 0) > 0, { message: "กรุณาระบุจำนวนเงินเหมาจ่าย", path: ["fixedAmount"] });

/**
 * OT request. Hours are worked out here (lunch taken out; past midnight allowed). Your own: ot:request, waits for
 * approval. For someone else: ot:approve and approved at once, unless it is your own. One OT per person per
 * overlapping time is refused.
 */
export async function createOt(actor: Actor, input: z.input<typeof otSchema>) {
  const d = otSchema.parse(input);
  return inTransaction(async (tx) => {
    const own = await ownEmployee(actor, tx);
    const employeeId = d.employeeId ?? own?.id;
    if (!employeeId) throw invalid("บัญชีของคุณยังไม่ได้ผูกกับแฟ้มพนักงาน กรุณาติดต่อฝ่ายบุคคล");
    const forOther = employeeId !== own?.id;
    assertCan(actor, forOther ? "ot:approve" : "ot:request", forOther ? "บันทึก OT ให้ผู้อื่น" : "ขอ OT");
    const emp = await tx.employee.findUnique({ where: { id: employeeId } });
    if (!emp || emp.status !== "ACTIVE") throw notFound("พนักงาน");
    const day = dayOf(d.workDate);
    const same = await tx.otRequest.findFirst({ where: { employeeId, workDate: day, startTime: d.startTime, status: { in: ["PENDING", "APPROVED"] } } });
    if (same) throw conflict("OT_DUPLICATE", `${emp.fullName} มีคำขอ OT วันนี้เวลา ${same.startTime}–${same.endTime} อยู่แล้ว`);
    const hours = otHours(d.startTime, d.endTime);
    const approved = forOther;
    const row = await tx.otRequest.create({
      data: {
        docNo: await nextDocNo(tx, "OT"),
        employeeId,
        workDate: day,
        startTime: d.startTime,
        endTime: d.endTime,
        hours: new Prisma.Decimal(hours.toFixed(2)),
        location: d.location ?? null,
        reason: d.reason ?? null,
        orderedBy: d.orderedBy ?? null,
        payMode: d.payMode,
        multiplier: d.payMode === "MULTIPLIER" ? new Prisma.Decimal(d.multiplier!) : null,
        ratePerHour: d.ratePerHour ? new Prisma.Decimal(d.ratePerHour) : null,
        fixedAmount: d.payMode === "FIXED" ? new Prisma.Decimal(d.fixedAmount!) : null,
        status: approved ? "APPROVED" : "PENDING",
        requestedById: actor.id,
        ...(approved ? { decidedById: actor.id, decidedAt: new Date() } : {}),
      },
    });
    await writeAudit(tx, actor, { action: approved ? "CREATE" : "SUBMIT", module: "ot", refId: row.id, refDocNo: row.docNo, newValue: { employee: emp.code, date: d.workDate, time: `${d.startTime}–${d.endTime}`, hours, payMode: d.payMode, status: row.status } });
    return row;
  });
}

export async function decideOt(actor: Actor, id: string, input: z.input<typeof decideSchema>) {
  assertCan(actor, "ot:approve", "อนุมัติ OT");
  const d = decideSchema.parse(input);
  return inTransaction(async (tx) => {
    const r = await tx.otRequest.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw notFound("คำขอ OT");
    if (r.status !== "PENDING") throw conflict("NOT_PENDING", "คำขอนี้ไม่ได้รออนุมัติแล้ว");
    await assertMayDecide(tx, actor, r, "อนุมัติ OT");
    const status: RequestStatus = d.approve ? "APPROVED" : "REJECTED";
    const after = await tx.otRequest.update({ where: { id }, data: { status, decidedById: actor.id, decidedAt: new Date(), decisionNote: d.note ?? null } });
    await writeAudit(tx, actor, { action: d.approve ? "APPROVE" : "REJECT", module: "ot", refId: id, refDocNo: r.docNo, oldValue: { status: r.status }, newValue: { status }, note: d.note ?? null });
    return after;
  });
}

export async function cancelOt(actor: Actor, id: string) {
  return inTransaction(async (tx) => {
    const r = await tx.otRequest.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw notFound("คำขอ OT");
    const mine = r.requestedById === actor.id || r.employee.userId === actor.id;
    if (!(can(actor, "ot:approve") || (mine && r.status === "PENDING"))) throw forbidden("ยกเลิกคำขอ OT นี้");
    if (r.status === "CANCELLED") throw conflict("ALREADY_CANCELLED", "ยกเลิกไปแล้ว");
    await tx.otRequest.update({ where: { id }, data: { status: "CANCELLED" } });
    await writeAudit(tx, actor, { action: "CANCEL", module: "ot", refId: id, refDocNo: r.docNo, oldValue: { status: r.status } });
    return { ok: true };
  });
}

/** แรง and baht of OT requests, given the employees' pay (amount is null for people who may not see pay). */
export async function otFigures(rows: { workDate: Date; startTime: string; endTime: string; hours: Prisma.Decimal; payMode: "UNITS" | "MULTIPLIER" | "FIXED"; multiplier: Prisma.Decimal | null; ratePerHour: Prisma.Decimal | null; fixedAmount: Prisma.Decimal | null; employee: { payType: "MONTHLY" | "DAILY"; payRate: Prisma.Decimal } }[], showPay: boolean) {
  if (!rows.length) return [];
  const min = rows.reduce((m, r) => (r.workDate < m ? r.workDate : m), rows[0].workDate);
  const max = rows.reduce((m, r) => (r.workDate > m ? r.workDate : m), rows[0].workDate);
  const cal = await dayOffCalendar(prisma, min, max);
  return rows.map((r) => {
    const units = otUnits({ start: r.startTime, end: r.endTime, isWorkday: cal.isWorkday(r.workDate), nextIsPublicHoliday: cal.isHoliday(addDays(r.workDate, 1)), payDayEnd: cal.payDayEnd });
    const amount = showPay
      ? otAmount({ payMode: r.payMode, hours: Number(r.hours), multiplier: r.multiplier == null ? null : Number(r.multiplier), ratePerHour: r.ratePerHour == null ? null : Number(r.ratePerHour), fixedAmount: r.fixedAmount == null ? null : Number(r.fixedAmount), units, payType: r.employee.payType, payRate: Number(r.employee.payRate) })
      : null;
    return { units, amount, dayOff: !cal.isWorkday(r.workDate) };
  });
}

// ───────────────────────── Holidays ─────────────────────────

/** Thai public holidays 2569 (2026) as the old app loaded them. */
export const TH_HOLIDAYS_2569 = [
  ["2026-01-01", "วันขึ้นปีใหม่"], ["2026-03-03", "วันมาฆบูชา"], ["2026-04-06", "วันจักรี"], ["2026-04-13", "วันสงกรานต์"], ["2026-04-14", "วันสงกรานต์"],
  ["2026-04-15", "วันสงกรานต์"], ["2026-05-01", "วันแรงงานแห่งชาติ"], ["2026-05-04", "วันฉัตรมงคล"], ["2026-05-31", "วันวิสาขบูชา"], ["2026-06-01", "วันหยุดชดเชยวันวิสาขบูชา"],
  ["2026-06-03", "วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี"], ["2026-07-28", "วันเฉลิมพระชนมพรรษา ร.10"], ["2026-07-29", "วันอาสาฬหบูชา"], ["2026-08-12", "วันแม่แห่งชาติ"],
  ["2026-10-13", "วันนวมินทรมหาราช"], ["2026-10-23", "วันปิยมหาราช"], ["2026-12-05", "วันพ่อแห่งชาติ"], ["2026-12-07", "วันหยุดชดเชยวันพ่อแห่งชาติ"], ["2026-12-10", "วันรัฐธรรมนูญ"], ["2026-12-31", "วันสิ้นปี"],
] as const;

export const holidaySchema = z.object({ date: ymdSchema, name: z.string().trim().min(1, "กรุณาระบุชื่อวันหยุด").max(120) });

export async function addHoliday(actor: Actor, input: z.input<typeof holidaySchema>) {
  assertCan(actor, "holiday:manage", "แก้ไขวันหยุด");
  const d = holidaySchema.parse(input);
  return inTransaction(async (tx) => {
    if (await tx.holiday.findUnique({ where: { date: dayOf(d.date) } })) throw conflict("HOLIDAY_EXISTS", "วันนี้เป็นวันหยุดอยู่แล้ว");
    const h = await tx.holiday.create({ data: { date: dayOf(d.date), name: d.name } });
    await writeAudit(tx, actor, { action: "CREATE", module: "holiday", refId: h.id, refDocNo: d.date, newValue: { name: d.name } });
    return h;
  });
}

export async function removeHoliday(actor: Actor, id: string) {
  assertCan(actor, "holiday:manage", "แก้ไขวันหยุด");
  return inTransaction(async (tx) => {
    const h = await tx.holiday.findUnique({ where: { id } });
    if (!h) throw notFound("วันหยุด");
    await tx.holiday.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "holiday", refId: id, refDocNo: ymd(h.date), oldValue: { name: h.name } });
    return { ok: true };
  });
}

/** Add a year's preset public holidays; days already set are left as they are. */
export async function loadPresetHolidays(actor: Actor) {
  assertCan(actor, "holiday:manage", "แก้ไขวันหยุด");
  return inTransaction(async (tx) => {
    const r = await tx.holiday.createMany({ data: TH_HOLIDAYS_2569.map(([d, n]) => ({ date: dayOf(d), name: n })), skipDuplicates: true });
    await writeAudit(tx, actor, { action: "CREATE", module: "holiday", refDocNo: "2569", note: `เพิ่มวันหยุดตามปฏิทิน 2569 ${r.count} วัน` });
    return { added: r.count };
  });
}

export const weeklyOffSchema = z.object({ days: z.array(z.number().int().min(0).max(6)).max(6, "ต้องมีวันทำงานอย่างน้อย 1 วัน") });

export async function setWeeklyOff(actor: Actor, input: z.input<typeof weeklyOffSchema>) {
  assertCan(actor, "holiday:manage", "แก้ไขวันหยุดประจำสัปดาห์");
  const d = weeklyOffSchema.parse(input);
  return inTransaction(async (tx) => {
    const before = await tx.hrSetting.findUnique({ where: { key: "weeklyOff" } });
    const value = [...new Set(d.days)].sort();
    await tx.hrSetting.upsert({ where: { key: "weeklyOff" }, update: { value, updatedById: actor.id }, create: { key: "weeklyOff", value, updatedById: actor.id } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "holiday", refDocNo: "weeklyOff", oldValue: before?.value ?? null, newValue: value });
    return { days: value };
  });
}
