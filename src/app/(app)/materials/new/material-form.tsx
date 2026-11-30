"use client";

import { RememberFields } from "@/components/remember-fields";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";
import { MaterialPhotos, type PickedPhoto } from "./material-photos";

type Option = { value: string; label: string };

export interface MaterialInitial {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  unitId: string;
  locationId: string;
  mainSupplierId: string;
  minQuantity: string;
  unitPrice: string;
  description: string;
  note: string;
  status: "ACTIVE" | "INACTIVE";
}

/** Add or edit material master data. The stock balance is never edited here (SRS 6.6). */
/** Filled from the last new material in this browser. */
const MATERIAL_REMEMBER = [
  "categoryId",
  "unitId",
  "locationId",
  "mainSupplierId",
];

export function MaterialForm({
  categories,
  units,
  locations,
  suppliers,
  initial,
  photos = [],
}: {
  categories: Option[];
  units: Option[];
  locations: Option[];
  suppliers: Option[];
  initial?: MaterialInitial;
  /** Saved photos (edit), oldest first. */
  photos?: { id: string; fileName: string }[];
}) {
  const editing = !!initial;
  const router = useRouter();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<PickedPhoto[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [sendingPhotos, setSendingPhotos] = useState(false);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; code: string }>(
      editing ? `/api/materials/${initial!.id}` : "/api/materials",
      { method: editing ? "PUT" : "POST", body, idempotencyKey: key },
    ),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      code: String(f.get("code") ?? "").trim() || undefined,
      name: String(f.get("name") ?? ""),
      categoryId: String(f.get("categoryId") ?? ""),
      unitId: String(f.get("unitId") ?? ""),
      locationId: String(f.get("locationId") ?? "") || null,
      mainSupplierId: String(f.get("mainSupplierId") ?? "") || null,
      minQuantity: f.get("minQuantity") || 0,
      unitPrice: f.get("unitPrice") || 0,
      description: String(f.get("description") ?? "") || null,
      note: String(f.get("note") ?? "") || null,
      ...(editing ? { status: String(f.get("status") ?? "ACTIVE") } : {}),
    };
    const client: Record<string, string> = {};
    if (!body.name.trim()) client.name = "กรุณาระบุชื่อวัสดุ";
    if (!body.categoryId) client.categoryId = "กรุณาเลือกประเภทวัสดุ";
    if (!body.unitId) client.unitId = "กรุณาเลือกหน่วยนับ";
    setErrors(client);
    if (Object.keys(client).length) return;

    try {
      const m = await save.run(body);
      if (!m) return;
      const failed = await savePhotos(m.id);
      toast({
        tone: "success",
        title: editing ? "บันทึกการแก้ไขเรียบร้อย" : "บันทึกวัสดุเรียบร้อย",
        message: `${m.code} · ${body.name}`,
      });
      if (failed)
        toast({
          tone: "error",
          title: `บันทึกรูปวัสดุไม่สำเร็จ ${failed} รูป`,
          message: "ลองใส่รูปใหม่อีกครั้งที่หน้าแก้ไขวัสดุ",
        });
      router.replace(`/materials/${m.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(
          err.code === "DUPLICATE" ? { code: "รหัสวัสดุซ้ำ" } : err.fieldErrors,
        );
        toast({
          tone: "error",
          title: "บันทึกไม่สำเร็จ",
          message:
            err.code === "DUPLICATE"
              ? "รหัสวัสดุนี้มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น"
              : err.message,
        });
      }
    }
  }

  /** New photos go up first (in the order shown, so the first one stays the cover), then marked ones are removed. */
  async function savePhotos(materialId: string) {
    if (!added.length && !removed.length) return 0;
    setSendingPhotos(true);
    let failed = 0;
    try {
      for (const p of added) {
        const form = new FormData();
        form.set("file", p.file);
        form.set("module", "material");
        form.set("refId", materialId);
        form.set("kind", "image");
        const res = await fetch("/api/attachments", {
          method: "POST",
          body: form,
          headers: { "idempotency-key": newKey() },
        }).catch(() => null);
        if (!res?.ok) failed++;
      }
      for (const id of removed) {
        const res = await fetch(`/api/attachments/${id}`, {
          method: "DELETE",
          headers: { "idempotency-key": newKey() },
        }).catch(() => null);
        if (!res?.ok) failed++;
      }
    } finally {
      setSendingPhotos(false);
    }
    return failed;
  }

  const v = initial;
  const select = (
    name: keyof MaterialInitial,
    options: Option[],
    placeholder: string,
  ) => (
    <select
      id={name}
      name={name}
      className="input"
      defaultValue={v?.[name] ?? ""}
      aria-invalid={!!errors[name]}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="card space-y-6 p-4 sm:p-6">
      {!editing && (
        <RememberFields scope="material" names={MATERIAL_REMEMBER} />
      )}
      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">1. ข้อมูลวัสดุ</legend>
        <FormField
          label="รหัสวัสดุ"
          htmlFor="code"
          error={errors.code}
          hint={
            editing
              ? "รหัสต้องไม่ซ้ำกับวัสดุอื่น"
              : "เว้นว่างเพื่อให้ระบบออกรหัสอัตโนมัติ (MAT-ปี-ลำดับ)"
          }
        >
          <input
            id="code"
            name="code"
            className="input font-mono"
            maxLength={50}
            defaultValue={v?.code}
            aria-invalid={!!errors.code}
          />
        </FormField>
        <FormField label="ชื่อวัสดุ" htmlFor="name" required error={errors.name}>
          <input
            id="name"
            name="name"
            className="input"
            maxLength={200}
            required
            defaultValue={v?.name}
            aria-invalid={!!errors.name}
          />
        </FormField>
        <FormField
          label="ประเภทวัสดุ"
          htmlFor="categoryId"
          required
          error={errors.categoryId}
        >
          {select("categoryId", categories, "เลือกประเภท")}
        </FormField>
        <FormField
          label="หน่วยนับ"
          htmlFor="unitId"
          required
          error={errors.unitId}
        >
          {select("unitId", units, "เลือกหน่วย")}
        </FormField>
        <FormField
          label="รายละเอียด"
          htmlFor="description"
          className="md:col-span-2"
        >
          <textarea
            id="description"
            name="description"
            rows={2}
            className="input"
            maxLength={2000}
            defaultValue={v?.description}
          />
        </FormField>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">
          2. การจัดเก็บและราคา
        </legend>
        <FormField label="จุดจัดเก็บ" htmlFor="locationId">
          {select("locationId", locations, "ไม่ระบุ")}
        </FormField>
        <FormField label="ผู้จำหน่ายหลัก" htmlFor="mainSupplierId">
          {select("mainSupplierId", suppliers, "ไม่ระบุ")}
        </FormField>
        <FormField
          label="จำนวนขั้นต่ำ"
          htmlFor="minQuantity"
          error={errors.minQuantity}
          hint="เมื่อคงเหลือถึงหรือต่ำกว่านี้ ระบบจะแสดงสีแดงเตือน"
        >
          <input
            id="minQuantity"
            name="minQuantity"
            type="number"
            min={0}
            step="any"
            defaultValue={v?.minQuantity ?? 0}
            className="input"
          />
        </FormField>
        <FormField
          label="ราคาต่อหน่วยโดยประมาณ (บาท)"
          htmlFor="unitPrice"
          error={errors.unitPrice}
        >
          <input
            id="unitPrice"
            name="unitPrice"
            type="number"
            min={0}
            step="0.01"
            defaultValue={v?.unitPrice ?? 0}
            className="input"
          />
        </FormField>
        {editing && (
          <FormField
            label="สถานะ"
            htmlFor="status"
            hint="ปิดใช้งาน = ไม่แสดงในใบเบิกและใบสั่งซื้อใหม่ แต่ประวัติยังอยู่ครบ"
          >
            <select
              id="status"
              name="status"
              className="input"
              defaultValue={v!.status}
            >
              <option value="ACTIVE">ใช้งาน</option>
              <option value="INACTIVE">ปิดใช้งาน</option>
            </select>
          </FormField>
        )}
        <FormField
          label="หมายเหตุ"
          htmlFor="note"
          className={editing ? undefined : "md:col-span-2"}
        >
          <input
            id="note"
            name="note"
            className="input"
            maxLength={1000}
            defaultValue={v?.note}
          />
        </FormField>
      </fieldset>

      <fieldset id="photos" className="scroll-mt-24">
        <legend className="mb-1 text-base font-semibold">3. รูปวัสดุ</legend>
        <p className="mb-3 text-sm text-muted">
          ใส่ได้หลายรูป ช่วยให้หยิบวัสดุถูกชิ้นตอนเบิกจ่าย รูปแรกจะแสดงในหน้ารายการ
        </p>
        <MaterialPhotos
          saved={photos}
          removed={removed}
          onRemovedChange={setRemoved}
          added={added}
          onAddedChange={setAdded}
        />
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink
          href={editing ? `/materials/${initial!.id}` : "/materials"}
          variant="secondary"
        >
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading || sendingPhotos}>
          {editing ? "บันทึกการแก้ไข" : "บันทึกวัสดุ"}
        </Button>
      </div>
    </form>
  );
}
