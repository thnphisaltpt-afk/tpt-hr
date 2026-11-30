"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { fmtMoney, fmtNumber } from "@/lib/format";
import type { ReorderLine } from "@/services/reorder";

interface Row {
  on: boolean;
  qty: string;
  price: string;
  supplierId: string;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Tick, adjust and turn low-stock materials into draft purchase orders, one per shop. */
export function ReorderTable({
  lines,
  suppliers,
  canCreate,
}: {
  lines: ReorderLine[];
  suppliers: { id: string; name: string }[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      lines.map((l) => [
        l.materialId,
        {
          on: l.suggested > 0,
          qty: String(l.suggested || ""),
          price: String(l.unitPrice),
          supplierId: l.supplierId ?? "",
        },
      ]),
    ),
  );
  const [vat, setVat] = useState(true);
  const [error, setError] = useState<string>();
  const create = useMutation((key: string, body: unknown) =>
    apiFetch<{ created: { id: string; docNo: string }[] }>(
      "/api/purchase-orders/reorder",
      { method: "POST", body, idempotencyKey: key },
    ),
  );
  const set = (id: string, patch: Partial<Row>) =>
    setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  const name = new Map(suppliers.map((s) => [s.id, s.name]));

  const picked = lines.filter((l) => rows[l.materialId].on);
  const groups = useMemo(() => {
    const g = new Map<string, { count: number; subtotal: number }>();
    for (const l of picked) {
      const r = rows[l.materialId];
      const k = r.supplierId || "";
      const x = g.get(k) ?? { count: 0, subtotal: 0 };
      x.count++;
      x.subtotal += r2(Number(r.qty || 0) * Number(r.price || 0));
      g.set(k, x);
    }
    return [...g];
  }, [picked, rows]);
  const subtotal = groups.reduce((s, [, g]) => s + g.subtotal, 0);
  const tax = vat ? r2(subtotal * 0.07) : 0;

  async function submit() {
    setError(undefined);
    if (!picked.length) return setError("กรุณาเลือกรายการอย่างน้อย 1 รายการ");
    const missing = picked.filter((l) => !rows[l.materialId].supplierId);
    if (missing.length)
      return setError(
        `ยังไม่ได้เลือกร้านค้า: ${missing.map((l) => l.code).join(", ")}`,
      );
    const bad = picked.filter((l) => !(Number(rows[l.materialId].qty) > 0));
    if (bad.length)
      return setError(`จำนวนต้องมากกว่า 0: ${bad.map((l) => l.code).join(", ")}`);
    try {
      const r = await create.run({
        vat,
        lines: picked.map((l) => ({
          materialId: l.materialId,
          supplierId: rows[l.materialId].supplierId,
          qty: rows[l.materialId].qty,
          unitPrice: rows[l.materialId].price || 0,
        })),
      });
      if (!r) return;
      toast({
        tone: "success",
        title: `สร้างใบสั่งซื้อฉบับร่าง ${r.created.length} ใบ`,
        message: r.created.map((c) => c.docNo).join(", "),
      });
      router.push(
        r.created.length === 1
          ? `/purchase-orders/${r.created[0].id}`
          : "/purchase-orders?status=DRAFT",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "สร้างใบสั่งซื้อไม่สำเร็จ");
    }
  }

  if (!lines.length)
    return (
      <EmptyState
        title="ไม่มีวัสดุที่ใกล้หมด"
        description="วัสดุทุกรายการยังมีมากกว่าจำนวนขั้นต่ำ"
      />
    );

  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[800px] text-sm">
          <thead className="bg-surface text-left text-xs text-muted">
            <tr className="[&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
              <th className="w-10">
                <input
                  type="checkbox"
                  aria-label="เลือกทั้งหมด"
                  className="accent-[rgb(var(--brand))]"
                  checked={picked.length === lines.length}
                  onChange={(e) =>
                    setRows((r) =>
                      Object.fromEntries(
                        Object.entries(r).map(([k, v]) => [
                          k,
                          { ...v, on: e.target.checked },
                        ]),
                      ),
                    )
                  }
                />
              </th>
              <th>วัสดุ</th>
              <th className="text-right">คงเหลือ / ขั้นต่ำ</th>
              <th className="text-right">สั่งไว้แล้ว</th>
              <th className="w-24 text-right">จำนวนที่สั่ง</th>
              <th className="w-24 text-right">ราคา/หน่วย</th>
              <th className="w-44">ร้านค้า</th>
              <th className="text-right">รวม</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map((l) => {
              const r = rows[l.materialId];
              return (
                <tr key={l.materialId} className={r.on ? "" : "opacity-60"}>
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={`เลือก ${l.code}`}
                      className="accent-[rgb(var(--brand))]"
                      checked={r.on}
                      onChange={(e) =>
                        set(l.materialId, { on: e.target.checked })
                      }
                    />
                  </td>
                  <td className="px-2 py-2">
                    <Link
                      href={`/materials/${l.materialId}`}
                      className="font-mono text-xs text-brand hover:underline"
                    >
                      {l.code}
                    </Link>
                    <span className="block font-medium">{l.name}</span>
                    <span className="text-xs text-muted">{l.category}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    <span
                      className={
                        l.outOfStock
                          ? "font-semibold text-danger"
                          : "font-semibold text-warning"
                      }
                    >
                      {fmtNumber(l.onHand)}
                    </span>{" "}
                    / {fmtNumber(l.min)} {l.unit}
                    {l.outOfStock && (
                      <span className="block">
                        <Badge tone="danger">หมด</Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {l.onOrder > 0 ? (
                      <>
                        {fmtNumber(l.onOrder)} {l.unit}
                        <span className="block font-mono text-[11px] text-muted">
                          {l.onOrderDocs.join(", ")}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">-</span>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      aria-label={`จำนวนที่สั่ง ${l.code}`}
                      className="input h-9 py-0 text-right"
                      value={r.qty}
                      onChange={(e) =>
                        set(l.materialId, { qty: e.target.value, on: true })
                      }
                    />
                    <span className="mt-0.5 block text-right text-[11px] text-muted">
                      แนะนำ {fmtNumber(l.suggested)}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`ราคา ${l.code}`}
                      className="input h-9 py-0 text-right"
                      value={r.price}
                      onChange={(e) =>
                        set(l.materialId, { price: e.target.value })
                      }
                    />
                    <span className="mt-0.5 block text-right text-[11px] text-muted">
                      {l.priceFrom === "last-po"
                        ? "ราคาซื้อครั้งล่าสุด"
                        : "ราคาในทะเบียนวัสดุ"}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`ร้านค้า ${l.code}`}
                      className="input h-9 py-0"
                      value={r.supplierId}
                      onChange={(e) =>
                        set(l.materialId, { supplierId: e.target.value })
                      }
                    >
                      <option value="">- เลือกร้านค้า -</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                    {r.on
                      ? fmtMoney(r2(Number(r.qty || 0) * Number(r.price || 0)))
                      : "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card flex flex-col gap-4 p-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 text-sm">
          <p className="font-semibold">
            จะได้ใบสั่งซื้อฉบับร่าง {groups.filter(([k]) => k).length} ใบ (แยกตามร้าน)
          </p>
          <ul className="mt-1 space-y-0.5 text-muted">
            {groups.map(([k, g]) => (
              <li key={k || "none"} className={k ? "" : "text-danger"}>
                {k ? name.get(k) : "ยังไม่ได้เลือกร้าน"} · {g.count} รายการ ·{" "}
                {fmtMoney(g.subtotal)} บาท
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0 space-y-1 text-sm lg:text-right">
          <label className="flex items-center gap-2 lg:justify-end">
            <input
              type="checkbox"
              checked={vat}
              onChange={(e) => setVat(e.target.checked)}
              className="accent-[rgb(var(--brand))]"
            />
            คิดภาษีมูลค่าเพิ่ม 7%
          </label>
          <p className="tabular-nums">
            รวม {fmtMoney(subtotal)} {vat && <>+ VAT {fmtMoney(tax)}</>} ={" "}
            <b className="text-base">{fmtMoney(r2(subtotal + tax))}</b> บาท
          </p>
          {canCreate ? (
            <Button
              onClick={submit}
              loading={create.loading}
              disabled={!picked.length}
            >
              สร้างใบสั่งซื้อ ({picked.length} รายการ)
            </Button>
          ) : (
            <p className="text-xs text-muted">ต้องมีสิทธิ์สร้างใบสั่งซื้อจึงจะกดสร้างได้</p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
