import { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, can, type Actor } from "@/lib/authz";
import { forbidden, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { bangkokNow } from "@/lib/clock";
import { hrSettings } from "@/lib/hr-settings";
import { dayOf, ymd } from "@/lib/workday";
import { OVERRIDE_FIELDS, payFor, periodKey, periodRange, round2, type Part, type PayInput, type PeriodPay } from "@/lib/payroll";
import { rulesOf } from "./time";
import { otFigures } from "./requests";

export interface PayRow {
  employee: { id: string; code: string; fullName: string; position: string | null; department: string | null; payType: "MONTHLY" | "DAILY"; payRate: number; userId: string | null };
  pay: PeriodPay;
}

/**
 * Everyone's pay for a month and period, worked out by the ported engine from the database.
 * People employed at any time in the month are included (a resignation in the month still gets paid).
 */
export async function payroll(month: string, part: Part, opts: { employeeId?: string; now?: Date } = {}): Promise<PayRow[]> {
  const [a, b] = periodRange(month, 0);
  const year = month.slice(0, 4);
  const yearStart = dayOf(`${year}-01-01`);
  const yearEnd = dayOf(`${year}-12-31`);
  const first = dayOf(a);
  const last = dayOf(b);
  const [emps, sites, assignments, logs, leaves, ots, advances, adjustments, holidays, settings] = await Promise.all([
    prisma.employee.findMany({
      where: { ...(opts.employeeId ? { id: opts.employeeId } : {}), OR: [{ status: "ACTIVE" }, { endDate: { gte: first } }] },
      orderBy: { code: "asc" },
      include: { department: { select: { name: true } } },
    }),
    prisma.site.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.siteAssignment.findMany({ where: { date: { gte: first, lte: last } } }),
    prisma.timeLog.findMany({ where: { workDate: { gte: first, lte: last }, ...(opts.employeeId ? { employeeId: opts.employeeId } : {}) } }),
    prisma.leaveRecord.findMany({ where: { status: "APPROVED", fromDate: { gte: yearStart, lte: yearEnd }, ...(opts.employeeId ? { employeeId: opts.employeeId } : {}) } }),
    prisma.otRequest.findMany({ where: { status: "APPROVED", workDate: { gte: first, lte: last }, ...(opts.employeeId ? { employeeId: opts.employeeId } : {}) }, include: { employee: { select: { payType: true, payRate: true } } } }),
    prisma.advance.findMany({ where: { date: { gte: first, lte: last }, ...(opts.employeeId ? { employeeId: opts.employeeId } : {}) } }),
    prisma.payrollAdjustment.findMany({ where: { period: { startsWith: `${month}|` }, ...(opts.employeeId ? { employeeId: opts.employeeId } : {}) } }),
    prisma.holiday.findMany({ where: { date: { gte: yearStart, lte: dayOf(`${Number(year) + 1}-01-31`) } } }),
    hrSettings(),
  ]);
  const otAmounts = await otFigures(ots, true);
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const assigned = new Map(assignments.map((x) => [`${x.employeeId}|${ymd(x.date)}`, x.siteId]));
  const holidaySet = new Set(holidays.map((h) => ymd(h.date)));
  const today = bangkokNow(opts.now).date;
  const num = (d: Prisma.Decimal | null | undefined) => (d == null ? 0 : Number(d));

  return emps.map((e) => {
    const input: PayInput = {
      employee: {
        id: e.id,
        payType: e.payType,
        payRate: num(e.payRate),
        allowance: num(e.allowance),
        positionAllowance: num(e.positionAllowance),
        diligence: num(e.diligence),
        noSocialSecurity: e.noSocialSecurity,
      },
      logs: logs
        .filter((l) => l.employeeId === e.id)
        .map((l) => ({ date: ymd(l.workDate), kind: l.kind, time: l.time, status: l.status, workUnits: l.workUnits == null ? null : Number(l.workUnits), reason: l.reason, note: l.note })),
      leaves: leaves.filter((l) => l.employeeId === e.id).map((l) => ({ type: l.type, fromDate: ymd(l.fromDate), days: Number(l.days) })),
      ot: ots.flatMap((o, i) => (o.employeeId === e.id ? [{ date: ymd(o.workDate), amount: otAmounts[i].amount ?? 0, hours: Number(o.hours) }] : [])),
      advances: advances.filter((x) => x.employeeId === e.id).map((x) => ({ date: ymd(x.date), amount: Number(x.amount) })),
      refunds: [],
      overrides: Object.fromEntries(adjustments.filter((x) => x.employeeId === e.id).map((x) => [x.period, x.values as Record<string, number>])),
      ctx: {
        today,
        weeklyOff: settings.weeklyOff,
        holidays: holidaySet,
        payDayEnd: settings.payDay.end,
        fund: settings.providentFund,
        ssoYear: Number(year),
        siteOn: (d) => rulesOf(siteById.get(assigned.get(`${e.id}|${d}`) ?? e.siteId ?? "") ?? sites[0] ?? null),
      },
    };
    return {
      employee: { id: e.id, code: e.code, fullName: e.fullName, position: e.position, department: e.department?.name ?? null, payType: e.payType, payRate: num(e.payRate), userId: e.userId },
      pay: payFor(input, month, part),
    };
  });
}

/** Payroll for people who may see it; an employee sees only their own payslip. */
export async function payrollFor(actor: Actor, month: string, part: Part, employeeId?: string) {
  if (can(actor, "payroll:read")) return payroll(month, part, { employeeId });
  assertCan(actor, "payslip:self", "ดูเงินเดือน");
  const own = await prisma.employee.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!own || (employeeId && employeeId !== own.id)) throw forbidden("ดูเงินเดือนของผู้อื่น");
  return payroll(month, part, { employeeId: own.id });
}

export const adjustSchema = z.object({
  employeeId: z.string(),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  part: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  /** Only the fields typed over; an empty object puts everything back to the computed figures. */
  values: z.record(z.enum(OVERRIDE_FIELDS), z.number().min(-10_000_000).max(10_000_000)),
});

/**
 * Type over figures for one person and period (old v69 "แก้ไขตัวเลขเงินเดือน"): only fields that differ from the
 * computed ones are kept; payslips, wage sheets and exports use them. Audit-logged with old and new values.
 */
export async function adjustPay(actor: Actor, input: z.input<typeof adjustSchema>) {
  assertCan(actor, "payroll:write", "แก้ตัวเลขเงินเดือน");
  const d = adjustSchema.parse(input);
  const [row] = await payroll(d.month, d.part as Part, { employeeId: d.employeeId });
  if (!row) throw notFound("พนักงาน");
  const computed = (row.pay.computed ?? row.pay) as unknown as Record<string, number>;
  const keep = Object.fromEntries(Object.entries(d.values).filter(([k, v]) => Math.abs(v - round2(+computed[k] || 0)) >= 0.005));
  const period = periodKey(d.month, d.part as Part);
  return inTransaction(async (tx) => {
    const before = await tx.payrollAdjustment.findUnique({ where: { period_employeeId: { period, employeeId: d.employeeId } } });
    if (Object.keys(keep).length)
      await tx.payrollAdjustment.upsert({
        where: { period_employeeId: { period, employeeId: d.employeeId } },
        update: { values: { ...keep, _by: actor.fullName, _at: new Date().toISOString() }, updatedById: actor.id },
        create: { period, employeeId: d.employeeId, values: { ...keep, _by: actor.fullName, _at: new Date().toISOString() }, updatedById: actor.id },
      });
    else if (before) await tx.payrollAdjustment.delete({ where: { period_employeeId: { period, employeeId: d.employeeId } } });
    await writeAudit(tx, actor, { action: "UPDATE", module: "payroll", refId: d.employeeId, refDocNo: `${row.employee.code} ${period}`, oldValue: before?.values ?? null, newValue: Object.keys(keep).length ? keep : "คืนค่าที่ระบบคำนวณ" });
    return { kept: keep };
  });
}

// ───────────────────────── Advances (เงินเบิก) ─────────────────────────

export const advanceSchema = z.object({
  employeeId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง"),
  amount: z.number().positive("จำนวนเงินต้องมากกว่า 0").max(1_000_000),
  note: z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(300).nullable().optional()),
});

/** A salary advance, deducted in the pay period its date falls in (as the old app). */
export async function createAdvance(actor: Actor, input: z.input<typeof advanceSchema>) {
  assertCan(actor, "payroll:write", "บันทึกเงินเบิก");
  const d = advanceSchema.parse(input);
  return inTransaction(async (tx) => {
    const e = await tx.employee.findUnique({ where: { id: d.employeeId } });
    if (!e) throw notFound("พนักงาน");
    const { nextDocNo } = await import("@/lib/docnumber");
    const part = Number(d.date.slice(8)) <= 15 ? 1 : 2;
    const row = await tx.advance.create({ data: { docNo: await nextDocNo(tx, "ADV"), employeeId: e.id, date: dayOf(d.date), amount: new Prisma.Decimal(d.amount), deductPeriod: `${d.date.slice(0, 7)}|${part}`, note: d.note ?? null, createdById: actor.id } });
    await writeAudit(tx, actor, { action: "CREATE", module: "advance", refId: row.id, refDocNo: row.docNo, newValue: { employee: e.code, date: d.date, amount: d.amount } });
    return row;
  });
}

export async function deleteAdvance(actor: Actor, id: string) {
  assertCan(actor, "payroll:write", "ลบเงินเบิก");
  return inTransaction(async (tx) => {
    const a = await tx.advance.findUnique({ where: { id }, include: { employee: { select: { code: true } } } });
    if (!a) throw notFound("เงินเบิก");
    await tx.advance.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "advance", refId: id, refDocNo: a.docNo, oldValue: { employee: a.employee.code, date: ymd(a.date), amount: a.amount } });
    return { ok: true };
  });
}
