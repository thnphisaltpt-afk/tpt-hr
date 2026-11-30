import { writeAudit } from "@/lib/audit";
import { assertCan, type Actor } from "@/lib/authz";
import { inTransaction } from "@/lib/db";
import { invalid } from "@/lib/errors";
import { fmtMonth } from "@/lib/format";
import { closedThrough } from "@/lib/period";
import { tzParts } from "@/lib/time";

const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0));

/** The month after the latest closed one (what "ปิดงวด" would close next), and whether it may be closed yet. */
export function nextToClose(closed: Date | null, now = new Date()) {
  const t = tzParts(now);
  // Default when nothing was ever closed: last month.
  const y = closed ? closed.getUTCFullYear() : t.month === 1 ? t.year - 1 : t.year;
  const m = closed ? closed.getUTCMonth() + 2 : t.month === 1 ? 12 : t.month - 1;
  const year = m > 12 ? y + 1 : y;
  const month = m > 12 ? 1 : m;
  // A month can be closed only once it has ended.
  const ended = year < t.year || (year === t.year && month < t.month);
  return { year, month, ended };
}

/** Close the next month (months are closed in order, never the current one). */
export async function closePeriod(actor: Actor) {
  assertCan(actor, "settings:manage", "ปิดงวด");
  return inTransaction(async (tx) => {
    const before = await closedThrough(tx);
    const n = nextToClose(before);
    if (!n.ended) throw invalid(`เดือน ${fmtMonth(n.year, n.month)} ยังไม่สิ้นเดือน ปิดงวดได้หลังสิ้นเดือน`);
    const to = lastDay(n.year, n.month);
    await tx.companySetting.update({ where: { id: 1 }, data: { closedThrough: to, updatedById: actor.id } });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "period",
      refDocNo: `ปิดงวด ${fmtMonth(n.year, n.month)}`,
      oldValue: { closedThrough: before },
      newValue: { closedThrough: to },
    });
    return { closedThrough: to };
  });
}

/** Re-open the latest closed month (e.g. a late bill that must go into it); it can be closed again afterwards. */
export async function reopenPeriod(actor: Actor) {
  assertCan(actor, "settings:manage", "เปิดงวดกลับ");
  return inTransaction(async (tx) => {
    const before = await closedThrough(tx);
    if (!before) throw invalid("ยังไม่มีเดือนที่ปิดงวด");
    const to = new Date(Date.UTC(before.getUTCFullYear(), before.getUTCMonth(), 0)); // last day of the month before
    await tx.companySetting.update({ where: { id: 1 }, data: { closedThrough: to, updatedById: actor.id } });
    await writeAudit(tx, actor, {
      action: "UPDATE",
      module: "period",
      refDocNo: `เปิดงวด ${fmtMonth(before.getUTCFullYear(), before.getUTCMonth() + 1)} กลับ`,
      oldValue: { closedThrough: before },
      newValue: { closedThrough: to },
    });
    return { closedThrough: to };
  });
}
