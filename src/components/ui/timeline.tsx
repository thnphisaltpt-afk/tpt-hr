import type { Tone } from "@/lib/status-labels";
import { fmtDateTime } from "@/lib/format";
import { Badge } from "./badge";

/** Compact status history for the side column of detail pages (newest first). */
export function StatusTimeline({
  items,
  map,
  name,
}: {
  items: { id: string; toStatus: string; createdAt: Date; actorId: string | null; note: string | null }[];
  map: Record<string, { label: string; tone: Tone }>;
  name: (id: string | null) => string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted">ยังไม่มีประวัติ</p>;
  return (
    <ol className="relative space-y-4 border-l-2 border-line pl-4">
      {[...items].reverse().map((h, i) => {
        const s = map[h.toStatus] ?? { label: h.toStatus, tone: "neutral" as Tone };
        return (
          <li key={h.id} className="relative">
            {/* The newest entry carries the accent; older ones stay quiet. */}
            <span
              className={i === 0 ? "absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-panel bg-brand ring-2 ring-brand/20" : "absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-panel bg-line-strong"}
              aria-hidden="true"
            />
            <Badge tone={s.tone}>{s.label}</Badge>
            <p className="mt-1 text-xs text-muted">
              {fmtDateTime(h.createdAt)} · {name(h.actorId)}
            </p>
            {h.note && <p className="mt-0.5 text-[13px] text-fg">{h.note}</p>}
          </li>
        );
      })}
    </ol>
  );
}
