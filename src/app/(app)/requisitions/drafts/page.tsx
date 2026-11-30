import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "ยกเลิกใบเบิกร่าง" };

/** C11: clear out draft requisitions left behind (own drafts; approvers see everyone's). */
export default async function RequisitionDraftsPage() {
  const actor = await requireActor("requisition:create");
  const all = can(actor, "requisition:approve");
  const reqs = await prisma.requisition.findMany({
    where: { status: "DRAFT", ...(all ? {} : { requesterId: actor.id }) },
    orderBy: { createdAt: "asc" },
    include: { items: { include: { material: { select: { name: true } } } } },
  });
  const names = await userNames(reqs.map((r) => r.requesterId));
  return (
    <>
      <PageHeader title="ยกเลิกใบเบิกร่าง" description="ใบเบิกที่บันทึกร่างไว้แต่ไม่ได้ส่ง ติ๊กแล้วกดยกเลิกครั้งเดียว" />
      <BulkApproveList
        endpoint="/api/bulk/cancel-requisition-drafts"
        noun="ใบ"
        verb="ยกเลิก"
        emptyTitle="ไม่มีใบเบิกร่าง"
        emptyText="ใบเบิกที่บันทึกร่างไว้จะแสดงที่นี่"
        noteLabel="เหตุผล (เว้นว่าง = ยกเลิกใบร่างที่ค้าง)"
        footnote="ใบที่ยกเลิกยังอยู่ในระบบพร้อมประวัติ แต่แก้ไขหรือส่งต่อไม่ได้"
        rows={reqs.map((r) => {
          const list = r.items.map((i) => i.material.name);
          return {
            id: r.id,
            docNo: r.docNo,
            href: `/requisitions/${r.id}`,
            title: r.purpose,
            detail: list.slice(0, 4).join(", ") + (list.length > 4 ? ` และอีก ${list.length - 4} รายการ` : "") || "-",
            by: names.get(r.requesterId) ?? "-",
            when: `สร้าง ${fmtDateTime(r.createdAt)}`,
          };
        })}
      />
    </>
  );
}
