import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintDocument } from "@/components/print-document";
import {
  PrintAttachments,
  PrintInfo,
  PrintSection,
  PrintTable,
} from "@/components/print-parts";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { REMINDER_LABEL } from "@/lib/vehicle-reminders";
import { VEHICLE_TRIP_STATUS } from "@/lib/status-labels";
import { getVehicleDetail } from "@/services/vehicle";

export const metadata: Metadata = { title: "พิมพ์ใบทะเบียนรถยนต์" };

/** One car's register card: details, photos/documents, recent trips and fuel totals. */
export default async function PrintVehiclePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("vehicle:read");
  const { id } = await params;
  const v = await getVehicleDetail(id);
  if (!v) notFound();
  const files = await prisma.attachment.findMany({
    where: { module: "vehicle", refId: id },
    orderBy: { createdAt: "asc" },
  });
  const cover = files.find((f) => f.mimeType.startsWith("image/"));

  return (
    <PrintDocument
      title="ใบทะเบียนรถยนต์"
      subtitle={
        <>
          ทะเบียน <b>{v.plateNo}</b>
          {v.province ? ` ${v.province}` : ""} ·{" "}
          {v.isActive ? "ใช้งาน" : "เลิกใช้งาน"}
        </>
      }
      preparedBy={actor.fullName}
      backHref={`/vehicles/${v.id}`}
      signatures={["ผู้จัดทำ", "ผู้รับผิดชอบรถ", "ผู้อนุมัติ"]}
    >
      <div className="flex items-start gap-4">
        <div className="flex-1">
          <PrintInfo
            rows={[
              ["ทะเบียน", `${v.plateNo}${v.province ? ` ${v.province}` : ""}`],
              ["ประเภทรถ", v.vehicleType || "-"],
              ["ยี่ห้อ / รุ่น", [v.brand, v.model].filter(Boolean).join(" ") || "-"],
              ["สี", v.color || "-"],
              ["ปีรถ", v.year ?? "-"],
              ["ชนิดน้ำมัน", v.fuelType || "-"],
              ["หน่วยงานที่ดูแล", v.department?.name ?? "-"],
              ...(["TAX", "ACT", "INSURANCE"] as const).map(
                (k): [string, string] => {
                  const r = v.reminders.find((x) => x.kind === k);
                  return [
                    `${REMINDER_LABEL[k]}หมดอายุ`,
                    r ? `${fmtDay(r.dueAt)} (${r.text})` : "-",
                  ];
                },
              ),
              ["บริษัทประกัน", v.insurer || "-"],
              [
                "เลขไมล์ล่าสุด",
                v.mileage != null
                  ? `${v.mileage.toLocaleString("en-US")} กม.`
                  : "-",
              ],
              [
                "เช็กระยะครั้งล่าสุด",
                v.lastServiceAt
                  ? `${fmtDay(v.lastServiceAt)}${v.lastServiceKm != null ? ` · ${v.lastServiceKm.toLocaleString("en-US")} กม.` : ""}`
                  : "-",
              ],
              [
                "เช็กระยะครั้งถัดไป",
                v.reminders.find((x) => x.kind === "SERVICE")?.text ?? "-",
              ],
              ["หมายเหตุ", v.note || "-"],
              [
                "น้ำมันทั้งหมด",
                `${v.fuelTotals.count} บิล · ${fmtNumber(v.fuelTotals.liters ?? 0, 2)} ลิตร · ${fmtMoney(v.fuelTotals.amount ?? 0)} บาท`,
              ],
            ]}
          />
        </div>
        {cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/attachments/${cover.id}`}
            alt={`รูปรถ ${v.plateNo}`}
            className="w-64 border border-gray-400 object-cover"
          />
        )}
      </div>
      <PrintSection title="ประวัติการเบิกรถ (ล่าสุด)">
        <PrintTable
          columns={[
            { label: "ที่", align: "center", className: "w-8" },
            { label: "เลขที่", className: "w-28" },
            { label: "วันเวลาออก", className: "w-32" },
            { label: "คนขับ" },
            { label: "วัตถุประสงค์" },
            { label: "สถานะ", className: "w-20" },
          ]}
          rows={v.trips
            .slice(0, 20)
            .map((t, i) => [
              i + 1,
              t.docNo,
              fmtDateTime(t.departAt),
              t.driverName,
              t.purpose,
              VEHICLE_TRIP_STATUS[t.status]?.label ?? t.status,
            ])}
          empty="ยังไม่เคยเบิกรถคันนี้"
        />
      </PrintSection>
      <PrintAttachments files={files} title="รูปรถและเอกสาร" />
    </PrintDocument>
  );
}
