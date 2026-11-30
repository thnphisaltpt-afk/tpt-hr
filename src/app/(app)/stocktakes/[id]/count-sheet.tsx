"use client";

import { useRouter } from "next/navigation";
import { parsePackQty, type Pack } from "@/lib/pack";
import { useState } from "react";
import { ActionButton } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

export interface SheetItem {
  id: string;
  code: string;
  name: string;
  unit: string;
  systemQty: string;
  countedQty: string | null;
  reason: string | null;
  /** Pack units (v1.37): counts may be typed as "3 กล่อง 7". */
  packs?: Pack[];
}

/**
 * Count entry (SRS 7.3 steps 3–6). Saving counts never changes stock. Variance is shown live;
 * a reason is required for every non-zero variance before the sheet can be submitted.
 */
export function CountSheet({
  id,
  kind,
  items,
  editable,
}: {
  id: string;
  kind: "MATERIAL" | "EQUIPMENT";
  items: SheetItem[];
  editable: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      items.map((i) => [
        i.id,
        { counted: i.countedQty ?? "", reason: i.reason ?? "" },
      ]),
    ),
  );
  const [dirty, setDirty] = useState(false);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch(`/api/stocktakes/${id}/counts`, { body, idempotencyKey: key }),
  );
  const isEq = kind === "EQUIPMENT";

  const set = (
    k: string,
    patch: Partial<{ counted: string; reason: string }>,
  ) => {
    setRows((r) => ({ ...r, [k]: { ...r[k], ...patch } }));
    setDirty(true);
  };
  /** The count in the base unit: a plain number, or packs and units such as "3 กล่อง 7" (null = cannot read). */
  const countOf = (i: SheetItem) =>
    isEq ? Number(rows[i.id].counted) : parsePackQty(rows[i.id].counted, i.unit, i.packs ?? []);
  const variance = (i: SheetItem) => {
    if (rows[i.id].counted === "") return null;
    const c = countOf(i);
    return c == null ? null : c - Number(i.systemQty);
  };

  async function saveCounts() {
    const unreadable = items.filter((i) => rows[i.id].counted !== "" && countOf(i) == null);
    if (unreadable.length)
      return toast({ tone: "error", title: "อ่านจำนวนไม่ได้", message: `${unreadable.map((i) => i.code).join(", ")} — พิมพ์เป็นตัวเลข หรือเช่น “3 ${unreadable[0].packs?.[0]?.name ?? "กล่อง"} 7”` });
    const lines = items
      .filter((i) => rows[i.id].counted !== "")
      .map((i) => ({
        itemId: i.id,
        countedQty: countOf(i),
        varianceReason: rows[i.id].reason || null,
      }));
    if (lines.length === 0)
      return toast({ tone: "error", title: "ยังไม่ได้กรอกจำนวนที่นับได้" });
    try {
      await save.run({ items: lines });
      setDirty(false);
      toast({
        tone: "success",
        title: `บันทึกผลนับ ${lines.length} รายการแล้ว`,
        message: "ยอดสต็อกยังไม่เปลี่ยนจนกว่าจะอนุมัติ",
      });
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "บันทึกไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  const counted = items.filter((i) => rows[i.id].counted !== "").length;
  const missingReason = items.filter(
    (i) => (variance(i) ?? 0) !== 0 && !rows[i.id].reason.trim(),
  ).length;

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface text-[13px] text-muted">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">
                {isEq ? "อุปกรณ์" : "วัสดุ"}
              </th>
              <th className="px-4 py-2.5 text-right font-medium">ตามระบบ</th>
              <th className="w-32 px-4 py-2.5 text-right font-medium">
                {isEq ? "ผลตรวจ" : "นับได้จริง"}
              </th>
              <th className="px-4 py-2.5 text-right font-medium">ผลต่าง</th>
              <th className="min-w-[12rem] px-4 py-2.5 text-left font-medium">
                สาเหตุของผลต่าง
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const v = variance(i);
              return (
                <tr
                  key={i.id}
                  className={`border-t border-line ${v ? "bg-warning/5" : ""}`}
                >
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-xs text-brand">
                      {i.code}
                    </span>{" "}
                    {i.name}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {isEq
                      ? Number(i.systemQty)
                        ? "ควรพบ"
                        : "สูญหาย"
                      : `${Number(i.systemQty).toLocaleString()} ${i.unit}`}
                  </td>
                  <td className="px-4 py-2.5">
                    {!editable ? (
                      <span className="block text-right tabular-nums">
                        {rows[i.id].counted === ""
                          ? "-"
                          : isEq
                            ? rows[i.id].counted === "1"
                              ? "พบ"
                              : "ไม่พบ"
                            : Number(rows[i.id].counted).toLocaleString()}
                      </span>
                    ) : isEq ? (
                      <select
                        className="input h-9 py-0"
                        value={rows[i.id].counted}
                        onChange={(e) => set(i.id, { counted: e.target.value })}
                        aria-label={`ผลตรวจ ${i.code}`}
                      >
                        <option value="">-</option>
                        <option value="1">พบ</option>
                        <option value="0">ไม่พบ</option>
                      </select>
                    ) : (
                      <>
                        <input
                          type={i.packs?.length ? "text" : "number"}
                          inputMode="decimal"
                          min={0}
                          step="any"
                          className="input h-9 py-0 text-right"
                          value={rows[i.id].counted}
                          onChange={(e) => set(i.id, { counted: e.target.value })}
                          placeholder={i.packs?.length ? `เช่น 3 ${i.packs[i.packs.length - 1].name} 5` : undefined}
                          aria-label={`นับได้ ${i.code}`}
                          aria-invalid={rows[i.id].counted !== "" && countOf(i) == null}
                        />
                        {i.packs?.length && rows[i.id].counted !== "" && !/^d+(.d+)?$/.test(rows[i.id].counted.trim()) && (
                          <span className={`mt-0.5 block text-right text-[11px] ${countOf(i) == null ? "text-danger" : "text-muted"}`}>
                            {countOf(i) == null ? "อ่านไม่ได้" : `= ${countOf(i)!.toLocaleString("th-TH")} ${i.unit}`}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-medium tabular-nums ${v ? (v < 0 ? "text-danger" : "text-warning") : "text-muted"}`}
                  >
                    {v === null
                      ? "-"
                      : v > 0
                        ? `+${v.toLocaleString()}`
                        : v.toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5">
                    {editable ? (
                      <input
                        className="input h-9 py-0"
                        value={rows[i.id].reason}
                        onChange={(e) => set(i.id, { reason: e.target.value })}
                        placeholder={v ? "จำเป็นเมื่อมีผลต่าง" : ""}
                        aria-invalid={!!v && !rows[i.id].reason.trim()}
                        aria-label={`สาเหตุ ${i.code}`}
                        maxLength={500}
                      />
                    ) : (
                      <span className="text-muted">
                        {rows[i.id].reason || "-"}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3">
          <span className="text-sm text-muted">
            นับแล้ว {counted}/{items.length}
            {missingReason > 0 && (
              <span className="text-warning">
                {" "}
                · ยังไม่ระบุสาเหตุ {missingReason} รายการ
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={save.loading}
              onClick={saveCounts}
            >
              บันทึกผลนับ
            </Button>
            <ActionButton
              variant="primary"
              spec={{
                label: "ส่งตรวจสอบ",
                endpoint: `/api/stocktakes/${id}/submit`,
                description: dirty
                  ? "มีผลนับที่ยังไม่ได้บันทึก กรุณากด “บันทึกผลนับ” ก่อน"
                  : "ส่งผลนับให้ผู้มีสิทธิ์อนุมัติ หลังส่งแล้วจะแก้ไขผลนับไม่ได้",
                body: () => (dirty ? "กรุณาบันทึกผลนับก่อนส่งตรวจสอบ" : {}),
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
