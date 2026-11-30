import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { MaterialForm } from "./material-form";

export const metadata: Metadata = { title: "เพิ่มวัสดุ" };

export default async function NewMaterialPage() {
  await requireActor("material:write");
  const [categories, units, locations, suppliers] = await Promise.all([
    prisma.materialCategory.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.unit.findMany({ orderBy: { name: "asc" } }),
    prisma.location.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
    }),
    prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const opt = (rows: { id: string; name: string; code?: string }[]) =>
    rows.map((r) => ({
      value: r.id,
      label: r.code ? `${r.code} · ${r.name}` : r.name,
    }));

  return (
    <>
      <PageHeader
        title="เพิ่มวัสดุ"
        description="ข้อมูลหลักของวัสดุ ยอดคงเหลือเริ่มที่ 0 และเพิ่มได้ผ่านการรับสินค้าหรือการปรับยอดที่ได้รับอนุมัติเท่านั้น"
      />
      <MaterialForm
        categories={opt(categories)}
        units={opt(units)}
        locations={opt(locations)}
        suppliers={suppliers.map((s) => ({ value: s.id, label: s.name }))}
      />
    </>
  );
}
