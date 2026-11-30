"use client";

import { useRouter } from "next/navigation";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface Req {
  id: string;
  docNo: string;
  purpose: string;
  items: {
    id: string;
    material: string;
    unit: string;
    issued: string;
    returnable: string;
  }[];
}
interface Mat {
  id: string;
  label: string;
  unit: string;
}

/**
 * Leftover return. With a requisition: one row per issued line (capped at what is still returnable).
 * Without one: pick any materials. Rows left blank or 0 are skipped; at least one row needs a quantity.
 */
export function MaterialReturnForm({
  requisitions,
  materials,
  presetId,
}: {
  requisitions: Req[];
  materials: Mat[];
  presetId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [reqId, setReqId] = useState(presetId ?? "");
  const [lines, setLines] = useState<
    Record<string, { used: string; ret: string; cond: string }>
  >({});
  const [free, setFree] = useState<
    { materialId: string; ret: string; cond: string }[]
  >([{ materialId: "", ret: "", cond: "USABLE" }]);
  const [note, setNote] = useState("");
  const [returnedAt, setReturnedAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const req = requisitions.find((r) => r.id === reqId);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; docNo: string }>("/api/material-returns", {
      body,
      idempotencyKey: key,
    }),
  );

  const set = (
    id: string,
    patch: Partial<{ used: string; ret: string; cond: string }>,
  ) =>
    setLines((l) => ({
      ...l,
      [id]: { ...(l[id] ?? { used: "", ret: "", cond: "USABLE" }), ...patch },
    }));
  const setFreeRow = (
    n: number,
    patch: Partial<{ materialId: string; ret: string; cond: string }>,
  ) =>
    setFree((rows) => rows.map((r, i) => (i === n ? { ...r, ...patch } : r)));
  const unitOf = (id: string) => materials.find((m) => m.id === id)?.unit ?? "";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let body: Record<string, unknown>;
    if (req) {
      // A line counts when something comes back, or when it was used up (used filled, returned 0 or blank).
      const items = req.items
        .filter(
          (i) => Number(lines[i.id]?.ret) > 0 || Number(lines[i.id]?.used) > 0,
        )
        .map((i) => ({
          requisitionItemId: i.id,
          returnQty: lines[i.id].ret || 0,
          usedQty: lines[i.id].used || 0,
          condition: lines[i.id].cond || "USABLE",
        }));
      if (items.length === 0)
        return setError("กรุณาระบุจำนวนที่ใช้ไปหรือที่นำมาคืนอย่างน้อย 1 รายการ");
      const over = req.items.find(
        (i) =>
          (Number(lines[i.id]?.ret) || 0) + (Number(lines[i.id]?.used) || 0) >
          Number(i.returnable),
      );
      if (over)
        return setError(
          `${over.material}: ใช้ไปรวมกับนำมาคืนได้ไม่เกิน ${Number(over.returnable).toLocaleString()} ${over.unit}`,
        );
      body = {
        requisitionId: req.id,
        note,
        items,
        returnedAt: backdateIso(returnedAt),
      };
    } else {
      const items = free
        .filter((r) => r.materialId && Number(r.ret) > 0)
        .map((r) => ({
          materialId: r.materialId,
          returnQty: r.ret,
          condition: r.cond,
        }));
      if (items.length === 0)
        return setError("กรุณาเลือกวัสดุและระบุจำนวนที่นำมาคืนอย่างน้อย 1 รายการ");
      if (new Set(items.map((i) => i.materialId)).size !== items.length)
        return setError("มีวัสดุซ้ำกัน กรุณารวมเป็นรายการเดียว");
      body = {
        requisitionId: null,
        note,
        items,
        returnedAt: backdateIso(returnedAt),
      };
    }
    try {
      const r = await save.run(body);
      if (!r) return;
      const usedUp =
        !!req && req.items.every((i) => !(Number(lines[i.id]?.ret) > 0));
      toast({
        tone: "success",
        title: usedUp ? "บันทึกการใช้หมดเรียบร้อย" : "ส่งใบคืนวัสดุเรียบร้อย",
        message: usedUp
          ? `${r.docNo} — ไม่มีวัสดุคืน ไม่ต้องรอตรวจรับ`
          : `${r.docNo} — รอเจ้าหน้าที่คลังตรวจรับ`,
      });
      router.replace(`/material-returns/${r.id}`); // the submitted form leaves history, so "back" goes to the list
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "บันทึกไม่สำเร็จ");
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="card space-y-6 p-4 sm:p-6">
      <FormField
        label="ใบเบิกอ้างอิง"
        htmlFor="requisition"
        hint="ไม่บังคับ · ถ้าอ้างอิงใบเบิก ระบบจะหักคืนให้งานนั้นและคุมไม่ให้คืนเกินที่เบิกไป"
      >
        <select
          id="requisition"
          className="input"
          value={reqId}
          onChange={(e) => setReqId(e.target.value)}
        >
          <option value="">ไม่อ้างอิงใบเบิก (เลือกวัสดุเอง)</option>
          {requisitions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.docNo} · {r.purpose}
            </option>
          ))}
        </select>
      </FormField>

      {req ? (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface text-xs text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">วัสดุ</th>
                <th className="px-3 py-2 text-right font-medium">เบิกเดิม</th>
                <th className="px-3 py-2 text-right font-medium">คืนได้อีก</th>
                <th className="w-28 px-3 py-2 text-right font-medium">ใช้ไป</th>
                <th className="w-28 px-3 py-2 text-right font-medium">
                  นำมาคืน
                </th>
                <th className="w-48 px-3 py-2 text-left font-medium">
                  สภาพของที่คืน
                </th>
              </tr>
            </thead>
            <tbody>
              {req.items.map((i) => (
                <tr key={i.id} className="border-t border-line/60">
                  <td className="px-3 py-2">
                    {i.material}{" "}
                    <span className="text-xs text-muted">({i.unit})</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(i.issued).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {Number(i.returnable).toLocaleString()}
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      className="input h-8 py-0 text-right"
                      value={lines[i.id]?.used ?? ""}
                      onChange={(e) => set(i.id, { used: e.target.value })}
                      aria-label={`ใช้ไป ${i.material}`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min={0}
                      max={i.returnable}
                      step="any"
                      className="input h-8 py-0 text-right"
                      value={lines[i.id]?.ret ?? ""}
                      onChange={(e) => set(i.id, { ret: e.target.value })}
                      aria-label={`นำมาคืน ${i.material}`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <ConditionSelect
                      value={lines[i.id]?.cond ?? "USABLE"}
                      disabled={!(Number(lines[i.id]?.ret) > 0)}
                      onChange={(v) => set(i.id, { cond: v })}
                      label={i.material}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line/60 px-3 py-2 text-xs text-muted">
            ใช้หมดแล้วไม่ต้องคืน: ใส่จำนวน “ใช้ไป” แล้วเว้น “นำมาคืน” เป็น 0 ได้
            (ไม่ต้องรอคลังตรวจรับ) · รายการที่ไม่เกี่ยวเว้นว่างได้
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full text-sm">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">วัสดุ</th>
                  <th className="w-36 px-3 py-2 text-right font-medium">
                    นำมาคืน
                  </th>
                  <th className="w-48 px-3 py-2 text-left font-medium">
                    สภาพของที่คืน
                  </th>
                  <th className="w-12 px-3 py-2" aria-label="ลบ" />
                </tr>
              </thead>
              <tbody>
                {free.map((r, n) => (
                  <tr key={n} className="border-t border-line/60">
                    <td className="px-3 py-2">
                      <select
                        className="input h-8 py-0"
                        value={r.materialId}
                        onChange={(e) =>
                          setFreeRow(n, { materialId: e.target.value })
                        }
                        aria-label={`วัสดุรายการที่ ${n + 1}`}
                      >
                        <option value="">เลือกวัสดุ</option>
                        {materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          className="input h-8 py-0 text-right"
                          value={r.ret}
                          onChange={(e) =>
                            setFreeRow(n, { ret: e.target.value })
                          }
                          aria-label={`นำมาคืนรายการที่ ${n + 1}`}
                        />
                        <span className="w-10 shrink-0 text-xs text-muted">
                          {unitOf(r.materialId)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <ConditionSelect
                        value={r.cond}
                        onChange={(v) => setFreeRow(n, { cond: v })}
                        label={`รายการที่ ${n + 1}`}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {free.length > 1 && (
                        <button
                          type="button"
                          className="rounded px-2 py-1 text-muted hover:bg-surface-2 hover:text-danger"
                          onClick={() =>
                            setFree((rows) => rows.filter((_, i) => i !== n))
                          }
                          aria-label={`ลบรายการที่ ${n + 1}`}
                        >
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              setFree((rows) => [
                ...rows,
                { materialId: "", ret: "", cond: "USABLE" },
              ])
            }
          >
            เพิ่มรายการ
          </Button>
          <p className="text-xs text-muted">
            ไม่อ้างอิงใบเบิก: คิดมูลค่าตามราคาต่อหน่วยของวัสดุ และไม่หักคืนให้งานใด ·
            แถวที่ว่างจะถูกข้าม
          </p>
        </div>
      )}

      <BackdateField
        id="returnedAt"
        label="วันเวลาที่คืน"
        value={returnedAt}
        onChange={setReturnedAt}
        hint="เว้นว่าง = ตอนนี้ · ลงย้อนหลังได้เมื่อกรอกจากใบคืนกระดาษ (ห้ามเป็นวันในอนาคต)"
      />
      <FormField label="หมายเหตุ" htmlFor="note">
        <input
          id="note"
          className="input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
        />
      </FormField>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <ButtonLink href="/material-returns" variant="secondary">
          ยกเลิก
        </ButtonLink>
        <Button type="submit" loading={save.loading}>
          ส่งใบคืนวัสดุ
        </Button>
      </div>
    </form>
  );
}

/** The returner's call on the returned quantity; the warehouse confirms it on inspection. */
function ConditionSelect({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <select
      className="input h-8 py-0"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      aria-label={`สภาพของที่คืน ${label}`}
    >
      <option value="USABLE">นำกลับมาใช้ใหม่ได้</option>
      <option value="DAMAGED">ใช้ไม่ได้ (เสียหาย)</option>
    </select>
  );
}
