"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionMenu, QtyTable } from "@/components/ui/action-dialog";
import { FormField } from "@/components/ui/form-field";
import { TagListInput } from "@/components/ui/tag-list-input";
import { useToast } from "@/components/ui/toast";
import { newKey } from "@/lib/client-api";

interface Item {
  id: string;
  label: string;
  unit: string;
  ordered: string;
  received: string;
  stocked: boolean;
  /** Base units per ordered unit and the base unit name (v1.37 pack units), for the "เข้าสต็อก" check. */
  factor?: number;
  baseUnit?: string;
}

export function PurchaseOrderActions({
  id,
  items,
  now,
  partlyReceived,
  can,
}: {
  id: string;
  items: Item[];
  now: string;
  partlyReceived: boolean;
  can: {
    edit: boolean;
    submit: boolean;
    approve: boolean;
    order: boolean;
    receive: boolean;
    cancel: boolean;
    duplicate?: boolean;
  };
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [invoices, setInvoices] = useState<string[]>([]);
  const [bills, setBills] = useState<File[]>([]);
  const router = useRouter();
  const toast = useToast();

  /** Bill photos are attached to the new receipt once it exists. */
  async function uploadBills(receiptId: string, files: File[]) {
    const failed: string[] = [];
    for (const file of files) {
      const form = new FormData();
      form.set("file", file);
      form.set("module", "goods_receipt");
      form.set("refId", receiptId);
      form.set("kind", "invoice");
      const res = await fetch("/api/attachments", {
        method: "POST",
        body: form,
        headers: { "idempotency-key": newKey() },
      }).catch(() => null);
      if (!res?.ok) failed.push(file.name);
    }
    if (failed.length)
      toast({
        tone: "error",
        title: "แนบรูปบิลไม่สำเร็จบางไฟล์",
        message: `${failed.join(", ")} — แนบเพิ่มได้ที่ส่วน “ประวัติการรับสินค้า”`,
      });
    router.refresh();
  }
  const [receivedAt, setReceivedAt] = useState(now);
  const [checked, setChecked] = useState(false);
  const base = `/api/purchase-orders/${id}`;
  const outstanding = (i: Item) =>
    Math.max(0, Number(i.ordered) - Number(i.received));
  const fmt = (v: number | string) => Number(v).toLocaleString();

  return (
    <ActionMenu
      items={[
        {
          kind: "action",
          show: can.submit,
          primary: can.submit,
          spec: { label: "ส่งขออนุมัติ", endpoint: `${base}/submit` },
        },
        {
          kind: "action",
          show: can.approve,
          primary: can.approve,
          spec: {
            label: "อนุมัติ",
            title: "อนุมัติใบสั่งซื้อ",
            endpoint: `${base}/approve`,
            text: "note",
          },
        },
        {
          kind: "action",
          show: can.order,
          primary: can.order,
          spec: {
            label: "ยืนยันการสั่งซื้อ",
            endpoint: `${base}/order`,
            description: "ยืนยันว่าส่งใบสั่งซื้อให้ผู้จำหน่ายแล้ว หลังจากนี้จึงบันทึกรับสินค้าได้",
          },
        },
        {
          kind: "action",
          show: can.receive,
          primary: can.receive,
          spec: {
            label: "รับสินค้า",
            title: "บันทึกรับสินค้า",
            endpoint: `${base}/receive`,
            text: "note",
            size: "lg",
            description:
              "ระบุจำนวนที่ได้รับจริงครั้งนี้ สต็อกเพิ่มเฉพาะจำนวนที่รับ รับเกินที่สั่งไม่ได้",
            onSuccess: (r) => {
              const gr = (
                r as { goodsReceipt?: { id: string; docNo: string } } | null
              )?.goodsReceipt;
              if (gr && bills.length) void uploadBills(gr.id, bills);
              return {
                title: "บันทึกรับสินค้าเรียบร้อย",
                message: gr
                  ? `${gr.docNo}${bills.length ? ` · กำลังแนบรูปบิล ${bills.length} ไฟล์` : ""}`
                  : undefined,
              };
            },
            onOpen: () => {
              setQty(
                Object.fromEntries(
                  items.map((i) => [i.id, String(outstanding(i))]),
                ),
              );
              setInvoices([]);
              setBills([]);
              setReceivedAt(now);
              setChecked(false);
            },
            body: () => {
              const lines = items
                .filter((i) => Number(qty[i.id]) > 0)
                .map((i) => ({ poItemId: i.id, qty: qty[i.id] }));
              if (lines.length === 0) return "กรุณาระบุจำนวนที่รับอย่างน้อย 1 รายการ";
              const over = items.find(
                (i) => Number(qty[i.id]) > outstanding(i),
              );
              if (over)
                return `${over.label} รับได้ไม่เกิน ${fmt(outstanding(over))} (ค้างรับ)`;
              if (!receivedAt) return "กรุณาระบุวันเวลาที่รับสินค้า";
              if (!checked) return "กรุณาติ๊กยืนยันว่าตรวจนับและตรวจสภาพของจริงแล้ว";
              return {
                lines,
                invoiceNos: invoices,
                receivedAt: new Date(receivedAt).toISOString(),
              };
            },
            children: (
              <>
                {/* v1.38: the one step that adds stock — say so plainly before the user confirms. */}
                <div role="note" className="mb-3 rounded-lg border border-warning/40 bg-warning/[0.07] px-3 py-2.5 text-[13px] leading-relaxed">
                  <b className="text-warning">ตรวจนับของจริงก่อนกดรับ</b> — ยอดที่กรอกจะเพิ่มเข้าสต็อกทันทีและเป็นต้นทุนของบริษัท ระบบบันทึกชื่อผู้รับและเวลาไว้
                  · ของไม่ครบหรือชำรุด ให้กรอกเฉพาะที่รับได้จริง แล้วแจ้งฝ่ายจัดซื้อ
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="วันเวลาที่รับ" htmlFor="gr-at" required>
                    <input
                      id="gr-at"
                      type="datetime-local"
                      className="input"
                      value={receivedAt}
                      max={now}
                      onChange={(e) => setReceivedAt(e.target.value)}
                    />
                    {receivedAt && new Date(receivedAt).getTime() < Date.now() - 86_400_000 && (
                      <span className="mt-1 block text-xs font-medium text-warning">
                        ลงย้อนหลัง {Math.round((Date.now() - new Date(receivedAt).getTime()) / 86_400_000)} วัน — ตรวจให้ตรงกับวันที่ในใบส่งของ
                      </span>
                    )}
                  </FormField>
                  <FormField
                    label="รูปใบบิล / ใบส่งของ (ถ้ามี)"
                    htmlFor="gr-bills"
                    hint="รูปภาพหรือ PDF ไม่เกิน 10 MB ต่อไฟล์ เลือกได้หลายไฟล์"
                  >
                    <input
                      id="gr-bills"
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="input py-1.5 file:mr-3 file:rounded file:border-0 file:bg-surface file:px-2 file:py-1 file:text-sm"
                      onChange={(e) =>
                        setBills(Array.from(e.target.files ?? []))
                      }
                    />
                    {bills.length > 0 && (
                      <span className="mt-1 block text-xs text-muted">
                        เลือกแล้ว {bills.length} ไฟล์
                      </span>
                    )}
                  </FormField>
                  <FormField
                    label="เลขที่ใบส่งของ / ใบกำกับภาษี"
                    htmlFor="gr-inv"
                    hint="เพิ่มได้หลายเลขที่ — พิมพ์แล้วกด Enter"
                    className="sm:col-span-2"
                  >
                    <TagListInput
                      id="gr-inv"
                      values={invoices}
                      onChange={setInvoices}
                      placeholder="เช่น IV-2026-00123"
                    />
                  </FormField>
                </div>
                <QtyTable
                  qtyLabel="รับครั้งนี้"
                  infoHeaders={["สั่ง", "รับแล้ว", "ค้างรับ"]}
                  values={qty}
                  onChange={(k, v) => setQty((s) => ({ ...s, [k]: v }))}
                  rows={items
                    .filter((i) => outstanding(i) > 0)
                    .map((i) => ({
                      id: i.id,
                      label: i.stocked ? i.label : `${i.label} (ไม่เพิ่มสต็อก)`,
                      unit: i.unit,
                      info: [
                        Number(i.ordered),
                        Number(i.received),
                        outstanding(i),
                      ],
                      max: String(outstanding(i)),
                    }))}
                />
                {items.some((i) => i.stocked && (i.factor ?? 1) !== 1 && Number(qty[i.id]) > 0) && (
                  <ul className="mt-2 space-y-0.5 text-xs text-muted">
                    {items
                      .filter((i) => i.stocked && (i.factor ?? 1) !== 1 && Number(qty[i.id]) > 0)
                      .map((i) => (
                        <li key={i.id}>
                          {i.label}: เข้าสต็อก{" "}
                          <b className="text-fg">
                            {(Number(qty[i.id]) * (i.factor ?? 1)).toLocaleString("th-TH")} {i.baseUnit}
                          </b>
                        </li>
                      ))}
                  </ul>
                )}
                <label className="mt-3 flex items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                  <input type="checkbox" className="mt-0.5 accent-[rgb(var(--brand))]" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                  <span>ตรวจนับและตรวจสภาพของจริงแล้ว จำนวนที่กรอกตรงกับของที่ได้รับ</span>
                </label>
              </>
            ),
          },
        },
        {
          kind: "link",
          show: can.edit,
          label: "แก้ไขใบสั่งซื้อ",
          href: `/purchase-orders/${id}/edit`,
        },
        {
          kind: "link",
          show: !!can.duplicate,
          label: "ทำซ้ำใบนี้ (สร้างใบใหม่)",
          href: `/purchase-orders/new?copy=${id}`,
          icon: "plus",
        },
        {
          kind: "action",
          show: can.cancel,
          spec: {
            label: partlyReceived ? "ปิดยอดค้างรับ" : "ยกเลิกใบสั่งซื้อ",
            title: partlyReceived ? "ปิดใบสั่งซื้อโดยไม่รับส่วนที่ค้าง" : "ยกเลิกใบสั่งซื้อ",
            endpoint: `${base}/cancel`,
            text: "reason",
            danger: true,
            description: partlyReceived
              ? "สินค้าที่รับแล้วยังอยู่ในสต็อกและนับเป็นค่าใช้จ่าย ส่วนที่ค้างรับจะไม่นับเป็นยอดรอรับอีก"
              : undefined,
          },
        },
      ]}
    />
  );
}
