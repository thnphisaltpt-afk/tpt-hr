import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { dateInput, todayInput } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { EquipmentForm } from "../../equipment-form";

export const metadata: Metadata = { title: "แก้ไขอุปกรณ์" };

export default async function EditEquipmentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireActor("equipment:write");
  const { id } = await params;
  const eq = await prisma.equipment.findUnique({ where: { id } });
  if (!eq) notFound();
  return (
    <>
      <PageHeader
        title={`แก้ไข ${eq.code}`}
        description="การเปลี่ยนแปลงทุกฟิลด์จะถูกบันทึกในประวัติการเปลี่ยนแปลงข้อมูล"
      />
      <EquipmentForm
        today={todayInput()}
        options={await masterOptions()}
        initial={{
          ...eq,
          registeredAt: dateInput(eq.registeredAt)!,
          purchasedAt: dateInput(eq.purchasedAt),
          warrantyUntil: dateInput(eq.warrantyUntil),
          pmEveryMonths:
            eq.pmEveryMonths != null ? String(eq.pmEveryMonths) : null,
          nextPmAt: dateInput(eq.nextPmAt),
          lastPmAt: dateInput(eq.lastPmAt),
          purchasePrice: eq.purchasePrice?.toString() ?? null,
        }}
      />
    </>
  );
}
