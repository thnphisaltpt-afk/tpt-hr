"use client";

import { RememberFields } from "@/components/remember-fields";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { fmtMoney } from "@/lib/format";
import type { MaterialOption, Option } from "@/lib/options";

interface Line {
  key: number;
  materialId: string;
  description: string;
  orderedQty: string;
  unitName: string;
  unitPrice: string;
  discount: string;
}
export interface PoInitial {
  id: string;
  status: string;
  supplierId: string;
  orderDate: string;
  expectedAt: string;
  taxAmount: string;
  shippingCost: string;
  note: string;
  items: Omit<Line, "key">[];
}

const blank = (key: number): Line => ({
  key,
  materialId: "",
  description: "",
  orderedQty: "",
  unitName: "",
  unitPrice: "",
  discount: "0",
});
const n = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Same rounding as the server (computePoTotals) so the preview matches what will be saved.
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** PO create/edit (SRS 11.4 steps 1–3). Totals preview live; the server recomputes and stores them. */
/** Filled from the last new order in this browser. */
const PO_REMEMBER = ["supplierId"];

export function PurchaseOrderForm({
  suppliers,
  materials,
  today,
  initial,
  copyFrom,
}: {
  suppliers: Option[];
  materials: MaterialOption[];
  today: string;
  initial?: PoInitial;
  /** "ทำซ้ำใบนี้": a new order pre-filled from an earlier one (shop, items, prices, tax, shipping, note); dates start fresh. */
  copyFrom?: Omit<PoInitial, "id" | "status" | "orderDate" | "expectedAt">;
}) {
  const editing = !!initial;
  const seed = initial ?? copyFrom;
  const router = useRouter();
  const toast = useToast();
  const [lines, setLines] = useState<Line[]>(
    seed?.items.map((l, k) => ({ key: k, ...l })) ?? [blank(0)],
  );
  const [tax, setTax] = useState(seed?.taxAmount ?? "0");
  const [shipping, setShipping] = useState(seed?.shippingCost ?? "0");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const byId = new Map(materials.map((m) => [m.value, m]));
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo?: string }>(
      editing ? `/api/purchase-orders/${initial!.id}` : "/api/purchase-orders",
      { method: editing ? "PUT" : "POST", body, idempotencyKey: key },
    ),
  );

  const update = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const lineTotal = (l: Line) =>
    r2(n(l.orderedQty) * n(l.unitPrice)) - r2(n(l.discount));
  const subtotal = r2(lines.reduce((s, l) => s + lineTotal(l), 0));
  const grand = r2(subtotal + r2(n(tax)) + r2(n(shipping)));

  /** Units a stock line may be ordered in: the material's own unit and its pack units (v1.37). */
  const unitsOf = (l: Line) => {
    const m = byId.get(l.materialId);
    if (!m) return null;
    const list = [{ name: m.unit, factor: 1 }, ...m.packs];
    return list.some((u) => u.name === l.unitName) || !l.unitName ? list : [...list, { name: l.unitName, factor: NaN }];
  };
  const factorOf = (l: Line) => unitsOf(l)?.find((u) => u.name === l.unitName)?.factor ?? 1;
  function pickUnit(l: Line, unit: string) {
    const m = byId.get(l.materialId);
    const f = unitsOf(l)?.find((u) => u.name === unit)?.factor ?? 1;
    // The price follows the unit: a โหล of 12 costs 12 × the price of one.
    update(l.key, { unitName: unit, unitPrice: m && Number.isFinite(f) ? String(r2(n(m.unitPrice) * f)) : l.unitPrice });
  }

  function pickMaterial(key: number, id: string) {
    const m = byId.get(id);
    update(
      key,
      m
        ? {
            materialId: id,
            description: m.label.split(" · ").slice(1).join(" · "),
            unitName: m.unit,
            unitPrice: m.unitPrice,
          }
        : { materialId: "" },
    );
  }

  async function submit(form: HTMLFormElement, forApproval: boolean) {
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const errs: Record<string, string> = {};
    if (!f.supplierId) errs.supplierId = "กรุณาเลือกผู้จำหน่าย";
    if (!f.orderDate) errs.orderDate = "กรุณาระบุวันที่สั่งซื้อ";
    lines.forEach((l) => {
      if (!l.description.trim()) errs[`d-${l.key}`] = "ระบุรายการ";
      if (!(n(l.orderedQty) > 0)) errs[`q-${l.key}`] = "ระบุจำนวน";
      if (!l.unitName.trim()) errs[`u-${l.key}`] = "ระบุหน่วย";
      if (lineTotal(l) < 0) errs[`q-${l.key}`] = "ส่วนลดมากกว่ามูลค่า";
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      const r = await save.run({
        supplierId: f.supplierId,
        orderDate: f.orderDate,
        expectedAt: f.expectedAt || null,
        note: f.note,
        taxAmount: tax || 0,
        shippingCost: shipping || 0,
        submit: forApproval,
        items: lines.map((l) => ({
          materialId: l.materialId || null,
          description: l.description,
          orderedQty: l.orderedQty,
          unitName: l.unitName,
          unitPrice: l.unitPrice || 0,
          discount: l.discount || 0,
        })),
      });
      if (!r) return;
      toast({
        tone: "success",
        title: forApproval ? "ส่งขออนุมัติเรียบร้อย" : "บันทึกเรียบร้อย",
        message: r.docNo,
      });
      router.replace(`/purchase-orders/${r.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget, true);
      }}
      className="card space-y-6 p-4 sm:p-6"
    >
      {!editing && <RememberFields scope="po" names={PO_REMEMBER} />}
      <fieldset className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <legend className="mb-3 text-base font-semibold">1. ข้อมูลใบสั่งซื้อ</legend>
        <FormField
          label="ผู้จำหน่าย"
          htmlFor="supplierId"
          required
          error={errors.supplierId}
          className="md:col-span-2"
        >
          <select
            id="supplierId"
            name="supplierId"
            className="input"
            defaultValue={seed?.supplierId ?? ""}
          >
            <option value="">เลือกผู้จำหน่าย</option>
            {suppliers.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField
          label="วันที่สั่งซื้อ"
          htmlFor="orderDate"
          required
          error={errors.orderDate}
        >
          <input
            id="orderDate"
            name="orderDate"
            data-backdate
            type="date"
            className="input"
            defaultValue={initial?.orderDate ?? today}
          />
        </FormField>
        <FormField label="วันที่คาดว่าจะได้รับ" htmlFor="expectedAt">
          <input
            id="expectedAt"
            name="expectedAt"
            type="date"
            className="input"
            defaultValue={initial?.expectedAt}
          />
        </FormField>
        <FormField
          label="หมายเหตุ"
          htmlFor="note"
          className="md:col-span-2 xl:col-span-4"
        >
          <input
            id="note"
            name="note"
            className="input"
            defaultValue={seed?.note}
            maxLength={1000}
          />
        </FormField>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-base font-semibold">
          2. รายการสินค้า<span className="ml-0.5 text-danger">*</span>
        </legend>
        <div className="space-y-2">
          {lines.map((l, idx) => (
            <div
              key={l.key}
              className="grid gap-2 rounded-md border border-line p-3 md:grid-cols-6 xl:grid-cols-[1.4fr_1.4fr_6rem_6rem_7rem_6rem_7rem_auto]"
            >
              <select
                className="input md:col-span-3 xl:col-span-1"
                value={l.materialId}
                onChange={(e) => pickMaterial(l.key, e.target.value)}
                aria-label={`วัสดุในคลัง รายการที่ ${idx + 1}`}
              >
                <option value="">ไม่ใช่วัสดุในคลัง</option>
                {materials.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <div className="md:col-span-3 xl:col-span-1">
                <input
                  className="input"
                  placeholder="รายการสินค้า"
                  value={l.description}
                  onChange={(e) =>
                    update(l.key, { description: e.target.value })
                  }
                  aria-label={`รายการ ${idx + 1}`}
                  aria-invalid={!!errors[`d-${l.key}`]}
                />
              </div>
              <input
                className="input text-right"
                type="number"
                min={0}
                step="any"
                placeholder="จำนวน"
                value={l.orderedQty}
                onChange={(e) => update(l.key, { orderedQty: e.target.value })}
                aria-label={`จำนวน ${idx + 1}`}
                aria-invalid={!!errors[`q-${l.key}`]}
              />
              {unitsOf(l) ? (
                <div>
                  <select
                    className="input"
                    value={l.unitName}
                    onChange={(e) => pickUnit(l, e.target.value)}
                    aria-label={`หน่วย ${idx + 1}`}
                    aria-invalid={!!errors[`u-${l.key}`]}
                  >
                    {unitsOf(l)!.map((u) => (
                      <option key={u.name} value={u.name}>
                        {u.name}
                        {Number.isFinite(u.factor) ? "" : " ✕"}
                      </option>
                    ))}
                  </select>
                  {factorOf(l) > 1 && n(l.orderedQty) > 0 && (
                    <p className="mt-0.5 text-[11px] text-muted">
                      = {(n(l.orderedQty) * factorOf(l)).toLocaleString("th-TH")} {byId.get(l.materialId)!.unit}
                    </p>
                  )}
                </div>
              ) : (
                <input
                  className="input"
                  placeholder="หน่วย"
                  value={l.unitName}
                  onChange={(e) => update(l.key, { unitName: e.target.value })}
                  aria-label={`หน่วย ${idx + 1}`}
                  aria-invalid={!!errors[`u-${l.key}`]}
                />
              )}
              <input
                className="input text-right"
                type="number"
                min={0}
                step="0.01"
                placeholder="ราคา/หน่วย"
                value={l.unitPrice}
                onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                aria-label={`ราคาต่อหน่วย ${idx + 1}`}
              />
              <input
                className="input text-right"
                type="number"
                min={0}
                step="0.01"
                placeholder="ส่วนลด"
                value={l.discount}
                onChange={(e) => update(l.key, { discount: e.target.value })}
                aria-label={`ส่วนลด ${idx + 1}`}
              />
              <span className="flex items-center justify-end text-sm font-medium tabular-nums">
                {fmtMoney(lineTotal(l))}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setLines((ls) =>
                    ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls,
                  )
                }
                aria-label={`ลบรายการ ${idx + 1}`}
              >
                <Icon name="close" size={14} />
              </Button>
              {(errors[`d-${l.key}`] ||
                errors[`q-${l.key}`] ||
                errors[`u-${l.key}`]) && (
                <p className="text-xs text-danger md:col-span-6 xl:col-span-8">
                  {[
                    errors[`d-${l.key}`],
                    errors[`q-${l.key}`],
                    errors[`u-${l.key}`],
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          ))}
        </div>
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          onClick={() =>
            setLines((ls) => [
              ...ls,
              blank(Math.max(...ls.map((x) => x.key)) + 1),
            ])
          }
        >
          <Icon name="plus" size={14} /> เพิ่มรายการ
        </Button>
        <p className="mt-2 text-xs text-muted">
          เลือก “วัสดุในคลัง” เพื่อให้การรับสินค้าเพิ่มสต็อกอัตโนมัติ รายการที่ไม่ใช่วัสดุในคลัง (เช่น
          ค่าบริการ) จะนับเป็นค่าใช้จ่ายแต่ไม่เพิ่มสต็อก
        </p>
      </fieldset>

      <fieldset className="ml-auto grid max-w-sm gap-2 text-sm">
        <legend className="mb-2 text-base font-semibold">3. ยอดรวม</legend>
        <div className="flex justify-between">
          <span className="text-muted">รวมหลังหักส่วนลดรายการ</span>
          <span className="tabular-nums">{fmtMoney(subtotal)}</span>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span className="text-muted">ภาษี</span>
          <input
            type="number"
            min={0}
            step="0.01"
            className="input h-8 w-36 py-0 text-right"
            value={tax}
            onChange={(e) => setTax(e.target.value)}
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-muted">ค่าขนส่ง</span>
          <input
            type="number"
            min={0}
            step="0.01"
            className="input h-8 w-36 py-0 text-right"
            value={shipping}
            onChange={(e) => setShipping(e.target.value)}
          />
        </label>
        <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
          <span>ยอดรวมทั้งสิ้น</span>
          <span className="tabular-nums text-brand">{fmtMoney(grand)} บาท</span>
        </div>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink
          href={
            editing ? `/purchase-orders/${initial!.id}` : "/purchase-orders"
          }
          variant="secondary"
        >
          ยกเลิก
        </ButtonLink>
        {(!editing || initial!.status === "DRAFT") && (
          <Button
            variant="secondary"
            loading={save.loading}
            onClick={(e) => submit(e.currentTarget.form!, false)}
          >
            บันทึกร่าง
          </Button>
        )}
        <Button type="submit" loading={save.loading}>
          {editing && initial!.status === "PENDING_APPROVAL"
            ? "บันทึกการแก้ไข"
            : "ส่งขออนุมัติ"}
        </Button>
      </div>
    </form>
  );
}
