import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "ตรวจรับวัสดุคืนหลายใบ" };

/** B5: accept returns whose material came back as reported (full quantity, usable). */
export default async function BulkInspectReturnsPage() {
  await requireActor("return:inspect");
  const rows = await prisma.materialReturn.findMany({
    where: { status: "SUBMITTED" },
    orderBy: { returnedAt: "asc" },
    include: {
      items: { include: { material: { select: { name: true, unit: { select: { name: true } } } } } },
      requisition: { select: { docNo: true } },
    },
  });
  const names = await userNames(rows.map((r) => r.returnerId));
  return (
    <>
      <PageHeader title="ตรวจรับวัสดุคืนหลายใบ" description="ติ๊กใบคืนที่ของครบและอยู่ในสภาพดี แล้วกดตรวจรับครั้งเดียว ระบบรับเข้าคลังเต็มจำนวนที่คืน" />
      <BulkApproveList
        endpoint="/api/bulk/accept-returns"
        noun="ใบ"
        verb="ตรวจรับ"
        emptyTitle="ไม่มีใบคืนวัสดุรอตรวจรับ"
        emptyText="ใบคืนวัสดุที่ส่งมาจะแสดงที่นี่"
        noteLabel="หมายเหตุการตรวจรับ (ถ้ามี)"
        confirmText="ตรวจนับและตรวจสภาพของที่คืนครบทุกใบแล้ว"
        footnote="รับเต็มจำนวนและนับเป็นของใช้ได้ · ถ้ามีของชำรุดหรือได้รับไม่ครบ ให้เปิดใบนั้นแล้วตรวจรับจากหน้าใบ"
        rows={rows.map((r) => {
          const list = r.items.filter((i) => Number(i.returnQty) > 0).map((i) => `${i.material.name} ×${fmtNumber(i.returnQty)} ${i.material.unit.name}`);
          return {
            id: r.id,
            docNo: r.docNo,
            href: `/material-returns/${r.id}`,
            title: r.requisition ? `คืนจากใบเบิก ${r.requisition.docNo}` : "คืนวัสดุ",
            detail: list.slice(0, 4).join(", ") + (list.length > 4 ? ` และอีก ${list.length - 4} รายการ` : "") || "ไม่มีของคืน (แจ้งใช้หมด)",
            by: names.get(r.returnerId) ?? "-",
            when: fmtDateTime(r.returnedAt),
          };
        })}
      />
    </>
  );
}
