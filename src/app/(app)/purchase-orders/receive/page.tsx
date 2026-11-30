import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { D } from "@/lib/decimal";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "รับสินค้าหลายใบสั่งซื้อ" };

/** A2: receive every ticked purchase order in full (whatever is still outstanding on it). */
export default async function BulkReceivePage() {
  await requireActor("po:receive");
  const pos = await prisma.purchaseOrder.findMany({
    where: { status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } },
    orderBy: [{ expectedAt: "asc" }, { orderDate: "asc" }],
    include: { supplier: { select: { name: true } }, items: true },
  });
  const names = await userNames(pos.map((p) => p.preparedById));
  const today = new Date();
  return (
    <>
      <PageHeader
        title="รับสินค้าหลายใบสั่งซื้อ"
        description="ติ๊กใบสั่งซื้อที่ของมาครบ แล้วกดรับสินค้าครั้งเดียว ระบบรับครบทุกรายการที่ค้างรับ"
      />
      <BulkApproveList
        endpoint="/api/bulk/receive-purchase-orders"
        noun="ใบ"
        verb="รับสินค้า"
        emptyTitle="ไม่มีใบสั่งซื้อรอรับสินค้า"
        emptyText="ใบสั่งซื้อที่สั่งแล้วจะแสดงที่นี่"
        noteLabel="หมายเหตุการรับ (ถ้ามี)"
        confirmText="ตรวจนับและตรวจสภาพของจริงครบทุกใบที่เลือกแล้ว"
        footnote="รับครบทุกรายการที่ค้างรับ · ของมาไม่ครบ หรือต้องใส่เลขที่ใบส่งของ/ใบกำกับภาษี ให้เปิดใบนั้นแล้วรับจากหน้าใบ"
        rows={pos.map((p) => {
          const left = p.items
            .map((i) => ({ i, q: D(i.orderedQty).minus(i.receivedQty) }))
            .filter((x) => x.q.gt(0))
            .map((x) => `${x.i.description} ×${fmtNumber(x.q)} ${x.i.unitName}`);
          return {
            id: p.id,
            docNo: p.docNo,
            href: `/purchase-orders/${p.id}`,
            title: p.supplier.name,
            flag: p.expectedAt && p.expectedAt < today ? "เลยวันที่คาดว่าจะได้รับ" : undefined,
            detail: left.slice(0, 4).join(", ") + (left.length > 4 ? ` และอีก ${left.length - 4} รายการ` : ""),
            by: names.get(p.preparedById) ?? "-",
            when: `สั่งซื้อ ${fmtDay(p.orderDate)}${p.expectedAt ? ` · คาดว่าได้รับ ${fmtDay(p.expectedAt)}` : ""}`,
            amount: `${fmtMoney(p.grandTotal)} บาท`,
            blocked: left.length ? undefined : "ไม่มีรายการค้างรับ",
          };
        })}
      />
    </>
  );
}
