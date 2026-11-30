import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMoney } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "ยกเลิกใบสั่งซื้อร่าง" };

/** C11: clear out draft purchase orders left behind. */
export default async function PurchaseOrderDraftsPage() {
  await requireActor("po:write");
  const pos = await prisma.purchaseOrder.findMany({
    where: { status: "DRAFT" },
    orderBy: { orderDate: "asc" },
    include: { supplier: { select: { name: true } }, items: { select: { description: true } } },
  });
  const names = await userNames(pos.map((p) => p.preparedById));
  return (
    <>
      <PageHeader title="ยกเลิกใบสั่งซื้อร่าง" description="ใบสั่งซื้อที่บันทึกร่างไว้แต่ไม่ได้ส่ง ติ๊กแล้วกดยกเลิกครั้งเดียว" />
      <BulkApproveList
        endpoint="/api/bulk/cancel-purchase-order-drafts"
        noun="ใบ"
        verb="ยกเลิก"
        emptyTitle="ไม่มีใบสั่งซื้อร่าง"
        emptyText="ใบสั่งซื้อที่บันทึกร่างไว้จะแสดงที่นี่"
        noteLabel="เหตุผล (เว้นว่าง = ยกเลิกใบร่างที่ค้าง)"
        footnote="ใบที่ยกเลิกยังอยู่ในระบบพร้อมประวัติ แต่แก้ไขหรือส่งต่อไม่ได้"
        rows={pos.map((p) => {
          const list = p.items.map((i) => i.description);
          return {
            id: p.id,
            docNo: p.docNo,
            href: `/purchase-orders/${p.id}`,
            title: p.supplier.name,
            detail: list.slice(0, 4).join(", ") + (list.length > 4 ? ` และอีก ${list.length - 4} รายการ` : "") || "-",
            by: names.get(p.preparedById) ?? "-",
            when: `ลงวันที่ ${fmtDay(p.orderDate)}`,
            amount: `${fmtMoney(p.grandTotal)} บาท`,
          };
        })}
      />
    </>
  );
}
