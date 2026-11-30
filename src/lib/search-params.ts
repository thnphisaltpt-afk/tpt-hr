import { tzParts } from "./time";

export type SearchParams = Record<string, string | string[] | undefined>;

/** First value of a query param as a trimmed string, or undefined. */
export const param = (sp: SearchParams, key: string) => {
  const v = sp[key];
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s : undefined;
};

/** URLSearchParams for passing page filters on to shared helpers (paging, dateRange). */
export function toQuery(sp: SearchParams) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s) q.set(k, s);
  }
  return q;
}

/** Selected month/year from ?month=&year=, defaulting to the current month in company time. */
export function selectedMonth(sp: SearchParams) {
  const now = tzParts(new Date());
  const y = Number(param(sp, "year"));
  const m = Number(param(sp, "month"));
  const valid = Number.isInteger(y) && y >= 2000 && y <= 2100 && Number.isInteger(m) && m >= 1 && m <= 12;
  return valid ? { year: y, month: m } : { year: now.year, month: now.month };
}

/** Year options for month pickers: current year back five years. */
export const yearOptions = () => {
  const y = tzParts(new Date()).year;
  return Array.from({ length: 6 }, (_, i) => y - i);
};
