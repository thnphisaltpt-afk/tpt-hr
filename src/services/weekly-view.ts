import type { Actor } from "@/lib/authz";
import { can } from "@/lib/authz";
import { shiftWeek, weekOf } from "@/lib/week";
import { openItems, weekDetail, weekFigures } from "./weekly";

/** Everything the weekly summary screen, print page and CSV need for one week (?week=YYYY-MM-DD, any day of it). */
export async function loadWeekly(actor: Actor, week?: string | null) {
  const w = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekOf(week) : weekOf(new Date());
  const prev = shiftWeek(w, -1);
  const [cur, before, detail, open] = await Promise.all([weekFigures(w), weekFigures(prev), weekDetail(w, actor), openItems()]);
  const current = weekOf(new Date());
  return { w, prev, cur, before, detail, open, isCurrent: w.key === current.key, isFuture: w.start > current.start, money: can(actor, "expense:read"), jobs: can(actor, "requisition:read_all") };
}

/** Change against last week; `goodWhenUp` sets the colour (more spending is not good, more repairs closed is). */
export function delta(now: number, before: number, goodWhenUp: boolean) {
  const diff = now - before;
  const pct = before ? (diff / before) * 100 : null;
  const tone = diff === 0 ? "neutral" : (diff > 0) === goodWhenUp ? "good" : "bad";
  return { diff, pct, tone } as const;
}
