import { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma, type Tx } from "@/lib/db";
import { can, assertCan, type Actor } from "@/lib/authz";
import { AppError, forbidden, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { bangkokNow } from "@/lib/clock";
import { hrSettings } from "@/lib/hr-settings";
import { clockStatus, isTime } from "@/lib/attendance";
import { addDays, dayOf, ymd } from "@/lib/workday";
import { rulesOf, siteFor } from "./time";

/** What a cell of the monthly attendance table can be set to (old v68.6). */
export const MARKS = {
  PRESENT: "มาทำงาน",
  LATE: "มาสาย",
  HALF: "ลาครึ่งวัน",
  SICK: "ลาป่วย",
  PERSONAL: "ลากิจ",
  VACATION: "ลาพักร้อน",
  UNPAID: "ลาไม่รับค่าจ้าง",
  ABSENT: "ขาดงาน",
  CLEAR: "ล้างช่อง",
} as const;
export type Mark = keyof typeof MARKS;
const LEAVE_MARK: Partial<Record<Mark, string>> = { SICK: "ลาป่วย", PERSONAL: "ลากิจ", VACATION: "ลาพักร้อน", UNPAID: "ลาไม่รับค่าจ้าง", ABSENT: "ขาดงาน" };

export interface Cell {
  /** ✓ มาทำงาน, ส สาย, ½ ครึ่งวัน, ป ป่วย, ก กิจ, พ พักร้อน, ม ไม่รับค่าจ้าง, ข ขาด, · วันหยุด */
  code: string;
  label: string;
  tone: "ok" | "late" | "leave" | "absent" | "off" | "none";
  inTime?: string;
  outTime?: string;
  /** Entries made from real scans/clock-ins (not by ticking): changing the cell asks first. */
  scanned?: boolean;
}

const LEAVE_CODE: Record<string, string> = { ลาป่วย: "ป", ลากิจ: "ก", ลาพักร้อน: "พ", วันพัก: "พ", ลาไม่รับค่าจ้าง: "ม", ขาดงาน: "ข" };

/** One month for everyone (or one person): a cell per day, and the month's totals per person. */
export async function monthGrid(actor: Actor, month: string, opts: { employeeId?: string; now?: Date } = {}) {
  const all = can(actor, "time:read_all");
  const own = all ? null : await prisma.employee.findUnique({ where: { userId: actor.id } });
  if (!all && !own) throw forbidden("ดูตารางมาทำงาน");
  const first = dayOf(`${month}-01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const today = bangkokNow(opts.now).date;
  const only = own ? own.id : opts.employeeId;
  const [emps, logs, leaves, holidays, settings] = await Promise.all([
    prisma.employee.findMany({
      where: {
        ...(only ? { id: only } : {}),
        OR: [{ status: "ACTIVE" }, { endDate: { gte: first } }],
        AND: [{ OR: [{ hireDate: null }, { hireDate: { lt: next } }] }],
      },
      orderBy: { code: "asc" },
      select: { id: true, code: true, fullName: true, position: true, payType: true, department: { select: { name: true } } },
    }),
    prisma.timeLog.findMany({ where: { workDate: { gte: first, lt: next }, ...(only ? { employeeId: only } : {}) }, select: { employeeId: true, workDate: true, kind: true, time: true, status: true, method: true } }),
    prisma.leaveRecord.findMany({ where: { status: "APPROVED", fromDate: { lt: next }, toDate: { gte: first }, ...(only ? { employeeId: only } : {}) } }),
    prisma.holiday.findMany({ where: { date: { gte: first, lt: next } } }),
    hrSettings(),
  ]);
  const days: { date: string; day: number; weekday: number; off: string | null }[] = [];
  for (let d = first; d < next; d = addDays(d, 1)) {
    const h = holidays.find((x) => x.date.getTime() === d.getTime());
    days.push({ date: ymd(d), day: d.getUTCDate(), weekday: d.getUTCDay(), off: h?.name ?? (settings.weeklyOff.includes(d.getUTCDay()) ? "วันหยุดประจำสัปดาห์" : null) });
  }
  const rows = emps.map((e) => {
    const mine = logs.filter((l) => l.employeeId === e.id);
    const myLeaves = leaves.filter((l) => l.employeeId === e.id);
    const totals = { worked: 0, late: 0, leave: 0, absent: 0 };
    const cells: Cell[] = days.map((d) => {
      const i = mine.find((l) => ymd(l.workDate) === d.date && l.kind === "IN");
      const o = mine.find((l) => ymd(l.workDate) === d.date && l.kind === "OUT");
      const lv = myLeaves.find((l) => ymd(l.fromDate) <= d.date && ymd(l.toDate) >= d.date);
      const scanned = [i, o].some((x) => x && x.method !== "TABLE");
      if (i) {
        totals.worked += i.status === "ลาครึ่งวัน" ? 0.5 : 1;
        if (i.status === "มาสาย") totals.late++;
        const code = i.status === "มาสาย" ? "ส" : i.status === "ลาครึ่งวัน" ? "½" : "✓";
        return { code, label: `${i.status} · เข้า ${i.time}${o ? ` ออก ${o.time}` : ""}`, tone: i.status === "มาสาย" ? "late" : i.status === "ลาครึ่งวัน" ? "leave" : "ok", inTime: i.time, outTime: o?.time, scanned };
      }
      if (lv) {
        if (lv.type === "ขาดงาน") totals.absent++;
        else totals.leave += Number(lv.days) < 1 ? Number(lv.days) : 1;
        return { code: LEAVE_CODE[lv.type] ?? "ล", label: lv.type, tone: lv.type === "ขาดงาน" ? "absent" : "leave" };
      }
      if (d.off) return { code: "·", label: d.off, tone: "off" };
      return { code: "", label: d.date > today ? "" : "ไม่มีข้อมูล", tone: "none" };
    });
    return { employee: { id: e.id, code: e.code, fullName: e.fullName, position: e.position, department: e.department?.name ?? null, payType: e.payType }, cells, totals };
  });
  return { month, days, rows, today };
}

export const cellSchema = z.object({
  employeeId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mark: z.enum(Object.keys(MARKS) as [Mark, ...Mark[]]),
  /** Clock-in time for LATE (and PRESENT/HALF if given). */
  time: z.string().refine(isTime, "เวลาไม่ถูกต้อง").optional(),
  /** Overwrite entries that came from real scans or clock-ins. */
  confirm: z.boolean().default(false),
});

/** Take one day out of a leave record: shorten it, or split a longer leave in two (old "ลาหลายวัน ตัดเฉพาะวันที่คลิกออก"). */
async function cutLeaveDay(tx: Tx, leaveId: string, day: Date) {
  const l = await tx.leaveRecord.findUniqueOrThrow({ where: { id: leaveId } });
  const from = l.fromDate.getTime();
  const to = l.toDate.getTime();
  const d = day.getTime();
  const span = (a: number, b: number) => Math.round((b - a) / 86_400_000) + 1;
  if (from === d && to === d) return tx.leaveRecord.delete({ where: { id: l.id } });
  if (from === d) return tx.leaveRecord.update({ where: { id: l.id }, data: { fromDate: addDays(day, 1), days: new Prisma.Decimal(span(d + 86_400_000, to)) } });
  if (to === d) return tx.leaveRecord.update({ where: { id: l.id }, data: { toDate: addDays(day, -1), days: new Prisma.Decimal(span(from, d - 86_400_000)) } });
  await tx.leaveRecord.update({ where: { id: l.id }, data: { toDate: addDays(day, -1), days: new Prisma.Decimal(span(from, d - 86_400_000)) } });
  return tx.leaveRecord.create({
    data: { employeeId: l.employeeId, type: l.type, fromDate: addDays(day, 1), toDate: l.toDate, days: new Prisma.Decimal(span(d + 86_400_000, to)), note: l.note, status: l.status, requestedById: l.requestedById, decidedById: l.decidedById, decidedAt: l.decidedAt },
  });
}

/**
 * Set one cell of the attendance table (old v68.6). Present/late/half-day become clock-ins marked "ตารางมาทำงาน";
 * leave and absence become one-day leave records; clearing removes both. Counts in pay straight away.
 * Real scans on that day are only replaced when `confirm` is set (the screen asks first).
 */
export async function setCell(actor: Actor, input: z.input<typeof cellSchema>) {
  const d = cellSchema.parse(input);
  const isLeave = !!LEAVE_MARK[d.mark];
  if (isLeave) assertCan(actor, "leave:approve", "บันทึกการลา");
  else if (d.mark === "CLEAR") {
    if (!can(actor, "time:write") && !can(actor, "leave:approve")) throw forbidden("แก้ตารางมาทำงาน");
  } else assertCan(actor, "time:write", "แก้ตารางมาทำงาน");
  if (d.date > bangkokNow().date && !isLeave) throw new AppError("VALIDATION_ERROR", "ลงเวลาล่วงหน้าไม่ได้", 400);
  const day = dayOf(d.date);

  return inTransaction(async (tx) => {
    const emp = await tx.employee.findUnique({ where: { id: d.employeeId } });
    if (!emp) throw notFound("พนักงาน");
    const logs = await tx.timeLog.findMany({ where: { employeeId: emp.id, workDate: day } });
    const leaves = await tx.leaveRecord.findMany({ where: { employeeId: emp.id, fromDate: { lte: day }, toDate: { gte: day } } });
    if (logs.some((l) => l.method !== "TABLE") && !d.confirm)
      throw new AppError("NEEDS_CONFIRM", `${emp.fullName} มีเวลาสแกน/ลงเวลาจริงในวันนี้ (${logs.map((l) => `${l.kind === "IN" ? "เข้า" : "ออก"} ${l.time}`).join(", ")}) ต้องการแทนที่หรือไม่`, 409);

    if (logs.length) await tx.timeLog.deleteMany({ where: { id: { in: logs.map((l) => l.id) } } });
    for (const l of leaves) await cutLeaveDay(tx, l.id, day);

    if (isLeave) {
      await tx.leaveRecord.create({ data: { employeeId: emp.id, type: LEAVE_MARK[d.mark]!, fromDate: day, toDate: day, days: new Prisma.Decimal(1), status: "APPROVED", note: "บันทึกจากตารางมาทำงาน", requestedById: actor.id, decidedById: actor.id, decidedAt: new Date() } });
    } else if (d.mark !== "CLEAR") {
      const site = await siteFor(tx, emp, day);
      const rules = rulesOf(site);
      const time = d.time ?? (d.mark === "HALF" ? "13:00" : d.mark === "LATE" ? "08:30" : rules.startTime);
      const reason = d.mark === "HALF" ? "ลาครึ่งวันเช้า" : null;
      const status = d.mark === "LATE" ? "มาสาย" : clockStatus("IN", time, rules, reason);
      await tx.timeLog.create({ data: { employeeId: emp.id, workDate: day, kind: "IN", time, method: "TABLE", siteId: site?.id ?? null, siteName: site?.name ?? null, status, reason, createdById: actor.id } });
    }
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "time",
      refId: emp.id,
      refDocNo: `${emp.code} ${d.date}`,
      oldValue: { logs: logs.map((l) => `${l.kind} ${l.time} ${l.status} (${l.method})`), leaves: leaves.map((l) => l.type) },
      newValue: { mark: MARKS[d.mark], time: d.time ?? null },
      note: "แก้จากตารางมาทำงาน",
    });
    return { ok: true };
  });
}
