"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui/cn";
import { TimeInput } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch } from "@/lib/client-api";
import type { Cell } from "@/services/attendance";

type Row = { employee: { id: string; code: string; fullName: string; position: string | null; department: string | null }; cells: Cell[]; totals: { worked: number; late: number; leave: number; absent: number } };
type Day = { date: string; day: number; weekday: number; off: string | null };

const TONE: Record<Cell["tone"], string> = {
  ok: "bg-success/10 text-[rgb(var(--success-ink))]",
  late: "bg-warning/20 text-[rgb(var(--warning-ink))]",
  leave: "bg-info/10 text-info",
  absent: "bg-danger/10 text-danger",
  off: "bg-surface text-muted",
  none: "",
};
const WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const MENU: { mark: string; label: string; perm: "time" | "leave"; time?: boolean }[] = [
  { mark: "PRESENT", label: "✓ มาทำงาน", perm: "time" },
  { mark: "LATE", label: "ส มาสาย (ใส่เวลา)", perm: "time", time: true },
  { mark: "HALF", label: "½ ลาครึ่งวัน", perm: "time" },
  { mark: "SICK", label: "ป ลาป่วย", perm: "leave" },
  { mark: "PERSONAL", label: "ก ลากิจ", perm: "leave" },
  { mark: "VACATION", label: "พ ลาพักร้อน", perm: "leave" },
  { mark: "UNPAID", label: "ม ลาไม่รับค่าจ้าง", perm: "leave" },
  { mark: "ABSENT", label: "ข ขาดงาน", perm: "leave" },
  { mark: "CLEAR", label: "ล้างช่อง", perm: "time" },
];

/**
 * Month table: names pinned on the left (read first), one narrow column per day, totals at the right end.
 * HR clicks a cell to set it (present, late, leave…); it counts in pay straight away. Days off are shaded.
 */
export function AttendanceGrid({ rows, days, today, canTime, canLeave }: { rows: Row[]; days: Day[]; today: string; canTime: boolean; canLeave: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [menu, setMenu] = useState<{ row: Row; day: Day; cell: Cell; x: number; y: number } | null>(null);
  const [lateTime, setLateTime] = useState("08:30");
  const box = useRef<HTMLDivElement>(null);
  const editable = canTime || canLeave;

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  async function apply(mark: string, confirm = false) {
    if (!menu) return;
    const m = MENU.find((x) => x.mark === mark)!;
    try {
      await apiFetch("/api/attendance", { body: { employeeId: menu.row.employee.id, date: menu.day.date, mark, ...(m.time ? { time: lateTime } : {}), confirm } });
      toast({ title: `${menu.row.employee.fullName} · ${menu.day.day}: ${m.label.replace(/^\S+\s/, "")}`, tone: "success" });
      setMenu(null);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.code === "NEEDS_CONFIRM") {
        if (window.confirm(e.message)) return apply(mark, true);
        return;
      }
      toast({ title: "บันทึกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    }
  }

  return (
    <div className="card spot relative" ref={box}>
      <div className="scroll-thin overflow-x-auto">
        <table className="border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-line bg-surface">
              <th className="sticky left-0 z-10 min-w-[13rem] bg-surface px-3 py-2 text-left font-semibold text-muted">พนักงาน</th>
              {days.map((d) => (
                <th key={d.date} title={d.off ?? undefined} className={cn("w-8 min-w-8 px-0 py-1 text-center font-semibold", d.off ? "text-danger/80" : "text-muted", d.date === today && "bg-brand-soft text-brand-ink")}>
                  <span className="block text-[10px] font-normal">{WD[d.weekday]}</span>
                  {d.day}
                </th>
              ))}
              <th className="px-2 py-2 text-right font-semibold text-muted">มา</th>
              <th className="px-2 py-2 text-right font-semibold text-muted">สาย</th>
              <th className="px-2 py-2 text-right font-semibold text-muted">ลา</th>
              <th className="px-2 py-2 text-right font-semibold text-muted">ขาด</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employee.id} className="border-b border-line last:border-0">
                <th scope="row" className="sticky left-0 z-10 bg-panel px-3 py-1.5 text-left font-normal">
                  <Link href={`/employees/${r.employee.id}`} className="block truncate font-medium hover:text-brand">
                    {r.employee.fullName}
                  </Link>
                  <span className="font-mono text-[11px] text-muted">{r.employee.code}</span>
                </th>
                {r.cells.map((c, i) => {
                  const d = days[i];
                  const can = editable;
                  return (
                    <td key={d.date} className={cn("p-0.5 text-center", d.date === today && "bg-brand-soft/40")}>
                      <button
                        type="button"
                        disabled={!can}
                        title={`${d.date} · ${c.label}`}
                        aria-label={`${r.employee.fullName} วันที่ ${d.day}: ${c.label || "ว่าง"}`}
                        onClick={(e) => {
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const host = box.current!.getBoundingClientRect();
                          setLateTime(c.inTime ?? "08:30");
                          setMenu({ row: r, day: d, cell: c, x: rect.left - host.left, y: rect.bottom - host.top + 4 });
                        }}
                        className={cn("h-7 w-7 rounded-md text-[12px] font-bold", TONE[c.tone], can && "hover:ring-2 hover:ring-brand/50", !can && "cursor-default")}
                      >
                        {c.code}
                      </button>
                    </td>
                  );
                })}
                <td className="px-2 text-right font-mono tabular-nums">{r.totals.worked.toLocaleString("th-TH")}</td>
                <td className={cn("px-2 text-right font-mono tabular-nums", r.totals.late > 0 && "text-[rgb(var(--warning-ink))]")}>{r.totals.late}</td>
                <td className="px-2 text-right font-mono tabular-nums">{r.totals.leave.toLocaleString("th-TH")}</td>
                <td className={cn("px-2 text-right font-mono tabular-nums", r.totals.absent > 0 && "text-danger")}>{r.totals.absent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {menu && (
        <div role="menu" className="absolute z-30 w-56 rounded-xl border border-line bg-panel p-1.5 shadow-pop" style={{ left: Math.max(8, Math.min(menu.x - 90, (box.current?.clientWidth ?? 600) - 232)), top: menu.y }}>
          <p className="px-2.5 pb-1.5 pt-1 text-xs text-muted">
            {menu.row.employee.fullName} · {menu.day.date}
            {menu.cell.label && <span className="block">{menu.cell.label}</span>}
          </p>
          {MENU.filter((m) => (m.perm === "time" ? canTime : canLeave) || (m.mark === "CLEAR" && canLeave)).map((m) => (
            <div key={m.mark} className="flex items-center gap-1">
              <button role="menuitem" className="flex-1 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface-2" onClick={() => apply(m.mark)}>
                {m.label}
              </button>
              {m.time && <TimeInput aria-label="เวลาเข้างาน" className="h-7 w-[4.2rem] py-0 text-xs" value={lateTime} onChange={setLateTime} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
