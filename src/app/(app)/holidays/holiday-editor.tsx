"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch } from "@/lib/client-api";

const WEEK = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

/** HR's controls: weekly days off, add a holiday, load the 2569 calendar, remove a day. */
export function WeeklyOff({ days }: { days: number[] }) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState(days);
  const save = async (next: number[]) => {
    setV(next);
    try {
      await apiFetch("/api/holidays/weekly-off", { method: "PUT", body: { days: next } });
      toast({ title: "บันทึกวันหยุดประจำสัปดาห์แล้ว", tone: "success" });
      router.refresh();
    } catch (e) {
      setV(days);
      toast({ title: "บันทึกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    }
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {WEEK.map((w, i) => (
        <label key={w} className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-sm ring-1 ring-inset ${v.includes(i) ? "bg-danger/10 text-danger ring-danger/30" : "bg-panel ring-line"}`}>
          <input type="checkbox" className="sr-only" checked={v.includes(i)} onChange={(e) => save(e.target.checked ? [...v, i] : v.filter((x) => x !== i))} />
          {w}
        </label>
      ))}
    </div>
  );
}

export function AddHoliday() {
  const router = useRouter();
  const toast = useToast();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast({ title: ok, tone: "success" });
      setDate("");
      setName("");
      router.refresh();
    } catch (e) {
      toast({ title: "ไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
        <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label="วันที่" />
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อวันหยุด เช่น วันหยุดชดเชย" aria-label="ชื่อวันหยุด" maxLength={120} />
        <Button disabled={busy || !date || !name.trim()} onClick={() => run(() => apiFetch("/api/holidays", { body: { date, name } }), "เพิ่มวันหยุดแล้ว")}>
          <Icon name="plus" size={15} /> เพิ่ม
        </Button>
      </div>
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(() => apiFetch("/api/holidays/preset", { body: {} }), "เพิ่มวันหยุดตามปฏิทิน 2569 แล้ว")}>
        เพิ่มวันหยุดราชการ 2569 ทั้งปี
      </Button>
    </div>
  );
}

export function RemoveHoliday({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <button
      className="rounded p-1 text-muted hover:bg-danger/10 hover:text-danger"
      aria-label={`ลบ ${label}`}
      title="ลบวันหยุดนี้"
      onClick={async () => {
        if (!window.confirm(`ลบวันหยุด "${label}"?`)) return;
        try {
          await apiFetch(`/api/holidays/${id}`, { method: "DELETE" });
          toast({ title: "ลบแล้ว", tone: "success" });
          router.refresh();
        } catch (e) {
          toast({ title: "ลบไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" });
        }
      }}
    >
      <Icon name="trash" size={15} />
    </button>
  );
}
