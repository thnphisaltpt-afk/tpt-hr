import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { param, type SearchParams } from "@/lib/search-params";
import { returnableRequisitions } from "@/services/material-return";
import { MaterialReturnForm } from "./return-form";

export const metadata: Metadata = { title: "สร้างใบคืนวัสดุ" };

export default async function NewMaterialReturnPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const actor = await requireActor("return:create");
  const preset = param(await searchParams, "requisitionId");
  const [requisitions, materials] = await Promise.all([
    returnableRequisitions(actor),
    prisma.material.findMany({
      where: { status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        unit: { select: { name: true } },
      },
    }),
  ]);
  return (
    <>
      <PageHeader
        title="สร้างใบคืนวัสดุเหลือใช้"
        description="เลือกใบเบิกอ้างอิง (ถ้ามี) หรือเลือกวัสดุเอง แล้วระบุจำนวนที่นำมาคืน สต็อกจะเพิ่มเมื่อเจ้าหน้าที่คลังตรวจรับแล้วเท่านั้น"
      />
      <MaterialReturnForm
        requisitions={requisitions}
        materials={materials.map((m) => ({
          id: m.id,
          label: `${m.name} · ${m.code}`,
          unit: m.unit.name,
        }))}
        presetId={
          requisitions.some((r) => r.id === preset) ? preset : undefined
        }
      />
    </>
  );
}
