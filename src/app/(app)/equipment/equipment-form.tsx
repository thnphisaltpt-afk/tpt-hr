"use client";

import { RememberFields } from "@/components/remember-fields";
import { equipmentExpiryDate } from "@/lib/equipment-expiry";
import { fmtDay } from "@/lib/format";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import type { Option } from "@/lib/options";

export interface EquipmentFormValues {
  id?: string;
  code?: string;
  name?: string;
  categoryId?: string;
  brand?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  specification?: string | null;
  registeredAt?: string;
  purchasedAt?: string | null;
  purchasePrice?: string | null;
  supplierId?: string | null;
  locationId?: string | null;
  departmentId?: string | null;
  custodianId?: string | null;
  warrantyUntil?: string | null;
  note?: string | null;
  pmEveryMonths?: string | null;
  nextPmAt?: string | null;
  pmChecklist?: string | null;
  lastPmAt?: string | null;
}

interface Options {
  equipmentCategories: Option[];
  locations: Option[];
  departments: Option[];
  suppliers: Option[];
  users: Option[];
}

/** Filled from the last new equipment in this browser. */
const EQUIPMENT_REMEMBER = [
  "categoryId",
  "locationId",
  "departmentId",
  "custodianId",
];

export function EquipmentForm({
  initial,
  options,
  today,
}: {
  initial?: EquipmentFormValues;
  options: Options;
  today: string;
}) {
  const editing = !!initial?.id;
  const [registrationDate, setRegistrationDate] = useState(
    initial?.registeredAt ?? today,
  );
  const validRegistrationDate =
    /^\d{4}-\d{2}-\d{2}$/.test(registrationDate) &&
    Number.isFinite(new Date(registrationDate).getTime());
  const router = useRouter();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; code: string }>(
      editing ? `/api/equipment/${initial!.id}` : "/api/equipment",
      {
        method: editing ? "PUT" : "POST",
        body,
        idempotencyKey: key,
      },
    ),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const client: Record<string, string> = {};
    if (!f.name?.trim()) client.name = "กรุณาระบุชื่ออุปกรณ์";
    if (!f.categoryId) client.categoryId = "กรุณาเลือกประเภทอุปกรณ์";
    if (!f.registeredAt) client.registeredAt = "กรุณาระบุวันที่ขึ้นทะเบียน";
    setErrors(client);
    if (Object.keys(client).length) return;
    try {
      const saved = await save.run({ ...f, code: f.code?.trim() || undefined });
      if (!saved) return;
      toast({
        tone: "success",
        title: editing ? "บันทึกการแก้ไขเรียบร้อย" : "ขึ้นทะเบียนอุปกรณ์เรียบร้อย",
        message: `${saved.code} · ${f.name}`,
      });
      router.replace(`/equipment/${saved.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      const dup = err.code === "DUPLICATE";
      setErrors(dup ? { code: "รหัสและชื่ออุปกรณ์ซ้ำกัน" } : err.fieldErrors);
      toast({
        tone: "error",
        title: "บันทึกไม่สำเร็จ",
        message: dup
          ? "มีอุปกรณ์ที่ใช้รหัสและชื่อนี้อยู่แล้ว กรุณาตรวจสอบชื่อหรือขนาด"
          : err.message,
      });
    }
  }

  const v = initial ?? {};
  const select = (
    name: keyof EquipmentFormValues,
    opts: Option[],
    placeholder: string,
  ) => (
    <select
      id={name}
      name={name}
      className="input"
      defaultValue={(v[name] as string) ?? ""}
      aria-invalid={!!errors[name]}
    >
      <option value="">{placeholder}</option>
      {opts.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
  const text = (
    name: keyof EquipmentFormValues,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <input
      id={name}
      name={name}
      className="input"
      defaultValue={(v[name] as string) ?? ""}
      aria-invalid={!!errors[name]}
      {...props}
    />
  );

  return (
    <form onSubmit={onSubmit} noValidate className="card space-y-8 p-4 sm:p-6">
      {!editing && (
        <RememberFields scope="equipment" names={EQUIPMENT_REMEMBER} />
      )}
      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <legend className="mb-3 text-base font-semibold">1. ข้อมูลทั่วไป</legend>
        <FormField
          label="รหัสอุปกรณ์"
          htmlFor="code"
          error={errors.code}
          hint={
            editing
              ? "รหัสซ้ำได้เมื่อชื่อหรือขนาดอุปกรณ์แตกต่างกัน"
              : "เว้นว่างเพื่อออกรหัสอัตโนมัติ หรือใช้รหัสซ้ำได้เมื่อชื่อแตกต่างกัน"
          }
        >
          {text("code", { className: "input font-mono", maxLength: 50 })}
        </FormField>
        <FormField label="ชื่ออุปกรณ์" htmlFor="name" required error={errors.name}>
          {text("name", { maxLength: 200 })}
        </FormField>
        <FormField
          label="ประเภทอุปกรณ์"
          htmlFor="categoryId"
          required
          error={errors.categoryId}
        >
          {select("categoryId", options.equipmentCategories, "เลือกประเภท")}
        </FormField>
        <FormField label="ยี่ห้อ" htmlFor="brand">
          {text("brand", { maxLength: 100 })}
        </FormField>
        <FormField label="รุ่น" htmlFor="model">
          {text("model", { maxLength: 100 })}
        </FormField>
        <FormField label="หมายเลข Serial Number" htmlFor="serialNumber">
          {text("serialNumber", {
            className: "input font-mono",
            maxLength: 100,
          })}
        </FormField>
        <FormField
          label="วันที่ขึ้นทะเบียน"
          htmlFor="registeredAt"
          required
          error={errors.registeredAt}
        >
          <input
            id="registeredAt"
            name="registeredAt"
            type="date"
            className="input"
            value={registrationDate}
            onChange={(e) => setRegistrationDate(e.target.value)}
            aria-invalid={!!errors.registeredAt}
          />
        </FormField>
        <FormField
          label="วันหมดอายุ"
          htmlFor="equipmentExpiresAt"
          hint="วันขึ้นทะเบียน + 3 เดือน หากขึ้นทะเบียนวันสิ้นเดือน จะใช้วันสิ้นเดือนปลายทาง"
        >
          <output
            id="equipmentExpiresAt"
            className="input block bg-surface"
            aria-live="polite"
          >
            {validRegistrationDate
              ? fmtDay(equipmentExpiryDate(registrationDate))
              : "—"}
          </output>
        </FormField>
        <FormField
          label="รายละเอียดหรือคุณสมบัติ"
          htmlFor="specification"
          className="md:col-span-2"
        >
          <textarea
            id="specification"
            name="specification"
            rows={2}
            className="input"
            defaultValue={v.specification ?? ""}
            maxLength={4000}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <legend className="mb-3 text-base font-semibold">2. ข้อมูลการจัดซื้อ</legend>
        <FormField label="วันที่ซื้อ" htmlFor="purchasedAt">
          <input
            id="purchasedAt"
            name="purchasedAt"
            type="date"
            className="input"
            defaultValue={v.purchasedAt ?? ""}
          />
        </FormField>
        <FormField
          label="ราคาซื้อ (บาท)"
          htmlFor="purchasePrice"
          error={errors.purchasePrice}
        >
          <input
            id="purchasePrice"
            name="purchasePrice"
            type="number"
            min={0}
            step="0.01"
            className="input"
            defaultValue={v.purchasePrice ?? ""}
          />
        </FormField>
        <FormField label="ผู้จำหน่าย" htmlFor="supplierId">
          {select("supplierId", options.suppliers, "ไม่ระบุ")}
        </FormField>
        <FormField
          label="รับประกันถึง"
          htmlFor="warrantyUntil"
          error={errors.warrantyUntil}
        >
          <input
            id="warrantyUntil"
            name="warrantyUntil"
            type="date"
            className="input"
            defaultValue={v.warrantyUntil ?? ""}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <legend className="mb-3 text-base font-semibold">
          3. สถานที่และผู้รับผิดชอบ
        </legend>
        <FormField label="สถานที่จัดเก็บ" htmlFor="locationId">
          {select("locationId", options.locations, "ไม่ระบุ")}
        </FormField>
        <FormField label="แผนกที่รับผิดชอบ" htmlFor="departmentId">
          {select("departmentId", options.departments, "ไม่ระบุ")}
        </FormField>
        <FormField label="ผู้รับผิดชอบ" htmlFor="custodianId">
          {select("custodianId", options.users, "ไม่ระบุ")}
        </FormField>
        {!editing && (
          <FormField
            label="สถานะเริ่มต้น"
            htmlFor="initialStatus"
            hint="สถานะอื่นเปลี่ยนได้จากหน้ารายละเอียด หรือผ่านการยืมและแจ้งซ่อม"
          >
            <select
              id="initialStatus"
              name="initialStatus"
              className="input"
              defaultValue="AVAILABLE"
            >
              <option value="AVAILABLE">พร้อมใช้งาน</option>
              <option value="IN_USE">ใช้งานประจำ</option>
            </select>
          </FormField>
        )}
        <FormField label="หมายเหตุ" htmlFor="note" className="md:col-span-2">
          {text("note", { maxLength: 2000 })}
        </FormField>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <legend className="mb-1 text-base font-semibold">
          4. บำรุงรักษาตามรอบ
        </legend>
        <p className="-mt-1 text-xs text-muted md:col-span-2 xl:col-span-3">
          ตั้งรอบให้อุปกรณ์ที่ต้องดูแลเป็นประจำ เช่น ล้างแอร์ เปลี่ยนน้ำมันเครื่องปั่นไฟ
          สอบเทียบเครื่องมือวัด · ระบบแจ้งเตือนล่วงหน้า 7 วัน
          และเลื่อนรอบถัดไปให้เองเมื่อปิดใบงานบำรุงรักษา · เว้นว่าง = ไม่มีรอบ
        </p>
        <FormField
          label="ทำทุก (เดือน)"
          htmlFor="pmEveryMonths"
          error={errors.pmEveryMonths}
        >
          <input
            id="pmEveryMonths"
            name="pmEveryMonths"
            list="pm-months"
            type="number"
            min={1}
            max={120}
            inputMode="numeric"
            className="input"
            defaultValue={v.pmEveryMonths ?? ""}
            placeholder="เช่น 3, 6, 12"
          />
          <datalist id="pm-months">
            {[1, 3, 6, 12].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </FormField>
        <FormField
          label="ครบกำหนดครั้งถัดไป"
          htmlFor="nextPmAt"
          error={errors.nextPmAt}
          hint={
            v.lastPmAt
              ? `ทำครั้งล่าสุด ${fmtDay(new Date(v.lastPmAt))}`
              : "เว้นว่าง = นับจากวันนี้ตามรอบ"
          }
        >
          <input
            id="nextPmAt"
            name="nextPmAt"
            type="date"
            className="input"
            defaultValue={v.nextPmAt ?? ""}
          />
        </FormField>
        <FormField
          label="สิ่งที่ต้องทำ / รายการตรวจ"
          htmlFor="pmChecklist"
          className="md:col-span-2 xl:col-span-3"
        >
          <textarea
            id="pmChecklist"
            name="pmChecklist"
            rows={2}
            maxLength={2000}
            className="input"
            defaultValue={v.pmChecklist ?? ""}
            placeholder="เช่น ล้างฟิลเตอร์ ตรวจน้ำยา เช็กกระแสไฟ"
          />
        </FormField>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink
          href={editing ? `/equipment/${initial!.id}` : "/equipment"}
          variant="secondary"
        >
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading}>
          {editing ? "บันทึกการแก้ไข" : "ขึ้นทะเบียนอุปกรณ์"}
        </Button>
      </div>
    </form>
  );
}
