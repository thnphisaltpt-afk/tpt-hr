import { todayInput } from "./format";

const DAY = 86_400_000;

/**
 * Work days are DATE columns: Prisma hands them back as UTC midnight of the stored calendar day. These helpers keep
 * every work-day value in that form, with "today" taken from the company's timezone (Asia/Bangkok).
 */
export const dayOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
export const todayDate = (now = new Date()) => dayOf(todayInput(now));
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
