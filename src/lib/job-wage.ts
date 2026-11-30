/**
 * Repair-job labour sheets (ตารางค่าแรงงานซ่อม), ported from the old app (jbCalc / jbSum / jbNorm).
 * Each person has two boxes a day — work and OT — in แรง (1, 1.5, 2 …). Days that are holidays (weekly off or
 * the holiday calendar, or marked by hand) go to "ทำงานวันหยุด / OT วันหยุด". Money = แรง × day rate × multiplier.
 */
export const JOB_KINDS = ["n", "o", "h", "ho"] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_KIND_LABEL: Record<JobKind, string> = { n: "ทำงานปกติ", o: "OT ปกติ", h: "ทำงานวันหยุด", ho: "OT วันหยุด" };
export const MAX_JOB_DAYS = 62;

export interface JobRow { id: string | number; name: string; pos: string; rate: number | string; c: Record<string, Partial<Record<JobKind, number>>> }
export interface JobExpense { id: string | number; n: string; a: number | string }
export interface JobSheet {
  name: string;
  fromDate: string;
  toDate: string;
  multipliers: Partial<Record<JobKind, number | string>>;
  rows: JobRow[];
  expenses: JobExpense[];
  dayOverrides: Record<string, boolean>;
}
export interface JobCalendar { holidays: Map<string, string>; weeklyOff: number[] }

const num = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
export const r2 = (v: number) => Math.round(v * 100) / 100;
const WEEKDAY = ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"];

export function jobDays(j: Pick<JobSheet, "fromDate" | "toDate">): string[] {
  const out: string[] = [];
  if (!j.fromDate) return out;
  const d = new Date(`${j.fromDate}T00:00:00Z`);
  const end = new Date(`${j.toDate || j.fromDate}T00:00:00Z`);
  while (d <= end && out.length < MAX_JOB_DAYS) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

/** The calendar's name for a day off ("" for a workday). */
export function calendarHoliday(cal: JobCalendar, d: string) {
  const h = cal.holidays.get(d);
  if (h !== undefined) return h || "วันหยุด";
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return cal.weeklyOff.includes(w) ? WEEKDAY[w] : "";
}
export const isJobHoliday = (j: Pick<JobSheet, "dayOverrides">, cal: JobCalendar, d: string) =>
  j.dayOverrides && j.dayOverrides[d] !== undefined ? !!j.dayOverrides[d] : !!calendarHoliday(cal, d);
export const jobHolidayName = (j: Pick<JobSheet, "dayOverrides">, cal: JobCalendar, d: string) =>
  isJobHoliday(j, cal, d) ? calendarHoliday(cal, d) || "วันหยุด (กำหนดเอง)" : "";

export const multiplierOf = (j: Pick<JobSheet, "multipliers">, k: JobKind) => {
  const v = j.multipliers?.[k];
  return v === undefined || v === "" ? 1 : num(v);
};

/** The two boxes of a day: work (n+h) and OT (o+ho). */
export const cellValue = (r: JobRow, d: string, box: "w" | "t") => {
  const c = r.c?.[d] ?? {};
  return box === "w" ? num(c.n) + num(c.h) : num(c.o) + num(c.ho);
};

/** Puts every day's figures under the right kind for whether the day is now a holiday (after a day is toggled). */
export function normalizeJob<T extends JobSheet>(j: T, cal: JobCalendar): T {
  const rows = j.rows.map((r) => {
    const c: JobRow["c"] = {};
    for (const [d, v] of Object.entries(r.c ?? {})) {
      const h = isJobHoliday(j, cal, d);
      const w = num(v.n) + num(v.h);
      const t = num(v.o) + num(v.ho);
      const o: Partial<Record<JobKind, number>> = {};
      if (w) o[h ? "h" : "n"] = r2(w);
      if (t) o[h ? "ho" : "o"] = r2(t);
      if (Object.keys(o).length) c[d] = o;
    }
    return { ...r, c };
  });
  return { ...j, rows };
}

/** Set one box of one day for one person (work or OT), filed under the holiday kind on a holiday. */
export function setCell(r: JobRow, d: string, box: "w" | "t", value: number, holiday: boolean): JobRow {
  const c = { ...(r.c ?? {}) };
  const day = { ...(c[d] ?? {}) };
  if (box === "w") { delete day.n; delete day.h; } else { delete day.o; delete day.ho; }
  if (value) day[box === "w" ? (holiday ? "h" : "n") : holiday ? "ho" : "o"] = value;
  if (Object.keys(day).length) c[d] = day; else delete c[d];
  return { ...r, c };
}

export interface JobRowTotal { rate: number; units: Record<JobKind, number>; amounts: Record<JobKind, number>; total: number; allUnits: number; daysWorked: number }
export interface JobTotal { rows: JobRowTotal[]; workdays: number; allUnits: number; daysWorked: number; units: Record<JobKind, number>; amounts: Record<JobKind, number>; labour: number; expenses: number; net: number; people: number }

/** Only days inside the date range count (figures outside it are kept but hidden, as the old app). */
export function jobTotals(j: JobSheet, cal: JobCalendar): JobTotal {
  const n = normalizeJob(j, cal);
  const days = jobDays(j);
  const zero = () => ({ n: 0, o: 0, h: 0, ho: 0 }) as Record<JobKind, number>;
  const rows = n.rows.map((r) => {
    const rate = num(r.rate);
    const units = zero();
    const amounts = zero();
    for (const k of JOB_KINDS) {
      units[k] = r2(days.reduce((a, d) => a + num(r.c?.[d]?.[k]), 0));
      amounts[k] = r2(units[k] * rate * multiplierOf(j, k));
    }
    // Days the person was on the job: any work or OT entered for that day.
    const daysWorked = days.filter((d) => JOB_KINDS.some((k) => num(r.c?.[d]?.[k]) > 0)).length;
    return { rate, units, amounts, total: r2(JOB_KINDS.reduce((a, k) => a + amounts[k], 0)), allUnits: r2(JOB_KINDS.reduce((a, k) => a + units[k], 0)), daysWorked };
  });
  const units = zero();
  const amounts = zero();
  for (const k of JOB_KINDS) {
    units[k] = r2(rows.reduce((a, x) => a + x.units[k], 0));
    amounts[k] = r2(rows.reduce((a, x) => a + x.amounts[k], 0));
  }
  const labour = r2(rows.reduce((a, x) => a + x.total, 0));
  const expenses = r2(j.expenses.reduce((a, x) => a + num(x.a), 0));
  const workdays = days.filter((d) => !isJobHoliday(j, cal, d)).length;
  return { rows, workdays, allUnits: r2(rows.reduce((a, x) => a + x.allUnits, 0)), daysWorked: rows.reduce((a, x) => a + x.daysWorked, 0), units, amounts, labour, expenses, net: r2(labour + expenses), people: j.rows.length };
}

/** Nickname of the employee whose name matches a row (titles like นาย/นางสาว ignored). */
export const plainName = (s: string) => String(s || "").replace(/^(นาย|นางสาว|นาง|น\.ส\.|Mr\.|Ms\.)\s*/, "").replace(/\s+/g, " ").trim();
