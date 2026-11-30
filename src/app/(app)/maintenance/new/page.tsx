import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { param, type SearchParams } from "@/lib/search-params";
import { EQUIPMENT_STATUS } from "@/lib/status-labels";
import { MaintenanceForm } from "./maintenance-form";

export const metadata: Metadata = { title: "แจ้งซ่อม" };

export default async function NewMaintenancePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireActor("maintenance:create");
  const sp = await searchParams;
  const preset = param(sp, "equipmentId");
  const presetVehicle = param(sp, "vehicleId");
  const presetJob = param(sp, "jobId");
  const pmEq =
    param(sp, "pm") === "1" && preset
      ? await prisma.equipment.findUnique({
          where: { id: preset },
          select: { pmEveryMonths: true, pmChecklist: true },
        })
      : null;
  const [equipment, vehicles, jobs] = await Promise.all([
    prisma.equipment.findMany({
      where: { status: { not: "RETIRED" } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, status: true },
      take: 2000,
    }),
    prisma.vehicle.findMany({
      where: { isActive: true },
      orderBy: { plateNo: "asc" },
      select: { id: true, plateNo: true, brand: true, model: true },
    }),
    prisma.job.findMany({
      where: { status: "OPEN" },
      orderBy: { startDate: "desc" },
      select: { id: true, docNo: true, name: true },
    }),
  ]);
  return (
    <>
      <PageHeader
        title="แจ้งซ่อม"
        description="แจ้งปัญหาของอุปกรณ์หรือรถ หากเป็นอุปกรณ์ที่ “ใช้งานไม่ได้” ระบบจะเปลี่ยนสถานะอุปกรณ์เป็น “อยู่ระหว่างซ่อม” ทันที"
      />
      <MaintenanceForm
        presetEquipmentId={
          equipment.some((e) => e.id === preset) ? preset : undefined
        }
        presetVehicleId={
          vehicles.some((v) => v.id === presetVehicle)
            ? presetVehicle
            : undefined
        }
        presetJobId={
          jobs.some((j) => j.id === presetJob) ? presetJob : undefined
        }
        presetPm={
          pmEq
            ? {
                symptom:
                  pmEq.pmChecklist?.trim() ||
                  `บำรุงรักษาตามรอบ${pmEq.pmEveryMonths ? ` (ทุก ${pmEq.pmEveryMonths} เดือน)` : ""}`,
              }
            : undefined
        }
        vehicles={vehicles.map((v) => ({
          value: v.id,
          label: [v.plateNo, v.brand, v.model].filter(Boolean).join(" "),
        }))}
        jobs={jobs.map((j) => ({
          value: j.id,
          label: `${j.docNo} · ${j.name}`,
        }))}
        equipment={equipment.map((e) => ({
          value: e.id,
          label: `${e.code} · ${e.name} (${EQUIPMENT_STATUS[e.status].label})`,
        }))}
      />
    </>
  );
}
