"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export interface DepCar {
  id: string;
  plateNo: string;
  purchasePrice: string;
  inServiceAt: string;
  usefulLifeYears: string;
  salvageValue: string;
  disposedAt: string;
}

const money = (n: number) =>
  n.toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** Depreciation inputs for one car. With several `cars` the dialog starts on a car picker (the page's main button). */
export function DepreciationDialog({
  cars,
  label,
  variant = "primary",
  size = "md",
  icon = "settings",
}: {
  cars: DepCar[];
  label: string;
  variant?: "primary" | "secondary";
  size?: "sm" | "md";
  icon?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<DepCar | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation((key: string, d: DepCar) =>
    apiFetch(`/api/vehicles/${d.id}/depreciation`, {
      method: "PUT",
      idempotencyKey: key,
      body: {
        purchasePrice: d.purchasePrice,
        inServiceAt: d.inServiceAt,
        usefulLifeYears: d.usefulLifeYears,
        salvageValue: d.salvageValue,
        disposedAt: d.disposedAt,
      },
    }),
  );
  const set = (patch: Partial<DepCar>) =>
    setDraft((d) => d && { ...d, ...patch });

  async function submit() {
    if (!draft) return;
    const c: Record<string, string> = {};
    if (!(Number(draft.purchasePrice) > 0)) c.purchasePrice = "กรุณาระบุราคาทุน";
    if (!draft.inServiceAt) c.inServiceAt = "กรุณาระบุวันที่เริ่มใช้งาน";
    if (!(Number(draft.usefulLifeYears) >= 1))
      c.usefulLifeYears = "กรุณาระบุอายุการใช้งาน";
    if (draft.salvageValue === "" || Number(draft.salvageValue) < 0)
      c.salvageValue = "กรุณาระบุมูลค่าซาก";
    else if (Number(draft.salvageValue) >= Number(draft.purchasePrice))
      c.salvageValue = "มูลค่าซากต้องน้อยกว่าราคาทุน";
    setErrors(c);
    if (Object.keys(c).length) return;
    try {
      await save.run(draft);
      toast({
        tone: "success",
        title: "บันทึกข้อมูลค่าเสื่อมแล้ว",
        message: draft.plateNo,
      });
      setDraft(null);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        setErrors({ ...err.fieldErrors, _: err.message });
    }
  }

  const monthly =
    draft &&
    Number(draft.usefulLifeYears) >= 1 &&
    Number(draft.purchasePrice) > Number(draft.salvageValue || 0)
      ? (Number(draft.purchasePrice) - Number(draft.salvageValue || 0)) /
        (Number(draft.usefulLifeYears) * 12)
      : null;

  return (
    <>
      <Button
        variant={variant}
        size={size}
        disabled={!cars.length}
        onClick={() => {
          setErrors({});
          const first = cars[0];
          setDraft({ ...first, usefulLifeYears: first.usefulLifeYears || "5" });
        }}
      >
        <Icon name={icon} size={size === "sm" ? 14 : 16} /> {label}
      </Button>
      <ConfirmDialog
        open={!!draft}
        title={`ข้อมูลค่าเสื่อม · ${draft?.plateNo ?? ""}`}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setDraft(null)}
      >
        {draft && (
          <div className="grid gap-3 text-fg sm:grid-cols-2">
            {cars.length > 1 && (
              <FormField label="รถ" htmlFor="dep-car" className="sm:col-span-2">
                <select
                  id="dep-car"
                  className="input"
                  value={draft.id}
                  onChange={(e) => {
                    const next = cars.find((x) => x.id === e.target.value)!;
                    setErrors({});
                    setDraft({
                      ...next,
                      usefulLifeYears: next.usefulLifeYears || "5",
                    });
                  }}
                >
                  {cars.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.plateNo}
                      {x.purchasePrice ? "" : " (ยังไม่กรอก)"}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField
              label="ราคาทุนรถ (บาท)"
              htmlFor="dep-cost"
              required
              error={errors.purchasePrice}
              hint="ตามที่ฝ่ายบัญชีกำหนด"
            >
              <input
                id="dep-cost"
                type="number"
                min={0}
                step="0.01"
                className="input font-mono"
                value={draft.purchasePrice}
                onChange={(e) => set({ purchasePrice: e.target.value })}
                aria-invalid={!!errors.purchasePrice}
              />
            </FormField>
            <FormField
              label="วันที่เริ่มใช้งาน"
              htmlFor="dep-start"
              required
              error={errors.inServiceAt}
              hint="เริ่มคิดค่าเสื่อมจากวันนี้"
            >
              <input
                id="dep-start"
                type="date"
                className="input"
                value={draft.inServiceAt}
                onChange={(e) => set({ inServiceAt: e.target.value })}
                aria-invalid={!!errors.inServiceAt}
              />
            </FormField>
            <FormField
              label="อายุการใช้งาน (ปี)"
              htmlFor="dep-years"
              required
              error={errors.usefulLifeYears}
              hint="ค่าเริ่มต้น 5 ปี"
            >
              <input
                id="dep-years"
                type="number"
                min={1}
                max={50}
                step={1}
                className="input font-mono"
                value={draft.usefulLifeYears}
                onChange={(e) => set({ usefulLifeYears: e.target.value })}
                aria-invalid={!!errors.usefulLifeYears}
              />
            </FormField>
            <FormField
              label="มูลค่าซาก (บาท)"
              htmlFor="dep-salvage"
              required
              error={errors.salvageValue}
              hint="มูลค่าที่คาดว่าเหลือเมื่อครบอายุ"
            >
              <input
                id="dep-salvage"
                type="number"
                min={0}
                step="0.01"
                className="input font-mono"
                value={draft.salvageValue}
                onChange={(e) => set({ salvageValue: e.target.value })}
                aria-invalid={!!errors.salvageValue}
              />
            </FormField>
            <FormField
              label="วันที่ขายหรือเลิกใช้ (ถ้ามี)"
              htmlFor="dep-disposed"
              error={errors.disposedAt}
              hint="หยุดคิดค่าเสื่อมตั้งแต่วันนี้"
              className="sm:col-span-2"
            >
              <input
                id="dep-disposed"
                type="date"
                className="input"
                value={draft.disposedAt}
                onChange={(e) => set({ disposedAt: e.target.value })}
              />
            </FormField>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-brand/25 bg-brand-soft px-3 py-2.5 sm:col-span-2">
              <span className="text-sm text-fg/80">ค่าเสื่อมต่อเดือน (เส้นตรง)</span>
              <span className="font-mono text-base font-bold text-brand-ink">
                {monthly != null ? `${money(monthly)} บาท` : "—"}
              </span>
            </div>
            {errors._ && (
              <p role="alert" className="text-sm text-danger sm:col-span-2">
                {errors._}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
