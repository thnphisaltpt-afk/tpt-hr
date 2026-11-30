import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { AttachmentPanel } from "@/components/ui/attachment-uploader";
import { ButtonLink } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DeleteButton } from "@/components/ui/delete-button";
import {
  DetailBody,
  DetailHeader,
  MetaList,
  Section,
  SideCard,
} from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { MAINTENANCE_STATUS, VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { sum } from "@/lib/decimal";
import { getVehicleDetail } from "@/services/vehicle";
import { VehicleDialog } from "../vehicle-dialog";
import { ServiceButton } from "./service-button";
import { ReminderList } from "../reminder-list";
import { todayDateOnly } from "@/lib/vehicle-reminders";

export const metadata: Metadata = { title: "รายละเอียดรถยนต์" };

export default async function VehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("vehicle:read");
  const { id } = await params;
  const v = await getVehicleDetail(id);
  if (!v) notFound();
  const [files, departments, repairs] = await Promise.all([
    prisma.attachment.findMany({
      where: { module: "vehicle", refId: id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.maintenanceOrder.findMany({
      where: { vehicleId: id },
      orderBy: { reportedAt: "desc" },
      select: {
        id: true,
        docNo: true,
        reportedAt: true,
        completedAt: true,
        status: true,
        repairType: true,
        symptom: true,
        totalCost: true,
        job: { select: { id: true, docNo: true } },
      },
    }),
  ]);
  const repairTotal = sum(
    repairs.filter((m) => m.status !== "CANCELLED").map((m) => m.totalCost),
  );
  const manage = can(actor, "vehicle:manage");
  const out = v.trips.find((t) => t.status === "OUT");
  const cover = files.find((a) => a.mimeType.startsWith("image/"));
  const tripNo = new Map(v.trips.map((t) => [t.id, t.docNo]));
  const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const today = ymd(todayDateOnly());

  return (
    <>
      <DetailHeader
        title={v.plateNo}
        subtitle={
          [v.province, v.brand, v.model, v.color].filter(Boolean).join(" · ") ||
          undefined
        }
        printHref={`/print/vehicles/${v.id}`}
        status={
          !v.isActive ? (
            <Badge>ปิดใช้งาน</Badge>
          ) : out ? (
            <Badge tone="info">กำลังใช้งาน</Badge>
          ) : (
            <Badge tone="success">ว่าง</Badge>
          )
        }
        actions={
          <>
            {v.isActive && !out && can(actor, "vehicle:use") && (
              <ButtonLink
                href={`/vehicle-trips/new?vehicleId=${v.id}`}
                size="sm"
              >
                เบิกรถคันนี้
              </ButtonLink>
            )}
            {v.isActive && can(actor, "maintenance:create") && (
              <ButtonLink
                href={`/maintenance/new?vehicleId=${v.id}`}
                size="sm"
                variant="secondary"
              >
                แจ้งซ่อมรถคันนี้
              </ButtonLink>
            )}
            {manage && (
              <>
                <VehicleDialog
                  departments={departments}
                  vehicle={{
                    id: v.id,
                    plateNo: v.plateNo,
                    province: v.province ?? "",
                    brand: v.brand ?? "",
                    model: v.model ?? "",
                    color: v.color ?? "",
                    vehicleType: v.vehicleType ?? "",
                    fuelType: v.fuelType ?? "",
                    year: v.year ? String(v.year) : "",
                    departmentId: v.departmentId ?? "",
                    note: v.note ?? "",
                    isActive: v.isActive,
                    taxDueAt: ymd(v.taxDueAt),
                    actDueAt: ymd(v.actDueAt),
                    insuranceDueAt: ymd(v.insuranceDueAt),
                    insurer: v.insurer ?? "",
                    serviceEveryKm:
                      v.serviceEveryKm != null ? String(v.serviceEveryKm) : "",
                    nextServiceKm:
                      v.nextServiceKm != null ? String(v.nextServiceKm) : "",
                    nextServiceAt: ymd(v.nextServiceAt),
                  }}
                />
                {v.isActive && (
                  <ServiceButton
                    vehicleId={v.id}
                    mileage={v.mileage}
                    everyKm={v.serviceEveryKm}
                    today={today}
                  />
                )}
                <DeleteButton
                  endpoint={`/api/vehicles/${v.id}`}
                  name={`รถทะเบียน ${v.plateNo}`}
                  redirectTo="/vehicles"
                />
              </>
            )}
          </>
        }
      />
      <DetailBody
        main={
          <>
            <Section index={1} title="รูปรถและเอกสาร" count={files.length}>
              <AttachmentPanel
                module="vehicle"
                refId={v.id}
                canEdit={manage}
                kinds={[
                  { value: "image", label: "รูปรถ", imagesOnly: true },
                  {
                    value: "document",
                    label: "เอกสาร (เล่มทะเบียน ประกัน พ.ร.บ.)",
                  },
                ]}
                items={files.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  kind: a.kind,
                }))}
              />
            </Section>
            <Section
              index={2}
              title="ประวัติการเบิกรถ"
              count={v.trips.length}
              flush
            >
              <DataTable
                flush
                rows={v.trips}
                rowKey={(t) => t.id}
                rowHref={(t) => `/vehicle-trips/${t.id}`}
                columns={[
                  {
                    header: "เลขที่",
                    className: "whitespace-nowrap",
                    cell: (t) => (
                      <Link
                        href={`/vehicle-trips/${t.id}`}
                        className="font-mono text-brand hover:underline"
                      >
                        {t.docNo}
                      </Link>
                    ),
                  },
                  {
                    header: "วันที่ออก",
                    className: "whitespace-nowrap",
                    cell: (t) => fmtDateTime(t.departAt),
                  },
                  { header: "คนขับ", cell: (t) => t.driverName },
                  {
                    header: "วัตถุประสงค์",
                    cell: (t) => t.purpose,
                    hideBelow: "md",
                  },
                  {
                    header: "สถานะ",
                    cell: (t) => (
                      <StatusBadge map={VEHICLE_TRIP_STATUS} value={t.status} />
                    ),
                  },
                ]}
                empty={
                  <p className="px-4 py-6 text-center text-sm text-muted">
                    ยังไม่เคยเบิกรถคันนี้
                  </p>
                }
              />
            </Section>
            <Section
              index={3}
              title="ประวัติการเติมน้ำมัน"
              count={v.fuels.length}
              flush
              aside={
                <Link
                  href={`/vehicle-trips/fuel?vehicleId=${v.id}`}
                  className="text-sm text-brand hover:underline"
                >
                  ดูทั้งหมด
                </Link>
              }
            >
              <DataTable
                flush
                rows={v.fuels}
                rowKey={(f) => f.id}
                columns={[
                  {
                    header: "วันที่เติม",
                    className: "whitespace-nowrap",
                    cell: (f) => fmtDateTime(f.filledAt),
                  },
                  {
                    header: "เลขที่บิล",
                    cell: (f) => (
                      <span className="font-mono text-xs">
                        {f.billNo || "-"}
                      </span>
                    ),
                  },
                  {
                    header: "ลิตร",
                    align: "right",
                    cell: (f) => fmtNumber(f.liters, 2),
                  },
                  {
                    header: "ราคา (บาท)",
                    align: "right",
                    cell: (f) => fmtMoney(f.amount),
                  },
                  {
                    header: "ใบเบิก",
                    hideBelow: "md",
                    cell: (f) =>
                      f.tripId ? (
                        <Link
                          href={`/vehicle-trips/${f.tripId}`}
                          className="font-mono text-xs text-brand hover:underline"
                        >
                          {tripNo.get(f.tripId) ?? "ดูใบเบิก"}
                        </Link>
                      ) : (
                        "-"
                      ),
                  },
                ]}
                empty={
                  <p className="px-4 py-6 text-center text-sm text-muted">
                    ยังไม่มีบิลน้ำมัน
                  </p>
                }
              />
            </Section>
            <Section
              index={4}
              title="ประวัติการซ่อมและค่าซ่อม"
              count={repairs.length}
              flush
            >
              <DataTable
                flush
                rows={repairs}
                rowKey={(m) => m.id}
                rowHref={(m) => `/maintenance/${m.id}`}
                columns={[
                  {
                    header: "วันที่แจ้ง",
                    className: "whitespace-nowrap",
                    cell: (m) => fmtDateTime(m.reportedAt),
                  },
                  {
                    header: "เลขที่",
                    cell: (m) => (
                      <span className="font-mono text-xs text-brand">
                        {m.docNo}
                      </span>
                    ),
                  },
                  {
                    header: "รายการ",
                    cell: (m) => (
                      <span>
                        <span className="block">{m.repairType}</span>
                        <span className="line-clamp-1 text-xs text-muted">
                          {m.symptom}
                          {m.job ? ` · งาน ${m.job.docNo}` : ""}
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: "สถานะ",
                    cell: (m) => (
                      <StatusBadge map={MAINTENANCE_STATUS} value={m.status} />
                    ),
                  },
                  {
                    header: "ค่าซ่อม (บาท)",
                    align: "right",
                    cell: (m) =>
                      m.status === "CANCELLED" ? "-" : fmtMoney(m.totalCost),
                  },
                ]}
                empty={
                  <p className="px-4 py-6 text-center text-sm text-muted">
                    ยังไม่มีประวัติการซ่อม · กด “แจ้งซ่อมรถคันนี้” ด้านบน
                  </p>
                }
              />
            </Section>
          </>
        }
        aside={
          <>
            {cover && (
              <a
                href={`/api/attachments/${cover.id}`}
                target="_blank"
                rel="noreferrer"
                className="card block overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/attachments/${cover.id}`}
                  alt={`รูปรถ ${v.plateNo}`}
                  className="aspect-video w-full object-cover"
                />
              </a>
            )}
            <SideCard title="ภาษี ประกัน และเช็กระยะ">
              <ReminderList
                reminders={v.reminders}
                rows={[
                  {
                    label: "เลขไมล์ล่าสุด",
                    value:
                      v.mileage != null
                        ? `${v.mileage.toLocaleString("en-US")} กม.`
                        : "ยังไม่มี (จากใบเบิกรถ/บิลน้ำมัน)",
                  },
                  ...(v.lastServiceAt
                    ? [
                        {
                          label: "เช็กระยะครั้งล่าสุด",
                          value: `${fmtDay(v.lastServiceAt)}${v.lastServiceKm != null ? ` · ${v.lastServiceKm.toLocaleString("en-US")} กม.` : ""}`,
                        },
                      ]
                    : []),
                  ...(v.serviceEveryKm
                    ? [
                        {
                          label: "รอบเช็กระยะ",
                          value: `ทุก ${v.serviceEveryKm.toLocaleString("en-US")} กม.`,
                        },
                      ]
                    : []),
                  ...(v.insurer
                    ? [{ label: "บริษัทประกัน", value: v.insurer }]
                    : []),
                ]}
              />
            </SideCard>
            <SideCard title="ข้อมูลรถ">
              <MetaList
                items={[
                  {
                    label: "ทะเบียน",
                    value: `${v.plateNo}${v.province ? ` ${v.province}` : ""}`,
                  },
                  { label: "ประเภท", value: v.vehicleType || "-" },
                  {
                    label: "ยี่ห้อ / รุ่น",
                    value: [v.brand, v.model].filter(Boolean).join(" ") || "-",
                  },
                  { label: "สี", value: v.color || "-" },
                  { label: "ปีรถ", value: v.year ?? "-" },
                  { label: "ชนิดน้ำมัน", value: v.fuelType || "-" },
                  { label: "หน่วยงานที่ดูแล", value: v.department?.name ?? "-" },
                  ...(v.note ? [{ label: "หมายเหตุ", value: v.note }] : []),
                ]}
              />
            </SideCard>
            <SideCard title="สรุปน้ำมันทั้งหมด">
              <MetaList
                items={[
                  { label: "จำนวนบิล", value: `${v.fuelTotals.count} บิล` },
                  {
                    label: "รวมลิตร",
                    value: `${fmtNumber(v.fuelTotals.liters ?? 0, 2)} ลิตร`,
                  },
                  {
                    label: "รวมค่าน้ำมัน",
                    value: `${fmtMoney(v.fuelTotals.amount ?? 0)} บาท`,
                  },
                ]}
              />
            </SideCard>
            <SideCard title="สรุปค่าซ่อมทั้งหมด">
              <MetaList
                items={[
                  {
                    label: "งานซ่อม",
                    value: `${repairs.filter((m) => m.status !== "CANCELLED").length} ครั้ง`,
                  },
                  { label: "รวมค่าซ่อม", value: `${fmtMoney(repairTotal)} บาท` },
                ]}
              />
            </SideCard>
          </>
        }
      />
    </>
  );
}
