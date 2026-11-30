"use client";

import { useState } from "react";
import { ActionMenu } from "@/components/ui/action-dialog";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";

interface Item {
  id: string;
  label: string;
  conditionBefore: string;
}

export function LoanActions({
  id,
  items,
  can,
}: {
  id: string;
  items: Item[];
  can: {
    edit: boolean;
    submit: boolean;
    approve: boolean;
    cancel: boolean;
    issue: boolean;
    return: boolean;
  };
}) {
  const [conditions, setConditions] = useState<Record<string, string>>({});
  const [issuedAt, setIssuedAt] = useState("");
  const base = `/api/loans/${id}`;

  return (
    <ActionMenu
      items={[
        {
          kind: "action",
          show: can.submit,
          primary: can.submit,
          spec: { label: "ส่งขออนุมัติ", endpoint: `${base}/submit`, text: "note" },
        },
        {
          kind: "action",
          show: can.approve,
          primary: can.approve,
          spec: {
            label: "อนุมัติ",
            title: "อนุมัติใบยืม",
            endpoint: `${base}/approve`,
            text: "note",
            description:
              "ระบบจะตรวจสอบอีกครั้งว่าอุปกรณ์ทุกชิ้นยังพร้อมให้ยืม และจองไว้ให้ใบยืมนี้",
          },
        },
        {
          kind: "action",
          show: can.issue,
          primary: can.issue,
          spec: {
            label: "จ่ายอุปกรณ์",
            title: "จ่ายอุปกรณ์ให้ผู้ยืม",
            endpoint: `${base}/issue`,
            text: "note",
            size: "lg",
            description:
              "บันทึกสภาพอุปกรณ์ก่อนส่งมอบ เมื่อยืนยันแล้วสถานะอุปกรณ์จะเป็น “ถูกยืม”",
            onOpen: () => {
              setConditions(
                Object.fromEntries(items.map((i) => [i.id, i.conditionBefore])),
              );
              setIssuedAt("");
            },
            body: () => ({
              items: items.map((i) => ({
                loanItemId: i.id,
                conditionBefore: conditions[i.id],
              })),
              issuedAt: backdateIso(issuedAt),
            }),
            children: (
              <div className="space-y-4">
                <BackdateField
                  id="loanIssuedAt"
                  label="วันเวลาที่จ่ายอุปกรณ์จริง"
                  value={issuedAt}
                  onChange={setIssuedAt}
                />
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-sm">
                    <thead className="bg-surface text-[13px] text-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">
                          อุปกรณ์
                        </th>
                        <th className="w-36 px-3 py-2 text-left font-medium text-fg">
                          สภาพก่อนยืม
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr key={i.id} className="border-t border-line">
                          <td className="px-3 py-2.5">{i.label}</td>
                          <td className="px-3 py-2">
                            <select
                              className="input h-9 py-0"
                              aria-label={`สภาพก่อนยืม ${i.label}`}
                              value={conditions[i.id] ?? i.conditionBefore}
                              onChange={(e) =>
                                setConditions((c) => ({
                                  ...c,
                                  [i.id]: e.target.value,
                                }))
                              }
                            >
                              <option value="GOOD">ดี</option>
                              <option value="FAIR">พอใช้</option>
                              <option value="DAMAGED">ชำรุด</option>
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
          kind: "link",
          show: can.return,
          primary: can.return,
          label: "คืนอุปกรณ์",
          href: `/loans/${id}/return`,
        },
        {
          kind: "link",
          show: can.edit,
          label: "แก้ไขใบยืม",
          href: `/loans/${id}/edit`,
        },
        {
          kind: "action",
          show: can.approve,
          spec: {
            label: "ไม่อนุมัติ",
            title: "ไม่อนุมัติใบยืม",
            endpoint: `${base}/reject`,
            text: "reason",
            danger: true,
          },
        },
        {
          kind: "action",
          show: can.cancel,
          spec: {
            label: "ยกเลิกใบยืม",
            endpoint: `${base}/cancel`,
            text: "reason",
            danger: true,
          },
        },
      ]}
    />
  );
}
