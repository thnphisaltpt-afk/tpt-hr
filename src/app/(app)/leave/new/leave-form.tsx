"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import { LEAVE_TYPES } from "@/lib/ot";
import type { Option } from "@/lib/options";

/** Leave: who, what kind (its legal allowance shown under it), from–to (work days counted), note. */
export function LeaveForm({ employees, me, approver, today, offDays, preselect }: { employees: Option[]; me: string | null; approver: boolean; today: string; offDays: string[]; preselect?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState(preselect ?? "");
  const [type, setType] = useState("ลาป่วย");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [half, setHalf] = useState(false);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const workDays = useMemo(() => {
    if (!from || !to || to < from) return 0;
    const off = new Set(offDays);
    let n = 0;
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) if (!off.has(d.toISOString().slice(0, 10))) n++;
    return n;
  }, [from, to, offDays]);
  const days = half && from === to ? 0.5 : workDays;
  const rule = LEAVE_TYPES.find((t) => t.type === type);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await apiFetch<{ status: string; docNo: string }>("/api/leave", { body: { ...(employeeId ? { employeeId } : {}), type, fromDate: from, toDate: to, ...(half && from === to ? { days: 0.5 } : {}), note }, idempotencyKey: newKey() });
      toast({ title: r.status === "APPROVED" ? `บันทึกการลา ${r.docNo} แล้ว` : `ส่งใบลา ${r.docNo} แล้ว — รออนุมัติ`, tone: "success" });
      router.push(`/leave?month=${from.slice(0, 7)}`);
      router.refresh();
    } catch (err) {
      setErrors(err instanceof ApiError ? { ...err.fieldErrors, _: err.message } : { _: "บันทึกไม่สำเร็จ" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4" noValidate>
      {errors._ && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{errors._}</p>}
      <section className="card space-y-4 p-5">
        {approver ? (
          <FormField label="พนักงาน" htmlFor="emp" required>
            <select id="emp" className="input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">{me ? `ตัวเอง (${me})` : "— เลือกพนักงาน —"}</option>
              {employees.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </FormField>
        ) : (
          <FormField label="พนักงาน" htmlFor="emp">
            <p id="emp" className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium">{me ?? "บัญชีนี้ยังไม่ได้ผูกกับแฟ้มพนักงาน"}</p>
          </FormField>
        )}
        <FormField label="ประเภท" htmlFor="type" required hint={rule?.note}>
          <select id="type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {LEAVE_TYPES.filter((t) => approver || !["ขาดงาน", "วันพัก"].includes(t.type)).map((t) => <option key={t.type}>{t.type}</option>)}
          </select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="ตั้งแต่วันที่" htmlFor="from" required>
            <input id="from" type="date" className="input" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} />
          </FormField>
          <FormField label="ถึงวันที่" htmlFor="to" required error={errors.toDate}>
            <input id="to" type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </FormField>
        </div>
        {from === to && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} /> ลาครึ่งวัน
          </label>
        )}
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm">
          รวม <b>{days.toLocaleString("th-TH")} วันทำงาน</b>{workDays === 0 && !half ? " — ช่วงนี้เป็นวันหยุดทั้งหมด" : " (ไม่นับวันหยุดประจำสัปดาห์และวันหยุดบริษัท)"}
        </p>
        <FormField label="หมายเหตุ" htmlFor="note">
          <input id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="เช่น ไปหาหมอ มีใบรับรองแพทย์" />
        </FormField>
      </section>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()}>ยกเลิก</Button>
        <Button type="submit" disabled={busy || (days === 0 && type !== "วันพัก")}>{busy ? "กำลังบันทึก…" : approver && employeeId ? "บันทึกการลา" : "ส่งใบลา"}</Button>
      </div>
    </form>
  );
}
