import type { Metadata } from "next";
import { BulkApproveList } from "@/components/bulk-approve-list";
import { CategoryTabs } from "@/components/ui/category-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDay } from "@/lib/format";
import { param, toQuery, type SearchParams } from "@/lib/search-params";
import { EQUIPMENT_STATUS } from "@/lib/status-labels";

export const metadata: Metadata = { title: "เปลี่ยนสถานะอุปกรณ์หลายชิ้น" };

/** B8: give many pieces of equipment the same new status (e.g. retire at the year-end register check). */
export default async function BulkEquipmentStatusPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("equipment:write");
  const sp = await searchParams;
  const categoryId = param(sp, "categoryId");
  const [rows, categories, counts, locations] = await Promise.all([
    prisma.equipment.findMany({
      where: { status: { not: "RETIRED" }, ...(categoryId ? { categoryId } : {}) },
      orderBy: { code: "asc" },
      include: {
        category: { select: { name: true } },
        _count: { select: { maintenanceOrders: { where: { status: { in: ["NEW", "INSPECTING", "PENDING_APPROVAL", "IN_PROGRESS", "WAITING_PARTS"] } } } } },
      },
    }),
    prisma.equipmentCategory.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.equipment.groupBy({ by: ["categoryId"], _count: true, where: { status: { not: "RETIRED" } } }),
    prisma.location.findMany({ select: { id: true, name: true } }),
  ]);
  const loc = new Map(locations.map((l) => [l.id, l.name]));
  const count = new Map(counts.map((c) => [c.categoryId, c._count]));
  const options = Object.entries(EQUIPMENT_STATUS)
    .filter(([v]) => ["AVAILABLE", "IN_USE", "UNAVAILABLE", "LOST", ...(can(actor, "equipment:retire") ? ["RETIRED"] : [])].includes(v))
    .map(([value, s]) => ({ value, label: s.label }));
  return (
    <>
      <PageHeader
        title="เปลี่ยนสถานะอุปกรณ์หลายชิ้น"
        description="ติ๊กอุปกรณ์ เลือกสถานะใหม่ ใส่เหตุผล แล้วกดเปลี่ยนครั้งเดียว เช่น เลิกใช้งานตอนทำทะเบียนปลายปี"
      />
      <CategoryTabs
        basePath="/equipment/status"
        params={toQuery(sp)}
        current={categoryId}
        label="ประเภทอุปกรณ์"
        tabs={categories.map((c) => ({ value: c.id, label: c.name, count: count.get(c.id) ?? 0 }))}
      />
      <BulkApproveList
        endpoint="/api/bulk/equipment-status"
        noun="ชิ้น"
        verb="เปลี่ยนสถานะ"
        emptyTitle="ไม่มีอุปกรณ์"
        emptyText="อุปกรณ์ที่ยังไม่เลิกใช้งานจะแสดงที่นี่"
        noteLabel="เหตุผลในการเปลี่ยนสถานะ"
        noteRequired
        choice={{ label: "สถานะใหม่", options }}
        footnote="อุปกรณ์ที่ถูกยืมอยู่หรือมีงานซ่อมค้างเปลี่ยนไม่ได้ (ยกเว้นเปลี่ยนเป็น “สูญหาย”) · ทุกชิ้นบันทึกประวัติการเปลี่ยนสถานะ"
        rows={rows.map((e) => ({
          id: e.id,
          docNo: e.code,
          href: `/equipment/${e.id}`,
          title: e.name,
          detail: `${e.category.name}${e.locationId ? ` · ${loc.get(e.locationId) ?? ""}` : ""} · ปัจจุบัน: ${EQUIPMENT_STATUS[e.status]?.label ?? e.status}`,
          by: `ขึ้นทะเบียน ${fmtDay(e.registeredAt)}`,
          when: e.serialNumber ? `S/N ${e.serialNumber}` : "",
          blocked:
            e.status === "ON_LOAN"
              ? "ถูกยืมอยู่"
              : e._count.maintenanceOrders
                ? "มีงานซ่อมค้าง (เปลี่ยนได้เฉพาะ “สูญหาย” จากหน้าอุปกรณ์)"
                : undefined,
        }))}
      />
    </>
  );
}
