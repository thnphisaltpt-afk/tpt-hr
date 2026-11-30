import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDay, fmtMoney } from "@/lib/format";
import { selfApprovalAllowed } from "@/lib/self-approval";

export const metadata: Metadata = { title: "อนุมัติใบสั่งซื้อหลายใบ" };

export default async function BulkApprovePurchaseOrdersPage() {
  const actor = await requireActor("po:approve");
  const [pos, selfOk] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { status: "PENDING_APPROVAL" },
      orderBy: { orderDate: "asc" },
      include: {
        supplier: { select: { name: true } },
        items: { select: { description: true } },
      },
    }),
    selfApprovalAllowed(),
  ]);
  const users = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: pos.map((p) => p.preparedById) } },
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  return (
    <>
      <PageHeader
        title="อนุมัติใบสั่งซื้อหลายใบ"
        description="ติ๊กเลือกใบสั่งซื้อที่รออนุมัติ แล้วกดอนุมัติครั้งเดียว"
      />
      <BulkApproveList
        endpoint="/api/purchase-orders/bulk-approve"
        noun="ใบ"
        rows={pos.map((p) => ({
          id: p.id,
          docNo: p.docNo,
          href: `/purchase-orders/${p.id}`,
          title: p.supplier.name,
          detail:
            p.items
              .slice(0, 4)
              .map((i) => i.description)
              .join(", ") +
            (p.items.length > 4 ? ` และอีก ${p.items.length - 4} รายการ` : ""),
          by: users.get(p.preparedById) ?? "-",
          when: `สั่งซื้อ ${fmtDay(p.orderDate)}`,
          amount: `${fmtMoney(p.grandTotal)} บาท`,
          blocked:
            p.preparedById === actor.id && !selfOk
              ? "ใบที่ตนเองจัดทำ (อนุมัติเองไม่ได้)"
              : undefined,
        }))}
      />
    </>
  );
}
