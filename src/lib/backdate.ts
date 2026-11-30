import { z } from "zod";
import type { Tx } from "@/lib/db";
import { invalid } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";

/**
 * Optional "when it really happened" date for documents entered after the fact (paper forms keyed in later).
 * Blank = now. Never in the future (a minute of clock skew is allowed).
 */
export const backdate = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z
    .union([z.string(), z.date()])
    .pipe(z.coerce.date({ errorMap: () => ({ message: "วันเวลาไม่ถูกต้อง" }) }))
    .refine((d) => d.getTime() <= Date.now() + 60_000, "ลงวันที่ในอนาคตไม่ได้")
    .optional(),
);

/** True when a chosen date is meaningfully in the past (used to note "ลงย้อนหลัง" in the activity log). */
export const isBackdated = (d: Date | undefined | null) => !!d && d.getTime() < Date.now() - 5 * 60_000;

/** Audit note for a backdated entry. */
export const backdateNote = (d: Date | undefined | null) => (isBackdated(d) ? `ลงย้อนหลังเป็นวันที่ ${fmtDateTime(d!)}` : undefined);

/** A later step (approve, issue, accept) cannot be dated before the document it belongs to. */
export function assertNotBefore(at: Date, earliest: Date, what: string) {
  if (at < earliest) throw invalid(`วันเวลาต้องไม่ก่อน${what} (${fmtDateTime(earliest)})`);
}

/**
 * Stock movements stay in date order: a backdated movement may not land before the latest movement already recorded
 * for that material, or the running balance in the history would no longer add up. Example: issues dated before an
 * approved stocktake are already reflected in that count.
 */
export async function assertAfterLastMovement(tx: Tx, materialIds: string[], at: Date) {
  if (!materialIds.length) return;
  const latest = await tx.stockTransaction.groupBy({ by: ["materialId"], _max: { occurredAt: true }, where: { materialId: { in: materialIds } } });
  const blocked = latest.filter((l) => l._max.occurredAt && l._max.occurredAt > at);
  if (!blocked.length) return;
  const mats = await tx.material.findMany({ where: { id: { in: blocked.map((b) => b.materialId) } }, select: { id: true, code: true, name: true } });
  const name = new Map(mats.map((m) => [m.id, `${m.code} ${m.name}`]));
  throw invalid(
    `ลงวันที่ก่อนการเคลื่อนไหวล่าสุดของวัสดุไม่ได้: ${blocked.map((b) => `${name.get(b.materialId)} (ล่าสุด ${fmtDateTime(b._max.occurredAt!)})`).join(", ")}`,
  );
}
