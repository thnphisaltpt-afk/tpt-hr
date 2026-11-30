import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { D } from "@/lib/decimal";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "จ่ายของหลายใบเบิก" };

/** A1: hand out everything still owed on approved requisitions in one go (stock checked per requisition). */
export default async function BulkIssuePage() {
  const actor = await requireActor("stock:issue");
  const reqs = await prisma.requisition.findMany({
    where: { status: { in: ["APPROVED", "PARTIALLY_ISSUED"] } },
    orderBy: { requestedAt: "asc" },
    include: {
      items: { include: { material: { select: { name: true, quantityOnHand: true, unit: { select: { name: true } } } } } },
      loan: { select: { status: true, items: { select: { id: true } } } },
      job: { select: { docNo: true } },
    },
  });
  const names = await userNames(reqs.map((r) => r.requesterId));
  const canLend = can(actor, "loan:handle");
  return (
    <>
      <PageHeader
        title="จ่ายของหลายใบเบิก"
        description="ติ๊กใบเบิกที่อนุมัติแล้ว แล้วกดจ่ายครั้งเดียว ระบบจ่ายวัสดุครบตามจำนวนที่อนุมัติที่ยังค้างจ่าย"
      />
      <BulkApproveList
        endpoint="/api/bulk/issue-requisitions"
        noun="ใบ"
        verb="จ่ายของ"
        emptyTitle="ไม่มีใบเบิกรอจ่ายของ"
        emptyText="ใบเบิกที่อนุมัติแล้วจะแสดงที่นี่"
        noteLabel={null}
        confirmText="ส่งของครบตามจำนวนให้ผู้เบิกทุกใบที่เลือกแล้ว"
        footnote={`จ่ายครบทุกรายการที่ค้าง · ถ้าของในคลังไม่พอ ใบนั้นจะไม่ถูกจ่ายและแจ้งเหตุผล · จ่ายบางส่วนให้เปิดใบนั้นแล้วจ่ายจากหน้าใบ${canLend ? " · อุปกรณ์ที่อนุมัติให้ยืมจะถูกจ่ายพร้อมกัน" : ""}`}
        rows={reqs.map((r) => {
          const owed = r.items
            .map((i) => ({ i, left: D(i.approvedQty ?? i.requestedQty).minus(i.issuedQty) }))
            .filter((x) => x.left.gt(0));
          const short = owed.filter((x) => x.left.gt(x.i.material.quantityOnHand));
          const loan = r.loan?.status === "APPROVED" ? r.loan : null;
          const list = owed.map((x) => `${x.i.material.name} ×${fmtNumber(x.left)} ${x.i.material.unit.name}`);
          return {
            id: r.id,
            docNo: r.docNo,
            href: `/requisitions/${r.id}`,
            title: r.purpose,
            flag: short.length ? `ของไม่พอ ${short.length} รายการ` : undefined,
            detail: [
              list.slice(0, 4).join(", ") + (list.length > 4 ? ` และอีก ${list.length - 4} รายการ` : ""),
              loan ? `อุปกรณ์รอจ่าย ${loan.items.length} รายการ${canLend ? "" : " (ต้องมีสิทธิ์จ่ายอุปกรณ์)"}` : "",
              r.job ? `งาน ${r.job.docNo}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
            by: names.get(r.requesterId) ?? "-",
            when: `ขอเบิก ${fmtDateTime(r.requestedAt)}`,
            blocked: !owed.length && !(loan && canLend) ? "ไม่มีวัสดุค้างจ่าย" : undefined,
          };
        })}
      />
    </>
  );
}
