import type { Metadata } from "next";
import { BulkEditTable } from "@/components/bulk-edit-table";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "แก้ไขวัสดุหลายรายการ" };

export default async function MaterialsBulkEditPage() {
  await requireActor("material:write");
  const [materials, suppliers, locations] = await Promise.all([
    prisma.material.findMany({
      where: { status: "ACTIVE", reuseOfId: null },
      orderBy: { code: "asc" },
      include: { category: true, unit: true },
    }),
    prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.location.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);
  return (
    <>
      <PageHeader
        title="แก้ไขวัสดุหลายรายการ"
        description="กรอกขั้นต่ำ ราคา ร้านประจำ และที่เก็บ ของวัสดุหลายรายการในตารางเดียว แล้วกดบันทึกครั้งเดียว · ขั้นต่ำใช้แจ้งเตือนของใกล้หมดและหน้าสั่งซื้อจากของใกล้หมด"
        help="ช่องที่แก้จะเป็นสีส้ม · ระบบบันทึกเฉพาะรายการที่เปลี่ยน และเก็บประวัติการแก้ไขทุกรายการ · ยอดคงเหลือแก้ที่นี่ไม่ได้ (เปลี่ยนผ่านการรับ/เบิก/ตรวจนับเท่านั้น)"
      />
      <BulkEditTable
        endpoint="/api/materials/bulk"
        backHref="/materials"
        groupLabel="ประเภท"
        columns={[
          { key: "minQuantity", label: "ขั้นต่ำ", kind: "number", width: "w-28" },
          {
            key: "unitPrice",
            label: "ราคา/หน่วย (บาท)",
            kind: "number",
            step: "0.01",
            width: "w-32",
          },
          {
            key: "mainSupplierId",
            label: "ร้านประจำ",
            kind: "select",
            options: suppliers.map((s) => ({ value: s.id, label: s.name })),
            width: "w-52",
          },
          {
            key: "locationId",
            label: "ที่เก็บ",
            kind: "select",
            options: locations.map((l) => ({
              value: l.id,
              label: `${l.code} · ${l.name}`,
            })),
            width: "w-44",
          },
        ]}
        rows={materials.map((m) => ({
          id: m.id,
          code: m.code,
          name: m.name,
          sub: `${m.category.name} · คงเหลือ ${m.quantityOnHand.toString()} ${m.unit.name}`,
          group: m.category.name,
          values: {
            minQuantity: m.minQuantity.toString(),
            unitPrice: m.unitPrice.toString(),
            mainSupplierId: m.mainSupplierId ?? "",
            locationId: m.locationId ?? "",
          },
        }))}
      />
    </>
  );
}
