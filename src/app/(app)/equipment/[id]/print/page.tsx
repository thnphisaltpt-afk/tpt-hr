import type { Metadata } from "next";
import { equipmentExpiryDate } from "@/lib/equipment-expiry";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import { PrintInfo, PrintSection, PrintTable } from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDay, fmtMoney } from "@/lib/format";
import { EQUIPMENT_STATUS, MAINTENANCE_STATUS } from "@/lib/status-labels";
import { getEquipmentDetail } from "@/services/equipment";

export const metadata: Metadata = { title: "พิมพ์รายละเอียดอุปกรณ์" };

/** A4 portrait equipment sheet on the shared print frame (v1.52), with the first photo of the equipment. */
export default async function EquipmentPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("equipment:read");
  const { id } = await params;
  const [eq, photo] = await Promise.all([
    getEquipmentDetail(id),
    prisma.attachment.findFirst({
      where: { module: "equipment", refId: id, mimeType: { startsWith: "image/" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, fileName: true },
    }),
  ]);
  if (!eq) notFound();

  const rows: [string, string][] = [
    ["รหัสอุปกรณ์", eq.code],
    ["ชื่ออุปกรณ์", eq.name],
    ["ประเภท", eq.category.name],
    ["ยี่ห้อ / รุ่น", [eq.brand, eq.model].filter(Boolean).join(" / ") || "-"],
    ["Serial Number", eq.serialNumber ?? "-"],
    ["วันที่ขึ้นทะเบียน", fmtDay(eq.registeredAt)],
    ["วันหมดอายุ (ครบ 3 เดือน)", fmtDay(equipmentExpiryDate(eq.registeredAt))],
    ["วันที่ซื้อ", fmtDay(eq.purchasedAt)],
    ["ราคาซื้อ", eq.purchasePrice ? `${fmtMoney(eq.purchasePrice)} บาท` : "-"],
    ["ผู้จำหน่าย", eq.supplier?.name ?? "-"],
    ["รับประกันถึง", fmtDay(eq.warrantyUntil)],
    [
      "สถานที่จัดเก็บ",
      eq.location ? `${eq.location.code} · ${eq.location.name}` : "-",
    ],
    ["แผนก", eq.department?.name ?? "-"],
    ["ผู้รับผิดชอบ", eq.custodian?.fullName ?? "-"],
    ["สถานะปัจจุบัน", EQUIPMENT_STATUS[eq.status]?.label ?? eq.status],
    ["รายละเอียด", eq.specification ?? "-"],
    ["บำรุงรักษาตามรอบ", eq.pmEveryMonths ? `ทุก ${eq.pmEveryMonths} เดือน` : "-"],
    [
      "บำรุงรักษาครั้งถัดไป / ล่าสุด",
      `${fmtDay(eq.nextPmAt)} / ${fmtDay(eq.lastPmAt)}`,
    ],
    ["หมายเหตุ", eq.note ?? "-"],
  ];

  return (
    <PrintDocument
      title="ทะเบียนอุปกรณ์"
      subtitle={
        <>
          <b className="font-mono">{eq.code}</b> {eq.name}
        </>
      }
      footerLabel={`ทะเบียนอุปกรณ์ ${eq.code}`}
      preparedBy={actor.fullName}
      backHref={`/equipment/${id}`}
      signatures={["ผู้รับผิดชอบอุปกรณ์", "ผู้ตรวจสอบ"]}
    >
      {photo ? (
        <div className="grid grid-cols-[1fr_52mm] gap-5">
          <PrintInfo single rows={rows} />
          <figure className="self-start border border-gray-400 p-1.5">
            <div className="flex h-[52mm] items-center justify-center bg-gray-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/attachments/${photo.id}`} alt={photo.fileName} className="max-h-full max-w-full object-contain" />
            </div>
            <figcaption className="mt-1 text-center text-[10px] text-gray-700">รูปอุปกรณ์</figcaption>
          </figure>
        </div>
      ) : (
        <PrintInfo rows={rows} />
      )}

      <PrintSection title={`ประวัติการซ่อม (${eq.maintenanceOrders.length} ครั้ง)`}>
        <PrintTable
          empty="ไม่มีประวัติการซ่อม"
          columns={[
            { label: "เลขที่", className: "w-[30mm]" },
            { label: "วันที่แจ้ง", className: "w-[30mm]" },
            { label: "อาการ" },
            { label: "ค่าใช้จ่าย (บาท)", align: "right", className: "w-[24mm]" },
            { label: "สถานะ", className: "w-[24mm]" },
          ]}
          rows={eq.maintenanceOrders.map((m) => [
            <span key="d" className="font-mono">
              {m.docNo}
            </span>,
            fmtDateTime(m.reportedAt),
            m.symptom,
            fmtMoney(m.totalCost),
            MAINTENANCE_STATUS[m.status]?.label ?? m.status,
          ])}
        />
      </PrintSection>
    </PrintDocument>
  );
}
