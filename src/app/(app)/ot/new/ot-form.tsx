"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { TimeInput } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { addMinutes, isTime, toMin } from "@/lib/attendance";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import { otHours, otUnits } from "@/lib/ot";
import type { Option } from "@/lib/options";

/**
 * OT request, top to bottom: who, when (with one-tap presets after the work day), where and why, who ordered it.
 * Hours and แรง are shown as you type; the server works them out again when saving. Pay options are for approvers.
 */
export function OtForm({ employees, me, approver, today, dayEnd, offDays, preselect }: { employees: Option[]; me: string | null; approver: boolean; today: string; dayEnd: string; offDays: string[]; preselect?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState(preselect ?? "");
  const [workDate, setWorkDate] = useState(today);
  const [start, setStart] = useState(dayEnd);
  const [end, setEnd] = useState(addMinutes(dayEnd, 180));
  const [location, setLocation] = useState("");
  const [reason, setReason] = useState("");
  const [orderedBy, setOrderedBy] = useState("");
  const [payMode, setPayMode] = useState<"UNITS" | "MULTIPLIER" | "FIXED">("UNITS");
  const [multiplier, setMultiplier] = useState("1.5");
  const [fixed, setFixed] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const valid = isTime(start) && isTime(end) && start !== end;
  const off = offDays.includes(workDate);
  const hours = valid ? otHours(start, end) : null;
  const units = valid ? otUnits({ start, end, isWorkday: !off, payDayEnd: dayEnd }) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await apiFetch<{ id: string; status: string; docNo: string }>("/api/ot", {
        body: {
          ...(employeeId ? { employeeId } : {}),
          workDate,
          startTime: start,
          endTime: end,
          location,
          reason,
          orderedBy,
          payMode,
          ...(payMode === "MULTIPLIER" ? { multiplier: Number(multiplier) } : {}),
          ...(payMode === "FIXED" ? { fixedAmount: Number(fixed) } : {}),
        },
        idempotencyKey: newKey(),
      });
      toast({ title: r.status === "APPROVED" ? `บันทึก OT ${r.docNo} แล้ว (อนุมัติแล้ว)` : `ส่งคำขอ OT ${r.docNo} แล้ว — รออนุมัติ`, tone: "success" });
      router.push(`/ot?month=${workDate.slice(0, 7)}`);
      router.refresh();
    } catch (err) {
      setErrors(err instanceof ApiError ? { ...err.fieldErrors, _: err.message } : { _: "บันทึกไม่สำเร็จ" });
    } finally {
      setBusy(false);
    }
  }

  const preset = (from: string, h: number) => {
    setStart(from);
    setEnd(addMinutes("00:00", (toMin(from) + h * 60) % 1440));
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4" noValidate>
      {errors._ && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">{errors._}</p>}
      <section className="card space-y-4 p-5">
        {approver ? (
          <FormField label="พนักงาน" htmlFor="emp" required>
            <select id="emp" className="input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">{me ? `ตัวเอง (${me})` : "— เลือกพนักงาน —"}</option>
              {employees.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FormField>
        ) : (
          <FormField label="พนักงาน" htmlFor="emp">
            <p id="emp" className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium">{me ?? "บัญชีนี้ยังไม่ได้ผูกกับแฟ้มพนักงาน"}</p>
          </FormField>
        )}
        <FormField label="วันที่ทำ OT" htmlFor="date" required hint={off ? "วันหยุด: คิดแรงตามตารางวันหยุด" : undefined}>
          <input id="date" type="date" className="input" value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
        </FormField>
        <div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="เวลาเริ่ม" htmlFor="start" required error={errors.startTime}>
              <TimeInput id="start" value={start} onChange={setStart} />
            </FormField>
            <FormField label="เวลาเลิก" htmlFor="end" required error={errors.endTime}>
              <TimeInput id="end" value={end} onChange={setEnd} />
            </FormField>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[2, 3, 4, 5].map((h) => (
              <button key={h} type="button" onClick={() => preset(dayEnd, h)} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-muted ring-1 ring-inset ring-line hover:text-fg">
                หลังเลิกงาน {h} ชม.
              </button>
            ))}
            <button type="button" onClick={() => { setStart("08:00"); setEnd(dayEnd); }} className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-muted ring-1 ring-inset ring-line hover:text-fg">
              ทั้งวัน 08:00–{dayEnd}
            </button>
          </div>
          <p className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-sm">
            {hours == null ? "กรอกเวลาแบบ 24 ชั่วโมง เช่น 17:00" : <>รวม <b>{hours.toLocaleString("th-TH", { maximumFractionDigits: 2 })} ชม.</b> (หักพักเที่ยงแล้ว) · ตามระเบียบบริษัท <b>{units?.toLocaleString("th-TH", { maximumFractionDigits: 2 })} แรง</b>
                {units === 0 && <span className="mt-1 block text-xs text-muted">ระเบียบ 6 พ.ย. 2569: วันทำงานต้องทำถึง 20:00 (3 ชม. หลังเลิกงาน) จึงได้ 0.5 แรง — ถ้าตกลงจ่ายแบบอื่น เลือกได้ที่ “วิธีคิดเงิน OT” ด้านล่าง (สำหรับหัวหน้า/HR)</span>}</>}
          </p>
        </div>
        <FormField label="งานที่ไหน" htmlFor="loc">
          <input id="loc" className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="เช่น โรงงาน3" maxLength={120} />
        </FormField>
        <FormField label="เหตุผล / งานที่ทำ" htmlFor="why">
          <input id="why" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น เร่งงานตามออเดอร์" maxLength={300} />
        </FormField>
        <FormField label="ผู้สั่งงาน" htmlFor="by">
          <input id="by" className="input" value={orderedBy} onChange={(e) => setOrderedBy(e.target.value)} placeholder="ชื่อหัวหน้าที่สั่ง" maxLength={120} />
        </FormField>
      </section>
      {approver && (
        <details className="card p-5">
          <summary className="cursor-pointer text-sm font-semibold">วิธีคิดเงิน OT (ค่าเริ่มต้น: ตามระเบียบบริษัท)</summary>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <FormField label="คิดแบบ" htmlFor="mode">
              <select id="mode" className="input" value={payMode} onChange={(e) => setPayMode(e.target.value as typeof payMode)}>
                <option value="UNITS">ตามระเบียบบริษัท (แรง × ค่าแรง/วัน)</option>
                <option value="MULTIPLIER">ชั่วโมง × ค่าแรง/ชม. × เท่า</option>
                <option value="FIXED">เหมาจ่าย</option>
              </select>
            </FormField>
            {payMode === "MULTIPLIER" && (
              <FormField label="กี่เท่า" htmlFor="mul" error={errors.multiplier}>
                <select id="mul" className="input" value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
                  {["1", "1.5", "2", "3"].map((m) => <option key={m} value={m}>{m} เท่า</option>)}
                </select>
              </FormField>
            )}
            {payMode === "FIXED" && (
              <FormField label="จำนวนเงิน (บาท)" htmlFor="fix" error={errors.fixedAmount}>
                <input id="fix" className="input" inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} />
              </FormField>
            )}
          </div>
        </details>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()}>ยกเลิก</Button>
        <Button type="submit" disabled={busy || !valid}>{busy ? "กำลังบันทึก…" : approver && employeeId ? "บันทึก OT" : "ส่งคำขอ OT"}</Button>
      </div>
    </form>
  );
}
