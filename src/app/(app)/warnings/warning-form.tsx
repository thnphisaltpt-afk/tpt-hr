"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { Option } from "@/lib/options";
import { WARNING_LEVELS, WARNING_TYPES, suspension } from "@/lib/warning";
import type { WarningSuggestion } from "@/services/warning";

const PREFILL = "warning:prefill";

/** Suggestions from lateness / absences: fill the form with one, or hide it. */
export function SuggestionList({ items }: { items: WarningSuggestion[] }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <ul className="divide-y divide-line">
      {items.map((s) => (
        <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <span className="font-semibold">{s.employeeName}</span> <span className="text-[12px] text-muted">{s.code}</span>
            <span className="block text-[12.5px] text-muted">{s.reason}</span>
          </div>
          <span className="flex gap-1.5">
            <Button size="sm" onClick={() => { window.dispatchEvent(new CustomEvent(PREFILL, { detail: s })); document.getElementById("warning-form")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>
              ใช้ออกหนังสือ
            </Button>
            <Button size="sm" variant="ghost" onClick={async () => {
              try { await apiFetch("/api/warnings/dismiss", { body: { key: s.key } }); router.refresh(); } catch (e) { toast({ title: "ไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" }); }
            }}>ไม่ต้องออก</Button>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function WarningForm({ employees, today, issuer }: { employees: Option[]; today: string; issuer: string }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({ employeeId: "", issuedByName: issuer, date: today, type: WARNING_TYPES[0] as string, level: 1, incidentDate: "", details: "", suspendDays: 3, suspendFrom: today, alertKey: "" });
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  // Level follows the letters already in force (old wAuto); HR can still change it.
  useEffect(() => {
    if (!f.employeeId) { setHint(""); return; }
    let live = true;
    apiFetch<{ count: number; level: number }>(`/api/warnings/level?employeeId=${f.employeeId}&date=${f.date}`, { method: "GET" })
      .then((r) => { if (!live) return; set({ level: r.level }); setHint(r.count ? `มีหนังสือเตือนที่ยังมีผล ${r.count} ฉบับใน 1 ปี` : "ยังไม่มีหนังสือเตือนใน 1 ปี"); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [f.employeeId, f.date]);

  useEffect(() => {
    const on = (e: Event) => { const s = (e as CustomEvent<WarningSuggestion>).detail; set({ employeeId: s.employeeId, type: s.type, details: s.details, alertKey: s.key }); };
    window.addEventListener(PREFILL, on);
    return () => window.removeEventListener(PREFILL, on);
  }, []);

  const sus = f.level === 3 && f.suspendDays > 0 ? suspension(f.suspendFrom || f.date, f.suspendDays) : null;
  const th = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });

  return (
    <form
      id="warning-form"
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await apiFetch<{ id: string; docNo: string }>("/api/warnings", {
            body: { ...f, incidentDate: f.incidentDate || null, suspendDays: f.level === 3 ? f.suspendDays : null, suspendFrom: f.level === 3 ? f.suspendFrom : null, alertKey: f.alertKey || null },
            idempotencyKey: newKey(),
          });
          toast({ title: `ออกหนังสือ ${r.docNo} แล้ว`, message: "พนักงานจะได้รับแจ้งให้ลงชื่อรับทราบ", tone: "success" });
          router.push(`/warnings/${r.id}`);
        } catch (err) {
          toast({ title: "ออกหนังสือไม่สำเร็จ", message: err instanceof ApiError ? err.message : undefined, tone: "error" });
          setBusy(false);
        }
      }}
    >
      <label className="text-sm sm:col-span-2"><span className="mb-1 block font-semibold">พนักงานที่กระทำผิด</span>
        <select className="input" value={f.employeeId} onChange={(e) => set({ employeeId: e.target.value, alertKey: "" })} required>
          <option value="">— เลือกพนักงาน —</option>
          {employees.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="text-sm"><span className="mb-1 block font-semibold">ประเภทความผิด</span>
        <select className="input" value={f.type} onChange={(e) => set({ type: e.target.value })}>{WARNING_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
      </label>
      <label className="text-sm"><span className="mb-1 block font-semibold">ระดับการตักเตือน</span>
        <select className="input" value={f.level} onChange={(e) => set({ level: Number(e.target.value) })}>
          {[1, 2, 3].map((n) => <option key={n} value={n}>ครั้งที่ {n} – {WARNING_LEVELS[n]}</option>)}
        </select>
        {hint && <span className="mt-1 block text-[12px] text-muted">{hint}</span>}
      </label>
      {f.level === 3 && (
        <div className="grid gap-3 rounded-lg border border-danger/30 bg-danger/5 p-3 sm:col-span-2 sm:grid-cols-2">
          <label className="text-sm"><span className="mb-1 block font-semibold">จำนวนวันพักงาน</span>
            <input className="input" inputMode="numeric" value={f.suspendDays || ""} onChange={(e) => set({ suspendDays: Math.min(30, Number(e.target.value) || 0) })} /></label>
          <label className="text-sm"><span className="mb-1 block font-semibold">เริ่มพักงานวันที่</span>
            <input type="date" className="input" value={f.suspendFrom} onChange={(e) => set({ suspendFrom: e.target.value })} /></label>
          {sus && <p className="text-[12.5px] sm:col-span-2">พักงาน {th(sus.from)} – {th(sus.to)} · กลับมาทำงาน <b>{th(sus.back)}</b></p>}
        </div>
      )}
      <label className="text-sm"><span className="mb-1 block font-semibold">วันที่ออกหนังสือ</span>
        <input type="date" className="input" value={f.date} onChange={(e) => set({ date: e.target.value })} required /></label>
      <label className="text-sm"><span className="mb-1 block font-semibold">วันที่เกิดเหตุ</span>
        <input type="date" className="input" value={f.incidentDate} onChange={(e) => set({ incidentDate: e.target.value })} /></label>
      <label className="text-sm sm:col-span-2"><span className="mb-1 block font-semibold">รายละเอียดพฤติกรรม</span>
        <textarea className="input min-h-[96px] py-2" placeholder="ใคร ทำอะไร เมื่อไร ที่ไหน ผลกระทบ" value={f.details} maxLength={3000} onChange={(e) => set({ details: e.target.value })} required /></label>
      <label className="text-sm sm:col-span-2"><span className="mb-1 block font-semibold">ผู้ออกหนังสือ (HR/หัวหน้างาน)</span>
        <input className="input" value={f.issuedByName} onChange={(e) => set({ issuedByName: e.target.value })} required /></label>
      <Button type="submit" loading={busy} disabled={!f.employeeId || !f.details.trim()} className="sm:col-span-2">
        <Icon name="warning" size={15} /> ออกหนังสือและดูเอกสาร
      </Button>
    </form>
  );
}
