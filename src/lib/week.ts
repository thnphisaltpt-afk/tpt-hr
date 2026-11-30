import { tzParts } from "./time";

/**
 * A week runs Monday 00:00 to the next Monday 00:00 in company time (Bangkok, UTC+7, no DST).
 * `key` is the Monday as YYYY-MM-DD; `no` is the ISO-8601 week number of the year it belongs to.
 */
export interface Week {
  key: string;
  start: Date;
  end: Date;
  year: number;
  no: number;
  days: { key: string; date: Date }[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const bkk = (key: string) => new Date(`${key}T00:00:00+07:00`);

/** The week containing `at` (an instant), or the Monday given as YYYY-MM-DD (any day of that week works too). */
export function weekOf(at: Date | string = new Date()): Week {
  const p = typeof at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(at) ? { year: +at.slice(0, 4), month: +at.slice(5, 7), day: +at.slice(8, 10) } : tzParts(typeof at === "string" ? new Date() : at);
  const day = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const monday = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000);
  const key = ymd(monday);
  // ISO week: the week belongs to the year of its Thursday.
  const thursday = new Date(monday.getTime() + 3 * 86_400_000);
  const jan4 = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  const firstMonday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86_400_000);
  const no = Math.round((monday.getTime() - firstMonday.getTime()) / (7 * 86_400_000)) + 1;
  const days = Array.from({ length: 7 }, (_, i) => {
    const k = ymd(new Date(monday.getTime() + i * 86_400_000));
    return { key: k, date: bkk(k) };
  });
  return { key, start: bkk(key), end: bkk(ymd(new Date(monday.getTime() + 7 * 86_400_000))), year: thursday.getUTCFullYear(), no, days };
}

export const shiftWeek = (w: Week, by: number) => weekOf(ymd(new Date(Date.UTC(+w.key.slice(0, 4), +w.key.slice(5, 7) - 1, +w.key.slice(8, 10) + by * 7))));

/** The company-time day key (YYYY-MM-DD) of an instant. */
export const dayKey = (at: Date) => {
  const p = tzParts(at);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
export const WEEKDAY = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];

/** "3–9 พ.ย. 2026", or "27 ต.ค.–2 พ.ย. 2026" across months. */
export function weekLabel(w: Week) {
  const a = w.days[0].key, b = w.days[6].key;
  const [ay, am, ad] = [+a.slice(0, 4), +a.slice(5, 7), +a.slice(8, 10)];
  const [by, bm, bd] = [+b.slice(0, 4), +b.slice(5, 7), +b.slice(8, 10)];
  if (ay !== by) return `${ad} ${MONTH[am - 1]} ${ay}–${bd} ${MONTH[bm - 1]} ${by}`;
  return am === bm ? `${ad}–${bd} ${MONTH[bm - 1]} ${by}` : `${ad} ${MONTH[am - 1]}–${bd} ${MONTH[bm - 1]} ${by}`;
}

export const dayLabel = (key: string, i: number) => `${WEEKDAY[i]} ${+key.slice(8, 10)} ${MONTH[+key.slice(5, 7) - 1]}`;
