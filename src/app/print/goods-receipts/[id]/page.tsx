import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintAttachments, PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";

export const metadata: Metadata = { title: "พิมพ์ใบรับสินค้า" };

/** One goods receipt as evidence: what arrived, against which PO, the supplier bill numbers and photos of the bills. */
export default async function PrintGoodsReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("po:read");
  const { id } = await params;
  const gr = await prisma.goodsReceipt.findUnique({
    where: { id },
    include: {
      purchaseOrder: { include: { supplier: true, items: true } },
      items: { include: { material: { select: { code: true } } } },
    },
  });
  if (!gr) notFound();
  const [files, receiver] = await Promise.all([
    prisma.attachment.findMany({
      where: { module: "goods_receipt", refId: gr.id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUnique({
      where: { id: gr.receiverId },
      select: { fullName: true },
    }),
  ]);
  const poItem = new Map(gr.purchaseOrder.items.map((i) => [i.id, i]));

  return (
    <PrintDocument
      title="ใบรับสินค้า"
      subtitle={
        <>
          เลขที่ <b className="font-mono">{gr.docNo}</b> · ตามใบสั่งซื้อ <span className="font-mono">{gr.purchaseOrder.docNo}</span>
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/purchase-orders/${gr.purchaseOrderId}`}
      signatures={["ผู้ส่งของ", "ผู้รับสินค้า", "ผู้ตรวจสอบ"]}
    >
      <PrintInfo
        rows={[
          ["ผู้จำหน่าย", gr.purchaseOrder.supplier.name],
          ["วันเวลาที่รับ", fmtDateTime(gr.receivedAt)],
          ["ใบส่งของ/ใบกำกับภาษี", gr.invoiceNos.join(", ") || "-"],
          ["ผู้รับสินค้า", receiver?.fullName ?? "-"],
          ["หมายเหตุ", gr.note ?? "-"],
        ]}
      />
      <PrintSection title="รายการที่รับ">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "รายการ" },
            { label: "จำนวนรับ", align: "right", className: "w-20" },
            { label: "หน่วย", align: "center", className: "w-14" },
            { label: "ราคา/หน่วยสุทธิ", align: "right", className: "w-24" },
            { label: "มูลค่า", align: "right", className: "w-24" },
          ]}
          rows={gr.items.map((it, k) => {
            const p = poItem.get(it.purchaseOrderItemId);
            return [
              k + 1,
              `${it.material ? `${it.material.code} · ` : ""}${p?.description ?? "-"}`,
              fmtNumber(it.receivedQty),
              p?.unitName ?? "",
              fmtMoney(it.unitPrice),
              fmtMoney(it.amount),
            ];
          })}
          footer={["", "มูลค่าสินค้า", "", "", "", fmtMoney(gr.goodsValue)]}
        />
        <table className="ml-auto mt-2 w-72 border-collapse text-[12px]">
          <tbody>
            {[
              ["ภาษีที่ปันส่วน", fmtMoney(gr.allocatedTax)],
              ["ค่าขนส่งที่ปันส่วน", fmtMoney(gr.allocatedShipping)],
              ["มูลค่ารับรวม", fmtMoney(gr.totalValue)],
            ].map(([k, v], i, all) => (
              <tr key={k} className={i === all.length - 1 ? "border-t-2 border-black font-bold" : "border-b border-gray-300"}>
                <td className="py-0.5">{k}</td>
                <td className="py-0.5 text-right">{v} บาท</td>
              </tr>
            ))}
          </tbody>
        </table>
      </PrintSection>
      <PrintAttachments files={files} title="รูปใบบิล / ใบส่งของ / ใบกำกับภาษี" />
    </PrintDocument>
  );
}
