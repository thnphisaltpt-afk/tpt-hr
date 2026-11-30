import type { Metadata } from "next";
import { ImportPanel } from "@/components/import-panel";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { IMPORT_KINDS } from "@/services/import";

export const metadata: Metadata = { title: "นำเข้าบิลน้ำมันจาก Excel" };

/** B7: many fuel bills at once (e.g. the monthly fleet-card statement). */
export default async function FuelImportPage() {
  await requireActor("vehicle:manage");
  const def = IMPORT_KINDS["fuel"];
  const plates = await prisma.vehicle.findMany({ where: { isActive: true }, orderBy: { plateNo: "asc" }, select: { plateNo: true } });
  return (
    <>
      <PageHeader
        title="นำเข้าบิลน้ำมันจาก Excel"
        description="ดาวน์โหลดแบบฟอร์ม กรอกบิลน้ำมันทีละแถว แล้วอัปโหลดกลับ ระบบตรวจทุกแถวให้ก่อนบันทึก"
      />
      <ImportPanel
        kind="fuel"
        title={def.title}
        match={`${def.match} · ทะเบียนที่ใช้ได้: ${plates.map((p) => p.plateNo).join(", ") || "-"}`}
        columns={def.cols.map((c) => ({ header: c.header, required: c.required, hint: c.hint }))}
        backHref="/vehicle-trips/fuel"
      />
    </>
  );
}
