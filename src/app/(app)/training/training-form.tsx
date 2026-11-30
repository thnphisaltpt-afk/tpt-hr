"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { Option } from "@/lib/options";
import { COMMON_COURSES, TRAINING_KINDS } from "@/lib/training";
import type { TrainingRow } from "@/services/training";

type F = { course: string; kind: string; provider: string; date: string; toDate: string; hours: string; cost: string; certificateNo: string; expiryDate: string };
const blank: F = { course: "", kind: TRAINING_KINDS[0], provider: "", date: "", toDate: "", hours: "", cost: "", certificateNo: "", expiryDate: "" };
const bodyOf = (f: F) => ({ ...f, kind: f.kind || null, hours: f.hours === "" ? null : Number(f.hours), cost: f.cost === "" ? null : Number(f.cost) });

// Module level, so inputs keep focus while typing (a component made inside render would remount them).
function L({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <label className={`text-sm ${wide ? "sm:col-span-2" : ""}`}><span className="mb-1 block font-semibold">{label}</span>{children}</label>;
}

function Fields({ f, set }: { f: F; set: (p: Partial<F>) => void }) {
  return (
    <>
      <L label="ชื่อหลักสูตร" wide>
        <input className="input" list="courses" value={f.course} onChange={(e) => set({ course: e.target.value })} placeholder="พิมพ์หรือเลือกจากรายการ" required maxLength={200} />
        <datalist id="courses">{COMMON_COURSES.map((c) => <option key={c} value={c} />)}</datalist>
      </L>
      <L label="รูปแบบ"><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{TRAINING_KINDS.map((k) => <option key={k}>{k}</option>)}</select></L>
      <L label="ผู้จัด / สถาบัน / วิทยากร"><input className="input" value={f.provider} onChange={(e) => set({ provider: e.target.value })} maxLength={200} /></L>
      <L label="วันที่เริ่ม"><input type="date" className="input" value={f.date} onChange={(e) => set({ date: e.target.value })} required /></L>
      <L label="ถึงวันที่"><input type="date" className="input" value={f.toDate} onChange={(e) => set({ toDate: e.target.value })} /></L>
      <L label="จำนวนชั่วโมง"><input className="input" inputMode="decimal" value={f.hours} onChange={(e) => set({ hours: e.target.value })} /></L>
      <L label="ค่าใช้จ่ายต่อคน (บาท)"><input className="input" inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value })} /></L>
      <L label="เลขที่ใบเซอร์"><input className="input" value={f.certificateNo} onChange={(e) => set({ certificateNo: e.target.value })} placeholder="ถ้ามี" maxLength={80} /></L>
      <L label="ใบเซอร์หมดอายุ"><input type="date" className="input" value={f.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} /><span className="mt-1 block text-[11.5px] text-muted">เว้นว่างถ้าไม่มีวันหมดอายุ</span></L>
    </>
  );
}

/** Record one course for several people at once (old addTrn). */
export function TrainingForm({ employees }: { employees: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<F>(blank);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = useMemo(() => employees.filter((e) => !q || e.label.toLowerCase().includes(q.toLowerCase())), [employees, q]);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try {
        const r = await apiFetch<{ ids: string[] }>("/api/training", { body: { employeeIds: [...picked], ...bodyOf(f) }, idempotencyKey: newKey() });
        toast({ title: `บันทึกแล้ว ${r.ids.length} คน`, message: "แนบสำเนาใบเซอร์ได้ที่ปุ่ม 📎 ของแต่ละรายการ", tone: "success" });
        setF(blank); setPicked(new Set());
        router.refresh();
      } catch (err) {
        toast({ title: "บันทึกไม่สำเร็จ", message: err instanceof ApiError ? err.message : undefined, tone: "error" });
      } finally { setBusy(false); }
    }}>
      <div className="text-sm sm:col-span-2">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-semibold">ผู้เข้าอบรม <span className="font-normal text-muted">(เลือก {picked.size} คน)</span></span>
          <button type="button" className="text-[12.5px] text-brand hover:underline" onClick={() => setPicked(picked.size === shown.length ? new Set() : new Set(shown.map((e) => e.value)))}>
            {picked.size === shown.length && shown.length ? "ยกเลิกทั้งหมด" : "เลือกทั้งหมด"}
          </button>
        </div>
        <input className="input mb-1.5 h-8" placeholder="ค้นหาชื่อ / รหัส" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-44 overflow-y-auto rounded-lg border border-line p-1.5">
          {shown.map((e) => (
            <label key={e.value} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-surface-2">
              <input type="checkbox" checked={picked.has(e.value)} onChange={() => toggle(e.value)} /> {e.label}
            </label>
          ))}
        </div>
      </div>
      <Fields f={f} set={(p) => setF((x) => ({ ...x, ...p }))} />
      <Button type="submit" loading={busy} disabled={!picked.size || !f.course.trim() || !f.date} className="sm:col-span-2">
        <Icon name="award" size={15} /> บันทึกการอบรม{picked.size > 1 ? ` (${picked.size} คน)` : ""}
      </Button>
    </form>
  );
}

/** Edit · attach certificate copy · delete, for one record. */
export function TrainingRowActions({ row }: { row: TrainingRow }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<F>({ course: row.course, kind: row.kind ?? "", provider: row.provider ?? "", date: row.date, toDate: row.toDate ?? "", hours: row.hours?.toString() ?? "", cost: row.cost?.toString() ?? "", certificateNo: row.certificateNo ?? "", expiryDate: row.expiryDate ?? "" });
  const fail = (e: unknown, t: string) => toast({ title: t, message: e instanceof ApiError ? e.message : undefined, tone: "error" });
  const btn = "rounded p-1.5 text-muted hover:bg-surface-2 hover:text-fg";
  return (
    <span className="inline-flex items-center gap-0.5">
      <label className={`${btn} cursor-pointer`} title="แนบสำเนาใบเซอร์" aria-label={`แนบสำเนาใบเซอร์ ${row.course} ${row.employeeName}`}>
        <Icon name="upload" size={15} />
        <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const fd = new FormData();
          fd.set("file", file); fd.set("module", "training"); fd.set("refId", row.id); fd.set("kind", "certificate");
          const r = await fetch("/api/attachments", { method: "POST", body: fd, headers: { "idempotency-key": newKey() } });
          if (r.ok) { toast({ title: "แนบสำเนาใบเซอร์แล้ว", tone: "success" }); router.refresh(); } else toast({ title: "แนบไฟล์ไม่สำเร็จ", tone: "error" });
        }} />
      </label>
      <button className={btn} title="แก้ไข" aria-label={`แก้ไข ${row.course}`} onClick={() => setOpen(true)}><Icon name="edit" size={15} /></button>
      <button className="rounded p-1.5 text-muted hover:bg-danger/10 hover:text-danger" title="ลบ" aria-label={`ลบ ${row.course}`} onClick={async () => {
        if (!window.confirm(`ลบการอบรม "${row.course}" ของ ${row.employeeName}?`)) return;
        try { await apiFetch(`/api/training/${row.id}`, { method: "DELETE" }); router.refresh(); } catch (e) { fail(e, "ลบไม่สำเร็จ"); }
      }}><Icon name="trash" size={15} /></button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-fg/40 p-4 text-left" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <form className="grid max-h-[90vh] w-full max-w-xl gap-3 overflow-y-auto rounded-xl bg-panel p-5 shadow-lg sm:grid-cols-2" onSubmit={async (e) => {
            e.preventDefault();
            try { await apiFetch(`/api/training/${row.id}`, { method: "PUT", body: bodyOf(f) }); toast({ title: "บันทึกแล้ว", tone: "success" }); setOpen(false); router.refresh(); } catch (err) { fail(err, "บันทึกไม่สำเร็จ"); }
          }}>
            <h2 className="font-semibold sm:col-span-2">แก้ไขการอบรม · {row.employeeName}</h2>
            <Fields f={f} set={(p) => setF((x) => ({ ...x, ...p }))} />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>ยกเลิก</Button>
              <Button type="submit"><Icon name="check" size={15} /> บันทึก</Button>
            </div>
          </form>
        </div>
      )}
    </span>
  );
}
