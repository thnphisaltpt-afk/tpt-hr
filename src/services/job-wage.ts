import { Prisma } from "@prisma/client";
import { z } from "zod";
import { inTransaction, prisma } from "@/lib/db";
import { assertCan, type Actor } from "@/lib/authz";
import { invalid, notFound } from "@/lib/errors";
import { writeAudit } from "@/lib/audit";
import { hrSettings } from "@/lib/hr-settings";
import { dayOf, ymd } from "@/lib/workday";
import { MAX_JOB_DAYS, jobDays, jobTotals, normalizeJob, type JobCalendar, type JobSheet } from "@/lib/job-wage";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ไม่ถูกต้อง");
const units = z.number().min(0).max(24);
const kinds = z.object({ n: units, o: units, h: units, ho: units }).partial();
export const jobSheetSchema = z
  .object({
    name: z.string().trim().min(1, "กรุณาตั้งชื่องาน").max(200),
    fromDate: date,
    toDate: date,
    multipliers: z.object({ n: z.number().min(0).max(10), o: z.number().min(0).max(10), h: z.number().min(0).max(10), ho: z.number().min(0).max(10) }),
    rows: z.array(z.object({ id: z.union([z.string(), z.number()]), name: z.string().trim().max(120), pos: z.string().trim().max(120), rate: z.number().min(0).max(100_000), c: z.record(date, kinds) })).max(200),
    expenses: z.array(z.object({ id: z.union([z.string(), z.number()]), n: z.string().trim().max(200), a: z.number().min(0).max(100_000_000) })).max(200),
    dayOverrides: z.record(date, z.boolean()),
  })
  .refine((j) => j.toDate >= j.fromDate, { message: "วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม", path: ["toDate"] });

/** Holidays and weekly days off, as the sheet colours its days. */
export async function jobCalendar(from: string, to: string): Promise<JobCalendar> {
  const [hol, s] = await Promise.all([prisma.holiday.findMany({ where: { date: { gte: dayOf(from), lte: dayOf(to) } } }), hrSettings()]);
  return { holidays: new Map(hol.map((h) => [ymd(h.date), h.name])), weeklyOff: s.weeklyOff };
}

type Row = Prisma.JobWageSheetGetPayload<object>;
const toSheet = (r: Row): JobSheet & { id: string } => ({
  id: r.id,
  name: r.name,
  fromDate: ymd(r.fromDate),
  toDate: ymd(r.toDate),
  multipliers: (r.multipliers ?? {}) as JobSheet["multipliers"],
  rows: ((r.rows ?? []) as unknown as JobSheet["rows"]).map((x) => ({ ...x, name: x.name ?? "", pos: x.pos ?? "", c: x.c ?? {} })),
  expenses: (r.expenses ?? []) as unknown as JobSheet["expenses"],
  dayOverrides: (r.dayOverrides ?? {}) as JobSheet["dayOverrides"],
});

export async function listJobSheets(actor: Actor) {
  assertCan(actor, "payroll:read", "ดูตารางค่าแรงงานซ่อม");
  const rows = await prisma.jobWageSheet.findMany({ orderBy: [{ fromDate: "desc" }, { createdAt: "desc" }] });
  if (!rows.length) return [];
  const sheets = rows.map(toSheet);
  const cal = await jobCalendar(sheets.reduce((a, s) => (s.fromDate < a ? s.fromDate : a), sheets[0].fromDate), sheets.reduce((a, s) => (s.toDate > a ? s.toDate : a), sheets[0].toDate));
  return sheets.map((s, i) => ({ ...s, updatedAt: rows[i].updatedAt, totals: jobTotals(s, cal) }));
}

export async function getJobSheet(actor: Actor, id: string) {
  assertCan(actor, "payroll:read", "ดูตารางค่าแรงงานซ่อม");
  const r = await prisma.jobWageSheet.findUnique({ where: { id } });
  if (!r) throw notFound("ตารางงาน");
  const s = toSheet(r);
  return { sheet: s, calendar: await jobCalendar(s.fromDate, s.toDate) };
}

function check(d: z.infer<typeof jobSheetSchema>) {
  const span = (Date.parse(d.toDate) - Date.parse(d.fromDate)) / 86_400_000 + 1;
  if (span > MAX_JOB_DAYS) throw invalid(`ตารางหนึ่งงานได้สูงสุด ${MAX_JOB_DAYS} วัน`);
}

const blankSheet = (today: string): z.infer<typeof jobSheetSchema> => ({
  name: "งานใหม่",
  fromDate: today,
  toDate: today,
  multipliers: { n: 1, o: 1, h: 1, ho: 1 },
  rows: [{ id: 1, name: "", pos: "", rate: 0, c: {} }],
  expenses: [{ id: 2, n: "ค่าวัสดุสิ้นเปลือง", a: 0 }],
  dayOverrides: {},
});

export async function createJobSheet(actor: Actor, today: string) {
  assertCan(actor, "payroll:write", "สร้างตารางค่าแรงงานซ่อม");
  const d = blankSheet(today);
  return inTransaction(async (tx) => {
    const r = await tx.jobWageSheet.create({ data: { name: d.name, fromDate: dayOf(d.fromDate), toDate: dayOf(d.toDate), multipliers: d.multipliers, rows: d.rows, expenses: d.expenses, dayOverrides: {}, updatedById: actor.id } });
    await writeAudit(tx, actor, { action: "CREATE", module: "job_wage", refId: r.id, refDocNo: r.name });
    return { id: r.id };
  });
}

/** Save the whole sheet (the editor sends it all). Figures are filed under the right kind for the holiday days. */
export async function saveJobSheet(actor: Actor, id: string, input: z.input<typeof jobSheetSchema>) {
  assertCan(actor, "payroll:write", "แก้ตารางค่าแรงงานซ่อม");
  const d = jobSheetSchema.parse(input);
  check(d);
  const cal = await jobCalendar(d.fromDate, d.toDate);
  const n = normalizeJob(d, cal);
  return inTransaction(async (tx) => {
    const before = await tx.jobWageSheet.findUnique({ where: { id } });
    if (!before) throw notFound("ตารางงาน");
    const t0 = jobTotals(toSheet(before), cal);
    await tx.jobWageSheet.update({ where: { id }, data: { name: n.name, fromDate: dayOf(n.fromDate), toDate: dayOf(n.toDate), multipliers: n.multipliers, rows: n.rows as Prisma.InputJsonValue, expenses: n.expenses as Prisma.InputJsonValue, dayOverrides: n.dayOverrides, updatedById: actor.id } });
    const t1 = jobTotals(n, cal);
    await writeAudit(tx, actor, { action: "UPDATE", module: "job_wage", refId: id, refDocNo: n.name, oldValue: { name: before.name, net: t0.net, people: t0.people }, newValue: { name: n.name, net: t1.net, people: t1.people } });
    return { ok: true, totals: t1 };
  });
}

/** Copy: names, rates and expense lines carry over; the daily boxes start empty (as the old app). */
export async function copyJobSheet(actor: Actor, id: string) {
  assertCan(actor, "payroll:write", "คัดลอกตารางค่าแรงงานซ่อม");
  return inTransaction(async (tx) => {
    const src = await tx.jobWageSheet.findUnique({ where: { id } });
    if (!src) throw notFound("ตารางงาน");
    const s = toSheet(src);
    const r = await tx.jobWageSheet.create({
      data: { name: `${s.name} (สำเนา)`, fromDate: src.fromDate, toDate: src.toDate, multipliers: s.multipliers, rows: s.rows.map((x, i) => ({ ...x, id: i + 1, c: {} })), expenses: s.expenses.map((x, i) => ({ ...x, id: 500 + i })), dayOverrides: s.dayOverrides, updatedById: actor.id },
    });
    await writeAudit(tx, actor, { action: "CREATE", module: "job_wage", refId: r.id, refDocNo: r.name, note: `คัดลอกจาก ${s.name}` });
    return { id: r.id };
  });
}

export async function deleteJobSheet(actor: Actor, id: string) {
  assertCan(actor, "payroll:write", "ลบตารางค่าแรงงานซ่อม");
  return inTransaction(async (tx) => {
    const r = await tx.jobWageSheet.findUnique({ where: { id } });
    if (!r) throw notFound("ตารางงาน");
    const cal = await jobCalendar(ymd(r.fromDate), ymd(r.toDate));
    await tx.jobWageSheet.delete({ where: { id } });
    await writeAudit(tx, actor, { action: "DELETE", module: "job_wage", refId: id, refDocNo: r.name, oldValue: { name: r.name, from: ymd(r.fromDate), to: ymd(r.toDate), net: jobTotals(toSheet(r), cal).net, rows: r.rows, expenses: r.expenses } });
    return { ok: true };
  });
}

export { jobDays };
