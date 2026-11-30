"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";

export interface ExpenseValues {
  id?: string;
  kind: "ADVANCE" | "EMERGENCY" | "";
  paidAt: string; // yyyy-mm-dd
  billNo: string;
  vendor: string;
  description: string;
  amount: string;
  note: string;
}

const KINDS = [
  {
    value: "ADVANCE",
    label: "สำรองจ่าย",
    hint: "พนักงานจ่ายเงินไปก่อน แล้วนำบิลมาเบิก",
  },
  {
    value: "EMERGENCY",
    label: "ซื้อฉุกเฉิน",
    hint: "ซื้อของใช้ในงานนี้ทันที (เป็นค่าใช้จ่าย ไม่เข้าคลัง)",
  },
] as const;

/**
 * Add or edit one bill of the job: what was bought / paid for, amount, and bill photos (several; uploaded after the bill
 * is saved). Saved bills count in the job cost and in the monthly expense by paid date.
 */
export function ExpenseDialog({
  requisitionId,
  initial,
  today,
  label,
}: {
  requisitionId: string;
  initial: ExpenseValues;
  today: string;
  label?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState<ExpenseValues | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const editing = !!initial.id;
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string }>(
      editing
        ? `/api/requisition-expenses/${initial.id}`
        : `/api/requisitions/${requisitionId}/expenses`,
      {
        method: editing ? "PUT" : "POST",
        body,
        idempotencyKey: key,
      },
    ),
  );

  async function submit() {
    if (!v) return;
    const e: Record<string, string> = {};
    if (!v.kind) e.kind = "กรุณาเลือกประเภท";
    if (!v.paidAt) e.paidAt = "กรุณาระบุวันที่จ่าย";
    else if (v.paidAt > today) e.paidAt = "วันที่จ่ายต้องไม่เป็นวันในอนาคต";
    if (!v.description.trim()) e.description = "กรุณาระบุว่าซื้ออะไร / จ่ายค่าอะไร";
    if (!(Number(v.amount) > 0)) e.amount = "จำนวนเงินต้องมากกว่า 0";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await save.run({ ...v });
      const id = initial.id ?? r?.id;
      if (id && files.length) {
        setUploading(true);
        for (const file of files) {
          const form = new FormData();
          form.set("file", file);
          form.set("module", "requisition_expense");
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
        title: editing ? "บันทึกการแก้ไขบิลแล้ว" : "บันทึกบิลค่าใช้จ่ายแล้ว",
        message: `${v.description} · ${Number(v.amount).toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท`,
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

  const set =
    (k: keyof ExpenseValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setV((x) => x && { ...x, [k]: e.target.value });

  return (
    <>
      <Button
        size="sm"
        variant={editing ? "ghost" : "primary"}
        onClick={() => (setErrors({}), setFiles([]), setV({ ...initial }))}
      >
        {editing ? (
          <>
            <Icon name="edit" size={14} /> แก้ไข
          </>
        ) : (
          <>
            <Icon name="plus" size={14} /> {label ?? "เพิ่มบิลค่าใช้จ่าย"}
          </>
        )}
      </Button>
      <ConfirmDialog
        open={!!v}
        size="lg"
        title={editing ? "แก้ไขบิลค่าใช้จ่าย" : "บันทึกบิลค่าใช้จ่ายของงาน"}
        description="สำรองจ่ายหรือซื้อฉุกเฉิน — นับเป็นค่าใช้จ่ายของงานนี้และค่าใช้จ่ายประจำเดือนตามวันที่จ่าย"
        confirmLabel="บันทึก"
        loading={save.loading || uploading}
        onConfirm={submit}
        onCancel={() => setV(null)}
      >
        <div className="grid gap-3 text-fg sm:grid-cols-2">
          <FormField
            label="ประเภท"
            htmlFor="exp-kind"
            required
            error={errors.kind}
            className="sm:col-span-2"
          >
            <div
              id="exp-kind"
              role="radiogroup"
              className="grid gap-2 sm:grid-cols-2"
            >
              {KINDS.map((k) => (
                <label
                  key={k.value}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 transition-colors",
                    v?.kind === k.value
                      ? "border-brand/50 bg-brand-soft ring-1 ring-brand/20"
                      : "border-line-strong hover:bg-surface",
                  )}
                >
                  <input
                    type="radio"
                    name="exp-kind"
                    value={k.value}
                    checked={v?.kind === k.value}
                    onChange={() => setV((x) => x && { ...x, kind: k.value })}
                    className="mt-1 h-4 w-4"
                  />
                  <span>
                    <span className="block text-sm font-semibold">
                      {k.label}
                    </span>
                    <span className="block text-xs text-muted">{k.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </FormField>
          <FormField
            label="ซื้ออะไร / จ่ายค่าอะไร"
            htmlFor="exp-description"
            required
            error={errors.description}
            className="sm:col-span-2"
          >
            <input
              id="exp-description"
              className="input"
              maxLength={500}
              value={v?.description ?? ""}
              onChange={set("description")}
              placeholder="เช่น ซื้อสายไฟเพิ่ม 2 ม้วน, ค่าแรงช่างภายนอก, ค่าขนส่ง"
            />
          </FormField>
          <FormField
            label="จำนวนเงิน (บาท)"
            htmlFor="exp-amount"
            required
            error={errors.amount}
          >
            <input
              id="exp-amount"
              className="input text-right"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={v?.amount ?? ""}
              onChange={set("amount")}
            />
          </FormField>
          <FormField
            label="วันที่จ่าย"
            htmlFor="exp-paidAt"
            required
            error={errors.paidAt}
          >
            <input
              id="exp-paidAt"
              className="input"
              type="date"
              max={today}
              value={v?.paidAt ?? ""}
              onChange={set("paidAt")}
            />
          </FormField>
          <FormField
            label="เลขที่บิล / ใบเสร็จ"
            htmlFor="exp-billNo"
            error={errors.billNo}
          >
            <input
              id="exp-billNo"
              className="input font-mono"
              maxLength={100}
              value={v?.billNo ?? ""}
              onChange={set("billNo")}
            />
          </FormField>
          <FormField
            label="ร้านค้า / ผู้รับเงิน"
            htmlFor="exp-vendor"
            error={errors.vendor}
          >
            <input
              id="exp-vendor"
              className="input"
              maxLength={200}
              value={v?.vendor ?? ""}
              onChange={set("vendor")}
            />
          </FormField>
          <FormField
            label="หมายเหตุ"
            htmlFor="exp-note"
            className="sm:col-span-2"
          >
            <input
              id="exp-note"
              className="input"
              maxLength={1000}
              value={v?.note ?? ""}
              onChange={set("note")}
            />
          </FormField>
          <FormField
            label={editing ? "แนบรูปบิลเพิ่ม" : "รูปบิล / ใบเสร็จ"}
            htmlFor="exp-files"
            className="sm:col-span-2"
            hint="รูปถ่ายหรือไฟล์ PDF ไม่เกิน 10 MB ต่อไฟล์ เลือกได้หลายไฟล์"
          >
            <input
              id="exp-files"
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
