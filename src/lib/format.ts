import type { Prisma } from "@prisma/client";
import { COMPANY_TZ, tzParts } from "./time";

type Num = Prisma.Decimal | number | string | null | undefined;

// Thai Buddhist calendar (30 พ.ย. 2569), as the company's HR documents have always shown dates; 24-hour times.
const LOCALE = "th-TH";

const toNumber = (v: Num) => (v == null ? null : Number(v.toString()));

export function fmtNumber(v: Num, maxFraction = 3): string {
  const n = toNumber(v);
  return n == null ? "-" : n.toLocaleString(LOCALE, { maximumFractionDigits: maxFraction });
}

export function fmtMoney(v: Num): string {
  const n = toNumber(v);
  return n == null ? "-" : n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "-";
  return new Date(d).toLocaleDateString(LOCALE, { timeZone: COMPANY_TZ, day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return "-";
  return new Date(d).toLocaleString(LOCALE, {
    timeZone: COMPANY_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/** yyyy-mm-dd for <input type="date">. DATE columns come back as UTC midnight, so the UTC date is the stored date. */
export const dateInput = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Today's date in company time as yyyy-mm-dd. */
export function todayInput(now = new Date()) {
  const { year, month, day } = tzParts(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** yyyy-mm-ddThh:mm in company time, for <input type="datetime-local">. */
export function dateTimeInput(d: Date) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: COMPANY_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

/** Calendar date (DATE column) for display — no timezone shift. */
export function fmtDay(d: Date | string | null | undefined): string {
  if (!d) return "-";
  return new Date(d).toLocaleDateString(LOCALE, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}

export const THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** "พฤศจิกายน 2569" from a Gregorian year and month. */
export const fmtMonth = (year: number, month: number) => `${THAI_MONTHS[month - 1]} ${year + 543}`;
