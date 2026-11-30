/**
 * Payroll engine, ported function by function from the old HR app (index.html v78: calc, calcP, wsOf, leaveP, dayRg,
 * ssoOf, fundRate, the PND1 tax estimate and the hand-typed overrides "pov"), so that every figure matches the old
 * system to the satang. Pure: all data comes in through `PayInput`; nothing here reads the database or the clock.
 *
 * Pay periods: part 0 = the whole month, part 1 = 1st–15th, part 2 = 16th–end. Social security, tax, provident fund
 * and the diligence allowance are taken in part 2 (from the whole month's figures).
 */
import { dayHours, isNight, type SiteRules } from "./attendance";
import { paidCap } from "./ot";

export type Part = 0 | 1 | 2;

export interface PayEmployee {
  id: string;
  payType: "MONTHLY" | "DAILY";
  payRate: number;
  allowance: number;
  positionAllowance: number;
  diligence: number;
  noSocialSecurity: boolean;
}
export interface PayLog {
  date: string;
  kind: "IN" | "OUT";
  time: string;
  status: string;
  workUnits: number | null;
  reason: string | null;
  note: string | null;
}
export interface PayLeave {
  type: string;
  fromDate: string;
  days: number;
}
export interface PayAmount {
  date: string;
  amount: number;
}
/** Hand-typed figures for one person and period (old S.pov), keyed by the fields below. */
export type PayOverride = Partial<Record<(typeof OVERRIDE_FIELDS)[number], number>>;

export interface PayContext {
  /** "YYYY-MM-DD" in company time: days from today on have no hours yet. */
  today: string;
  weeklyOff: number[];
  holidays: Set<string>;
  payDayEnd: string;
  fund: { enabled: boolean; start: string; stepUp: string; rate1: number; rate2: number };
  /** Year used for the social security wage cap. The old app used the year of the current month. */
  ssoYear: number;
  /** Work rules of the site this person works at on a day. */
  siteOn: (date: string) => SiteRules;
}
export interface PayInput {
  employee: PayEmployee;
  logs: PayLog[];
  /** Approved leave of the whole year (the yearly paid allowance is used up in date order). */
  leaves: PayLeave[];
  /** Approved OT amounts. */
  ot: (PayAmount & { hours: number })[];
  /** Salary advances to deduct, and expense refunds to pay back. */
  advances: PayAmount[];
  refunds: PayAmount[];
  overrides: Record<string, PayOverride | undefined>;
  ctx: PayContext;
}

export const OVERRIDE_FIELDS = ["base", "otAmt", "allow", "dil", "sso", "tax", "fund", "advDed", "oth", "reimb"] as const;
export const OVERRIDE_LABEL: Record<(typeof OVERRIDE_FIELDS)[number], string> = {
  base: "ฐานเงินเดือน / ค่าแรง",
  otAmt: "ค่าล่วงเวลา (OT)",
  allow: "เบี้ยเลี้ยง (รวมค่าตำแหน่ง)",
  dil: "เบี้ยขยัน",
  sso: "ประกันสังคม",
  tax: "ภาษี ภ.ง.ด.1",
  fund: "กองทุนสงเคราะห์ลูกจ้าง",
  advDed: "หักเงินเบิกล่วงหน้า",
  oth: "หักอื่นๆ",
  reimb: "จ่ายคืนเงินเบิกค่าใช้จ่าย",
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const pad = (n: number) => String(n).padStart(2, "0");
/** [from, to] of a period (old pRange). */
export const periodRange = (m: string, part: Part): [string, string] =>
  part === 1 ? [`${m}-01`, `${m}-15`] : part === 2 ? [`${m}-16`, `${m}-${pad(lastDay(m))}`] : [`${m}-01`, `${m}-${pad(lastDay(m))}`];
export const periodKey = (m: string, part: Part) => `${m}|${part}`;
export const periodLabel = (m: string, part: Part) => {
  const [a, b] = periodRange(m, part);
  return part === 0 ? "ทั้งเดือน" : `งวด ${part} (${Number(a.slice(8))}–${Number(b.slice(8))})`;
};

const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const eachDay = (a: string, b: string, f: (d: string) => void) => {
  for (let t = Date.parse(`${a}T00:00:00Z`); t <= Date.parse(`${b}T00:00:00Z`); t += 86_400_000) f(new Date(t).toISOString().slice(0, 10));
};

/** Social security wage cap by year (old ssoCap). */
export const ssoCap = (y: number) => (y >= 2032 ? 23000 : y >= 2029 ? 20000 : y >= 2026 ? 17500 : 15000);
/** 5% of wages between 1,650 and the cap; nothing in a month without wages (old ssoOf). */
export const ssoOf = (g: number, year: number) => (g > 0 ? Math.round(0.05 * Math.min(Math.max(g, 1650), ssoCap(year))) : 0);
const TAX_BRACKETS: [number, number, number][] = [
  [0, 150e3, 0], [150e3, 300e3, 0.05], [300e3, 500e3, 0.1], [500e3, 750e3, 0.15], [750e3, 1e6, 0.2], [1e6, 2e6, 0.25], [2e6, 5e6, 0.3], [5e6, 1e13, 0.35],
];
/** Monthly PND1 withholding estimate (old calc): the month × 12, expenses 50% up to 100,000, allowance 60,000, SSO up to 9,000. */
export function monthlyTax(gross: number, sso: number) {
  const ann = gross * 12;
  const tx = Math.max(0, ann - Math.min(ann * 0.5, 1e5) - 6e4 - Math.min(sso * 12, 9e3));
  return round2(TAX_BRACKETS.reduce((a, b) => a + Math.max(0, Math.min(tx, b[1]) - b[0]) * b[2], 0) / 12);
}
/** Provident fund rate in percent for a month (old fundRate). */
export function fundRate(m: string, f: PayContext["fund"]) {
  if (!f.enabled) return 0;
  const d = `${m}-01`;
  return d < f.start ? 0 : d >= f.stepUp ? f.rate2 : f.rate1;
}

/** Engine bound to one person's data. */
function engine(input: PayInput) {
  const { employee: e, logs, ctx } = input;
  const isWorkday = (d: string) => !ctx.weeklyOff.includes(dow(d)) && !ctx.holidays.has(d);

  /** Hours of one day (old dayHrs). */
  const hoursOf = (d: string, inTime: string, outTime: string | undefined) => {
    const il = logs.find((l) => l.date === d && l.kind === "IN");
    return dayHours({ site: ctx.siteOn(d), payDayEnd: ctx.payDayEnd, inTime, outTime: outTime ?? null, isPast: d < ctx.today, reason: il?.reason, note: il?.note });
  };
  /** Work units of one day (old dayRg/rgOf): typed-in แรง win; a day off pays 3× (shown as x3 = 2 extra). */
  const unitsOf = (il: PayLog, h: number | null) => {
    if (il.workUnits != null) return isWorkday(il.date) ? { reg: il.workUnits, x3: 0 } : { reg: 0, x3: il.workUnits };
    if (h == null) return null;
    const u = Math.min(h, 8) / 8;
    return isWorkday(il.date) ? { reg: u, x3: 0 } : { reg: 0, x3: u * 2 };
  };
  /** Leave in [a, b] split into paid / unpaid against the yearly allowance (old leaveP). */
  const leaveIn = (a: string, b: string) => {
    const used: Record<string, number> = {};
    let u = 0, p = 0, abs = 0, sick = 0;
    for (const x of input.leaves.filter((l) => l.type !== "วันพัก" && l.fromDate.startsWith(a.slice(0, 4))).sort((x, y) => x.fromDate.localeCompare(y.fromDate))) {
      const cap = paidCap(x.type);
      const us = used[x.type] ?? 0;
      const pd = Math.max(0, Math.min(x.days, cap - us));
      used[x.type] = us + x.days;
      if (x.fromDate >= a && x.fromDate <= b) {
        p += pd;
        u += x.days - pd;
        if (x.type === "ขาดงาน") abs += x.days;
        if (x.type === "ลาป่วย") sick += x.days;
      }
    }
    return { u, p, abs, sick };
  };
  /** Work summary of a period (old wsOf). */
  const workIn = (m: string, part: Part) => {
    const [a, b] = periodRange(m, part);
    const L = logs.filter((l) => l.date >= a && l.date <= b);
    let hrs = 0, reg = 0, x3 = 0;
    for (const x of L.filter((l) => l.kind === "IN")) {
      const o = L.find((l) => l.kind === "OUT" && l.date === x.date);
      const h = hoursOf(x.date, x.time, o?.time);
      const u = unitsOf(x, h);
      if (h != null) hrs += h;
      if (u) {
        reg += u.reg;
        x3 += u.x3;
      }
    }
    const LP = leaveIn(a, b);
    return {
      days: new Set(L.filter((l) => l.kind === "IN").map((l) => l.date)).size,
      hrs: round2(hrs),
      reg,
      x3,
      late: L.filter((l) => l.kind === "IN" && l.status === "มาสาย").length,
      early: L.filter((l) => l.kind === "OUT" && l.status === "ออกก่อน").length,
      lp: LP.p,
      ul: LP.u,
      abs: LP.abs,
      sick: LP.sick,
    };
  };
  const workdaysIn = (a: string, b: string) => {
    let n = 0;
    eachDay(a, b, (d) => isWorkday(d) && n++);
    return n;
  };
  const daysOffIn = (a: string, b: string) => {
    let n = 0;
    eachDay(a, b, (d) => (ctx.holidays.has(d) || ctx.weeklyOff.includes(dow(d))) && n++);
    return n;
  };
  const sumIn = (rows: PayAmount[], a: string, b: string) => rows.filter((r) => r.date >= a && r.date <= b).reduce((n, r) => n + r.amount, 0);

  /** The whole month (old calc). */
  const month = (m: string) => {
    const [a, b] = periodRange(m, 0);
    const ins = logs.filter((l) => l.kind === "IN" && l.date >= a && l.date <= b);
    const late = ins.filter((l) => l.status === "มาสาย").length;
    const ots = input.ot.filter((o) => o.date >= a && o.date <= b);
    const otAmt = ots.reduce((n, o) => n + o.amount, 0);
    const otH = ots.reduce((n, o) => n + o.hours, 0);
    const LD = leaveIn(a, b);
    const RG = workIn(m, 0);
    const base = e.payType === "MONTHLY" ? Math.max(0, round2(e.payRate - (e.payRate / 30) * LD.u)) : round2(e.payRate * (RG.reg + RG.x3 + LD.p));
    const dil = e.payType === "MONTHLY" && late === 0 ? e.diligence : 0;
    const posA = e.positionAllowance;
    const allow = e.allowance + posA;
    const gross = base + otAmt + allow + dil;
    const sso = e.noSocialSecurity ? 0 : ssoOf(gross - otAmt, ctx.ssoYear);
    const tax = monthlyTax(gross, sso);
    const advDed = sumIn(input.advances, a, b);
    const reimb = sumIn(input.refunds, a, b);
    const fund = Math.round((gross - otAmt) * fundRate(m, ctx.fund)) / 100;
    return { days: RG.days, late, base, otAmt, otH, allow, posA, dil, gross, sso, tax, advDed, reimb, ul: LD.u, fund, wage: gross - otAmt, hrs: RG.hrs, net: gross - sso - tax - advDed - fund + reimb };
  };

  /** One period (old calcP), before overrides. */
  const period = (m: string, part: Part) => {
    const M = month(m);
    const [a, b] = periodRange(m, part);
    if (part === 0) return { ...M, part, oth: 0, cal: workdaysIn(a, b), hol: daysOffIn(a, b), ...workIn(m, 0) };
    const W = workIn(m, part);
    const LP = leaveIn(a, b);
    const ots = input.ot.filter((o) => o.date >= a && o.date <= b);
    const otAmt = ots.reduce((n, o) => n + o.amount, 0);
    const otH = ots.reduce((n, o) => n + o.hours, 0);
    const base = e.payType === "MONTHLY" ? Math.max(0, round2(e.payRate / 2 - (e.payRate / 30) * LP.u)) : round2(e.payRate * (W.reg + W.x3 + LP.p));
    const posA = round2(e.positionAllowance / 2);
    const allow = round2(e.allowance / 2) + posA;
    const dil = part === 2 ? M.dil : 0;
    const advDed = sumIn(input.advances, a, b);
    const reimb = sumIn(input.refunds, a, b);
    const sso = part === 2 ? M.sso : 0;
    const tax = part === 2 ? M.tax : 0;
    const fund = part === 2 ? M.fund : 0;
    const gross = base + otAmt + allow + dil;
    return { part, cal: workdaysIn(a, b), hol: daysOffIn(a, b), ...W, ul: LP.u, lp: LP.p, abs: LP.abs, base, otAmt, otH, allow, posA, dil, gross, sso, tax, fund, advDed, reimb, oth: 0, net: round2(gross - sso - tax - fund - advDed + reimb) };
  };
  return { period, isWorkday };
}

export type PeriodPay = ReturnType<ReturnType<typeof engine>["period"]> & {
  /** Fields HR typed over, and the figures the system worked out before that. */
  overridden: (typeof OVERRIDE_FIELDS)[number][];
  computed: ReturnType<ReturnType<typeof engine>["period"]> | null;
};

/** One person's pay for a period, with HR's hand-typed figures applied (old calcP wrapper + povTot). */
export function payFor(input: PayInput, m: string, part: Part): PeriodPay {
  const c = engine(input).period(m, part);
  const o = input.overrides[periodKey(m, part)];
  const keys = o ? (Object.keys(o) as (typeof OVERRIDE_FIELDS)[number][]).filter((k) => (OVERRIDE_FIELDS as readonly string[]).includes(k)) : [];
  if (!o || !keys.length) return { ...c, overridden: [], computed: null };
  const r = { ...c } as Record<string, number> & typeof c;
  for (const k of keys) (r as Record<string, number>)[k] = Number(o[k]) || 0;
  r.gross = round2((+r.base || 0) + (+r.otAmt || 0) + (+r.allow || 0) + (+r.dil || 0));
  r.net = round2(r.gross - (+r.sso || 0) - (+r.tax || 0) - (+r.fund || 0) - (+r.advDed || 0) - (+r.oth || 0) + (+r.reimb || 0));
  return { ...r, overridden: keys, computed: c };
}

export { isNight };
