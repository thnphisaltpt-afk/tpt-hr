import { prisma, type Tx } from "@/lib/db";
import { conflict } from "@/lib/errors";
import { fmtMonth } from "@/lib/format";
import { tzParts } from "@/lib/time";

/**
 * Monthly period close (v1.35). Once a month's expenses have gone to accounting, the month is closed: nothing dated
 * in it (stock movements, goods receipts, fuel bills, job bills, repair costs) can be added, changed or removed, so
 * the figures already handed over never move. Checked inside each write's own transaction.
 */
export async function closedThrough(db: Tx | typeof prisma = prisma): Promise<Date | null> {
  const s = await db.companySetting.findUnique({ where: { id: 1 }, select: { closedThrough: true } });
  return s?.closedThrough ?? null;
}

/** The company-calendar day of an instant, as a DATE value (midnight UTC). */
export function companyDay(at: Date) {
  const { year, month, day } = tzParts(at);
  return new Date(Date.UTC(year, month - 1, day));
}

/** A date-only value (midnight UTC, e.g. paid_at) or an instant — both compared by the company-calendar day. */
export async function assertPeriodOpen(db: Tx | typeof prisma, at: Date | null | undefined, what = "รายการ") {
  if (!at) return;
  const closed = await closedThrough(db);
  if (!closed) return;
  const isDateOnly = at.getUTCHours() === 0 && at.getUTCMinutes() === 0 && at.getUTCSeconds() === 0 && at.getUTCMilliseconds() === 0;
  const day = isDateOnly ? at : companyDay(at);
  if (day <= closed) {
    throw conflict(
      "PERIOD_CLOSED",
      `ปิดงวดถึงเดือน ${fmtMonth(closed.getUTCFullYear(), closed.getUTCMonth() + 1)} แล้ว — เพิ่ม แก้ไข หรือลบ${what}ที่ลงวันที่ในเดือนที่ปิดไม่ได้ (ผู้ดูแลระบบเปิดงวดกลับได้ที่หน้าค่าใช้จ่ายประจำเดือน)`,
      { closedThrough: closed.toISOString().slice(0, 10) },
    );
  }
}
