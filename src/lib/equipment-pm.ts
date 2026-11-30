import { todayDateOnly } from "@/lib/vehicle-reminders";

/**
 * Preventive maintenance (บำรุงรักษาตามรอบ) dates. All values are date-only (UTC midnight of the Thai calendar day).
 * Due "soon" from 7 days before; the alert stops once a PM work order is open for the item.
 */
export const PM_SOON_DAYS = 7;
/** The repair type of a scheduled maintenance work order (already one of the form's choices). */
export const PM_REPAIR_TYPE = "บำรุงรักษาตามแผน";

export type PmState = "overdue" | "soon" | "ok";

/** Same day N months later; the 31st falls back to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: Date, months: number) {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}

export function pmStatus(
  nextPmAt: Date | null,
  now = new Date(),
): { state: PmState; days: number; text: string } | null {
  if (!nextPmAt) return null;
  const days = Math.round(
    (nextPmAt.getTime() - todayDateOnly(now).getTime()) / 86_400_000,
  );
  const state: PmState =
    days < 0 ? "overdue" : days <= PM_SOON_DAYS ? "soon" : "ok";
  const text =
    days < 0
      ? `เลยกำหนด ${-days} วัน`
      : days === 0
        ? "ครบกำหนดวันนี้"
        : `อีก ${days} วัน`;
  return { state, days, text };
}

/** Next date after a PM finished on `doneAt` (an instant): that Thai day + the interval. */
export function nextPmAfter(doneAt: Date, everyMonths: number) {
  return addMonths(todayDateOnly(doneAt), everyMonths);
}
