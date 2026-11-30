"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";

export interface VehicleRow {
  id: string;
  plateNo: string;
  province: string;
  brand: string;
  model: string;
  color: string;
  vehicleType: string;
  fuelType: string;
  year: string;
  departmentId: string;
  note: string;
  isActive: boolean;
  taxDueAt: string;
  actDueAt: string;
  insuranceDueAt: string;
  insurer: string;
  serviceEveryKm: string;
  nextServiceKm: string;
  nextServiceAt: string;
}
const blank: VehicleRow = {
  id: "",
  plateNo: "",
  province: "",
  brand: "",
  model: "",
  color: "",
  vehicleType: "",
  fuelType: "",
  year: "",
  departmentId: "",
  note: "",
  isActive: true,
  taxDueAt: "",
  actDueAt: "",
  insuranceDueAt: "",
  insurer: "",
  serviceEveryKm: "",
  nextServiceKm: "",
  nextServiceAt: "",
};

const FUEL_TYPES = [
  "ดีเซล",
  "แก๊สโซฮอล์ 91",
  "แก๊สโซฮอล์ 95",
  "E20",
  "เบนซิน",
  "LPG/NGV",
  "ไฟฟ้า",
];
const VEHICLE_TYPES = [
  "รถกระบะ",
  "รถเก๋ง",
  "รถตู้",
  "รถบรรทุก",
  "รถจักรยานยนต์",
  "อื่น ๆ",
];

/** Add / edit one vehicle in a dialog; `vehicle` undefined = "add" button. */
export function VehicleDialog({
  vehicle,
  departments,
}: {
  vehicle?: VehicleRow;
  departments: { id: string; name: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<VehicleRow | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<File[]>([]);
  const save = useMutation((key: string, r: VehicleRow) =>
    apiFetch<{ id: string }>(r.id ? `/api/vehicles/${r.id}` : "/api/vehicles", {
      method: r.id ? "PUT" : "POST",
      body: r,
      idempotencyKey: key,
    }),
  );

  async function submit() {
    if (!editing) return;
    if (!editing.plateNo.trim())
      return setErrors({ plateNo: "กรุณาระบุทะเบียนรถ" });
    setErrors({});
    try {
      const r = await save.run(editing);
      const refId = editing.id || r?.id;
      let failed = 0;
      if (refId)
        for (const file of photos) {
          const form = new FormData();
          form.set("file", file);
          form.set("module", "vehicle");
          form.set("refId", refId);
          form.set("kind", "image");
          const res = await fetch("/api/attachments", {
            method: "POST",
            body: form,
            headers: { "idempotency-key": newKey() },
          });
          if (!res.ok) failed++;
        }
      if (failed)
        toast({
          tone: "error",
          title: `อัปโหลดรูปรถไม่สำเร็จ ${failed} ไฟล์`,
          message: "แนบใหม่ได้ในหน้ารายละเอียดรถ",
        });
      setPhotos([]);
      toast({
        tone: "success",
        title: editing.id ? "บันทึกการแก้ไขแล้ว" : "เพิ่มรถยนต์แล้ว",
        message: editing.plateNo,
      });
      setEditing(null);
      if (!editing.id && r) router.push(`/vehicles/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors(
          err.code === "DUPLICATE"
            ? { plateNo: err.message }
            : { ...err.fieldErrors, _: err.message },
        );
    }
  }

  const input = (
    k: keyof VehicleRow,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
    required = false,
  ) => (
    <FormField
      label={label}
      htmlFor={`v-${k}`}
      required={required}
      error={errors[k]}
    >
      <input
        id={`v-${k}`}
        className="input"
        value={String(editing?.[k] ?? "")}
        onChange={(e) => setEditing((r) => r && { ...r, [k]: e.target.value })}
        {...props}
      />
    </FormField>
  );

  return (
    <>
      {vehicle ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => (
            setErrors({}),
            setPhotos([]),
            setEditing({ ...vehicle })
          )}
        >
          แก้ไขข้อมูลรถ
        </Button>
      ) : (
        <Button
          onClick={() => (
            setErrors({}),
            setPhotos([]),
            setEditing({ ...blank })
          )}
        >
          <Icon name="plus" size={16} /> เพิ่มรถยนต์
        </Button>
      )}
      <ConfirmDialog
        open={!!editing}
        size="lg"
        title={editing?.id ? `แก้ไขรถ ${editing.plateNo}` : "เพิ่มรถยนต์"}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setEditing(null)}
      >
        <div className="grid gap-3 text-fg sm:grid-cols-2">
          {input(
            "plateNo",
            "ทะเบียนรถ",
            { maxLength: 30, placeholder: "เช่น 1กข 1234" },
            true,
          )}
          {input("province", "จังหวัด", {
            maxLength: 100,
            placeholder: "เช่น กรุงเทพมหานคร",
          })}
          {input("brand", "ยี่ห้อ", { maxLength: 100 })}
          {input("model", "รุ่น", { maxLength: 100 })}
          <FormField label="ประเภทรถ" htmlFor="v-vehicleType">
            <input
              id="v-vehicleType"
              list="v-types"
              className="input"
              maxLength={100}
              value={editing?.vehicleType ?? ""}
              onChange={(e) =>
                setEditing((r) => r && { ...r, vehicleType: e.target.value })
              }
            />
            <datalist id="v-types">
              {VEHICLE_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </FormField>
          <FormField label="ชนิดน้ำมัน" htmlFor="v-fuelType">
            <input
              id="v-fuelType"
              list="v-fuels"
              className="input"
              maxLength={50}
              value={editing?.fuelType ?? ""}
              onChange={(e) =>
                setEditing((r) => r && { ...r, fuelType: e.target.value })
              }
            />
            <datalist id="v-fuels">
              {FUEL_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </FormField>
          {input("color", "สี", { maxLength: 50 })}
          {input("year", "ปีรถ (ค.ศ.)", {
            type: "number",
            min: 1950,
            max: 2700,
            inputMode: "numeric",
          })}
          <FormField
            label="หน่วยงานที่ดูแล"
            htmlFor="v-departmentId"
            error={errors.departmentId}
          >
            <select
              id="v-departmentId"
              className="input"
              value={editing?.departmentId ?? ""}
              onChange={(e) =>
                setEditing((r) => r && { ...r, departmentId: e.target.value })
              }
            >
              <option value="">- ไม่ระบุ -</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="รูปรถ (เลือกได้หลายรูป)" htmlFor="v-photos">
            <input
              id="v-photos"
              type="file"
              accept="image/*"
              multiple
              className="input"
              onChange={(e) => setPhotos(Array.from(e.target.files ?? []))}
            />
          </FormField>
          <div className="flex flex-wrap items-end gap-2">
            {photos.map((f, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={URL.createObjectURL(f)}
                alt={f.name}
                className="h-16 w-16 rounded-md border border-line object-cover"
              />
            ))}
          </div>
          <div className="border-t border-line pt-3 sm:col-span-2">
            <p className="text-sm font-semibold">ภาษี ประกัน และเช็กระยะ</p>
            <p className="text-xs text-muted">
              ระบบแจ้งเตือนผู้ดูแลรถล่วงหน้า 30 วันก่อนหมดอายุ และเมื่อเหลือไม่ถึง 1,000 กม.
              หรือ 14 วันก่อนถึงรอบเช็กระยะ · เว้นว่างได้
            </p>
          </div>
          {input("taxDueAt", "ภาษีรถหมดอายุ (วันครบกำหนดต่อภาษี)", { type: "date" })}
          {input("actDueAt", "พ.ร.บ. หมดอายุ", { type: "date" })}
          {input("insuranceDueAt", "ประกันภัยหมดอายุ", { type: "date" })}
          {input("insurer", "บริษัทประกัน / ชั้นประกัน", {
            maxLength: 200,
            placeholder: "เช่น วิริยะ ชั้น 1",
          })}
          {input("serviceEveryKm", "เช็กระยะทุก (กม.)", {
            type: "number",
            min: 0,
            inputMode: "numeric",
            placeholder: "เช่น 10000",
          })}
          {input("nextServiceKm", "เช็กระยะครั้งถัดไปที่เลขไมล์", {
            type: "number",
            min: 0,
            inputMode: "numeric",
            placeholder: "เช่น 120000",
          })}
          {input("nextServiceAt", "หรือครบกำหนดเช็กระยะวันที่", { type: "date" })}
          <div className="sm:col-span-2">
            {input("note", "หมายเหตุ", { maxLength: 1000 })}
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={!!editing?.isActive}
              onChange={(e) =>
                setEditing((r) => r && { ...r, isActive: e.target.checked })
              }
              className="accent-[rgb(var(--brand))]"
            />
            ใช้งาน (ยกเลิกเครื่องหมายเพื่อไม่ให้เลือกเบิกได้)
          </label>
          {errors._ && (
            <p role="alert" className="text-sm text-danger sm:col-span-2">
              {errors._}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
