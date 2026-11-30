"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/ui/icon";
import { TimeInput } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { DayRow } from "@/services/time";

const METHOD: Record<string, string> = { GPS: "GPS", QR: "QR", QR_SET_TIME: "QR", TABLE: "ตาราง", BULK: "หลายคน", MANUAL: "คีย์เอง" };
const tone = (s: string) => (s === "ปกติ" ? "success" : s === "มาสาย" || s === "ออกก่อน" ? "warning" : "info");

/**
 * Everyone's day in one table, code and name at the left edge. HR ticks people who are in but not out yet and clocks
 * them out together (old v67.3); edit and delete sit at the end of each row.
 */
export function DayTable({ rows, workDate, writer, show }: { rows: DayRow[]; workDate: string; writer: boolean; show: string }) {
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [outTime, setOutTime] = useState("17:00");
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<{ id: string; label: string } | null>(null);
  const [edit, setEdit] = useState<{ id: string; time: string } | null>(null);

  const shown = useMemo(
    () => rows.filter((r) => (show === "absent" ? !r.in && !r.leave : show === "in" ? !!r.in : show === "leave" ? !!r.leave && !r.in : show === "late" ? r.in?.status === "มาสาย" : true)),
    [rows, show],
  );
  const outable = shown.filter((r) => r.in && !r.out);
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));

  async function bulkOut() {
    setBusy(true);
    try {
      const r = await apiFetch<{ done: unknown[]; skipped: { reason: string }[] }>("/api/time/bulk-out", { body: { employeeIds: [...picked], workDate, time: outTime }, idempotencyKey: newKey() });
      toast({ title: `ลงเวลาออก ${r.done.length} คนแล้ว`, message: r.skipped.length ? `ข้าม ${r.skipped.length} คน: ${r.skipped[0].reason}` : undefined, tone: r.skipped.length ? "info" : "success" });
      setPicked(new Set());
      router.refresh();
    } catch (e) {
      toast({ title: "ลงเวลาออกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  async function saveEdit() {
    if (!edit) return;
    try {
      await apiFetch(`/api/time/${edit.id}`, { method: "PUT", body: { time: edit.time } });
      toast({ title: "แก้เวลาแล้ว", tone: "success" });
      setEdit(null);
      router.refresh();
    } catch (e) {
      toast({ title: "แก้ไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    }
  }

  const timeCell = (log: { id: string; time: string; method: string } | null) =>
    !log ? (
      <span className="text-muted">-</span>
    ) : edit?.id === log.id ? (
      <span className="inline-flex items-center gap-1">
        <TimeInput className="h-8 w-[4.5rem] py-0" value={edit.time} onChange={(v) => setEdit({ ...edit, time: v })} aria-label="เวลาใหม่" />
        <Button size="sm" className="h-8" onClick={saveEdit}>
          บันทึก
        </Button>
        <Button size="sm" variant="ghost" className="h-8" onClick={() => setEdit(null)}>
          ยกเลิก
        </Button>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono font-semibold tabular-nums">{log.time}</span>
        <span className="text-[11px] text-muted">{METHOD[log.method]}</span>
        {writer && (
          <button className="rounded p-0.5 text-muted hover:bg-surface-2 hover:text-brand" title="แก้เวลา" aria-label="แก้เวลา" onClick={() => setEdit({ id: log.id, time: log.time })}>
            <Icon name="edit" size={13} />
          </button>
        )}
      </span>
    );

  return (
    <div className="card spot overflow-hidden">
      {writer && outable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2.5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={outable.every((r) => picked.has(r.employee.id))} onChange={(e) => setPicked(e.target.checked ? new Set(outable.map((r) => r.employee.id)) : new Set())} />
            เลือกคนที่ยังไม่ลงเวลาออก ({outable.length})
          </label>
          <span className="ml-auto flex items-center gap-2">
            เวลาออก
            <TimeInput className="h-8 w-[4.5rem] py-0" value={outTime} onChange={setOutTime} aria-label="เวลาออก" />
            <Button size="sm" disabled={!picked.size || busy} onClick={bulkOut}>
              ลงเวลาออก {picked.size || ""} คน
            </Button>
          </span>
        </div>
      )}
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-surface text-left text-[12.5px] font-semibold text-muted">
              {writer && <th className="w-8 px-3 py-2.5" />}
              <th className="px-3 py-2.5">พนักงาน</th>
              <th className="px-3 py-2.5">เข้างาน</th>
              <th className="px-3 py-2.5">ออกงาน</th>
              <th className="px-3 py-2.5">สถานะ</th>
              <th className="px-3 py-2.5 text-right">ชม.</th>
              <th className="hidden px-3 py-2.5 lg:table-cell">สถานที่</th>
              {writer && <th className="px-3 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.employee.id} className="border-b border-line last:border-0 hover:bg-surface-2/50">
                {writer && <td className="px-3 py-2">{r.in && !r.out && <input type="checkbox" aria-label={`เลือก ${r.employee.fullName}`} checked={picked.has(r.employee.id)} onChange={() => toggle(r.employee.id)} />}</td>}
                <td className="whitespace-nowrap px-3 py-2">
                  <Link href={`/employees/${r.employee.id}`} className="font-medium hover:text-brand">
                    {r.employee.fullName}
                  </Link>
                  <span className="block font-mono text-[11.5px] text-muted">{r.employee.code}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">{timeCell(r.in)}</td>
                <td className="whitespace-nowrap px-3 py-2">{timeCell(r.out)}</td>
                <td className="px-3 py-2">
                  {r.in ? <Badge tone={tone(r.in.status)}>{r.in.status}</Badge> : r.leave ? <Badge tone="info">{r.leave}</Badge> : <Badge tone="neutral">ยังไม่ลงเวลา</Badge>}
                  {r.out && r.out.status !== "ปกติ" && (
                    <Badge tone={tone(r.out.status)} className="ml-1">
                      {r.out.status}
                    </Badge>
                  )}
                  {r.in?.reason && <span className="mt-0.5 block text-[11.5px] text-muted">{r.in.reason}</span>}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">
                  {r.in?.workUnits ? <span title="แรงที่คีย์ไว้">{r.in.workUnits} แรง ✍</span> : r.hours == null ? "-" : r.hours.toLocaleString("th-TH", { maximumFractionDigits: 2 })}
                </td>
                <td className="hidden max-w-[14rem] truncate px-3 py-2 text-muted lg:table-cell">{r.in?.siteName ?? r.site ?? "-"}</td>
                {writer && (
                  <td className="px-3 py-2 text-right">
                    {r.in && (
                      <button className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger" title="ลบเวลาวันนี้ของคนนี้" aria-label="ลบ" onClick={() => setDel({ id: r.in!.id, label: `${r.employee.fullName} (เข้า ${r.in!.time}${r.out ? ` / ออก ${r.out.time}` : ""})` })}>
                        <Icon name="trash" size={15} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">ไม่มีรายการ</p>}
      </div>
      <ConfirmDialog
        open={!!del}
        title="ลบเวลาทำงาน?"
        description={`ลบเวลาเข้าและออกของ ${del?.label ?? ""} ในวันนี้ — บันทึกไว้ในประวัติการดำเนินการ`}
        confirmLabel="ลบ"
        danger
        onCancel={() => setDel(null)}
        onConfirm={async () => {
          if (!del) return;
          try {
            await apiFetch(`/api/time/${del.id}`, { method: "DELETE" });
            toast({ title: "ลบแล้ว", tone: "success" });
            router.refresh();
          } catch (e) {
            toast({ title: "ลบไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
          } finally {
            setDel(null);
          }
        }}
      />
    </div>
  );
}
