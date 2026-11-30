/**
 * OT and leave rules, ported from the old HR app (index.html v78) so amounts match.
 * Pure functions: no database, no clock.
 */
import { hoursBetween, toMin } from "./attendance";

/** OT hours (old otH): lunch 12:00–13:00 taken out; an end before the start runs past midnight (no lunch). */
export function otHours(start: string, end: string) {
  const m = toMin(end) - toMin(start);
  return m <= 0 ? (m + 1440) / 60 : hoursBetween(start, end);
}

/**
 * Company OT table (notice of 6 Nov 2569), OT paid in แรง (day-wage units); short of the next step rounds down.
 *  Work day: from 17:00 to 20:00 = 0.5 · 22:00 = 1 · 24:00 = 1.5 · 02:00 = 2 · 04:00 = 2.5 · 08:00 = 3;
 *            a night shift 24:00–08:00 = 1.5.
 *  Day off (Sunday / public holiday): to 20:00 = 1 · 22:00 = 2 · 24:00 = 2 · after 24:00 hourly (wage/8) × 1.5,
 *            × 2 when the next day is a public holiday.
 */
const OT_WORKDAY: [number, number][] = [[3, 0.5], [5, 1], [7, 1.5], [9, 2], [11, 2.5], [15, 3]];
const OT_DAYOFF: [number, number][] = [[3, 1], [5, 2]];
const step = (table: [number, number][], h: number) => table.reduce((a, [x, v]) => (h >= x - 1e-9 ? v : a), 0);

export function otUnits(o: { start: string; end: string; isWorkday: boolean; nextIsPublicHoliday?: boolean; payDayEnd?: string }) {
  const s = toMin(o.start);
  let e = toMin(o.end);
  if (e <= s) e += 1440;
  const st = toMin(o.payDayEnd ?? "17:00");
  if (o.isWorkday) {
    if (s < 6 * 60) return e >= 8 * 60 ? 1.5 : 0; // night shift 24:00–08:00
    return step(OT_WORKDAY, (e - st) / 60);
  }
  const h = (e - st) / 60;
  const after = Math.max(0, h - 7);
  return step(OT_DAYOFF, Math.min(h, 7)) + (after > 0 ? (after / 8) * (o.nextIsPublicHoliday ? 2 : 1.5) : 0);
}

/** Day wage used for OT (old otDay): monthly salary / 30, or the daily wage. Hourly = day / 8 (old hr()). */
export const dayWage = (payType: "MONTHLY" | "DAILY", payRate: number) => (payType === "MONTHLY" ? payRate / 30 : payRate);

const round2 = (n: number) => Math.round(n * 100) / 100;

/** OT amount in baht (old otAmt). */
export function otAmount(o: {
  payMode: "UNITS" | "MULTIPLIER" | "FIXED";
  hours: number;
  multiplier?: number | null;
  ratePerHour?: number | null;
  fixedAmount?: number | null;
  units: number;
  payType: "MONTHLY" | "DAILY";
  payRate: number;
}) {
  if (o.payMode === "FIXED") return round2(o.fixedAmount ?? 0);
  const day = o.ratePerHour && o.ratePerHour > 0 ? o.ratePerHour * 8 : dayWage(o.payType, o.payRate);
  if (o.payMode === "UNITS") return round2(o.units * day);
  return round2(o.hours * (day / 8) * (o.multiplier ?? 0));
}

/**
 * Leave types and how many days a year are paid (old PC), from the Labour Protection Act B.E. 2541.
 * "วันพัก" (rest day) is not leave: not counted, not deducted (daily staff simply earn nothing that day).
 */
export const LEAVE_TYPES = [
  { type: "ลาป่วย", paidDays: 30, note: "ลาได้เท่าที่ป่วยจริง ได้ค่าจ้างไม่เกิน 30 วันทำงานต่อปี ลา 3 วันขึ้นไปขอใบรับรองแพทย์ได้" },
  { type: "ลากิจ", paidDays: 3, note: "ได้ค่าจ้างไม่น้อยกว่า 3 วันทำงานต่อปี" },
  { type: "ลาพักร้อน", paidDays: 6, note: "ทำงานครบ 1 ปี ไม่น้อยกว่า 6 วันทำงานต่อปี" },
  { type: "ลาคลอด", paidDays: 60, note: "รวมไม่เกิน 120 วัน นายจ้างจ่ายค่าจ้างไม่เกิน 60 วัน" },
  { type: "ลาทำหมัน", paidDays: Infinity, note: "ตามแพทย์กำหนด ได้รับค่าจ้าง" },
  { type: "ลารับราชการทหาร", paidDays: 60, note: "ได้ค่าจ้างไม่เกิน 60 วันต่อปี" },
  { type: "ลาไม่รับค่าจ้าง", paidDays: 0, note: "ไม่ได้รับค่าจ้าง" },
  { type: "ขาดงาน", paidDays: 0, note: "ขาด 3 วันทำงานติดต่อกันโดยไม่มีเหตุอันสมควร เข้า ม.119(5)" },
  { type: "วันพัก", paidDays: 0, note: "ไม่นับเป็นวันลา/ขาดงาน ไม่หักเงินเดือน (รายวันไม่ได้ค่าแรงวันนั้น)" },
] as const;
export const paidCap = (type: string) => LEAVE_TYPES.find((l) => l.type === type)?.paidDays ?? 0;

/**
 * Paid and unpaid leave days in one month (old leaveDays): each type's yearly paid allowance is used up in date order,
 * and days beyond it in that month are unpaid. "วันพัก" is left out.
 */
export function leaveSplit(leaves: { type: string; fromDate: string; days: number }[], month: string) {
  const used: Record<string, number> = {};
  let paid = 0;
  let unpaid = 0;
  for (const x of leaves.filter((l) => l.type !== "วันพัก" && l.fromDate.startsWith(month.slice(0, 4))).sort((a, b) => a.fromDate.localeCompare(b.fromDate))) {
    const cap = paidCap(x.type);
    const before = used[x.type] ?? 0;
    const p = Math.max(0, Math.min(x.days, cap - before));
    used[x.type] = before + x.days;
    if (x.fromDate.startsWith(month)) {
      paid += p;
      unpaid += x.days - p;
    }
  }
  return { paid, unpaid };
}
