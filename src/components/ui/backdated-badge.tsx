import { fmtDateTime } from "@/lib/format";
import { cn } from "./cn";

/** Yellow "ย้อนหลัง" mark for a record entered after the fact; the tooltip says when it happened and when it was keyed in. */
export function BackdatedBadge({ at, keyedAt, show = true, className }: { at?: Date | null; keyedAt?: Date | null; show?: boolean; className?: string }) {
  if (!show) return null;
  const title = at && keyedAt ? `ลงย้อนหลัง · เกิดขึ้นจริง ${fmtDateTime(at)} · บันทึกเข้าระบบ ${fmtDateTime(keyedAt)}` : "ลงข้อมูลย้อนหลัง";
  return (
    <span title={title} className={cn("badge-backdate inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] align-middle text-[11.5px] font-bold leading-none ring-1 ring-inset", className)}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5M12 7v5l3 2" />
      </svg>
      ย้อนหลัง
    </span>
  );
}
