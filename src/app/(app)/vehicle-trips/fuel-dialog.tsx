"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";

export interface FuelValues {
  id?: string;
  vehicleId: string;
  tripId?: string | null;
  filledAt: string; // datetime-local
  billNo: string;
  liters: string;
  amount: string;
  station: string;
  mileage: string;
  note: string;
}

/**
 * Add or edit one fuel bill: bill number, litres, price, and photos of the bill (uploaded after the bill is saved).
 * Without `tripId`, a vehicle picker is shown (bills not tied to a trip — managers only).
 */
export function FuelDialog({
  initial,
  vehicles,
  label,
}: {
  initial: FuelValues;
  vehicles?: { id: string; plateNo: string }[];
  label?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState<FuelValues | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const save = useMutation(
    (key: string, body: Record<string, unknown>, id?: string) =>
      apiFetch<{ id: string }>(id ? `/api/fuel/${id}` : "/api/fuel", {
        method: id ? "PUT" : "POST",
        body,
        idempotencyKey: key,
      }),
  );
  const editing = !!initial.id;
  const perLiter =
    v && Number(v.liters) > 0 && v.amount !== ""
      ? Number(v.amount) / Number(v.liters)
      : null;

  async function submit() {
    if (!v) return;
    const e: Record<string, string> = {};
    if (!v.vehicleId) e.vehicleId = "กรุณาเลือกรถ";
    if (!v.filledAt) e.filledAt = "กรุณาระบุวันเวลาที่เติม";
    if (!(Number(v.liters) > 0)) e.liters = "จำนวนลิตรต้องมากกว่า 0";
    if (v.amount === "" || Number(v.amount) < 0) e.amount = "กรุณาระบุราคา";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await save.run(
        {
          ...v,
          tripId: v.tripId || null,
          filledAt: new Date(v.filledAt).toISOString(),
        },
        initial.id,
      );
      const id = initial.id ?? r?.id;
      if (id && files.length) {
        setUploading(true);
        for (const file of files) {
          const form = new FormData();
          form.set("file", file);
          form.set("module", "fuel");
          form.set("refId", id);
          form.set("kind", "bill");
          const res = await fetch("/api/attachments", {
            method: "POST",
            body: form,
            headers: { "idempotency-key": newKey() },
          });
          if (!res.ok) {
            const err = (await res.json().catch(() => null))?.error;
            toast({
              tone: "error",
              title: "บันทึกบิลแล้ว แต่แนบรูปไม่สำเร็จ",
              message: `${file.name}: ${err?.message ?? "อัปโหลดไม่สำเร็จ"}`,
            });
          }
        }
      }
      toast({
        tone: "success",
        title: editing ? "บันทึกการแก้ไขบิลน้ำมันแล้ว" : "บันทึกบิลน้ำมันแล้ว",
        message: `${v.liters} ลิตร · ${Number(v.amount).toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท`,
      });
      setV(null);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors({ ...err.fieldErrors, _: err.message });
    } finally {
      setUploading(false);
    }
  }

  const field = (
    k: keyof FuelValues,
    lbl: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
    required = false,
    hint?: string,
  ) => (
    <FormField
      label={lbl}
      htmlFor={`fuel-${k}`}
      required={required}
      error={errors[k]}
      hint={hint}
    >
      <input
        id={`fuel-${k}`}
        className="input"
        value={String(v?.[k] ?? "")}
        onChange={(e) => setV((x) => x && { ...x, [k]: e.target.value })}
        {...props}
      />
    </FormField>
  );

  return (
    <>
      <Button
        size="sm"
        variant={editing ? "ghost" : "primary"}
        onClick={() => (setErrors({}), setFiles([]), setV({ ...initial }))}
      >
        {editing ? (
          "แก้ไข"
        ) : (
          <>
            <Icon name="plus" size={14} /> {label ?? "เพิ่มบิลน้ำมัน"}
          </>
        )}
      </Button>
      <ConfirmDialog
        open={!!v}
        size="lg"
        title={editing ? "แก้ไขบิลน้ำมัน" : "บันทึกบิลน้ำมัน"}
        confirmLabel="บันทึก"
        loading={save.loading || uploading}
        onConfirm={submit}
        onCancel={() => setV(null)}
      >
        <div className="grid gap-3 text-fg sm:grid-cols-2">
          {vehicles && !initial.tripId && (
            <FormField
              label="รถ"
              htmlFor="fuel-vehicleId"
              required
              error={errors.vehicleId}
              className="sm:col-span-2"
            >
              <select
                id="fuel-vehicleId"
                className="input"
                value={v?.vehicleId ?? ""}
                onChange={(e) =>
                  setV((x) => x && { ...x, vehicleId: e.target.value })
                }
              >
                <option value="">- เลือกรถ -</option>
                {vehicles.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.plateNo}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {field("filledAt", "วันเวลาที่เติม", { type: "datetime-local" }, true)}
          {field("billNo", "เลขที่บิล / ใบเสร็จ", {
            maxLength: 100,
            className: "input font-mono",
          })}
          {field(
            "liters",
            "จำนวน (ลิตร)",
            { type: "number", min: 0, step: "0.001", inputMode: "decimal" },
            true,
          )}
          {field(
            "amount",
            "ราคารวม (บาท)",
            { type: "number", min: 0, step: "0.01", inputMode: "decimal" },
            true,
            perLiter != null
              ? `เฉลี่ย ${perLiter.toFixed(2)} บาท/ลิตร`
              : undefined,
          )}
          {field("station", "ปั๊ม / สถานี", { maxLength: 200 })}
          {field("mileage", "เลขไมล์ตอนเติม", {
            type: "number",
            min: 0,
            inputMode: "numeric",
          })}
          <div className="sm:col-span-2">
            {field("note", "หมายเหตุ", { maxLength: 1000 })}
          </div>
          <FormField
            label={editing ? "แนบรูปบิลเพิ่ม" : "รูปบิลน้ำมัน"}
            htmlFor="fuel-files"
            className="sm:col-span-2"
            hint="รูปถ่ายหรือไฟล์ PDF ไม่เกิน 10 MB ต่อไฟล์ เลือกได้หลายไฟล์"
          >
            <input
              id="fuel-files"
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="block w-full text-sm"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
            {files.length > 0 && (
              <p className="mt-1 text-xs text-muted">
                เลือกแล้ว {files.length} ไฟล์
              </p>
            )}
          </FormField>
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
