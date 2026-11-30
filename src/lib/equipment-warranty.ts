import { todayDateOnly } from "@/lib/vehicle-reminders";

/** Warn this many days before an equipment warranty runs out (v1.35), so a fault can still be claimed. */
export const WARRANTY_SOON_DAYS = 30;

/** Days left on a warranty (DATE column, midnight UTC); negative = already expired. */
export function warrantyDaysLeft(until: Date | null, now = new Date()) {
  if (!until) return null;
  return Math.round((until.getTime() - todayDateOnly(now).getTime()) / 86_400_000);
}

/** The window "expires within WARRANTY_SOON_DAYS days, not yet expired" as a Prisma date filter. */
export function warrantySoonRange(now = new Date()) {
  const today = todayDateOnly(now);
  return { gte: today, lt: new Date(today.getTime() + (WARRANTY_SOON_DAYS + 1) * 86_400_000) };
}

export const warrantyText = (days: number) => (days === 0 ? "หมดประกันวันนี้" : `หมดประกันอีก ${days} วัน`);
