import type { Actor } from "@/lib/authz";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintHistory, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { D } from "@/lib/decimal";
import { AppError } from "@/lib/errors";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { PO_STATUS } from "@/lib/status-labels";
import { getPurchaseOrderDetail } from "@/services/purchasing";

/** Purchase order with amounts, what has been received so far (each receipt and its invoice numbers) and the status trail. */
export async function PurchaseOrderPrint({ actor, id, batch }: { actor: Actor; id: string; batch?: boolean }) {
  const po = await getPurchaseOrderDetail(id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const n = (uid: string | null) => (uid ? (po.name.get(uid) ?? "-") : "-");
  const label = new Map(po.items.map((i) => [i.id, i.description]));

  return (
    <PrintDocument
      batch={batch}
      title="ใบสั่งซื้อ"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{po.docNo}</b> · สถานะ {PO_STATUS[po.status]?.label ?? po.status}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/purchase-orders/${po.id}`}
      signatures={["ผู้จัดทำ", "ผู้อนุมัติ", "ผู้รับสินค้า"]}
    >
      <PrintInfo
        rows={[
          ["ผู้จำหน่าย", po.supplier.name],
          ["วันที่สั่งซื้อ", fmtDay(po.orderDate)],
          ["ที่อยู่/ติดต่อ", [po.supplier.address, po.supplier.phone].filter(Boolean).join(" · ") || "-"],
          ["คาดว่าจะได้รับ", fmtDay(po.expectedAt)],
          ["ผู้จัดทำ", n(po.preparedById)],
          ["ผู้อนุมัติ", `${n(po.approverId)}${po.approvedAt ? ` (${fmtDateTime(po.approvedAt)})` : ""}`],
          ["หมายเหตุ", po.note ?? "-"],
        ]}
      />
      <PrintSection title="รายการสินค้า">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "รายการ" },
            { label: "จำนวน", align: "right", className: "w-16" },
            { label: "หน่วย", align: "center", className: "w-14" },
            { label: "ราคา/หน่วย", align: "right", className: "w-20" },
            { label: "ส่วนลด", align: "right", className: "w-16" },
            { label: "มูลค่า", align: "right", className: "w-24" },
            { label: "รับแล้ว", align: "right", className: "w-16" },
            { label: "ค้างรับ", align: "right", className: "w-16" },
          ]}
          rows={po.items.map((i, k) => [
            k + 1,
            i.material ? `${i.material.code} · ${i.description}` : i.description,
            fmtNumber(i.orderedQty),
            i.unitName,
            fmtMoney(i.unitPrice),
            fmtMoney(i.discount),
            fmtMoney(i.lineTotal),
            fmtNumber(i.receivedQty),
            fmtNumber(D(i.orderedQty).minus(i.receivedQty)),
          ])}
        />
        <table className="ml-auto mt-2 w-72 border-collapse text-[12px]">
          <tbody>
            {[
              ["รวมหลังส่วนลด", fmtMoney(po.subtotal)],
              ["ภาษี", fmtMoney(po.taxAmount)],
              ["ค่าขนส่ง", fmtMoney(po.shippingCost)],
              ["ยอดรวมทั้งสิ้น", fmtMoney(po.grandTotal)],
            ].map(([k, v], i, all) => (
              <tr key={k} className={i === all.length - 1 ? "border-t-2 border-black font-bold" : "border-b border-gray-300"}>
                <td className="py-0.5">{k}</td>
                <td className="py-0.5 text-right">{v} บาท</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PrintSection>
      <PrintSection title="การรับสินค้า">
        <PrintTable
          empty="ยังไม่มีการรับสินค้า"
          columns={[
            { label: "เลขที่รับ", className: "w-32" },
            { label: "วันเวลารับ", className: "w-32" },
            { label: "รายการที่รับ" },
            { label: "ใบส่งของ/ใบกำกับ", className: "w-36" },
            { label: "ผู้รับ", className: "w-28" },
            { label: "มูลค่ารับ", align: "right", className: "w-24" },
          ]}
          rows={po.receipts.map((r) => [
            <span key="d" className="font-mono">
              {r.docNo}
            </span>,
            fmtDateTime(r.receivedAt),
            r.items.map((it) => `${label.get(it.purchaseOrderItemId)} × ${fmtNumber(it.receivedQty)}`).join(", "),
            r.invoiceNos.join(", ") || "-",
            n(r.receiverId),
            fmtMoney(r.totalValue),
          ])}
        />
      </PrintSection>
      <PrintSection title="ประวัติสถานะ">
        <PrintHistory items={po.history} map={PO_STATUS} name={n} />
      </PrintSection>
    </PrintDocument>
  );
}
