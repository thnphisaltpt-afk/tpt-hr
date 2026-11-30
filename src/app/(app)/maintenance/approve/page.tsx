import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtMoney } from "@/lib/format";
import { userNames } from "@/lib/user-names";

export const metadata: Metadata = { title: "อนุมัติงานซ่อมหลายใบ" };

/** A4: approve repair orders waiting for approval; each moves on to "กำลังซ่อม". */
export default async function BulkApproveMaintenancePage() {
  await requireActor("maintenance:approve");
  const orders = await prisma.maintenanceOrder.findMany({
    where: { status: "PENDING_APPROVAL" },
    orderBy: { reportedAt: "asc" },
    include: {
      equipment: { select: { code: true, name: true } },
      vehicle: { select: { plateNo: true } },
    },
  });
  const names = await userNames(orders.flatMap((o) => [o.reporterId, o.technicianId]));
  return (
    <>
      <PageHeader title="อนุมัติงานซ่อมหลายใบ" description="ติ๊กงานซ่อมที่รออนุมัติ แล้วกดอนุมัติครั้งเดียว งานจะเปลี่ยนเป็น “กำลังซ่อม”" />
      <BulkApproveList
        endpoint="/api/bulk/approve-maintenance"
        noun="ใบ"
        emptyTitle="ไม่มีงานซ่อมรออนุมัติ"
        emptyText="งานซ่อมที่ช่างส่งขออนุมัติจะแสดงที่นี่"
        footnote="ไม่อนุมัติหรือต้องการแก้ไข ให้เปิดใบนั้นแล้วดำเนินการจากหน้าใบ"
        rows={orders.map((o) => ({
          id: o.id,
          docNo: o.docNo,
          href: `/maintenance/${o.id}`,
          title: o.equipment ? `${o.equipment.code} · ${o.equipment.name}` : o.vehicle ? `รถ ${o.vehicle.plateNo}` : "-",
          flag: o.urgency === "HIGH" || o.urgency === "CRITICAL" ? "เร่งด่วน" : undefined,
          detail: `${o.repairType} · ${o.symptom}${o.vendorName ? ` · ร้าน ${o.vendorName}` : ""}`,
          by: `แจ้งโดย ${names.get(o.reporterId) ?? "-"}${o.technicianId ? ` · ช่าง ${names.get(o.technicianId) ?? "-"}` : ""}`,
          when: fmtDateTime(o.reportedAt),
          amount: Number(o.totalCost) ? `${fmtMoney(o.totalCost)} บาท` : undefined,
        }))}
      />
    </>
  );
}
