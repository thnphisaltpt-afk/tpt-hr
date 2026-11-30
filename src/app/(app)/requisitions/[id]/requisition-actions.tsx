"use client";

import { useState } from "react";
import { ActionMenu, QtyTable } from "@/components/ui/action-dialog";
import { BackdateField, backdateIso } from "@/components/ui/backdate-field";

interface Item {
  id: string;
  label: string;
  unit: string;
  requested: string;
  approved: string | null;
  issued: string;
  onHand: string;
}

interface EquipmentItem {
  id: string;
  label: string;
  conditionBefore: string;
}

/** Next step as the one primary button; the rest under "⋯". Materials and equipment of the document share one menu. */
export function RequisitionActions({
  id,
  items,
  loan,
  can,
}: {
  id: string;
  items: Item[];
  loan: { id: string; items: EquipmentItem[] } | null;
  can: {
    edit: boolean;
    submit: boolean;
    approve: boolean;
    cancel: boolean;
    issue: boolean;
    issueEquipment: boolean;
    returnEquipment: boolean;
    createReturn: boolean;
    duplicate?: boolean;
  };
}) {
  const [approveQty, setApproveQty] = useState<Record<string, string>>({});
  const [issueQty, setIssueQty] = useState<Record<string, string>>({});
  const [conditions, setConditions] = useState<Record<string, string>>({});
  const [issuedAt, setIssuedAt] = useState("");
  const base = `/api/requisitions/${id}`;
  const remaining = (i: Item) =>
    Math.max(0, Number(i.approved ?? 0) - Number(i.issued));
  const fmt = (v: number | string) => Number(v).toLocaleString();
  const equipmentNote = loan
    ? `อุปกรณ์ ${loan.items.length} รายการจะถูกตรวจสอบความพร้อมอีกครั้งและจองไว้ให้ใบเบิกนี้`
    : "";

  return (
    <ActionMenu
      items={[
        {
          kind: "action",
          show: can.submit,
          primary: can.submit,
          spec: {
            label: "ส่งขออนุมัติ",
            endpoint: `${base}/submit`,
            description: "ส่งให้ผู้มีสิทธิ์อนุมัติพิจารณา",
          },
        },
        {
          kind: "action",
          show: can.approve,
          primary: can.approve,
          spec: {
            label: "อนุมัติ",
            title: "อนุมัติใบเบิก",
            endpoint: `${base}/approve`,
            text: "note",
            size: items.length ? "lg" : "md",
            description: [
              items.length ? "ปรับลดจำนวนวัสดุที่อนุมัติได้ การอนุมัติยังไม่ตัดสต็อก" : "",
              equipmentNote,
            ]
              .filter(Boolean)
              .join(" · "),
            onOpen: () =>
              setApproveQty(
                Object.fromEntries(items.map((i) => [i.id, i.requested])),
              ),
            body: () => {
              if (!items.length) return {};
              const bad = items.find(
                (i) =>
                  !(Number(approveQty[i.id]) >= 0) ||
                  Number(approveQty[i.id]) > Number(i.requested),
              );
              if (bad)
                return `จำนวนที่อนุมัติของ ${bad.label} ต้องอยู่ระหว่าง 0 ถึง ${fmt(bad.requested)}`;
              return {
                items: items.map((i) => ({
                  itemId: i.id,
                  approvedQty: approveQty[i.id],
                })),
              };
            },
            children: items.length ? (
              <QtyTable
                qtyLabel="อนุมัติ"
                infoHeaders={["ขอ", "คงเหลือในคลัง"]}
                values={approveQty}
                onChange={(k, v) => setApproveQty((s) => ({ ...s, [k]: v }))}
                rows={items.map((i) => ({
                  id: i.id,
                  label: i.label,
                  unit: i.unit,
                  info: [Number(i.requested), Number(i.onHand)],
                  max: i.requested,
                }))}
              />
            ) : undefined,
          },
        },
        {
          kind: "action",
          show: can.issue,
          primary: can.issue,
          spec: {
            label: "จ่ายวัสดุ",
            title: "จ่ายวัสดุตามใบเบิก",
            endpoint: `${base}/issue`,
            text: "note",
            size: "lg",
            description: "สต็อกลดตามจำนวนที่จ่ายจริง จ่ายบางส่วนก่อนได้",
            onOpen: () => {
              setIssueQty(
                Object.fromEntries(
                  items.map((i) => [
                    i.id,
                    String(Math.min(remaining(i), Number(i.onHand))),
                  ]),
                ),
              );
              setIssuedAt("");
            },
            body: () => {
              const lines = items
                .filter((i) => Number(issueQty[i.id]) > 0)
                .map((i) => ({ itemId: i.id, qty: issueQty[i.id] }));
              if (lines.length === 0) return "กรุณาระบุจำนวนที่จ่ายอย่างน้อย 1 รายการ";
              const over = items.find(
                (i) => Number(issueQty[i.id]) > remaining(i),
              );
              if (over)
                return `${over.label} จ่ายได้ไม่เกิน ${fmt(remaining(over))}`;
              return { lines, issuedAt: backdateIso(issuedAt) };
            },
            children: (
              <div className="space-y-4">
                <BackdateField
                  id="issuedAt"
                  label="วันเวลาที่จ่ายจริง"
                  value={issuedAt}
                  onChange={setIssuedAt}
                />
                <QtyTable
                  qtyLabel="จ่ายครั้งนี้"
                  infoHeaders={["อนุมัติ", "จ่ายแล้ว", "ค้างจ่าย", "คงเหลือในคลัง"]}
                  values={issueQty}
                  onChange={(k, v) => setIssueQty((s) => ({ ...s, [k]: v }))}
                  rows={items
                    .filter((i) => remaining(i) > 0)
                    .map((i) => ({
                      id: i.id,
                      label: i.label,
                      unit: i.unit,
                      info: [
                        Number(i.approved ?? 0),
                        Number(i.issued),
                        remaining(i),
                        Number(i.onHand),
                      ],
                      max: String(remaining(i)),
                    }))}
                />
              </div>
            ),
          },
        },
        {
          kind: "action",
          show: can.issueEquipment && !!loan,
          primary: can.issueEquipment && !can.issue,
          spec: {
            label: "จ่ายอุปกรณ์",
            title: "จ่ายอุปกรณ์ให้ผู้เบิก",
            endpoint: `/api/loans/${loan?.id}/issue`,
            text: "note",
            size: "lg",
            description:
              "บันทึกสภาพอุปกรณ์ก่อนส่งมอบ เมื่อยืนยันแล้วสถานะอุปกรณ์จะเป็น “ถูกยืม”",
            onOpen: () => {
              setConditions(
                Object.fromEntries(
                  (loan?.items ?? []).map((i) => [i.id, i.conditionBefore]),
                ),
              );
              setIssuedAt("");
            },
            body: () => ({
              items: (loan?.items ?? []).map((i) => ({
                loanItemId: i.id,
                conditionBefore: conditions[i.id],
              })),
              issuedAt: backdateIso(issuedAt),
            }),
            children: (
              <div className="space-y-4">
                <BackdateField
                  id="eqIssuedAt"
                  label="วันเวลาที่จ่ายอุปกรณ์จริง"
                  value={issuedAt}
                  onChange={setIssuedAt}
                />
                <div className="scroll-thin overflow-x-auto rounded-lg border border-line">
                  <table className="w-full text-sm">
                    <thead className="bg-surface text-[12px] text-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold">
                          อุปกรณ์
                        </th>
                        <th className="w-36 px-3 py-2 text-left font-semibold text-fg">
                          สภาพก่อนยืม
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(loan?.items ?? []).map((i) => (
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
          show: can.returnEquipment && !!loan,
          primary: can.returnEquipment && !can.issue && !can.issueEquipment,
          label: "รับคืนอุปกรณ์",
          href: `/loans/${loan?.id}/return`,
          icon: "return",
        },
        {
          kind: "link",
          show: can.createReturn,
          primary:
            can.createReturn &&
            !can.issue &&
            !can.issueEquipment &&
            !can.returnEquipment,
          label: "คืนวัสดุเหลือใช้",
          href: `/material-returns/new?requisitionId=${id}`,
          icon: "return",
        },
        {
          kind: "link",
          show: can.edit,
          label: "แก้ไขใบเบิก",
          href: `/requisitions/${id}/edit`,
          icon: "edit",
        },
        {
          kind: "link",
          show: !!can.duplicate,
          label: "ทำซ้ำใบนี้ (สร้างใบใหม่)",
          href: `/requisitions/new?copy=${id}`,
          icon: "plus",
        },
        {
          kind: "action",
          show: can.approve,
          spec: {
            label: "ไม่อนุมัติ",
            endpoint: `${base}/reject`,
            text: "reason",
            danger: true,
          },
        },
        {
          kind: "action",
          show: can.cancel,
          spec: {
            label: "ยกเลิกใบเบิก",
            endpoint: `${base}/cancel`,
            text: "reason",
            danger: true,
          },
        },
      ]}
    />
  );
}
