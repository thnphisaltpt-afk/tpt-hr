"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch } from "@/lib/client-api";
import type { Option } from "@/lib/options";

export interface EmployeeFormValues {
  code: string;
  fullName: string;
  nickname: string;
  position: string;
  positionAlt: string;
  departmentId: string;
  siteId: string;
  payType: "MONTHLY" | "DAILY";
  payRate: string;
  allowance: string;
  positionAllowance: string;
  diligence: string;
  noSocialSecurity: boolean;
  nationalId: string;
  birthDate: string;
  phone: string;
  address: string;
  hireDate: string;
}

/**
 * Add / edit an employee. One column, labels above fields, grouped top to bottom in the order HR fills a new
 * starter's file: who → job → pay → personal. Personal fields show only for people who may see them.
 */
export function EmployeeForm({ id, initial, departments, sites, sensitive }: { id?: string; initial: EmployeeFormValues; departments: Option[]; sites: Option[]; sensitive: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof EmployeeFormValues) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const body = { ...v, payRate: Number(v.payRate || 0), allowance: Number(v.allowance || 0), positionAllowance: Number(v.positionAllowance || 0), diligence: Number(v.diligence || 0) };
      const r = await apiFetch<{ id: string; code?: string }>(id ? `/api/employees/${id}` : "/api/employees", { method: id ? "PUT" : "POST", body });
      toast({ title: id ? "บันทึกแล้ว" : `เพิ่มพนักงาน ${r.code ?? ""} แล้ว`, tone: "success" });
      router.push(`/employees/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...err.fieldErrors, _: err.message });
      else setErrors({ _: "บันทึกไม่สำเร็จ กรุณาลองใหม่" });
    } finally {
      setBusy(false);
    }
  }

  const text = (k: keyof EmployeeFormValues, label: string, o: { required?: boolean; hint?: string; type?: string; placeholder?: string; inputMode?: "numeric" | "decimal" } = {}) => (
    <FormField label={label} htmlFor={k} required={o.required} error={errors[k]} hint={o.hint}>
      <input id={k} className="input" type={o.type ?? "text"} value={v[k] as string} onChange={set(k)} required={o.required} placeholder={o.placeholder} inputMode={o.inputMode} />
    </FormField>
  );
  const select = (k: keyof EmployeeFormValues, label: string, options: Option[]) => (
    <FormField label={label} htmlFor={k} error={errors[k]}>
      <select id={k} className="input" value={v[k] as string} onChange={set(k)}>
        <option value="">— ไม่ระบุ —</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FormField>
  );
  const group = (title: string, children: React.ReactNode) => (
    <fieldset className="card p-5">
      <legend className="sr-only">{title}</legend>
      <h2 className="mb-4 text-[15px] font-semibold">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-4" noValidate data-unsaved={JSON.stringify(v) !== JSON.stringify(initial) && !busy ? "true" : undefined}>
      {errors._ && (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          {errors._}
        </p>
      )}
      {group(
        "1. ชื่อและรหัส",
        <>
          {text("fullName", "ชื่อ-นามสกุล", { required: true, placeholder: "เช่น นายสมชาย ใจดี" })}
          {text("nickname", "ชื่อเล่น")}
          {text("code", "รหัสพนักงาน", { hint: id ? undefined : "เว้นว่างไว้ ระบบจะออกรหัสถัดไปให้ (เช่น EMP038)" })}
          {text("hireDate", "วันเริ่มงาน", { type: "date" })}
        </>,
      )}
      {group(
        "2. งาน",
        <>
          {text("position", "ตำแหน่ง")}
          {select("departmentId", "แผนก", departments)}
          {select("siteId", "ไซต์ประจำ", sites)}
        </>,
      )}
      {group(
        "3. ค่าจ้าง",
        <>
          <FormField label="ประเภทการจ้าง" htmlFor="payType" required>
            <select id="payType" className="input" value={v.payType} onChange={set("payType")}>
              <option value="DAILY">รายวัน</option>
              <option value="MONTHLY">รายเดือน</option>
            </select>
          </FormField>
          {text("payRate", v.payType === "MONTHLY" ? "เงินเดือน (บาท)" : "ค่าจ้างต่อวัน (บาท)", { required: true, inputMode: "decimal" })}
          {text("allowance", "เบี้ยเลี้ยง (บาท/เดือน)", { inputMode: "decimal" })}
          {text("positionAllowance", "ค่าตำแหน่ง (บาท/เดือน)", { inputMode: "decimal" })}
          {text("diligence", "เบี้ยขยัน (บาท/เดือน)", { inputMode: "decimal", hint: "รายเดือน: จ่ายเมื่อเดือนนั้นไม่มาสาย" })}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={v.noSocialSecurity} onChange={(e) => setV((x) => ({ ...x, noSocialSecurity: e.target.checked }))} />
            ไม่เข้าประกันสังคม (เช่น นักศึกษาฝึกงาน)
          </label>
        </>,
      )}
      {sensitive &&
        group(
          "4. ข้อมูลส่วนบุคคล",
          <>
            {text("nationalId", "เลขบัตรประชาชน", { inputMode: "numeric", placeholder: "13 หลัก" })}
            {text("birthDate", "วันเกิด", { type: "date" })}
            {text("phone", "โทรศัพท์", { inputMode: "numeric" })}
            <FormField label="ที่อยู่" htmlFor="address" error={errors.address} className="sm:col-span-2">
              <textarea id="address" className="input min-h-[80px]" value={v.address} onChange={set("address")} />
            </FormField>
          </>,
        )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          ยกเลิก
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "กำลังบันทึก…" : id ? "บันทึก" : "เพิ่มพนักงาน"}
        </Button>
      </div>
    </form>
  );
}
