/**
 * Straight-line vehicle depreciation. Pure arithmetic, rounded to satang:
 * the first and last months count by days used, and a month's charge is the difference between two
 * accumulated figures, so rounding never drifts and the total always lands exactly on (cost - salvage).
 * Management figures only; the accounts and tax books stay with the accounting team.
 */
export interface DepInput {
  cost: number;
  salvage: number;
  years: number;
  /** SQL DATE values (midnight UTC). */
  start: Date;
  disposedAt?: Date | null;
}

export type DepStatus = "INCOMPLETE" | "NOT_STARTED" | "ACTIVE" | "FULLY_DEPRECIATED" | "DISPOSED";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

export const endOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0));
export const totalMonths = (d: Pick<DepInput, "years">) => d.years * 12;
export const monthlyCharge = (d: DepInput) => round2((d.cost - d.salvage) / totalMonths(d));

/** Last day of the plan: N months after the start, minus one day. */
export function planEnd(d: Pick<DepInput, "start" | "years">): Date {
  return new Date(Date.UTC(d.start.getUTCFullYear(), d.start.getUTCMonth() + d.years * 12, d.start.getUTCDate() - 1));
}

/** Months of life used up to and including `through`, capped at the plan; stops at the disposal date. */
export function elapsedMonths(d: DepInput, through: Date): number {
  const end = d.disposedAt && d.disposedAt < through ? d.disposedAt : through;
  if (end < d.start) return 0;
  const y1 = d.start.getUTCFullYear(), m1 = d.start.getUTCMonth(), d1 = d.start.getUTCDate();
  const y2 = end.getUTCFullYear(), m2 = end.getUTCMonth(), d2 = end.getUTCDate();
  const span = (y2 - y1) * 12 + (m2 - m1);
  const elapsed = span === 0 ? (d2 - d1 + 1) / daysIn(y1, m1) : (daysIn(y1, m1) - d1 + 1) / daysIn(y1, m1) + (span - 1) + d2 / daysIn(y2, m2);
  return Math.min(elapsed, totalMonths(d));
}

export function accumulated(d: DepInput, through: Date): number {
  return round2(((d.cost - d.salvage) * elapsedMonths(d, through)) / totalMonths(d));
}

export const bookValue = (d: DepInput, through: Date) => round2(d.cost - accumulated(d, through));

/** The charge that falls in one calendar month. */
export function chargeInMonth(d: DepInput, year: number, month: number): number {
  return round2(accumulated(d, endOfMonth(year, month)) - accumulated(d, endOfMonth(year, month - 1)));
}

export function depStatus(d: DepInput | null, asOf: Date): DepStatus {
  if (!d) return "INCOMPLETE";
  if (d.disposedAt && d.disposedAt <= asOf) return "DISPOSED";
  if (d.start > asOf) return "NOT_STARTED";
  return elapsedMonths(d, asOf) >= totalMonths(d) ? "FULLY_DEPRECIATED" : "ACTIVE";
}

export interface ScheduleYear {
  year: number;
  opening: number;
  charge: number;
  accumulated: number;
  closing: number;
}

/** Year-by-year table from the first year to the plan end or disposal. */
export function schedule(d: DepInput): ScheduleYear[] {
  const last = (d.disposedAt && d.disposedAt < planEnd(d) ? d.disposedAt : planEnd(d)).getUTCFullYear();
  const rows: ScheduleYear[] = [];
  for (let year = d.start.getUTCFullYear(); year <= last; year++) {
    const before = accumulated(d, endOfMonth(year, 0));
    const after = accumulated(d, endOfMonth(year, 12));
    rows.push({ year, opening: round2(d.cost - before), charge: round2(after - before), accumulated: after, closing: round2(d.cost - after) });
  }
  return rows;
}
