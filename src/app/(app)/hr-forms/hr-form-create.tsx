"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import { FORM_ELSEWHERE, isDateKey, type FormField } from "@/lib/hr-forms-meta";

type Form = { index: number; category: number; title: string; fields: FormField[] };
type Emp = { id: string; label: string; name: string; pos: string; dept: string; pay: string; hire: string; posa: string };

/** Pick a form and (usually) an employee: their details fill in, then the form's own fields; saved with a number. */
export function HrFormCreate({ forms, categories, employees, today }: { forms: Form[]; categories: string[]; employees: Emp[]; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(0);
  const [emp, setEmp] = useState("");
  const [v, setV] = useState({ name: "", pos: "", dept: "", pay: "", hire: "", date: today });
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const f = forms[form];
  const elsewhere = FORM_ELSEWHERE[form];
  const pick = (id: string) => {
    setEmp(id);
    const e = employees.find((x) => x.id === id);
    if (e) {
      setV((x) => ({ ...x, name: e.name, pos: e.pos, dept: e.dept, pay: e.pay, hire: e.hire }));
      if (Number(e.posa)) setExtra((x) => ({ ...x, posa: x.posa || e.posa }));
    }
  };
  const L = "mb-1 block font-semibold";
  return (
    <form className="grid gap-3 sm:grid-cols-2" data-unsaved={v.name && !busy ? "true" : undefined} onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try {
        const r = await apiFetch<{ id: string; docNo: string }>("/api/hr-forms", { body: { form, employeeId: emp || null, ...v, extra }, idempotencyKey: newKey() });
        toast({ title: `ออกเอกสาร ${r.docNo} แล้ว`, tone: "success" });
        router.push(`/hr-forms/${r.id}`);
      } catch (err) {
        toast({ title: "ออกเอกสารไม่สำเร็จ", message: err instanceof ApiError ? err.message : undefined, tone: "error" });
        setBusy(false);
      }
    }}>
      <label className="text-sm sm:col-span-2"><span className={L}>แบบฟอร์ม</span>
        <select className="input" value={form} onChange={(e) => { setForm(Number(e.target.value)); setExtra({}); }}>
          {categories.map((c, ci) => (
            <optgroup key={c} label={c}>
              {forms.filter((x) => x.category === ci).map((x) => <option key={x.index} value={x.index}>{x.index + 1}. {x.title}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {elsewhere ? (
        <p className="rounded-lg border border-line bg-surface p-3 text-sm sm:col-span-2">
          {elsewhere.note} — <Link href={elsewhere.href} className="font-semibold text-brand hover:underline">ไปที่หน้านั้น</Link>
        </p>
      ) : (
        <>
          <label className="text-sm sm:col-span-2"><span className={L}>พนักงาน <span className="font-normal text-muted">(ผู้สมัครที่ยังไม่ใช่พนักงาน ไม่ต้องเลือก แล้วพิมพ์ชื่อเอง)</span></span>
            <select className="input" value={emp} onChange={(e) => pick(e.target.value)}>
              <option value="">— ไม่ใช่พนักงานในระบบ —</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </label>
          <label className="text-sm sm:col-span-2"><span className={L}>ชื่อ-นามสกุล</span><input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={120} /></label>
          <label className="text-sm"><span className={L}>ตำแหน่ง</span><input className="input" value={v.pos} onChange={(e) => setV({ ...v, pos: e.target.value })} maxLength={120} /></label>
          <label className="text-sm"><span className={L}>แผนก</span><input className="input" value={v.dept} onChange={(e) => setV({ ...v, dept: e.target.value })} maxLength={120} /></label>
          <label className="text-sm"><span className={L}>ค่าจ้าง (บาท)</span><input className="input" inputMode="decimal" value={v.pay} onChange={(e) => setV({ ...v, pay: e.target.value })} maxLength={20} /></label>
          <label className="text-sm"><span className={L}>วันเริ่มงาน</span><input type="date" className="input" value={v.hire} onChange={(e) => setV({ ...v, hire: e.target.value })} /></label>
          <label className="text-sm sm:col-span-2"><span className={L}>วันที่ออกเอกสาร</span><input type="date" className="input" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} required /></label>
          {f.fields.length > 0 && <p className="border-t border-line pt-2 text-[12.5px] font-semibold text-muted sm:col-span-2">ข้อมูลเฉพาะของ{f.title} — เว้นว่างได้ จะพิมพ์เป็นเส้นประให้เขียนมือ</p>}
          {f.fields.map((x) => (
            <label key={x.key} className={`text-sm ${x.label.length > 28 ? "sm:col-span-2" : ""}`}><span className={L}>{x.label}</span>
              <input className="input" type={isDateKey(x.key) ? "date" : "text"} value={extra[x.key] ?? ""} onChange={(e) => setExtra({ ...extra, [x.key]: e.target.value })} maxLength={2000} />
            </label>
          ))}
          <Button type="submit" loading={busy} disabled={!v.name.trim() || !v.date} className="sm:col-span-2"><Icon name="file" size={15} /> ออกเอกสารและดูตัวอย่าง</Button>
        </>
      )}
    </form>
  );
}
