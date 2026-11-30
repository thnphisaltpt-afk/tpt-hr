/**
 * Was a record keyed in after the fact? Compares the date the user gave (when it really happened) with the time the
 * row was saved. Pure, so list pages, detail pages and the "ลงข้อมูลย้อนหลัง" page all mark the same rows.
 */
const GRACE_MS = 30 * 60_000; // typing a form for a few minutes is not "backdating"

/** For date-and-time fields (requestedAt, reportedAt, receivedAt, departAt, filledAt …). */
export const backdatedAt = (at: Date | null | undefined, keyedAt: Date | null | undefined) =>
  !!at && !!keyedAt && at.getTime() < keyedAt.getTime() - GRACE_MS;

const bangkokDay = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** For date-only columns (@db.Date, stored as midnight UTC of that day): earlier calendar day than the day it was saved. */
export const backdatedDay = (day: Date | null | undefined, keyedAt: Date | null | undefined) =>
  !!day && !!keyedAt && day.toISOString().slice(0, 10) < bangkokDay(keyedAt);
