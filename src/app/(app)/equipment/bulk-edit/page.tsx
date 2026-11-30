import type { Metadata } from "next";
import { BulkEditTable } from "@/components/bulk-edit-table";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";

export const metadata: Metadata = { title: "แก้ไขอุปกรณ์หลายรายการ" };

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export default async function EquipmentBulkEditPage() {
  await requireActor("equipment:write");
  const [equipment, locations, departments, users] = await Promise.all([
    prisma.equipment.findMany({
      where: { status: { not: "RETIRED" } },
      orderBy: [{ code: "asc" }, { name: "asc" }],
      include: { category: true },
    }),
    prisma.location.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true },
    }),
  ]);
  return (
    <>
      <PageHeader
        title="แก้ไขอุปกรณ์หลายรายการ"
        description="ย้ายที่เก็บ เปลี่ยนแผนกหรือผู้รับผิดชอบ และตั้งรอบบำรุงรักษา ของอุปกรณ์หลายตัวในตารางเดียว"
        help="ช่องที่แก้จะเป็นสีส้ม · ตั้งรอบโดยไม่ใส่วันที่ ระบบจะนับจากวันนี้ · สถานะอุปกรณ์เปลี่ยนในหน้ารายละเอียดเท่านั้น"
      />
      <BulkEditTable
        endpoint="/api/equipment/bulk"
        backHref="/equipment"
        groupLabel="ประเภท"
        columns={[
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
          {
            key: "departmentId",
            label: "แผนก",
            kind: "select",
            options: departments.map((d) => ({ value: d.id, label: d.name })),
            width: "w-40",
          },
          {
            key: "custodianId",
            label: "ผู้รับผิดชอบ",
            kind: "select",
            options: users.map((u) => ({ value: u.id, label: u.fullName })),
            width: "w-40",
          },
          {
            key: "pmEveryMonths",
            label: "บำรุงรักษาทุก (เดือน)",
            kind: "number",
            step: "1",
            width: "w-28",
          },
          {
            key: "nextPmAt",
            label: "ครบกำหนดครั้งถัดไป",
            kind: "date",
            width: "w-40",
          },
        ]}
        rows={equipment.map((e) => ({
          id: e.id,
          code: e.code,
          name: e.name,
          sub: e.category.name,
          group: e.category.name,
          values: {
            locationId: e.locationId ?? "",
            departmentId: e.departmentId ?? "",
            custodianId: e.custodianId ?? "",
            pmEveryMonths:
              e.pmEveryMonths != null ? String(e.pmEveryMonths) : "",
            nextPmAt: ymd(e.nextPmAt),
          },
        }))}
      />
    </>
  );
}
