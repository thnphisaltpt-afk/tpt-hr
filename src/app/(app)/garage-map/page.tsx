import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { MAINTENANCE_STATUS } from "@/lib/status-labels";
import { REMINDER_LABEL } from "@/lib/vehicle-reminders";
import { listVehicles } from "@/services/vehicle";
import { GarageMapLoader, type GarageData } from "./map-loader";
import type { DocState, GVehicle } from "./garage-scene";

export const metadata: Metadata = { title: "แผนที่โรงจอดรถ" };

const OPEN_REPAIR = ["NEW", "INSPECTING", "PENDING_APPROVAL", "IN_PROGRESS", "WAITING_PARTS"] as const;

/**
 * Garage map (v1.51): every active vehicle in a bay, grouped by department. A vehicle out on a trip leaves its bay
 * empty (red when it is past the expected return); one with an open repair order is amber; a marker floats over
 * vehicles whose tax, compulsory or voluntary insurance, or service is due within the reminder window or overdue.
 */
export default async function GarageMapPage() {
  await requireActor("vehicle:read");
  const [vehicles, trips, repairs] = await Promise.all([
    listVehicles(),
    prisma.vehicleTrip.findMany({
      where: { status: "OUT" },
      select: { id: true, docNo: true, vehicleId: true, driverName: true, destination: true, departAt: true, expectedReturnAt: true },
    }),
    prisma.maintenanceOrder.findMany({
      where: { vehicleId: { not: null }, status: { in: [...OPEN_REPAIR] } },
      orderBy: { createdAt: "desc" },
      select: { id: true, docNo: true, vehicleId: true, symptom: true, status: true },
    }),
  ]);
  const now = new Date();
  const tripOf = new Map(trips.map((t) => [t.vehicleId, t]));
  const repairOf = new Map<string, (typeof repairs)[number]>();
  for (const r of repairs) if (r.vehicleId && !repairOf.has(r.vehicleId)) repairOf.set(r.vehicleId, r);

  const list: GVehicle[] = vehicles
    .filter((v) => v.isActive)
    .map((v) => {
      const trip = tripOf.get(v.id), repair = repairOf.get(v.id);
      const late = !!trip?.expectedReturnAt && trip.expectedReturnAt < now;
      const doc: DocState = v.reminders.some((r) => r.state === "overdue") ? "overdue" : v.reminders.some((r) => r.state === "soon") ? "soon" : "ok";
      return {
        id: v.id,
        plate: v.plateNo,
        province: v.province ?? "",
        title: [v.brand, v.model].filter(Boolean).join(" "),
        type: v.vehicleType ?? "",
        dept: v.department?.name ?? "ไม่ระบุแผนก",
        state: trip ? (late ? "late" : "out") : repair ? "repair" : "in",
        doc,
        mileage: v.mileage,
        trip: trip
          ? {
              id: trip.id,
              docNo: trip.docNo,
              driver: trip.driverName,
              dest: trip.destination ?? "",
              departText: fmtDateTime(trip.departAt),
              returnText: trip.expectedReturnAt ? fmtDateTime(trip.expectedReturnAt) + (late ? " (เลยกำหนด)" : "") : "",
            }
          : null,
        repair: repair ? { id: repair.id, docNo: repair.docNo, symptom: repair.symptom, status: MAINTENANCE_STATUS[repair.status]?.label ?? repair.status } : null,
        reminders: v.reminders.map((r) => ({ label: REMINDER_LABEL[r.kind], text: r.text, state: r.state })),
      };
    });
  const data: GarageData = { vehicles: list };

  return (
    <>
      <PageHeader
        title="แผนที่โรงจอดรถ"
        description="รถทุกคันในช่องจอดของแผนก ดูได้ทันทีว่าคันไหนจอดอยู่ ออกใช้งาน ซ่อม หรือเอกสารใกล้ครบกำหนด · คลิกรถเพื่อดูข้อมูลและเบิกรถ"
        help="ระบบยังไม่เก็บเลขช่องจอดจริง จึงจัดช่องให้อัตโนมัติตามแผนกและทะเบียน · รูปทรงรถตามประเภทรถในทะเบียน (เก๋ง SUV กระบะ ตู้ บรรทุก จักรยานยนต์) · รถที่ปิดใช้งานแล้วไม่แสดง"
      />
      <GarageMapLoader data={data} />
    </>
  );
}
