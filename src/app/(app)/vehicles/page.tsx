import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Thumb } from "@/components/ui/thumb";
import { Kpi } from "@/components/ui/command";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { listVehicles } from "@/services/vehicle";
import { VehicleDialog } from "./vehicle-dialog";
import { ReminderBadge } from "./reminder-list";

export const metadata: Metadata = { title: "ทะเบียนรถยนต์" };

export default async function VehiclesPage() {
  const actor = await requireActor("vehicle:read");
  const [vehicles, departments, photos] = await Promise.all([
    listVehicles(),
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.attachment.findMany({
      where: { module: "vehicle", kind: "image" },
      orderBy: { createdAt: "asc" },
      select: { refId: true, id: true },
    }),
  ]);
  const photo = new Map<string, string>();
  for (const p of photos)
    if (p.refId && !photo.has(p.refId)) photo.set(p.refId, p.id);
  const manage = can(actor, "vehicle:manage");
  const activeCars = vehicles.filter((v) => v.isActive);
  const outCars = activeCars.filter((v) => v.currentTrip).length;
  const dueCars = activeCars.filter((v) =>
    v.reminders.some((r) => r.state !== "ok"),
  ).length;

  return (
    <>
      <PageHeader
        title="ทะเบียนรถยนต์"
        description="รถยนต์ของบริษัท สถานะการใช้งาน และประวัติการเบิก/เติมน้ำมัน"
        actions={
          <>
            <ButtonLink href="/print/vehicles" variant="secondary">
              พิมพ์ทะเบียนรถ
            </ButtonLink>
            {can(actor, "vehicle:use") && (
              <ButtonLink href="/vehicle-trips/new" variant="secondary">
                เบิกรถ
              </ButtonLink>
            )}
            {manage && (
              <ButtonLink href="/vehicles/import" variant="secondary">
                นำเข้าจาก Excel
              </ButtonLink>
            )}
            {manage && <VehicleDialog departments={departments} />}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="รถที่ใช้งาน"
          value={String(activeCars.length)}
          unit="คัน"
          icon="vehicle"
          tone="info"
          hint={
            vehicles.length > activeCars.length
              ? `ปิดใช้งาน ${vehicles.length - activeCars.length} คัน`
              : "ทุกคันเปิดใช้งาน"
          }
        />
        <Kpi
          label="พร้อมใช้งาน"
          value={String(activeCars.length - outCars)}
          unit="คัน"
          icon="check"
          tone="success"
          accent="success"
          colorValue
          hint="ไม่มีใบเบิกค้าง"
        />
        <Kpi
          href="/vehicle-trips?status=OUT"
          label="กำลังใช้งาน"
          value={String(outCars)}
          unit="คัน"
          icon="fuel"
          tone="warning"
          hint="ยังไม่ได้คืนรถ"
        />
        <Kpi
          label="ภาษี/ประกัน/เช็กระยะ"
          value={String(dueCars)}
          unit="คัน"
          icon="alert"
          tone={dueCars ? "danger" : "success"}
          hint={
            dueCars ? "ถึงกำหนดหรือใกล้ถึงกำหนด ดูป้ายในตาราง" : "ไม่มีรายการใกล้ถึงกำหนด"
          }
        />
      </div>
      <DataTable
        rows={vehicles}
        rowKey={(v) => v.id}
        rowHref={(v) => `/vehicles/${v.id}`}
        rowClassName={(v) => (v.isActive ? undefined : "opacity-60")}
        columns={[
          {
            header: "",
            cell: (v) => (
              <Thumb attachmentId={photo.get(v.id)} alt={v.plateNo} size={40} />
            ),
            hideBelow: "sm",
          },
          {
            header: "ทะเบียนรถ",
            className: "whitespace-nowrap",
            cell: (v) => (
              <span>
                <Link
                  href={`/vehicles/${v.id}`}
                  className="font-medium text-brand hover:underline"
                >
                  {v.plateNo}
                </Link>
                {v.province && (
                  <span className="block text-xs text-muted">{v.province}</span>
                )}
              </span>
            ),
          },
          {
            header: "ยี่ห้อ / รุ่น",
            cell: (v) => [v.brand, v.model].filter(Boolean).join(" ") || "-",
          },
          {
            header: "ประเภท",
            cell: (v) => v.vehicleType || "-",
            hideBelow: "md",
          },
          { header: "น้ำมัน", cell: (v) => v.fuelType || "-", hideBelow: "lg" },
          {
            header: "หน่วยงาน",
            cell: (v) => v.department?.name ?? "-",
            hideBelow: "xl",
          },
          {
            header: "ภาษี / ประกัน / เช็กระยะ",
            cell: (v) =>
              v.isActive ? <ReminderBadge reminders={v.reminders} /> : null,
            hideBelow: "md",
          },
          {
            header: "สถานะ",
            cell: (v) =>
              !v.isActive ? (
                <Badge>ปิดใช้งาน</Badge>
              ) : v.currentTrip ? (
                <span>
                  <Badge tone="info">กำลังใช้งาน</Badge>
                  <span className="block text-xs text-muted">
                    {v.currentTrip.driverName}
                  </span>
                </span>
              ) : (
                <Badge tone="success">ว่าง</Badge>
              ),
          },
        ]}
        empty={
          <EmptyState
            title="ยังไม่มีข้อมูลรถยนต์"
            description={
              manage ? "กด “เพิ่มรถยนต์” เพื่อเริ่มบันทึกทะเบียนรถ" : "ยังไม่มีรถในระบบ"
            }
          />
        }
      />
    </>
  );
}
