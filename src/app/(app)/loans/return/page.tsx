import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDay } from "@/lib/format";
import { CONDITION } from "@/lib/status-labels";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "รับคืนอุปกรณ์หลายรายการ" };

/** A3: take back many pieces of equipment at once, across loans; each comes back in the condition it went out in. */
export default async function BulkReturnPage() {
  await requireActor("loan:handle");
  const items = await prisma.loanItem.findMany({
    where: { returnedAt: null, loan: { status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] } } },
    orderBy: [{ loan: { dueAt: "asc" } }, { loan: { docNo: "asc" } }],
    include: {
      equipment: { select: { code: true, name: true } },
      loan: { select: { id: true, docNo: true, dueAt: true, borrowerId: true, purpose: true, requisition: { select: { id: true } } } },
    },
  });
  const names = await userNames(items.map((i) => i.loan.borrowerId));
  const now = Date.now();
  return (
    <>
      <PageHeader
        title="รับคืนอุปกรณ์หลายรายการ"
        description="ติ๊กอุปกรณ์ที่ได้รับคืนแล้ว แล้วกดรับคืนครั้งเดียว เลือกได้จากหลายใบ"
      />
      <BulkApproveList
        endpoint="/api/bulk/return-loan-items"
        noun="รายการ"
        verb="รับคืน"
        emptyTitle="ไม่มีอุปกรณ์ที่ยืมอยู่"
        emptyText="อุปกรณ์ที่จ่ายให้ยืมแล้วจะแสดงที่นี่"
        noteLabel={null}
        confirmText="ได้รับอุปกรณ์คืนครบและตรวจสภาพแล้ว ไม่มีชิ้นที่ชำรุด"
        footnote="รับคืนในสภาพเดียวกับตอนยืม · ถ้าอุปกรณ์ชำรุดหรือสูญหาย ให้เปิดใบนั้นแล้วรับคืนจากหน้าใบ (เลือกสภาพและแจ้งซ่อมได้)"
        rows={items.map((i) => {
          const late = Math.floor((now - i.loan.dueAt.getTime()) / 86_400_000);
          return {
            id: i.id,
            docNo: i.loan.docNo,
            href: i.loan.requisition ? `/requisitions/${i.loan.requisition.id}` : `/loans/${i.loan.id}`,
            title: `${i.equipment.code} · ${i.equipment.name}`,
            flag: late > 0 ? `เกินกำหนด ${late} วัน` : undefined,
            detail: `${i.loan.purpose} · สภาพตอนยืม ${CONDITION[i.conditionBefore]?.label ?? i.conditionBefore}`,
            by: names.get(i.loan.borrowerId) ?? "-",
            when: `กำหนดคืน ${fmtDay(i.loan.dueAt)}`,
          };
        })}
      />
    </>
  );
}
