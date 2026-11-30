"use client";

import { useState } from "react";
import { ActionMenu } from "@/components/ui/action-dialog";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";

interface Item {
  id: string;
  label: string;
  unit: string;
  returnQty: string;
  /** What the returner reported; preselected for the warehouse. */
  condition?: string | null;
}

/** Warehouse inspection: accepted quantity and condition per line; only usable quantity enters stock (A9). */
export function MaterialReturnActions({
  id,
  items,
}: {
  id: string;
  items: Item[];
}) {
  const [lines, setLines] = useState<
    Record<string, { qty: string; condition: string }>
  >({});
  const [acceptedAt, setAcceptedAt] = useState("");
  const set = (k: string, patch: Partial<{ qty: string; condition: string }>) =>
    setLines((l) => ({ ...l, [k]: { ...l[k], ...patch } }));

  return (
    <ActionMenu
      items={[
        {
          kind: "action",
          primary: true,
          spec: {
            label: "ตรวจรับ",
            title: "ตรวจรับวัสดุคืน",
            endpoint: `/api/material-returns/${id}/accept`,
            text: "note",
            size: "lg",
            description:
              "ระบุจำนวนที่รับคืนได้จริงและสภาพ เฉพาะที่ “นำกลับมาใช้ใหม่ได้” จะเข้าสต็อกของใช้ซ้ำ (แยกจากของใหม่)",
            onOpen: () => {
              setLines(
                Object.fromEntries(
                  items.map((i) => [
                    i.id,
                    { qty: i.returnQty, condition: i.condition ?? "USABLE" },
                  ]),
                ),
              );
              setAcceptedAt("");
            },
            body: () => {
              const bad = items.find(
                (i) =>
                  !(Number(lines[i.id]?.qty) >= 0) ||
                  Number(lines[i.id]?.qty) > Number(i.returnQty),
              );
              if (bad)
                return `${bad.label}: จำนวนรับคืนต้องอยู่ระหว่าง 0 ถึง ${Number(bad.returnQty).toLocaleString()}`;
              return {
                items: items.map((i) => ({
                  itemId: i.id,
                  acceptedQty: lines[i.id].qty,
                  condition: lines[i.id].condition,
                })),
                acceptedAt: backdateIso(acceptedAt),
              };
            },
            children: (
              <div className="space-y-4">
                <BackdateField
                  id="acceptedAt"
                  label="วันเวลาที่ตรวจรับจริง"
                  value={acceptedAt}
                  onChange={setAcceptedAt}
                />
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-sm">
                    <thead className="bg-surface text-[13px] text-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">
                          รายการ
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          นำมาคืน
                        </th>
                        <th className="w-28 px-3 py-2 text-right font-medium text-fg">
                          รับคืนจริง
                        </th>
                        <th className="w-44 px-3 py-2 text-left font-medium text-fg">
                          สภาพ
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr key={i.id} className="border-t border-line">
                          <td className="px-3 py-2.5">
                            {i.label}{" "}
                            <span className="text-xs text-muted">
                              ({i.unit})
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                            {Number(i.returnQty).toLocaleString()}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              max={i.returnQty}
                              step="any"
                              className="input h-9 py-0 text-right font-medium"
                              value={lines[i.id]?.qty ?? ""}
                              onChange={(e) =>
                                set(i.id, { qty: e.target.value })
                              }
                              aria-label={`รับคืนจริง ${i.label}`}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select
                              className="input h-9 py-0"
                              value={lines[i.id]?.condition ?? "USABLE"}
                              onChange={(e) =>
                                set(i.id, { condition: e.target.value })
                              }
                              aria-label={`สภาพ ${i.label}`}
                            >
                              <option value="USABLE">นำกลับมาใช้ใหม่ได้</option>
                              <option value="DAMAGED">
                                เสียหาย (ไม่เข้าสต็อก)
                              </option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ),
          },
        },
        {
          kind: "action",
          spec: {
            label: "ไม่รับคืน",
            endpoint: `/api/material-returns/${id}/reject`,
            text: "reason",
            danger: true,
          },
        },
      ]}
    />
  );
}
