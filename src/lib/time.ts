export const COMPANY_TZ = "Asia/Bangkok";

/** Calendar parts of an instant in the company timezone. */
export function tzParts(at: Date, timeZone = COMPANY_TZ) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/**
 * [start, end) instants of a calendar month in the company timezone.
 * Bangkok has no DST, so a fixed +07:00 offset is exact.
 */
export function monthRange(year: number, month: number): { start: Date; end: Date } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  return {
    start: new Date(`${year}-${pad(month)}-01T00:00:00+07:00`),
    end: new Date(`${next.y}-${pad(next.m)}-01T00:00:00+07:00`),
  };
}

const DAY = 86_400_000;
const BKK = 7 * 3_600_000; // Bangkok is UTC+7 all year

/**
 * A [start, end) instant range turned into bounds for a DATE column (no time of day, e.g. paid_at, order_date).
 * Prisma compares a DATE with the UTC date of the instant, so Bangkok midnight (17:00 UTC the day before) would pull in
 * the previous day and drop the last one; this uses the company-time calendar days instead.
 */
export function dateOnly(r: { gte: Date; lt: Date } | { start: Date; end: Date }): { gte: Date; lt: Date } {
  const a = "gte" in r ? r.gte : r.start;
  const b = "lt" in r ? r.lt : r.end;
  const floor = (t: number) => Math.floor((t + BKK) / DAY) * DAY; // UTC midnight of the company-time day
  const end = b.getTime() >= 8e15 ? b : new Date((b.getTime() + BKK) % DAY === 0 ? floor(b.getTime()) : floor(b.getTime()) + DAY);
  return { gte: new Date(floor(a.getTime())), lt: end };
}
