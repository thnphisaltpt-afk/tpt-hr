import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { materialPhotos } from "@/services/material";
import { MaterialForm } from "../../new/material-form";

export const metadata: Metadata = { title: "แก้ไขวัสดุ" };

export default async function EditMaterialPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireActor("material:write");
  const { id } = await params;
  const [m, categories, units, locations, suppliers, photos] =
    await Promise.all([
      prisma.material.findUnique({ where: { id } }),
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
      materialPhotos(id),
    ]);
  if (!m) notFound();
  const opt = (rows: { id: string; name: string; code?: string }[]) =>
    rows.map((r) => ({
      value: r.id,
      label: r.code ? `${r.code} · ${r.name}` : r.name,
    }));
  return (
    <>
      <PageHeader
        title={`แก้ไข ${m.code}`}
        description="แก้ไขข้อมูลหลักของวัสดุ ยอดคงเหลือแก้ไขที่นี่ไม่ได้ — เปลี่ยนได้ผ่านการรับ จ่าย คืน หรือตรวจนับเท่านั้น"
      />
      <MaterialForm
        categories={opt(categories)}
        units={opt(units)}
        locations={opt(locations)}
        suppliers={suppliers.map((s) => ({ value: s.id, label: s.name }))}
        photos={photos}
        initial={{
          id: m.id,
          code: m.code,
          name: m.name,
          categoryId: m.categoryId,
          unitId: m.unitId,
          locationId: m.locationId ?? "",
          mainSupplierId: m.mainSupplierId ?? "",
          minQuantity: m.minQuantity.toString(),
          unitPrice: m.unitPrice.toString(),
          description: m.description ?? "",
          note: m.note ?? "",
          status: m.status,
        }}
      />
    </>
  );
}
